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
import { fretStepsSql, fretTalliesSql } from './fretStats';
import { shapeStepsSql, shapeTriesSql } from './shapeSteps';
import { computeStats, rangeStart, type AttemptRow } from '../shared/stats';
import { FRET_COUNT, STATS_WINDOW, boxSize, inBox, isFretBox, type FretTry } from '../shared/fretboard';
import { validPlace } from '../shared/intervals';
import { INSTRUMENTS, isInstrumentId, isInstrumentList, type InstrumentId } from '../shared/instruments';
import { isInterval, isRoot, targetPc } from '../shared/theory';
import {
  AUTO_PAUSE_MAX_SEC,
  AUTO_PAUSE_MIN_SEC,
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
  type DrillConfig,
  type FretboardHistory,
  type IntervalsHistory,
  type FretStep,
  type FretStepsResponse,
  type FretTally,
  type FretTalliesResponse,
  type ShapeStep,
  type ShapeStepsResponse,
  type SegmentRecord,
  type StatsRange,
  type SyncedSettings,
  type TallyBy,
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

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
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
    case 'GET /api/stats':
      return stats(req, env, url);
    case 'GET /api/fretboard':
      return fretboard(req, env, url);
    case 'GET /api/intervals':
      return intervals(req, env, url);
    case 'GET /api/intervals/steps':
      return intervalSteps(req, env, url);
    case 'GET /api/fretboard/tallies':
      return fretboardTallies(req, env, url);
    case 'GET /api/fretboard/steps':
      return fretboardSteps(req, env, url);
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
    validDrill(v.drill) &&
    // Added later: older clients leave these out.
    (v.bass === undefined ||
      (!!v.bass && validDrill(v.bass.drill) && isFretboardConfig(v.bass.fretboard, INSTRUMENTS.bass.tuning) &&
        (v.bass.intervals === undefined || isIntervalsConfig(v.bass.intervals)))) &&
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

function validDrill(d: DrillConfig | undefined): boolean {
  return (
    !!d &&
    Array.isArray(d.roots) &&
    d.roots.length >= 1 &&
    d.roots.every(isRoot) &&
    Array.isArray(d.intervals) &&
    d.intervals.length >= 1 &&
    d.intervals.every(isInterval) &&
    // Added later: older clients leave it out.
    (d.order === undefined || isToneOrder(d.order))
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
    // Added later: older clients leave these out.
    (s.mode === undefined || isDrillMode(s.mode)) &&
    (s.instrument === undefined || isInstrumentId(s.instrument)) &&
    (s.box === undefined || isFretBox(s.box, INSTRUMENTS[instrumentOf(s)].tuning)) &&
    (s.by === undefined || (INTERVAL_BY as readonly unknown[]).includes(s.by))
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
    // Added later: older clients leave these out.
    (a.mode === undefined || isDrillMode(a.mode)) &&
    (a.midi === undefined || isMidi(a.midi)) &&
    // Fretboard and interval answers say where they were played; chord-tone answers don't.
    (a.mode === 'fretboard'
      ? isSquare(a.string, a.fret, tuning) &&
        // Added later: the box the note was played in, which holds the square played.
        (a.box === undefined || (isFretBox(a.box, tuning) && inBox(a.box, a.string!, a.fret!)))
      : isIntervalsMode(a.mode)
        ? isSquare(a.string, a.fret, tuning) &&
          isSquare(a.rootString, a.rootFret, tuning) &&
          validPlace(a.root, a.interval, { string: a.rootString!, fret: a.rootFret! }, { string: a.string!, fret: a.fret! }, tuning) &&
          a.box === undefined
        : a.string === undefined && a.fret === undefined && a.box === undefined) &&
    (isIntervalsMode(a.mode) || (a.rootString === undefined && a.rootFret === undefined))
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
        JSON.stringify({ ...s.drill, ...(s.box && { box: s.box }), ...(s.by && { by: s.by }) }),
        s.source,
        s.mode ?? 'chords',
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
          mode, midi, string_no, fret, box_lo_string, box_hi_string, box_lo_fret, box_hi_fret, instrument, root_string, root_fret)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        a.mode ?? 'chords',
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
      ),
    );
  }
  if (stmts.length) await env.DB.batch(stmts);
  // Report everything as handled: invalid records will never become valid by retrying.
  return json({ accepted: goodAttempts.length, rejected: attempts.length - goodAttempts.length });
}

