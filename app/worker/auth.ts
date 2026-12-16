// Passwords, sessions and rate limiting.

const enc = new TextEncoder();

// Cloudflare Workers caps PBKDF2 at 100,000 iterations.
const PBKDF2_ITERATIONS = 100_000;
export const SESSION_DAYS = 30;
const SESSION_MS = SESSION_DAYS * 86_400_000;
export const COOKIE = 'nt_session';

function b64(bytes: ArrayBuffer | Uint8Array): string {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (const b of u) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function unb64(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

/** Returns "pbkdf2$<iterations>$<salt>$<hash>". */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${b64(salt)}$${b64(hash)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, iter, salt, hash] = stored.split('$');
  if (scheme !== 'pbkdf2') return false;
  const got = await pbkdf2(password, unb64(salt), Number(iter));
  const want = unb64(hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

async function sha256Hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function createSession(db: D1Database, userId: number): Promise<string> {
  const token = b64(crypto.getRandomValues(new Uint8Array(32)));
  const now = Date.now();
  await db
    .prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256Hex(token), userId, now, now + SESSION_MS)
    .run();
  return token;
}

export interface SessionUser {
  id: number;
  username: string;
}

/** Look up the session from the cookie; slides the expiry forward once a day. */
export async function sessionUser(db: D1Database, req: Request): Promise<SessionUser | null> {
  const token = readCookie(req, COOKIE);
  if (!token) return null;
  const th = await sha256Hex(token);
  const row = await db
    .prepare(
      'SELECT u.id AS id, u.username AS username, s.expires_at AS expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?',
    )
    .bind(th)
    .first<{ id: number; username: string; expires_at: number }>();
  const now = Date.now();
  if (!row || row.expires_at < now) return null;
  if (row.expires_at - now < SESSION_MS - 86_400_000) {
    await db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').bind(now + SESSION_MS, th).run();
  }
  return { id: row.id, username: row.username };
}

export async function deleteSession(db: D1Database, req: Request): Promise<void> {
  const token = readCookie(req, COOKIE);
  if (token) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
}

/** Sign out everywhere except the session making this request. */
export async function deleteOtherSessions(db: D1Database, req: Request, userId: number): Promise<void> {
  const token = readCookie(req, COOKIE) ?? '';
  await db
    .prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?')
    .bind(userId, await sha256Hex(token))
    .run();
}

export function sessionCookie(token: string): string {
  return `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}`;
}

export function clearCookie(): string {
  return `${COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
}

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get('Cookie') ?? '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

const RATE_WINDOW_MS = 10 * 60_000;
const RATE_MAX = 20;

/** True if this client may try another login/registration. Records the attempt. */
export async function allowAuthAttempt(db: D1Database, req: Request): Promise<boolean> {
  const ip = req.headers.get('CF-Connecting-IP') ?? 'local';
  const now = Date.now();
  const row = await db
    .prepare('SELECT COUNT(*) AS n FROM auth_attempts WHERE ip = ? AND at > ?')
    .bind(ip, now - RATE_WINDOW_MS)
    .first<{ n: number }>();
  if ((row?.n ?? 0) >= RATE_MAX) return false;
  await db.batch([
    db.prepare('INSERT INTO auth_attempts (ip, at) VALUES (?, ?)').bind(ip, now),
    db.prepare('DELETE FROM auth_attempts WHERE at < ?').bind(now - 6 * RATE_WINDOW_MS),
  ]);
  return true;
}
