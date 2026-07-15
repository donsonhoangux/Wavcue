// SQLite data layer — uses Node's built-in node:sqlite (experimental as of
// Node 22, no npm dependency needed). Everything is scoped by user_id so
// each DJ's queue/setlist/now-playing is fully isolated from every other DJ.
import { DatabaseSync } from 'node:sqlite';
import path from 'path';
import { fileURLToPath } from 'url';
import { randomUUID, randomBytes } from 'crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Set SQLITE_PATH in production (e.g. to a mounted volume like /data/data.sqlite)
// so the database survives redeploys. Defaults to the project folder locally.
const DB_PATH = process.env.SQLITE_PATH || path.join(__dirname, 'data.sqlite');

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    dj_name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    plan TEXT NOT NULL DEFAULT 'free',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS queue_items (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    track_id TEXT,
    title TEXT NOT NULL,
    artist TEXT NOT NULL,
    artwork_url TEXT,
    requested_by TEXT,
    note TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    votes INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS setlist_items (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    track_id TEXT,
    title TEXT NOT NULL,
    artist TEXT NOT NULL,
    artwork_url TEXT,
    vibe TEXT,
    added_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS now_playing (
    user_id TEXT PRIMARY KEY,
    item_id TEXT,
    title TEXT,
    artist TEXT,
    artwork_url TEXT,
    requested_by TEXT,
    started_at INTEGER,
    hype_count INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT
  );

  CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    archived_at INTEGER
  );
`);

// ---- Migration: add branding columns to users if they don't exist yet.
// SQLite has no "ADD COLUMN IF NOT EXISTS", so we try each ALTER and ignore
// the "duplicate column name" error on repeat runs — safe to call every boot.
const BRANDING_COLUMNS = [
  'photo_url TEXT',
  'bio TEXT',
  'accent_color TEXT',
  'instagram_url TEXT',
  'tiktok_url TEXT',
  'website_url TEXT',
  'booking_url TEXT',
  'print_settings TEXT',
  'tip_venmo TEXT',
  'tip_paypal TEXT',
  'tip_zelle TEXT',
];
for (const colDef of BRANDING_COLUMNS) {
  try {
    db.exec(`ALTER TABLE users ADD COLUMN ${colDef}`);
  } catch (err) {
    if (!/duplicate column name/i.test(err.message)) throw err;
  }
}

// ---- Migration: events support. `active_event_id` points at whichever
// event is currently "live" for a DJ — that's the event guests see and the
// event new requests get filed under. `event_id` on queue_items scopes each
// request/history row to the event it happened during.
for (const [table, colDef] of [
  ['users', 'active_event_id TEXT'],
  ['queue_items', 'event_id TEXT'],
]) {
  try {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${colDef}`);
  } catch (err) {
    if (!/duplicate column name/i.test(err.message)) throw err;
  }
}

// ---- One-time data migration: any user who predates the events feature
// (active_event_id still NULL) gets a first event auto-created named
// "Event 1", set as their active event, and their existing queue/history
// rolls into it. Setlist and branding stay shared/global — untouched here.
// Safe to run on every boot: only touches users still missing an active event.
function migrateLegacyUsersToEvents() {
  const legacyUsers = db.prepare('SELECT id FROM users WHERE active_event_id IS NULL').all();
  for (const u of legacyUsers) {
    const eventId = randomUUID();
    db.prepare(
      `INSERT INTO events (id, user_id, name, created_at, archived_at) VALUES (?, ?, ?, ?, NULL)`
    ).run(eventId, u.id, 'Event 1', Date.now());
    db.prepare('UPDATE users SET active_event_id = ? WHERE id = ?').run(eventId, u.id);
    db.prepare('UPDATE queue_items SET event_id = ? WHERE user_id = ? AND event_id IS NULL').run(eventId, u.id);
  }
}
migrateLegacyUsersToEvents();

// ---- Session secret (persisted so cookies survive server restarts) ----
export function getSessionSecret() {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get('session_secret');
  if (row) return row.value;
  const secret = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run('session_secret', secret);
  return secret;
}

