// Turtlepick API (Cloudflare Worker). Static files are served by Workers assets;
// only /api/* reaches this code.

import {
  allowAuthAttempt,
  clearCookie,
  createSession,
  deleteOtherSessions,
  deleteSession,
  hashPassword,
  sessionCookie,
  sessionUser,
  verifyPassword,
  type SessionUser,
} from './auth';
import { answersJson, answersSql, type AnswersRow } from './answers';
import { ANSWER_MODES, type AnswerMode } from '../shared/answers';
import { chordShape, isChordPack } from '../shared/chordShapes';
import { FRET_COUNT, inBox, isFretBox, pitchAt } from '../shared/fretboard';
import { validPlace } from '../shared/intervals';
import { INSTRUMENTS, isInstrumentId, isInstrumentList, type InstrumentId } from '../shared/instruments';
import { isInterval, isRoot, mod12, targetPc } from '../shared/theory';
import {
  AUTO_PAUSE_MAX_SEC,
  AUTO_PAUSE_MIN_SEC,
  isChordsConfig,
  isDrillMode,
  isFretboardConfig,
  INTERVAL_BY,
  isIntervalsConfig,
  isIntervalsMode,
  isThemeChoice,
  isHeatColors,
  isHeatmapChoice,
  isThemeColors,
  isToneOrder,
  type AttemptRecord,
  type SegmentRecord,
  type SyncedSettings,
} from '../shared/types';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
}

const USERNAME_RE = /^[A-Za-z0-9_-]{3,32}$/;
const MAX_SYNC_ITEMS = 200;

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => jsonText(JSON.stringify(body), status, headers);

function jsonText(body: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });
}

async function readJson<T>(req: Request): Promise<T> {
  if (!(req.headers.get('Content-Type') ?? '').includes('application/json')) {
    throw new HttpError(415, 'Expected JSON');
  }
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

/** Reject cross-site state changes (defence in depth on top of SameSite cookies). */
function checkOrigin(req: Request, url: URL) {
  const origin = req.headers.get('Origin');
  if (origin && origin !== url.origin) throw new HttpError(403, 'Cross-site request refused');
}

async function requireUser(env: Env, req: Request): Promise<SessionUser> {
  const user = await sessionUser(env.DB, req);
  if (!user) throw new HttpError(401, 'Not signed in');
  return user;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') checkOrigin(req, url);
      return await route(req, env, url);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Server error' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;

async function route(req: Request, env: Env, url: URL): Promise<Response> {
  const key = `${req.method} ${url.pathname}`;
  switch (key) {
    case 'POST /api/register':
      return register(req, env);
    case 'POST /api/login':
      return login(req, env);
    case 'POST /api/logout':
      await deleteSession(env.DB, req);
      return json({ ok: true }, 200, { 'Set-Cookie': clearCookie() });
    case 'GET /api/me': {
      const user = await sessionUser(env.DB, req);
      return user ? json({ username: user.username }) : json({ error: 'Not signed in' }, 401);
    }
    case 'POST /api/account/password':
      return updatePassword(req, env);
    case 'POST /api/account/reset':
      return resetAccount(req, env);
    case 'GET /api/settings':
      return getSettings(req, env);
    case 'PUT /api/settings':
      return putSettings(req, env);
    case 'POST /api/sync':
      return sync(req, env);
    case 'GET /api/answers':
      return answers(req, env, url);
    default:
      return json({ error: 'Not found' }, 404);
  }
}

interface Credentials {
  username?: unknown;
  password?: unknown;
}

function validateCredentials(body: Credentials): { username: string; password: string } {
  const { username, password } = body;
  if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
    throw new HttpError(400, 'Username must be 3–32 characters: A–Z, 0–9, - _');
  }
  return { username, password: validatePassword(password) };
}

function validatePassword(password: unknown): string {
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
    throw new HttpError(400, 'Password must be at least 8 characters');
  }
  return password;
}

async function register(req: Request, env: Env): Promise<Response> {
  const { username, password } = validateCredentials(await readJson<Credentials>(req));
  if (!(await allowAuthAttempt(env.DB, req))) throw new HttpError(429, 'Too many attempts; try again in a few minutes');
  const pw = await hashPassword(password);
  const res = await env.DB.prepare(
    'INSERT INTO users (username, username_lc, pw, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(username_lc) DO NOTHING RETURNING id',
  )
    .bind(username, username.toLowerCase(), pw, Date.now())
    .first<{ id: number }>();
  if (!res) throw new HttpError(409, 'Username is taken');
  const token = await createSession(env.DB, res.id);
  return json({ username }, 201, { 'Set-Cookie': sessionCookie(token) });
}

