import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as db from './db.js';
import {
  hashPassword,
  verifyPassword,
  makeSessionCookie,
  clearSessionCookie,
  getSessionUserId,
  isValidEmail,
  isValidSlug,
  RESERVED_SLUGS,
} from './auth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');

// ---- Minimal zero-dependency .env loader ----
function loadEnvFile() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}
loadEnvFile();

const SPOTIFY_CLIENT_ID = process.env.SPOTIFY_CLIENT_ID || '';
const SPOTIFY_CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET || '';
const SPOTIFY_ENABLED = Boolean(SPOTIFY_CLIENT_ID && SPOTIFY_CLIENT_SECRET);
const SESSION_SECRET = db.getSessionSecret();
const FREE_SETLIST_CAP = 15;

// ---- Plan tiers: free < pro. Pro unlocks unlimited setlist songs, one-click
// playlist import, and the analytics dashboard.
const PLAN_TIERS = ['free', 'pro'];
function planAtLeast(user, tier) {
  return PLAN_TIERS.indexOf(user.plan) >= PLAN_TIERS.indexOf(tier);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1e6) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function serveFile(res, absPath) {
  fs.readFile(absPath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not found');
    }
    const ext = path.extname(absPath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

function serveStatic(req, res, pathname) {
  const fullPath = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  serveFile(res, fullPath);
}

// Best-effort link normalizer for DJ-entered branding fields — lets a
// non-technical DJ paste "instagram.com/mikespins" or "mike@example.com"
// without knowing they need a protocol/mailto prefix.
function normalizeLink(input, maxLen = 300) {
  const trimmed = String(input || '').trim();
  if (!trimmed) return null;
  if (/^mailto:/i.test(trimmed)) return trimmed.slice(0, maxLen);
  if (/^https?:\/\//i.test(trimmed)) return trimmed.slice(0, maxLen);
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return `mailto:${trimmed}`.slice(0, maxLen);
  return `https://${trimmed}`.slice(0, maxLen);
}

function isValidHexColor(input) {
  return /^#[0-9a-fA-F]{6}$/.test(String(input || '').trim());
}

// Strips a pasted Venmo/PayPal.me link (or a leading @) down to just the
// handle, so a DJ can paste "https://venmo.com/mikespins", "@mikespins", or
// plain "mikespins" and we store the same clean value either way.
function normalizeHandle(input, maxLen = 60) {
  let trimmed = String(input || '').trim();
  if (!trimmed) return null;
  trimmed = trimmed.replace(/^@/, '');
  trimmed = trimmed.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
  trimmed = trimmed.replace(/^(venmo\.com|paypal\.me)\//i, '');
  trimmed = trimmed.replace(/\/+$/, '').split(/[?/]/)[0];
  trimmed = trimmed.replace(/[^a-zA-Z0-9_.-]/g, '');
  return trimmed ? trimmed.slice(0, maxLen) : null;
}

function requireUser(req, res) {
  const userId = getSessionUserId(req, SESSION_SECRET);
  const user = userId ? db.getUserById(userId) : null;
  if (!user) {
    sendJson(res, 401, { error: 'Not signed in.' });
    return null;
  }
  return user;
}

// True if the request arrived over HTTPS — either directly, or via a
// TLS-terminating proxy (Railway, Render, etc.) that sets X-Forwarded-Proto.
// Used to decide whether to set the `Secure` cookie flag.
function isHttpsRequest(req) {
  return req.socket.encrypted === true || req.headers['x-forwarded-proto'] === 'https';
}

// ---- Minimal in-memory rate limiter (per-IP, sliding window) ----
// Good enough for a single-instance deployment to blunt brute-force/abuse on
// sensitive endpoints. Resets on restart; not shared across instances.
const rateLimitBuckets = new Map();
function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}
function isRateLimited(namespace, req, max, windowMs) {
  const key = `${namespace}:${clientIp(req)}`;
  const now = Date.now();
  let bucket = rateLimitBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    bucket = { count: 0, resetAt: now + windowMs };
    rateLimitBuckets.set(key, bucket);
  }
  bucket.count += 1;
  return bucket.count > max;
}
// Periodically sweep expired buckets so the map doesn't grow unbounded.
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of rateLimitBuckets) {
    if (now > bucket.resetAt) rateLimitBuckets.delete(key);
  }
}, 5 * 60 * 1000).unref();