// ---- Users ----
export function createUser({ email, passwordHash, passwordSalt, djName, slug, plan }) {
  const id = randomUUID();
  const now = Date.now();
  db.prepare(
    `INSERT INTO users (id, email, password_hash, password_salt, dj_name, slug, plan, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, email, passwordHash, passwordSalt, djName, slug, plan, now);

  // Every DJ needs a live event to receive requests into from the start.
  const eventId = randomUUID();
  db.prepare(
    `INSERT INTO events (id, user_id, name, created_at, archived_at) VALUES (?, ?, ?, ?, NULL)`
  ).run(eventId, id, 'Event 1', now);
  db.prepare('UPDATE users SET active_event_id = ? WHERE id = ?').run(eventId, id);

  return getUserById(id);
}

export function getUserById(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) || null;
}

export function getUserByEmail(email) {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(email) || null;
}

export function getUserBySlug(slug) {
  return db.prepare('SELECT * FROM users WHERE slug = ?').get(slug) || null;
}

export function setUserPlan(id, plan) {
  db.prepare('UPDATE users SET plan = ? WHERE id = ?').run(plan, id);
  return getUserById(id);
}

// ---- Branding ----
export function setUserBranding(id, { photoUrl, bio, accentColor, instagramUrl, tiktokUrl, websiteUrl, bookingUrl, tipVenmo, tipPaypal, tipZelle }) {
  db.prepare(
    `UPDATE users SET photo_url = ?, bio = ?, accent_color = ?, instagram_url = ?, tiktok_url = ?, website_url = ?, booking_url = ?,
     tip_venmo = ?, tip_paypal = ?, tip_zelle = ?
     WHERE id = ?`
  ).run(
    photoUrl || null,
    bio || null,
    accentColor || null,
    instagramUrl || null,
    tiktokUrl || null,
    websiteUrl || null,
    bookingUrl || null,
    tipVenmo || null,
    tipPaypal || null,
    tipZelle || null,
    id
  );
  return getUserById(id);
}

function brandingFields(u) {
  return {
    photoUrl: u.photo_url || null,
    bio: u.bio || null,
    accentColor: u.accent_color || null,
    instagramUrl: u.instagram_url || null,
    tiktokUrl: u.tiktok_url || null,
    websiteUrl: u.website_url || null,
    bookingUrl: u.booking_url || null,
    tipVenmo: u.tip_venmo || null,
    tipPaypal: u.tip_paypal || null,
    tipZelle: u.tip_zelle || null,
  };
}

// ---- Print design settings (JSON blob — format, template, colors, text, QR style) ----
export function setUserPrintSettings(id, settingsObj) {
  const json = JSON.stringify(settingsObj || {}).slice(0, 5000);
  db.prepare('UPDATE users SET print_settings = ? WHERE id = ?').run(json, id);
  return getUserById(id);
}

function printSettingsField(u) {
  if (!u.print_settings) return null;
  try {
    return JSON.parse(u.print_settings);
  } catch {
    return null;
  }
}

export function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    email: u.email,
    djName: u.dj_name,
    slug: u.slug,
    plan: u.plan,
    activeEventId: u.active_event_id || null,
    ...brandingFields(u),
    printSettings: printSettingsField(u),
  };
}

// Subset shown to guests on the public /dj/:slug page — no email or plan.
export function publicDjInfo(u) {
  if (!u) return null;
  return { djName: u.dj_name, slug: u.slug, ...brandingFields(u) };
}

// ---- Events ----
// Each DJ has zero-or-more events; exactly one may be "active" at a time
// (tracked via users.active_event_id). Guests always see whichever event is
// active. Setlist and branding are NOT event-scoped — they stay shared
// across all of a DJ's events. Only queue/history (and, implicitly, Now
// Playing — which resets whenever the active event changes) are per-event.
export function listEvents(userId) {
  return db.prepare('SELECT * FROM events WHERE user_id = ? ORDER BY created_at DESC').all(userId);
}

export function getEvent(userId, id) {
  return db.prepare('SELECT * FROM events WHERE id = ? AND user_id = ?').get(id, userId) || null;
}

export function getActiveEvent(user) {
  if (!user || !user.active_event_id) return null;
  return db.prepare('SELECT * FROM events WHERE id = ?').get(user.active_event_id) || null;
}

// Creates a new event, archives whichever event was previously active, sets
// the new one as active, and clears Now Playing (a fresh event starts with
// nothing playing). Returns the new event.
export function createEvent(userId, name) {
  const now = Date.now();
  const prevActiveId = (getUserById(userId) || {}).active_event_id;
  if (prevActiveId) {
    db.prepare('UPDATE events SET archived_at = ? WHERE id = ? AND archived_at IS NULL').run(now, prevActiveId);
  }
  const id = randomUUID();
  db.prepare(
    `INSERT INTO events (id, user_id, name, created_at, archived_at) VALUES (?, ?, ?, ?, NULL)`
  ).run(id, userId, String(name).trim().slice(0, 60) || 'New Event', now);
  db.prepare('UPDATE users SET active_event_id = ? WHERE id = ?').run(id, userId);
  db.prepare('DELETE FROM now_playing WHERE user_id = ?').run(userId);
  return getEvent(userId, id);
}

export function renameEvent(userId, id, name) {
  const event = getEvent(userId, id);
  if (!event) return null;
  db.prepare('UPDATE events SET name = ? WHERE id = ?').run(String(name).trim().slice(0, 60) || event.name, id);
  return getEvent(userId, id);
}

// Reactivates a previously-archived event: archives whatever's currently
// active (if different), un-archives the target, marks it active, and
// clears Now Playing since we're switching live context.
export function setActiveEvent(userId, id) {
  const target = getEvent(userId, id);
  if (!target) return null;
  const now = Date.now();
  const user = getUserById(userId);
  if (user && user.active_event_id && user.active_event_id !== id) {
    db.prepare('UPDATE events SET archived_at = ? WHERE id = ? AND archived_at IS NULL').run(now, user.active_event_id);
  }
  db.prepare('UPDATE events SET archived_at = NULL WHERE id = ?').run(id);
  db.prepare('UPDATE users SET active_event_id = ? WHERE id = ?').run(id, userId);
  db.prepare('DELETE FROM now_playing WHERE user_id = ?').run(userId);
  return getEvent(userId, id);
}

export function eventRequestCount(id) {
  return db.prepare('SELECT COUNT(*) AS c FROM queue_items WHERE event_id = ?').get(id).c;
}

// ---- Queue (scoped by user + event) ----
export function sortedPending(userId, eventId) {
  return db
    .prepare(
      `SELECT * FROM queue_items WHERE user_id = ? AND event_id = ? AND status = 'pending'
       ORDER BY votes DESC, created_at ASC`
    )
    .all(userId, eventId);
}

export function queueHistory(userId, eventId) {
  return db
    .prepare(
      `SELECT * FROM queue_items WHERE user_id = ? AND event_id = ? AND status != 'pending'
       ORDER BY created_at DESC`
    )
    .all(userId, eventId);
}

export function positionOf(userId, eventId, id) {
  const pending = sortedPending(userId, eventId);
  const idx = pending.findIndex((q) => q.id === id);
  return idx === -1 ? null : idx + 1;
}

export function findQueueDuplicate(userId, eventId, { trackId, title, artist }) {
  const normTitle = String(title).trim().toLowerCase();
  const normArtist = String(artist).trim().toLowerCase();
  const pending = sortedPending(userId, eventId);
  return pending.find((q) => {
    if (trackId && q.track_id && String(q.track_id) === String(trackId)) return true;
    return q.title.trim().toLowerCase() === normTitle && q.artist.trim().toLowerCase() === normArtist;
  });
}

export function addQueueItem(userId, eventId, { trackId, title, artist, artworkUrl, requestedBy, note }) {
  const id = randomUUID();
  db.prepare(
    `INSERT INTO queue_items (id, user_id, event_id, track_id, title, artist, artwork_url, requested_by, note, status, votes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 1, ?)`
  ).run(
    id,
    userId,
    eventId,
    trackId ? String(trackId).slice(0, 200) : null,
    String(title).slice(0, 200),
    String(artist).slice(0, 200),
    artworkUrl ? String(artworkUrl).slice(0, 500) : null,
    requestedBy ? String(requestedBy).slice(0, 100) : 'Anonymous',
    note ? String(note).slice(0, 300) : '',
    Date.now()
  );
  return getQueueItem(id);
}

export function getQueueItem(id) {
  return db.prepare('SELECT * FROM queue_items WHERE id = ?').get(id) || null;
}

export function upvoteQueueItem(userId, id) {
  const item = db.prepare(`SELECT * FROM queue_items WHERE id = ? AND user_id = ? AND status = 'pending'`).get(id, userId);
  if (!item) return null;
  db.prepare('UPDATE queue_items SET votes = votes + 1 WHERE id = ?').run(id);
  return getQueueItem(id);
}

export function setQueueStatus(userId, id, status) {
  const item = db.prepare('SELECT * FROM queue_items WHERE id = ? AND user_id = ?').get(id, userId);
  if (!item) return null;
  db.prepare('UPDATE queue_items SET status = ? WHERE id = ?').run(status, id);
  return getQueueItem(id);
}

export function deleteQueueItem(userId, id) {
  const res = db.prepare('DELETE FROM queue_items WHERE id = ? AND user_id = ?').run(id, userId);
  return res.changes > 0;
}

export function clearQueueHistory(userId, eventId) {
  db.prepare(`DELETE FROM queue_items WHERE user_id = ? AND event_id = ? AND status != 'pending'`).run(userId, eventId);
}

// ---- Analytics (Pro plan) — aggregated across every event a DJ has run ----
export function getAnalytics(userId) {
  const totals = db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN status = 'played' THEN 1 ELSE 0 END) AS played,
         SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejected
       FROM queue_items WHERE user_id = ?`
    )
    .get(userId);

  const topSongsRaw = db
    .prepare(
      `SELECT title, artist, MAX(artwork_url) AS artwork_url, SUM(votes) AS total_votes, COUNT(*) AS times_requested
       FROM queue_items WHERE user_id = ?
       GROUP BY LOWER(title), LOWER(artist)
       ORDER BY total_votes DESC
       LIMIT 8`
    )
    .all(userId);

  const events = listEvents(userId);
  const eventBreakdown = events
    .map((e) => ({
      id: e.id,
      name: e.name,
      createdAt: e.created_at,
      archivedAt: e.archived_at,
      requestCount: eventRequestCount(e.id),
    }))
    .sort((a, b) => b.requestCount - a.requestCount)
    .slice(0, 5);

  return {
    totalRequests: totals.total || 0,
    totalPlayed: totals.played || 0,
    totalRejected: totals.rejected || 0,
    totalEvents: events.length,
    topSongs: topSongsRaw.map((s) => ({
      title: s.title,
      artist: s.artist,
      artworkUrl: s.artwork_url,
      totalVotes: s.total_votes,
      timesRequested: s.times_requested,
    })),
    eventBreakdown,
  };
}