async function login(req: Request, env: Env): Promise<Response> {
  const body = await readJson<Credentials>(req);
  if (typeof body.username !== 'string' || typeof body.password !== 'string') {
    throw new HttpError(400, 'Enter a username and password');
  }
  if (!(await allowAuthAttempt(env.DB, req))) throw new HttpError(429, 'Too many attempts; try again in a few minutes');
  const row = await env.DB.prepare('SELECT id, username, pw FROM users WHERE username_lc = ?')
    .bind(body.username.toLowerCase())
    .first<{ id: number; username: string; pw: string }>();
  if (!row || !(await verifyPassword(body.password, row.pw))) {
    throw new HttpError(401, 'Wrong username or password');
  }
  const token = await createSession(env.DB, row.id);
  return json({ username: row.username }, 200, { 'Set-Cookie': sessionCookie(token) });
}

/** For changes to the account itself: the signed-in user, after re-checking their password. */
async function reauthenticate(req: Request, env: Env, password: unknown): Promise<SessionUser> {
  const user = await requireUser(env, req);
  if (typeof password !== 'string') throw new HttpError(400, 'Enter your password');
  if (!(await allowAuthAttempt(env.DB, req))) throw new HttpError(429, 'Too many attempts; try again in a few minutes');
  const row = await env.DB.prepare('SELECT pw FROM users WHERE id = ?').bind(user.id).first<{ pw: string }>();
  if (!row || !(await verifyPassword(password, row.pw))) throw new HttpError(401, 'Wrong password');
  return user;
}

/** New password; every other device is signed out. */
async function updatePassword(req: Request, env: Env): Promise<Response> {
  const body = await readJson<{ current?: unknown; password?: unknown }>(req);
  const password = validatePassword(body.password);
  const user = await reauthenticate(req, env, body.current);
  await env.DB.prepare('UPDATE users SET pw = ? WHERE id = ?').bind(await hashPassword(password), user.id).run();
  await deleteOtherSessions(env.DB, req, user.id);
  return json({ ok: true });
}

/** Back to a blank account: every answer and setting goes; the username, password and sessions stay. */
async function resetAccount(req: Request, env: Env): Promise<Response> {
  const body = await readJson<{ password?: unknown }>(req);
  const user = await reauthenticate(req, env, body.password);
  await env.DB.batch(
    ['attempts', 'segments', 'settings'].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(user.id)),
  );
  return json({ ok: true });
}

function validSettings(s: unknown): s is SyncedSettings {
  if (!s || typeof s !== 'object') return false;
  const v = s as SyncedSettings;
  return (
    typeof v.a4Hz === 'number' &&
    v.a4Hz >= 400 &&
    v.a4Hz <= 480 &&
    // Added later: older clients leave these out.
    (v.bass === undefined ||
      (!!v.bass && isFretboardConfig(v.bass.fretboard, INSTRUMENTS.bass.tuning) &&
        (v.bass.intervals === undefined || isIntervalsConfig(v.bass.intervals)))) &&
    (v.chords === undefined || isChordsConfig(v.chords)) &&
    (v.instruments === undefined || isInstrumentList(v.instruments)) &&
    (v.instrument === undefined || isInstrumentId(v.instrument)) &&
    (v.autoPause === undefined || typeof v.autoPause === 'boolean') &&
    (v.autoPauseSec === undefined ||
      (Number.isInteger(v.autoPauseSec) && v.autoPauseSec >= AUTO_PAUSE_MIN_SEC && v.autoPauseSec <= AUTO_PAUSE_MAX_SEC)) &&
    (v.fretboard === undefined || isFretboardConfig(v.fretboard)) &&
    (v.intervals === undefined || isIntervalsConfig(v.intervals)) &&
    (v.customBoxes === undefined || typeof v.customBoxes === 'boolean') &&
    (v.theme === undefined || isThemeChoice(v.theme)) &&
    (v.customTheme === undefined || isThemeColors(v.customTheme)) &&
    (v.heatmap === undefined || isHeatmapChoice(v.heatmap)) &&
    (v.customHeat === undefined || isHeatColors(v.customHeat))
  );
}

/** A record's instrument (missing on records from before bass: guitar). */
const instrumentOf = (r: { instrument?: InstrumentId }): InstrumentId => r.instrument ?? 'guitar';

async function getSettings(req: Request, env: Env): Promise<Response> {
  const user = await requireUser(env, req);
  const row = await env.DB.prepare('SELECT json, updated_at FROM settings WHERE user_id = ?')
    .bind(user.id)
    .first<{ json: string; updated_at: number }>();
  return json(row ? { settings: JSON.parse(row.json), updatedAt: row.updated_at } : { settings: null, updatedAt: 0 });
}