const RANGES = new Set<StatsRange>(['today', '7d', '30d', 'all']);

/** The ?instrument= of a stats request (missing: guitar, as before bass). */
function instrumentParam(url: URL): InstrumentId {
  const v = url.searchParams.get('instrument') ?? 'guitar';
  if (!isInstrumentId(v)) throw new HttpError(400, 'Bad instrument');
  return v;
}

async function stats(req: Request, env: Env, url: URL): Promise<Response> {
  const user = await requireUser(env, req);
  const range = (url.searchParams.get('range') ?? '7d') as StatsRange;
  if (!RANGES.has(range)) throw new HttpError(400, 'Bad range');
  const tz = Number(url.searchParams.get('tz') ?? '0');
  const tzOffsetMin = Number.isFinite(tz) && Math.abs(tz) <= 14 * 60 ? tz : 0;
  const since = rangeStart(range, Date.now(), tzOffsetMin);
  const instrument = instrumentParam(url);
  const { results } = await env.DB.prepare(
    `SELECT at, root, interval, response_ms, interrupted, auto_paused, wrong_count
     FROM attempts WHERE user_id = ? AND mode = 'chords' AND instrument = ? AND at >= ? ORDER BY at`,
  )
    .bind(user.id, instrument, since)
    .all<AttemptRow>();
  return json(computeStats(results, range, tzOffsetMin));
}

/** The ?range=, ?by= and ?tz= of a request for stats over time. */
function overTime(url: URL): { by: TallyBy; tzOffsetMin: number; since: number } {
  const range = (url.searchParams.get('range') ?? 'all') as StatsRange;
  if (!RANGES.has(range)) throw new HttpError(400, 'Bad range');
  const tz = Number(url.searchParams.get('tz') ?? '0');
  const tzOffsetMin = Number.isInteger(tz) && Math.abs(tz) <= 14 * 60 ? tz : 0;
  return {
    by: url.searchParams.get('by') === 'session' ? 'session' : 'day',
    tzOffsetMin,
    since: rangeStart(range, Date.now(), tzOffsetMin),
  };
}

/**
 * Each interval shape's rolling stats after every day or session in the range,
 * for the Stats page's heatmap. With ?names=1, apart for each interval it was asked as.
 */
async function intervalSteps(req: Request, env: Env, url: URL): Promise<Response> {
  const user = await requireUser(env, req);
  const { by, tzOffsetMin, since } = overTime(url);
  const instrument = instrumentParam(url);
  const { results } = await env.DB.prepare(shapeStepsSql(instrument, url.searchParams.get('names') === '1', by, tzOffsetMin))
    .bind(user.id, instrument, since)
    .all<ShapeStep>();
  return json({ steps: results } satisfies ShapeStepsResponse);
}

/**
 * Each fretboard square's tries and running averages per box and local day
 * (?by=day) or session (?by=session) in the ?range=, for the Stats page's charts.
 */
async function fretboardTallies(req: Request, env: Env, url: URL): Promise<Response> {
  const user = await requireUser(env, req);
  const { by, tzOffsetMin, since } = overTime(url);
  const { results } = await env.DB.prepare(fretTalliesSql(by, tzOffsetMin))
    .bind(user.id, instrumentParam(url), since)
    .all<
      Omit<FretTally, 'box' | 'size'> & { inRange: number; loString: number | null; hiString: number; loFret: number; hiFret: number }
    >();
  const res: FretTalliesResponse = { tallies: [], before: [] };
  for (const { inRange, loString, hiString, loFret, hiFret, ...t } of results) {
    const box = loString == null ? null : { loString, hiString, loFret, hiFret };
    (inRange ? res.tallies : res.before).push({ ...t, box, size: box ? boxSize(box) : null });
  }
  return json(res);
}