// ---- Now Playing ----
export function getNowPlaying(userId) {
  return db.prepare('SELECT * FROM now_playing WHERE user_id = ?').get(userId) || null;
}

export function setNowPlaying(userId, item) {
  db.prepare(
    `INSERT INTO now_playing (user_id, item_id, title, artist, artwork_url, requested_by, started_at, hype_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0)
     ON CONFLICT(user_id) DO UPDATE SET
       item_id = excluded.item_id, title = excluded.title, artist = excluded.artist,
       artwork_url = excluded.artwork_url, requested_by = excluded.requested_by,
       started_at = excluded.started_at, hype_count = 0`
  ).run(userId, item.id, item.title, item.artist, item.artworkUrl || null, item.requestedBy || 'Anonymous', Date.now());
  return getNowPlaying(userId);
}

export function addHype(userId) {
  const np = getNowPlaying(userId);
  if (!np) return null;
  db.prepare('UPDATE now_playing SET hype_count = hype_count + 1 WHERE user_id = ?').run(userId);
  return getNowPlaying(userId);
}

// ---- Setlist ----
export function getSetlist(userId) {
  return db.prepare('SELECT * FROM setlist_items WHERE user_id = ? ORDER BY added_at ASC').all(userId);
}

export function setlistCount(userId) {
  return db.prepare('SELECT COUNT(*) AS c FROM setlist_items WHERE user_id = ?').get(userId).c;
}