async function putSettings(req: Request, env: Env): Promise<Response> {
  const user = await requireUser(env, req);
  const body = await readJson<{ settings?: unknown; updatedAt?: unknown }>(req);
  if (!validSettings(body.settings) || typeof body.updatedAt !== 'number') throw new HttpError(400, 'Invalid settings');
  const updatedAt = Math.min(body.updatedAt, Date.now() + 60_000);
  // Last write wins: only replace older settings.
  await env.DB.prepare(
    `INSERT INTO settings (user_id, json, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at
     WHERE excluded.updated_at > settings.updated_at`,
  )
    .bind(user.id, JSON.stringify(body.settings), updatedAt)
    .run();
  return getSettings(req, env);
}

const ID_RE = /^[A-Za-z0-9-]{8,64}$/;
const SOURCES = new Set(['browser', 'helper']);

function validSegment(s: SegmentRecord): boolean {
  return (
    !!s &&
    ID_RE.test(s.id) &&
    Number.isFinite(s.startedAt) &&
    SOURCES.has(s.source) &&
    !!s.drill &&
    Array.isArray(s.drill.roots) &&
    s.drill.roots.every(isRoot) &&
    Array.isArray(s.drill.intervals) &&
    s.drill.intervals.every(isInterval) &&
    (s.drill.order === undefined || isToneOrder(s.drill.order)) &&
    isDrillMode(s.mode) &&
    // Added later: older clients leave these out.
    (s.instrument === undefined || isInstrumentId(s.instrument)) &&
    (s.box === undefined || isFretBox(s.box, INSTRUMENTS[instrumentOf(s)].tuning)) &&
    (s.by === undefined || (INTERVAL_BY as readonly unknown[]).includes(s.by)) &&
    (s.pack === undefined || isChordPack(s.pack))
  );
}

const isMidi = (m: unknown) => Number.isInteger(m) && (m as number) >= 0 && (m as number) <= 127;

function validAttempt(a: AttemptRecord): boolean {
  if (!a || (a.instrument !== undefined && !isInstrumentId(a.instrument))) return false;
  const tuning = INSTRUMENTS[instrumentOf(a)].tuning;
  return (
    ID_RE.test(a.id) &&
    ID_RE.test(a.segmentId) &&
    Number.isFinite(a.at) &&
    isRoot(a.root) &&
    isInterval(a.interval) &&
    a.targetPc === targetPc(a.root, a.interval) &&
    Number.isFinite(a.responseMs) &&
    a.responseMs >= 0 &&
    a.responseMs < 3_600_000 &&
    typeof a.interrupted === 'boolean' &&
    typeof a.autoPaused === 'boolean' &&
    Array.isArray(a.wrong) &&
    a.wrong.length <= 200 &&
    a.wrong.every(isMidi) &&
    SOURCES.has(a.source) &&
    isDrillMode(a.mode) &&
    // Added later: older clients leave it out.
    (a.midi === undefined || isMidi(a.midi)) &&
    // Fretboard and interval answers say where they were played; chart answers only when they are chords.
    // Those have the root's place as the chart's chord has it, which can be another string than the shape's own (an Am7 is a C6).
    (a.mode === 'fretboard'
      ? isSquare(a.string, a.fret, tuning) &&
        // Added later: the box the note was played in, which holds the square played.
        (a.box === undefined || (isFretBox(a.box, tuning) && inBox(a.box, a.string!, a.fret!)))
      : isIntervalsMode(a.mode)
        ? isSquare(a.string, a.fret, tuning) &&
          isSquare(a.rootString, a.rootFret, tuning) &&
          validPlace(a.root, a.interval, { string: a.rootString!, fret: a.rootFret! }, { string: a.string!, fret: a.fret! }, tuning) &&
          a.box === undefined
        : a.mode === 'chord-shapes' || (a.mode === 'charts' && a.shape !== undefined)
          ? validChord(a, tuning) && a.box === undefined
          : a.string === undefined && a.fret === undefined && a.box === undefined && a.shown === undefined && a.picks === undefined) &&
    (isIntervalsMode(a.mode) || (a.rootString === undefined && a.rootFret === undefined)) &&
    (a.mode === 'chord-shapes' || a.mode === 'charts' || (a.shape === undefined && a.shown === undefined && a.picks === undefined))
  );
}