// ---- Spotify (Client Credentials flow) ----
let spotifyToken = null;
let spotifyTokenExpiresAt = 0;

async function getSpotifyToken() {
  if (spotifyToken && Date.now() < spotifyTokenExpiresAt) return spotifyToken;
  const creds = Buffer.from(`${SPOTIFY_CLIENT_ID}:${SPOTIFY_CLIENT_SECRET}`).toString('base64');
  const r = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { Authorization: `Basic ${creds}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  });
  if (!r.ok) throw new Error(`Spotify token request failed (${r.status}). Check your Client ID/Secret in .env.`);
  const data = await r.json();
  spotifyToken = data.access_token;
  spotifyTokenExpiresAt = Date.now() + (data.expires_in - 60) * 1000;
  return spotifyToken;
}

async function searchSpotify(q) {
  const token = await getSpotifyToken();
  const url = `https://api.spotify.com/v1/search?type=track&limit=15&q=${encodeURIComponent(q)}`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) {
    if (r.status === 401) spotifyToken = null;
    throw new Error(`Spotify search failed (${r.status})`);
  }
  const data = await r.json();
  const tracks = (data.tracks && data.tracks.items) || [];
  return tracks.map((t) => ({
    trackId: t.id,
    title: t.name,
    artist: (t.artists || []).map((a) => a.name).join(', '),
    album: t.album ? t.album.name : '',
    artworkUrl: t.album && t.album.images && t.album.images[0] ? t.album.images[0].url : null,
    previewUrl: t.preview_url || null,
  }));
}

async function searchItunes(q) {
  const url = `https://itunes.apple.com/search?media=music&entity=song&limit=15&term=${encodeURIComponent(q)}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`iTunes API responded ${r.status}`);
  const data = await r.json();
  return (data.results || []).map((t) => ({
    trackId: t.trackId,
    title: t.trackName,
    artist: t.artistName,
    album: t.collectionName,
    artworkUrl: t.artworkUrl100 ? t.artworkUrl100.replace('100x100', '300x300') : null,
    previewUrl: t.previewUrl || null,
  }));
}

function extractSpotifyPlaylistId(input) {
  const trimmed = String(input || '').trim();
  let m = trimmed.match(/spotify:playlist:([a-zA-Z0-9]+)/);
  if (m) return m[1];
  m = trimmed.match(/playlist\/([a-zA-Z0-9]+)/);
  if (m) return m[1];
  if (/^[a-zA-Z0-9]{10,}$/.test(trimmed)) return trimmed;
  return null;
}

async function fetchSpotifyPlaylistTracks(playlistId) {
  const token = await getSpotifyToken();
  const tracks = [];
  let total = null;
  let url = `https://api.spotify.com/v1/playlists/${encodeURIComponent(playlistId)}/tracks?limit=100&fields=items(track(id,name,type,artists(name),album(images))),next,total`;
  let pages = 0;

  while (url && pages < 5) {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) {
      if (r.status === 401) spotifyToken = null;
      if (r.status === 404) throw new Error("Playlist not found — it may be private, or the link isn't right.");
      throw new Error(`Spotify playlist request failed (${r.status})`);
    }
    const data = await r.json();
    if (total === null && typeof data.total === 'number') total = data.total;
    for (const it of data.items || []) {
      const t = it.track;
      if (!t || t.type !== 'track') continue;
      tracks.push({
        trackId: t.id,
        title: t.name,
        artist: (t.artists || []).map((a) => a.name).join(', '),
        artworkUrl: t.album && t.album.images && t.album.images[0] ? t.album.images[0].url : null,
      });
    }
    url = data.next;
    pages += 1;
  }
  return { tracks, total: total ?? tracks.length, capped: Boolean(url) };
}

