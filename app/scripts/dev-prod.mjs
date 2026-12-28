// Local development on real data: copies one account from production into a local
// database of its own (.wrangler/prod), then runs dev.mjs on it.
//
//   npm run dev:prod -- <username>   copy this account (remembered for next time)
//   npm run dev:prod                 copy the same account again
//   npm run dev:prod -- --keep       use the last copy as it is
//
// Production is only ever read (SELECT), and only this account's rows. The
// password works as on the site, and a new copy keeps you signed in.
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const wrangler = join(root, 'node_modules/wrangler/bin/wrangler.js');
const STATE = '.wrangler/prod';
/** The new copy is made here and takes STATE's place once it is complete. */
const NEXT = '.wrangler/prod-next';
const USER_FILE = join(root, '.wrangler/prod-user.txt');
/** Answers per query, and queries at a time. */
const PAGE = 5000;
const AT_ONCE = 4;

const run = promisify(execFile);
async function d1(...args) {
  try {
    const { stdout } = await run(process.execPath, [wrangler, 'd1', ...args], {
      cwd: root,
      env: { ...process.env, CI: '1', WRANGLER_HIDE_BANNER: 'true' },
      maxBuffer: 1 << 28,
    });
    return stdout;
  } catch (e) {
    // Not e.message: it holds the whole query.
    throw new Error(`wrangler d1 ${args[0]} failed\n${e.stderr || e.stdout}`);
  }
}
const query = async (where, sql) => {
  const out = await d1('execute', 'notetrainer', ...where, '--json', '--command', sql);
  return JSON.parse(out.slice(out.indexOf('['))).map((r) => r.results);
};
const production = (sql) => query(['--remote'], sql);
const local = (state) => ['--local', '--persist-to', state];

const quote = (v) => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replaceAll("'", "''")}'`);
function inserts(table, rows, size = 100) {
  const out = [];
  for (let i = 0; i < rows.length; i += size) {
    const cols = Object.keys(rows[0]);
    const values = rows.slice(i, i + size).map((r) => `(${cols.map((c) => quote(r[c])).join(',')})`);
    out.push(`INSERT INTO ${table} (${cols.join(',')}) VALUES\n${values.join(',\n')};`);
  }
  return out;
}

async function copy(username) {
  const [users, [{ n }], migrations] = await production(
    `SELECT * FROM users WHERE username_lc = ${quote(username.toLowerCase())};
     SELECT COUNT(*) AS n FROM attempts WHERE user_id = (SELECT id FROM users WHERE username_lc = ${quote(username.toLowerCase())});
     SELECT name FROM d1_migrations ORDER BY id`,
  );
  if (!users.length) throw new Error(`No account "${username}" in production.`);
  const { id } = users[0];

  const [settings, segments] = await production(
    `SELECT * FROM settings WHERE user_id = ${id}; SELECT * FROM segments WHERE user_id = ${id}`,
  );
  const attempts = [];
  for (let from = 0; from < n; from += PAGE * AT_ONCE) {
    const pages = Array.from({ length: AT_ONCE }, (_, i) => from + i * PAGE).filter((at) => at < n);
    const got = await Promise.all(
      pages.map((at) => production(`SELECT * FROM attempts WHERE user_id = ${id} ORDER BY id LIMIT ${PAGE} OFFSET ${at}`)),
    );
    attempts.push(...got.flat(2));
  }
  // Answers saved meanwhile can move the pages.
  if (attempts.length < n || new Set(attempts.map((a) => a.id)).size !== attempts.length) {
    throw new Error('Answers were saved while copying. Run it again.');
  }

  // Signed in to the last copy: signed in to this one.
  const sessions = existsSync(join(root, STATE))
    ? (await query(local(STATE), `SELECT * FROM sessions WHERE user_id = ${id}`))[0]
    : [];

  // As production is: its migrations only, so any newer ones here (applied by
  // dev.mjs) run on real rows, as they will when deployed.
  const sql = [
    'CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL);',
    ...migrations.map((m) => readFileSync(join(root, 'worker/migrations', m.name), 'utf8')),
    ...inserts('d1_migrations', migrations),
    ...inserts('users', users),
    ...inserts('sessions', sessions),
    ...inserts('settings', settings),
    ...inserts('segments', segments),
    ...inserts('attempts', attempts),
  ].join('\n');
  rmSync(join(root, NEXT), { recursive: true, force: true });
  mkdirSync(join(root, NEXT), { recursive: true });
  const file = join(root, NEXT, 'import.sql');
  writeFileSync(file, sql, { mode: 0o600 });
  await d1('execute', 'notetrainer', ...local(NEXT), '--file', file);
  rmSync(file);
  rmSync(join(root, STATE), { recursive: true, force: true });
  renameSync(join(root, NEXT), join(root, STATE));
  writeFileSync(USER_FILE, `${users[0].username}\n`);
  console.log(`Copied ${users[0].username}: ${attempts.length} answers.`);
}

/** Checked first: a site already running would have its database replaced under it. */
const inUse = (port) =>
  new Promise((done) => {
    const s = connect(port, 'localhost');
    s.on('connect', () => (s.destroy(), done(true)));
    s.on('error', () => done(false));
  });

async function main() {
  const { values, positionals } = parseArgs({ options: { keep: { type: 'boolean' } }, allowPositionals: true });
  for (const port of [8787, 5173]) if (await inUse(port)) throw new Error(`Port ${port} is in use: stop the site running there first.`);
  if (values.keep) {
    if (!existsSync(join(root, STATE))) throw new Error('No copy yet: run it without --keep first.');
  } else {
    const username = positionals[0] ?? (existsSync(USER_FILE) ? readFileSync(USER_FILE, 'utf8').trim() : '');
    if (!username) throw new Error('Which account? npm run dev:prod -- <username>');
    console.log(`Copying ${username} from production...`);
    await copy(username);
  }
  const dev = spawn(process.execPath, ['scripts/dev.mjs', '--persist-to', STATE], { cwd: root, stdio: 'inherit' });
  // Ctrl+C reaches dev.mjs by itself; this waits for it to stop its servers.
  process.on('SIGINT', () => {});
  process.on('SIGTERM', () => dev.kill());
  dev.on('exit', (code) => process.exit(code ?? 0));
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