export function findSetlistDuplicate(userId, { trackId, title, artist }) {
  const normTitle = String(title).trim().toLowerCase();
  const normArtist = String(artist).trim().toLowerCase();
  return getSetlist(userId).find((s) => {
    if (trackId && s.track_id && String(s.track_id) === String(trackId)) return true;
    return s.title.trim().toLowerCase() === normTitle && s.artist.trim().toLowerCase() === normArtist;
  });
}

const VIBES = ['hype', 'chill', 'throwback', 'dance', 'anthem'];

export function upsertSetlistItem(userId, { title, artist, artworkUrl, trackId, vibe }) {
  const existing = findSetlistDuplicate(userId, { trackId, title, artist });
  if (existing) return { item: existing, created: false };

  const id = randomUUID();
  db.prepare(
    `INSERT INTO setlist_items (id, user_id, track_id, title, artist, artwork_url, vibe, added_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    userId,
    trackId ? String(trackId).slice(0, 200) : null,
    String(title).slice(0, 200),
    String(artist).slice(0, 200),
    artworkUrl ? String(artworkUrl).slice(0, 500) : null,
    VIBES.includes(vibe) ? vibe : null,
    Date.now()
  );
  const item = db.prepare('SELECT * FROM setlist_items WHERE id = ?').get(id);
  return { item, created: true };
}

export function setSetlistVibe(userId, id, vibe) {
  const item = db.prepare('SELECT * FROM setlist_items WHERE id = ? AND user_id = ?').get(id, userId);
  if (!item) return null;
  db.prepare('UPDATE setlist_items SET vibe = ? WHERE id = ?').run(VIBES.includes(vibe) ? vibe : null, id);
  return db.prepare('SELECT * FROM setlist_items WHERE id = ?').get(id);
}

export function deleteSetlistItem(userId, id) {
  const res = db.prepare('DELETE FROM setlist_items WHERE id = ? AND user_id = ?').run(id, userId);
  return res.changes > 0;
}