/**
 * Each fretboard square's rolling stats after every day or session in the
 * ?range=, in boxes of one ?size= (4x3), for the Stats page's heatmap. With
 * ?names=1, also apart for each name it was asked as.
 */
async function fretboardSteps(req: Request, env: Env, url: URL): Promise<Response> {
  const user = await requireUser(env, req);
  const { by, tzOffsetMin, since } = overTime(url);
  const [frets, strings] = (url.searchParams.get('size') ?? '').split('x').map((n) => Number(n) || 0);
  const { results } = await env.DB.prepare(fretStepsSql(by, tzOffsetMin, url.searchParams.get('names') === '1'))
    .bind(user.id, instrumentParam(url), since, frets, strings ?? 0)
    .all<FretStep>();
  return json({ steps: results } satisfies FretStepsResponse);
}

/** The fretboard drill's history: each square's newest tries under each name asked (A# and Bb apart) and box size, for its rolling averages. */
async function fretboard(req: Request, env: Env, url: URL): Promise<Response> {
  const user = await requireUser(env, req);
  const instrument = instrumentParam(url);
  const { results } = await env.DB.prepare(
    `SELECT string_no, fret, root, at, response_ms, interrupted, wrong_count, box_lo_string, box_hi_string, box_lo_fret, box_hi_fret FROM (
       SELECT string_no, fret, root, at, response_ms, interrupted, wrong_count, box_lo_string, box_hi_string, box_lo_fret, box_hi_fret,
              ROW_NUMBER() OVER (
                PARTITION BY string_no, fret, root, box_hi_string - box_lo_string, box_hi_fret - box_lo_fret ORDER BY at DESC
              ) AS rn
       FROM attempts
       WHERE user_id = ? AND mode = 'fretboard' AND instrument = ? AND string_no IS NOT NULL AND fret IS NOT NULL
     ) WHERE rn <= ?`,
  )
    .bind(user.id, instrument, STATS_WINDOW)
    .all<{
      string_no: number;
      fret: number;
      root: string;
      at: number;
      response_ms: number;
      interrupted: number;
      wrong_count: number;
      box_lo_string: number | null;
      box_hi_string: number | null;
      box_lo_fret: number | null;
      box_hi_fret: number | null;
    }>();
  const tries: FretTry[] = results.map((r) => ({
    string: r.string_no,
    fret: r.fret,
    name: r.root,
    at: r.at,
    ms: r.response_ms,
    interrupted: !!r.interrupted,
    wrong: r.wrong_count,
    ...(r.box_lo_string == null || r.box_hi_string == null || r.box_lo_fret == null || r.box_hi_fret == null
      ? {}
      : { size: boxSize({ loString: r.box_lo_string, hiString: r.box_hi_string, loFret: r.box_lo_fret, hiFret: r.box_hi_fret }) }),
  }));
  return json({ tries } satisfies FretboardHistory);
}

/** The intervals drill's history: each shape's newest tries under each name, for the weights of its bag. */
async function intervals(req: Request, env: Env, url: URL): Promise<Response> {
  const user = await requireUser(env, req);
  const instrument = instrumentParam(url);
  const { results } = await env.DB.prepare(shapeTriesSql(instrument))
    .bind(user.id, instrument)
    .all<{ interval: string; strings: number; frets: number; at: number; response_ms: number; interrupted: number; wrong_count: number }>();
  const tries = results.map((r) => ({
    interval: r.interval,
    strings: r.strings,
    frets: r.frets,
    at: r.at,
    ms: r.response_ms,
    interrupted: !!r.interrupted,
    wrong: r.wrong_count,
  }));
  return json({ tries } satisfies IntervalsHistory);
}
