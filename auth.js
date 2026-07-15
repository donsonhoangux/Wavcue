// Zero-dependency auth: scrypt password hashing + signed session cookies.
import { scryptSync, randomBytes, timingSafeEqual, createHmac } from 'crypto';

const COOKIE_NAME = 'session';

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password, hash, salt) {
  const candidate = scryptSync(password, salt, 64);
  const stored = Buffer.from(hash, 'hex');
  if (candidate.length !== stored.length) return false;
  return timingSafeEqual(candidate, stored);
}

function sign(value, secret) {
  return createHmac('sha256', secret).update(value).digest('hex');
}

export function makeSessionCookie(userId, secret, secure = false) {
  const sig = sign(userId, secret);
  const value = `${userId}.${sig}`;
  // httpOnly + SameSite=Lax keeps the cookie out of JS reach and off cross-site requests.
  // `secure` is passed in per-request based on whether the connection (or the
  // TLS-terminating proxy in front of it, e.g. Railway) is HTTPS — see
  // isHttpsRequest() in server.js.
  return `${COOKIE_NAME}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${60 * 60 * 24 * 30}${secure ? '; Secure' : ''}`;
}

export function clearSessionCookie(secure = false) {
  return `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure ? '; Secure' : ''}`;
}

export function parseCookies(req) {
  const header = req.headers.cookie;
  const out = {};
  if (!header) return out;
  for (const pair of header.split(';')) {
    const eq = pair.indexOf('=');
    if (eq === -1) continue;
    const key = pair.slice(0, eq).trim();
    const val = pair.slice(eq + 1).trim();
    out[key] = decodeURIComponent(val);
  }
  return out;
}

// Returns the authenticated userId from the request's session cookie, or null.
export function getSessionUserId(req, secret) {
  const cookies = parseCookies(req);
  const raw = cookies[COOKIE_NAME];
  if (!raw) return null;
  const dot = raw.lastIndexOf('.');
  if (dot === -1) return null;
  const userId = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  const expected = sign(userId, secret);
  const a = Buffer.from(sig, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return userId;
}

export function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function isValidSlug(slug) {
  return typeof slug === 'string' && /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])?$/.test(slug);
}

export const RESERVED_SLUGS = new Set([
  'api', 'dj', 'dashboard', 'login', 'signup', 'logout', 'account',
  'static', 'public', 'assets', 'admin', 'www', 'app', 'home', 'pricing',
]);
