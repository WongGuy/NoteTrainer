// Protocol test for nt-helper running with --fake-device.
//   node tests/helper-protocol.mjs [port]
// Plays notes on the fake guitar and checks the detected notes, timing and the
// origin allowlist. Exits non-zero on failure.

const port = Number(process.argv[2] ?? 8766);
const url = `ws://127.0.0.1:${port}`;
const ALLOWED = 'http://localhost:5173';
let failed = false;

function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
  if (!ok) failed = true;
}

function connect(origin) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, origin ? { headers: { Origin: origin } } : undefined);
    ws.binaryType = 'arraybuffer';
    const t = setTimeout(() => reject(new Error('timeout')), 3000);
    ws.onopen = () => {
      clearTimeout(t);
      resolve(ws);
    };
    ws.onerror = () => {
      clearTimeout(t);
      reject(new Error('refused'));
    };
  });
}

function reader(ws) {
  const queue = [];
  const waiters = [];
  const meters = [];
  ws.onmessage = (e) => {
    if (typeof e.data !== 'string') {
      const v = new DataView(e.data);
      if (v.getUint8(0) !== 1) return; // the scope's
      meters.push({ frames: v.getUint16(2, true), dropouts: v.getUint32(4, true), frame: v.getFloat64(8, true), peak: v.getFloat32(16, true), level: v.getFloat32(20, true) });
      return;
    }
    const m = JSON.parse(e.data);
    m.at = performance.now();
    const i = waiters.findIndex((w) => w.type === m.type);
    if (i >= 0) waiters.splice(i, 1)[0].resolve(m);
    else queue.push(m);
  };
  return {
    meters,
    queue,
    next(type, ms = 5000) {
      const i = queue.findIndex((m) => m.type === type || m.type === 'error');
      if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
      return new Promise((resolve, reject) => {
        const w = { type, resolve };
        waiters.push(w);
        setTimeout(() => reject(new Error(`no ${type} within ${ms} ms`)), ms);
      });
    },
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const send = (ws, m) => ws.send(JSON.stringify(m));

// 1. Origin allowlist
try {
  const bad = await connect('https://evil.example');
  bad.close();
  check('foreign origin refused', false);
} catch {
  check('foreign origin refused', true);
}

// 2. hello
const ws = await connect(ALLOWED);
const r = reader(ws);
send(ws, { type: 'hello', version: 1 });
const hello = await r.next('hello');
check('hello lists the fake device', hello.version === 1 && hello.fake === true && hello.devices.length === 1, JSON.stringify(hello));

// 3. open
const device = hello.devices[0].name;
send(ws, { type: 'open', device, channel: 0, bufferSize: 64, params: {} });
const opened = await r.next('opened');
check('opened', opened.sampleRate === 48000 && opened.callbackFrames === 64 && opened.inputLatencyFrames === 128, JSON.stringify(opened));

// 4. play notes on the fake guitar and read them back
const notes = [40, 45, 50, 55, 59, 64, 52, 57, 62, 67, 71, 76, 48, 60, 72];
const sent = [];
await sleep(300);
for (const midi of notes) {
  sent.push({ midi, at: performance.now() });
  send(ws, { type: 'fake_pluck', midi, amp: 0.3, voice: 0 });
  await sleep(250);
}
await sleep(300);
const events = r.queue.filter((m) => m.type === 'events');
const flat = events.flatMap((m) => m.events.map((e) => ({ kind: e[0], onset: e[1], emit: e[2], midi: e[4], at: m.at, frame: m.frame })));
const found = flat.filter((e) => e.kind === 1).map((e) => Math.round(e.midi));
check('every note detected in order', JSON.stringify(found) === JSON.stringify(notes), `got ${JSON.stringify(found)}`);
const detectMs = flat.filter((e) => e.kind === 1).map((e) => ((e.emit - e.onset) / 48000) * 1000);
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
check('detector delay is low', med(detectMs) < 30, `median ${med(detectMs).toFixed(1)} ms, max ${Math.max(...detectMs).toFixed(1)} ms`);
// pluck (sent) -> note event received, end to end on this machine
const e2e = flat.filter((e) => e.kind === 1).map((e, i) => e.at - (sent[i]?.at ?? e.at));
check('pluck-to-page time', med(e2e) < 40, `median ${med(e2e).toFixed(1)} ms (includes 1-2 callbacks of buffering)`);
check('meter frames arrive', r.meters.length > 30 && r.meters.at(-1).frames === 64, `${r.meters.length} meters, last ${JSON.stringify(r.meters.at(-1))}`);
check('no dropouts', (r.meters.at(-1)?.dropouts ?? 1) === 0);

// 5. params: tuner mode gives continuous pitch
send(ws, { type: 'params', params: { tunerMode: 1 } });
await sleep(50);
send(ws, { type: 'fake_pluck', midi: 45, amp: 0.3, voice: 1 });
await sleep(400);
const pitch = r.queue.filter((m) => m.type === 'events').flatMap((m) => m.events).filter((e) => e[0] === 3 && e[3] > 0);
check('tuner mode streams pitch', pitch.length > 10 && Math.abs(pitch.at(-1)[4] - 45) < 0.2, `${pitch.length} readings, last midi ${pitch.at(-1)?.[4]?.toFixed(2)}`);

// 5b. ringing strings: a strum is any of the chords listed, and its event says which of what list
const ways = [[48, 55, 58, 64], [48, 58, 64, 67]];
send(ws, { type: 'params', params: { ringing: 1 }, chords: { id: 7, list: ways } });
await sleep(600);
r.queue.length = 0;
for (const [voice, midi] of ways[1].entries()) send(ws, { type: 'fake_pluck', midi, amp: 0.3, voice });
await sleep(700);
const strums = r.queue.filter((m) => m.type === 'events').flatMap((m) => m.events).filter((e) => e[0] === 6);
check('a strum of one of the chords listed', strums.length === 1 && strums[0][3] === 7 && strums[0][4] === 1, JSON.stringify(strums));

// 6. a second page takes over
const ws2 = await connect(ALLOWED);
const r2 = reader(ws2);
send(ws2, { type: 'open', device, channel: 0, bufferSize: null, params: {} });
const opened2 = await r2.next('opened');
const closed = await r.next('closed');
check('second page takes over, first is told', opened2.type === 'opened' && /Another page/.test(closed.reason), closed.reason);

// 7. bad requests
send(ws2, { type: 'open', device: 'nope', channel: 0, params: {} });
const err = await r2.next('error');
check('unknown device is an error', err.type === 'error' && err.code === 'not_found', JSON.stringify(err));

ws.close();
ws2.close();
await sleep(100);
process.exit(failed ? 1 : 0);