// ---- API router ----
async function handleApi(req, res, pathname, query) {
  // GET /api/search?q=  (global, not tied to any DJ)
  if (req.method === 'GET' && pathname === '/api/search') {
    if (isRateLimited('search', req, 40, 60_000)) {
      return sendJson(res, 429, { error: 'Searching too fast — wait a moment and try again.' });
    }
    const q = (query.get('q') || '').trim();
    if (!q) return sendJson(res, 200, []);
    if (SPOTIFY_ENABLED) {
      try {
        return sendJson(res, 200, await searchSpotify(q));
      } catch (err) {
        console.error('Spotify search failed, falling back to iTunes:', err.message);
      }
    }
    try {
      return sendJson(res, 200, await searchItunes(q));
    } catch (err) {
      console.error('Search error:', err.message);
      return sendJson(res, 502, { error: 'Search failed. Try again in a moment.' });
    }
  }

  // ---- Auth ----
  if (req.method === 'POST' && pathname === '/api/auth/signup') {
    if (isRateLimited('signup', req, 8, 60_000)) {
      return sendJson(res, 429, { error: 'Too many attempts — wait a minute and try again.' });
    }
    let body;
    try {
      body = await readBody(req);
    } catch {
      return sendJson(res, 400, { error: 'Invalid request body.' });
    }
    const email = String(body.email || '').trim().toLowerCase().slice(0, 200);
    const password = String(body.password || '');
    const djName = String(body.djName || '').trim().slice(0, 60);
    const slug = String(body.slug || '').trim().toLowerCase();
    const plan = body.plan === 'pro' ? 'pro' : 'free';

    if (!isValidEmail(email)) return sendJson(res, 400, { error: 'Enter a valid email address.' });
    if (password.length < 6) return sendJson(res, 400, { error: 'Password must be at least 6 characters.' });
    if (password.length > 200) return sendJson(res, 400, { error: 'Password is too long.' });
    if (!djName) return sendJson(res, 400, { error: 'DJ / page name is required.' });
    if (!isValidSlug(slug)) {
      return sendJson(res, 400, { error: 'Page URL must be 3-30 characters: lowercase letters, numbers, and hyphens only.' });
    }
    if (RESERVED_SLUGS.has(slug)) return sendJson(res, 400, { error: 'That page URL is reserved. Try another.' });
    if (db.getUserByEmail(email)) return sendJson(res, 400, { error: 'An account with that email already exists.' });
    if (db.getUserBySlug(slug)) return sendJson(res, 400, { error: 'That page URL is already taken.' });

    const { hash, salt } = hashPassword(password);
    const user = db.createUser({ email, passwordHash: hash, passwordSalt: salt, djName, slug, plan });
    const cookie = makeSessionCookie(user.id, SESSION_SECRET, isHttpsRequest(req));
    return sendJson(res, 201, db.publicUser(user), { 'Set-Cookie': cookie });
  }

  if (req.method === 'POST' && pathname === '/api/auth/login') {
    if (isRateLimited('login', req, 10, 60_000)) {
      return sendJson(res, 429, { error: 'Too many attempts — wait a minute and try again.' });
    }
    let body;
    try {
      body = await readBody(req);
    } catch {
      return sendJson(res, 400, { error: 'Invalid request body.' });
    }
    const email = String(body.email || '').trim().toLowerCase().slice(0, 200);
    const password = String(body.password || '').slice(0, 200);
    const user = db.getUserByEmail(email);
    if (!user || !verifyPassword(password, user.password_hash, user.password_salt)) {
      return sendJson(res, 401, { error: 'Incorrect email or password.' });
    }
    const cookie = makeSessionCookie(user.id, SESSION_SECRET, isHttpsRequest(req));
    return sendJson(res, 200, db.publicUser(user), { 'Set-Cookie': cookie });
  }

  if (req.method === 'POST' && pathname === '/api/auth/logout') {
    res.writeHead(204, { 'Set-Cookie': clearSessionCookie(isHttpsRequest(req)) });
    return res.end();
  }

  if (req.method === 'GET' && pathname === '/api/auth/me') {
    const user = requireUser(req, res);
    if (!user) return;
    return sendJson(res, 200, db.publicUser(user));
  }

  // ---- Account / mock subscription ----
  if (req.method === 'POST' && pathname === '/api/account/plan') {
    const user = requireUser(req, res);
    if (!user) return;
    let body;
    try {
      body = await readBody(req);
    } catch {
      return sendJson(res, 400, { error: 'Invalid request body.' });
    }
    if (!PLAN_TIERS.includes(body.plan)) return sendJson(res, 400, { error: 'Invalid plan.' });
    const updated = db.setUserPlan(user.id, body.plan);
    return sendJson(res, 200, db.publicUser(updated));
  }

  // ---- Public, per-DJ guest endpoints: /api/dj/:slug/... ----
  const djMatch = pathname.match(/^\/api\/dj\/([^/]+)\/(.+)$/);
  if (djMatch) {
    const slug = djMatch[1];
    const sub = djMatch[2];
    const user = db.getUserBySlug(slug);
    if (!user) return sendJson(res, 404, { error: 'This DJ page could not be found.' });

    if (!user.active_event_id) return sendJson(res, 404, { error: "This DJ hasn't started an event yet." });

    if (req.method === 'GET' && sub === 'info') {
      const activeEvent = db.getActiveEvent(user);
      return sendJson(res, 200, { ...db.publicDjInfo(user), eventName: activeEvent ? activeEvent.name : null });
    }

    if (req.method === 'GET' && sub === 'queue') {
      const pending = db.sortedPending(user.id, user.active_event_id);
      const history = db.queueHistory(user.id, user.active_event_id);
      return sendJson(res, 200, [...pending, ...history].map(toQueueJson));
    }

    if (req.method === 'POST' && sub === 'queue') {
      if (isRateLimited('guest-request', req, 20, 60_000)) {
        return sendJson(res, 429, { error: 'Too many requests sent — wait a moment and try again.' });
      }
      let body;
      try {
        body = await readBody(req);
      } catch {
        return sendJson(res, 400, { error: 'Invalid request body.' });
      }
      const { title, artist, artworkUrl, requestedBy, note, trackId } = body || {};
      if (!title || !artist) return sendJson(res, 400, { error: 'A title and artist are required.' });

      const dup = db.findQueueDuplicate(user.id, user.active_event_id, { trackId, title, artist });
      if (dup) {
        const updated = db.upvoteQueueItem(user.id, dup.id);
        return sendJson(res, 200, { ...toQueueJson(updated), duplicate: true, position: db.positionOf(user.id, user.active_event_id, updated.id) });
      }
      const item = db.addQueueItem(user.id, user.active_event_id, { trackId, title, artist, artworkUrl, requestedBy, note });
      return sendJson(res, 201, { ...toQueueJson(item), duplicate: false, position: db.positionOf(user.id, user.active_event_id, item.id) });
    }

    const upvoteMatch = sub.match(/^queue\/([^/]+)\/upvote$/);
    if (req.method === 'POST' && upvoteMatch) {
      if (isRateLimited('guest-upvote', req, 60, 60_000)) {
        return sendJson(res, 429, { error: 'Too many votes — wait a moment and try again.' });
      }
      const updated = db.upvoteQueueItem(user.id, upvoteMatch[1]);
      if (!updated) return sendJson(res, 404, { error: 'Request not found.' });
      return sendJson(res, 200, { ...toQueueJson(updated), position: db.positionOf(user.id, user.active_event_id, updated.id) });
    }

    if (req.method === 'GET' && sub === 'now-playing') {
      return sendJson(res, 200, toNowPlayingJson(db.getNowPlaying(user.id)));
    }

    if (req.method === 'POST' && sub === 'now-playing/hype') {
      const np = db.addHype(user.id);
      if (!np) return sendJson(res, 404, { error: 'Nothing is playing right now.' });
      return sendJson(res, 200, toNowPlayingJson(np));
    }

    if (req.method === 'GET' && sub === 'setlist') {
      return sendJson(res, 200, db.getSetlist(user.id).map(toSetlistJson));
    }

    return sendJson(res, 404, { error: 'Not found' });
  }

  // ---- Authenticated "my" endpoints (dashboard) ----
  if (pathname.startsWith('/api/my/')) {
    const user = requireUser(req, res);
    if (!user) return;
    const sub = pathname.slice('/api/my/'.length);

    if (req.method === 'GET' && sub === 'queue') {
      // Defaults to the active event's queue; pass ?eventId=<id> to view a
      // past (archived) event's history read-only.
      const requestedEventId = query.get('eventId');
      const eventId = requestedEventId && db.getEvent(user.id, requestedEventId) ? requestedEventId : user.active_event_id;
      if (!eventId) return sendJson(res, 200, []);
      const pending = db.sortedPending(user.id, eventId);
      const history = db.queueHistory(user.id, eventId);
      return sendJson(res, 200, [...pending, ...history].map(toQueueJson));
    }

    // ---- Events ----
    if (req.method === 'GET' && sub === 'events') {
      const events = db.listEvents(user.id).map((e) => toEventJson(e, user));
      return sendJson(res, 200, events);
    }

    if (req.method === 'POST' && sub === 'events') {
      let body;
      try {
        body = await readBody(req);
      } catch {
        return sendJson(res, 400, { error: 'Invalid request body.' });
      }
      const name = String(body.name || '').trim().slice(0, 60);
      if (!name) return sendJson(res, 400, { error: 'Give the event a name.' });
      const event = db.createEvent(user.id, name);
      return sendJson(res, 201, toEventJson(event, db.getUserById(user.id)));
    }

    const eventPatchMatch = sub.match(/^events\/([^/]+)$/);
    if (req.method === 'PATCH' && eventPatchMatch) {
      let body;
      try {
        body = await readBody(req);
      } catch {
        return sendJson(res, 400, { error: 'Invalid request body.' });
      }
      let event = db.getEvent(user.id, eventPatchMatch[1]);
      if (!event) return sendJson(res, 404, { error: 'Event not found.' });

      if (typeof body.name === 'string' && body.name.trim()) {
        event = db.renameEvent(user.id, event.id, body.name);
      }
      if (body.active === true) {
        event = db.setActiveEvent(user.id, event.id);
      }
      return sendJson(res, 200, toEventJson(event, db.getUserById(user.id)));
    }

    if (req.method === 'GET' && sub === 'analytics') {
      if (!planAtLeast(user, 'pro')) {
        return sendJson(res, 402, { error: 'The analytics dashboard is a Pro feature. Upgrade your plan to see it.' });
      }
      return sendJson(res, 200, db.getAnalytics(user.id));
    }

    if (req.method === 'POST' && sub === 'branding') {
      let body;
      try {
        body = await readBody(req);
      } catch {
        return sendJson(res, 400, { error: 'Invalid request body.' });
      }
      const bio = String(body.bio || '').trim().slice(0, 280);
      const accentColorRaw = String(body.accentColor || '').trim();
      if (accentColorRaw && !isValidHexColor(accentColorRaw)) {
        return sendJson(res, 400, { error: 'Accent color must be a hex code like #ff5500.' });
      }
      const photoUrlRaw = String(body.photoUrl || '').trim();
      const photoUrl = photoUrlRaw
        ? (/^https?:\/\//i.test(photoUrlRaw) ? photoUrlRaw.slice(0, 500) : `https://${photoUrlRaw}`.slice(0, 500))
        : null;

      const tipZelle = String(body.tipZelle || '').trim().slice(0, 100);

      const updated = db.setUserBranding(user.id, {
        photoUrl,
        bio: bio || null,
        accentColor: accentColorRaw || null,
        instagramUrl: normalizeLink(body.instagramUrl),
        tiktokUrl: normalizeLink(body.tiktokUrl),
        websiteUrl: normalizeLink(body.websiteUrl),
        bookingUrl: normalizeLink(body.bookingUrl),
        tipVenmo: normalizeHandle(body.tipVenmo),
        tipPaypal: normalizeHandle(body.tipPaypal),
        tipZelle: tipZelle || null,
      });
      return sendJson(res, 200, db.publicUser(updated));
    }

    if (req.method === 'POST' && sub === 'print-settings') {
      let body;
      try {
        body = await readBody(req);
      } catch {
        return sendJson(res, 400, { error: 'Invalid request body.' });
      }
      const updated = db.setUserPrintSettings(user.id, body);
      return sendJson(res, 200, db.publicUser(updated));
    }

    if (req.method === 'POST' && sub === 'queue/clear-history') {
      if (user.active_event_id) db.clearQueueHistory(user.id, user.active_event_id);
      res.writeHead(204);
      return res.end();
    }

    const patchMatch = sub.match(/^queue\/([^/]+)$/);
    if (req.method === 'PATCH' && patchMatch) {
      let body;
      try {
        body = await readBody(req);
      } catch {
        return sendJson(res, 400, { error: 'Invalid request body.' });
      }
      if (!['pending', 'played', 'rejected'].includes(body.status)) {
        return sendJson(res, 400, { error: 'Invalid status.' });
      }
      const item = db.setQueueStatus(user.id, patchMatch[1], body.status);
      if (!item) return sendJson(res, 404, { error: 'Request not found.' });
      if (body.status === 'played') {
        db.setNowPlaying(user.id, { id: item.id, title: item.title, artist: item.artist, artworkUrl: item.artwork_url, requestedBy: item.requested_by });
      }
      return sendJson(res, 200, toQueueJson(item));
    }

    if (req.method === 'DELETE' && patchMatch) {
      const ok = db.deleteQueueItem(user.id, patchMatch[1]);
      if (!ok) return sendJson(res, 404, { error: 'Request not found.' });
      res.writeHead(204);
      return res.end();
    }

    if (req.method === 'GET' && sub === 'now-playing') {
      return sendJson(res, 200, toNowPlayingJson(db.getNowPlaying(user.id)));
    }

    if (req.method === 'GET' && sub === 'setlist') {
      return sendJson(res, 200, db.getSetlist(user.id).map(toSetlistJson));
    }

    if (req.method === 'POST' && sub === 'setlist') {
      let body;
      try {
        body = await readBody(req);
      } catch {
        return sendJson(res, 400, { error: 'Invalid request body.' });
      }
      const { title, artist, artworkUrl, trackId, vibe } = body || {};
      if (!title || !artist) return sendJson(res, 400, { error: 'A title and artist are required.' });

      if (!planAtLeast(user, 'pro') && db.setlistCount(user.id) >= FREE_SETLIST_CAP && !db.findSetlistDuplicate(user.id, { trackId, title, artist })) {
        return sendJson(res, 402, { error: `Free plan is capped at ${FREE_SETLIST_CAP} setlist songs. Upgrade to Pro for unlimited.` });
      }
      const { item, created } = db.upsertSetlistItem(user.id, { title, artist, artworkUrl, trackId, vibe });
      return sendJson(res, created ? 201 : 200, toSetlistJson(item));
    }

    if (req.method === 'POST' && sub === 'setlist/import-playlist') {
      if (!SPOTIFY_ENABLED) {
        return sendJson(res, 400, { error: 'Playlist import needs Spotify. Add SPOTIFY_CLIENT_ID/SECRET to .env first, then restart the server.' });
      }
      if (!planAtLeast(user, 'pro')) {
        return sendJson(res, 402, { error: 'Playlist import is a Pro feature. Upgrade your plan to use it.' });
      }
      let body;
      try {
        body = await readBody(req);
      } catch {
        return sendJson(res, 400, { error: 'Invalid request body.' });
      }
      const playlistId = extractSpotifyPlaylistId(body.url);
      if (!playlistId) return sendJson(res, 400, { error: "Couldn't find a playlist in that link. Paste a Spotify playlist URL." });
      try {
        const { tracks, total, capped } = await fetchSpotifyPlaylistTracks(playlistId);
        let added = 0;
        let skipped = 0;
        for (const t of tracks) {
          const { created } = db.upsertSetlistItem(user.id, t);
          if (created) added += 1;
          else skipped += 1;
        }
        return sendJson(res, 200, { added, skipped, total, capped });
      } catch (err) {
        console.error('Playlist import failed:', err.message);
        return sendJson(res, 502, { error: err.message || 'Could not import that playlist.' });
      }
    }

    const setlistPatchMatch = sub.match(/^setlist\/([^/]+)$/);
    if (req.method === 'PATCH' && setlistPatchMatch) {
      let body;
      try {
        body = await readBody(req);
      } catch {
        return sendJson(res, 400, { error: 'Invalid request body.' });
      }
      const item = db.setSetlistVibe(user.id, setlistPatchMatch[1], body.vibe);
      if (!item) return sendJson(res, 404, { error: 'Setlist song not found.' });
      return sendJson(res, 200, toSetlistJson(item));
    }

    if (req.method === 'DELETE' && setlistPatchMatch) {
      const ok = db.deleteSetlistItem(user.id, setlistPatchMatch[1]);
      if (!ok) return sendJson(res, 404, { error: 'Setlist song not found.' });
      res.writeHead(204);
      return res.end();
    }

    return sendJson(res, 404, { error: 'Not found' });
  }

  return sendJson(res, 404, { error: 'Not found' });
}

// ---- Shape helpers: snake_case DB rows -> camelCase API responses ----
function toQueueJson(r) {
  return {
    id: r.id,
    trackId: r.track_id,
    title: r.title,
    artist: r.artist,
    artworkUrl: r.artwork_url,
    requestedBy: r.requested_by,
    note: r.note,
    status: r.status,
    votes: r.votes,
    createdAt: r.created_at,
  };
}

function toSetlistJson(r) {
  return {
    id: r.id,
    trackId: r.track_id,
    title: r.title,
    artist: r.artist,
    artworkUrl: r.artwork_url,
    vibe: r.vibe,
    addedAt: r.added_at,
  };
}

function toEventJson(e, user) {
  if (!e) return null;
  return {
    id: e.id,
    name: e.name,
    createdAt: e.created_at,
    archivedAt: e.archived_at,
    active: Boolean(user && user.active_event_id === e.id),
    requestCount: db.eventRequestCount(e.id),
  };
}

function toNowPlayingJson(r) {
  if (!r || !r.item_id) return null;
  return {
    id: r.item_id,
    title: r.title,
    artist: r.artist,
    artworkUrl: r.artwork_url,
    requestedBy: r.requested_by,
    startedAt: r.started_at,
    hypeCount: r.hype_count,
  };
}

// ---- HTML page routes ----
const server = http.createServer(async (req, res) => {
  const parsed = new URL(req.url, `http://${req.headers.host}`);
  const pathname = parsed.pathname;

  if (pathname.startsWith('/api/')) {
    try {
      await handleApi(req, res, pathname, parsed.searchParams);
    } catch (err) {
      console.error(err);
      sendJson(res, 500, { error: 'Server error' });
    }
    return;
  }

  if (req.method === 'GET' && pathname === '/') {
    return serveFile(res, path.join(PUBLIC_DIR, 'home.html'));
  }
  if (req.method === 'GET' && pathname === '/signup') {
    return serveFile(res, path.join(PUBLIC_DIR, 'signup.html'));
  }
  if (req.method === 'GET' && pathname === '/login') {
    return serveFile(res, path.join(PUBLIC_DIR, 'login.html'));
  }
  if (req.method === 'GET' && pathname === '/dashboard') {
    const userId = getSessionUserId(req, SESSION_SECRET);
    if (!userId || !db.getUserById(userId)) {
      res.writeHead(302, { Location: '/login' });
      return res.end();
    }
    return serveFile(res, path.join(PUBLIC_DIR, 'dashboard.html'));
  }
  if (req.method === 'GET' && pathname === '/print') {
    const userId = getSessionUserId(req, SESSION_SECRET);
    if (!userId || !db.getUserById(userId)) {
      res.writeHead(302, { Location: '/login' });
      return res.end();
    }
    return serveFile(res, path.join(PUBLIC_DIR, 'print.html'));
  }
  const guestPageMatch = pathname.match(/^\/dj\/([^/]+)\/?$/);
  if (req.method === 'GET' && guestPageMatch) {
    return serveFile(res, path.join(PUBLIC_DIR, 'guest.html'));
  }

  serveStatic(req, res, pathname);
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`DJ Song Requests running at http://localhost:${PORT}`);
  console.log(`  Marketing home: http://localhost:${PORT}/`);
  console.log(`  Sign up: http://localhost:${PORT}/signup`);
  console.log(`  Song search provider: ${SPOTIFY_ENABLED ? 'Spotify' : 'iTunes (set SPOTIFY_CLIENT_ID/SECRET in .env to switch)'}`);
});