/** A chord's answer: a shape the app has, on its root's square, with each of its strings played once. */
function validChord(a: AttemptRecord, tuning: readonly number[]): boolean {
  const shape = typeof a.shape === 'string' ? chordShape(a.shape) : undefined;
  return (
    !!shape &&
    instrumentOf(a) === 'guitar' &&
    isSquare(a.string, a.fret, tuning) &&
    (a.mode === 'charts' || a.string === shape.rootString) &&
    mod12(pitchAt(a.string!, a.fret!, tuning)) === a.targetPc &&
    a.interval === '1' &&
    typeof a.shown === 'boolean' &&
    Array.isArray(a.picks) &&
    a.picks.length === shape.notes.length &&
    a.picks.every((p) => Array.isArray(p) && p.length === 2 && Number.isInteger(p[1]) && p[1] >= 0 && p[1] < 3_600_000) &&
    new Set(a.picks.map(([string]) => string)).size === shape.notes.length &&
    shape.notes.every((n) => a.picks!.some(([string]) => string === n.string))
  );
}

function isSquare(string: unknown, fret: unknown, tuning: readonly number[]): boolean {
  return (
    Number.isInteger(string) &&
    (string as number) >= 1 &&
    (string as number) <= tuning.length &&
    Number.isInteger(fret) &&
    (fret as number) >= 0 &&
    (fret as number) <= FRET_COUNT
  );
}

async function sync(req: Request, env: Env): Promise<Response> {
  const user = await requireUser(env, req);
  const body = await readJson<{ segments?: SegmentRecord[]; attempts?: AttemptRecord[] }>(req);
  const segments = Array.isArray(body.segments) ? body.segments : [];
  const attempts = Array.isArray(body.attempts) ? body.attempts : [];
  if (segments.length + attempts.length > MAX_SYNC_ITEMS) throw new HttpError(413, 'Too many records in one request');
  const stmts: D1PreparedStatement[] = [];
  for (const s of segments.filter(validSegment)) {
    stmts.push(
      env.DB.prepare(
        'INSERT OR IGNORE INTO segments (user_id, id, started_at, drill, source, mode, instrument) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).bind(
        user.id,
        s.id,
        Math.round(s.startedAt),
        JSON.stringify({ ...s.drill, ...(s.box && { box: s.box }), ...(s.by && { by: s.by }), ...(s.pack && { pack: s.pack }) }),
        s.source,
        s.mode,
        instrumentOf(s),
      ),
    );
  }
  const goodAttempts = attempts.filter(validAttempt);
  for (const a of goodAttempts) {
    stmts.push(
      env.DB.prepare(
        `INSERT OR IGNORE INTO attempts
         (user_id, id, segment_id, at, root, interval, target_pc, response_ms, interrupted, auto_paused, wrong, wrong_count, source,
          mode, midi, string_no, fret, box_lo_string, box_hi_string, box_lo_fret, box_hi_fret, instrument, root_string, root_fret,
          shape, shown, picks)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        user.id,
        a.id,
        a.segmentId,
        Math.round(a.at),
        a.root,
        a.interval,
        a.targetPc,
        a.responseMs,
        a.interrupted ? 1 : 0,
        a.autoPaused ? 1 : 0,
        JSON.stringify(a.wrong),
        a.wrong.length,
        a.source,
        a.mode,
        a.midi ?? null,
        a.string ?? null,
        a.fret ?? null,
        a.box?.loString ?? null,
        a.box?.hiString ?? null,
        a.box?.loFret ?? null,
        a.box?.hiFret ?? null,
        instrumentOf(a),
        a.rootString ?? null,
        a.rootFret ?? null,
        a.shape ?? null,
        a.shown === undefined ? null : a.shown ? 1 : 0,
        a.picks ? JSON.stringify(a.picks) : null,
      ),
    );
  }
  if (stmts.length) await env.DB.batch(stmts);
  // Report everything as handled: invalid records will never become valid by retrying.
  return json({ accepted: goodAttempts.length, rejected: attempts.length - goodAttempts.length });
}

/** The ?instrument= of a stats request (missing: guitar, as before bass). */
function instrumentParam(url: URL): InstrumentId {
  const v = url.searchParams.get('instrument') ?? 'guitar';
  if (!isInstrumentId(v)) throw new HttpError(400, 'Bad instrument');
  return v;
}

/** Every answer in one drill (?mode=) on one instrument, for the page to work its stats out from. */
async function answers(req: Request, env: Env, url: URL): Promise<Response> {
  const user = await requireUser(env, req);
  const mode = url.searchParams.get('mode') as AnswerMode;
  if (!ANSWER_MODES.includes(mode)) throw new HttpError(400, 'Bad mode');
  const { results } = await env.DB.prepare(answersSql(mode)).bind(user.id, instrumentParam(url)).all<AnswersRow>();
  return jsonText(answersJson(results));
}
