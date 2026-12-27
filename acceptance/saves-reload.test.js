// A save as the web server reads its settings again, which it does when a release that changes its
// rules goes live (ADR 0099): real Caddy of the pinned build, with the core's own Caddyfile, before a
// stand-in for Forgejo that counts each save it takes. A save that waits, while a backup holds the
// saves or Forgejo is down, waits on through each reading, and Forgejo takes it once; one Forgejo
// took and never answered is not sent again; and one that has waited its time is refused. One
// container, without Compose, and one beside it in its network, for the stand-in and for what saves,
// each removed by its name.

import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { takeTurn } from '../scripts/turn.js';

const core = fileURLToPath(new URL('../', import.meta.url));

// The machine's one turn, before anything starts, where the run has none (scripts/turn.js).
await takeTurn();

const pinned = (key) => execFileSync('sh', [join(core, 'scripts/versions'), key], { encoding: 'utf8' }).trim();
const IMAGE = `caddy:${pinned('CADDY')}-alpine@sha256:${pinned('CADDY_DIGEST')}`;
const NODE_IMAGE = `node:${pinned('NODE_RELEASE')}-bookworm-slim@sha256:${pinned('NODE_DIGEST')}`;
const wait = (ms) => new Promise((go) => setTimeout(go, ms));

// How long a request waits, as the Caddyfile has it, in seconds, and in this test's second copy.
const WAITS = 90;
const WAITS_HERE = 4;

// What runs beside the web server, in its network, taking a command by the line on its standard
// input and giving a line of JSON for each: the stand-in for Forgejo, which notes each save it takes
// by its name, and a save each few milliseconds, each on a connection of its own, as so many people's.
const BESIDE = `
import { Agent, createServer, request } from 'node:http';
import { createInterface } from 'node:readline';
let took = [];
let server = null;
let answering = 0;
let losing = false;
const up = () => new Promise((go) => {
  server = createServer((asked, answer) => {
    answering += 1;
    asked.resume();
    asked.on('end', () => {
      took.push({ name: asked.headers['x-save'], at: Date.now(), headers: asked.headers });
      setTimeout(() => {
        answering -= 1;
        if (losing) asked.socket.destroy();
        else answer.writeHead(201, { 'content-type': 'application/json', connection: 'close' }).end('{}');
      }, 5);
    });
  }).listen(3000, '127.0.0.1', go);
});
// Takes no more, and is gone once each save it took has its answer.
const down = async () => {
  server.close();
  while (answering > 0) await new Promise((go) => setTimeout(go, 1));
};
let count = 0;
const save = () => new Promise((go) => {
  const name = String(count += 1);
  const from = Date.now();
  const body = JSON.stringify({ message: name, files: [{ operation: 'create', path: name, content: 'eA=='.repeat(5000) }] });
  const headers = { host: 'localhost:9002', 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'x-save': name, 'x-forwarded-for': '203.0.113.9', 'x-real-ip': '203.0.113.9' };
  const sent = request({ host: '127.0.0.1', port: 9002, method: 'POST', path: '/api/v1/repos/org/source/contents', agent: new Agent({ keepAlive: false }), headers }, (answer) => {
    answer.resume();
    answer.on('end', () => go({ name, answer: answer.statusCode, ms: Date.now() - from }));
    answer.on('error', (error) => go({ name, answer: error.code }));
  });
  sent.on('error', (error) => go({ name, answer: error.code }));
  sent.end(body);
});
let going = false;
let saves = [];
const commands = {
  up, down,
  now: () => Date.now(),
  lose: () => { losing = true; },
  keep: () => { losing = false; },
  one: async () => { took = []; return { saves: [await save()], took }; },
  begin: (every) => {
    [going, saves, took] = [true, [], []];
    (async () => { while (going) { saves.push(save()); await new Promise((go) => setTimeout(go, every)); } })();
  },
  end: async () => { going = false; return { saves: await Promise.all(saves), took }; },
};
await up();
console.log('null');
for await (const line of createInterface({ input: process.stdin })) {
  const [command, given] = line.split(' ');
  console.log(JSON.stringify(await commands[command](Number(given)) ?? null));
}
`;

// A web server of `caddyfile` with what runs beside it: { ask(command), reload(), inWeb(script), remove() }.
async function webServer(name, caddyfile) {
  const ports = ['SITE', 'ADMIN', 'GIT', 'PREVIEW'].flatMap((host, at) => ['--env', `KONZILO_PORT_${host}=${9000 + at}`]);
  const settings = { KONZILO_ADMIN_ORIGIN: 'http://localhost:9001', KONZILO_PEER_FORGEJO: 'http://127.0.0.1:3000', KONZILO_REPOSITORY: 'org/source', KONZILO_CONTENT_REPOSITORY: 'org/content' };
  execFileSync('docker', ['run', '--detach', '--name', name, '--tmpfs', '/tmp', ...ports, ...Object.entries(settings).flatMap(([key, value]) => ['--env', `${key}=${value}`]),
    '--volume', `${caddyfile}:/etc/caddy/Caddyfile:ro`,
    IMAGE, 'caddy', 'run', '--config', '/etc/caddy/Caddyfile', '--adapter', 'caddyfile', '--watch'], { stdio: 'pipe' });
  const inWeb = (script) => execFileSync('docker', ['exec', name, 'sh', '-c', script], { encoding: 'utf8', stdio: 'pipe' });
  inWeb('mkdir -p /srv/backup-control /srv/search');
  const beside = spawn('docker', ['run', '--rm', '--interactive', '--name', `${name}-beside`, '--network', `container:${name}`, NODE_IMAGE, 'node', '--input-type=module', '--eval', BESIDE], { stdio: ['pipe', 'pipe', 'inherit'] });
  const answers = createInterface({ input: beside.stdout })[Symbol.asyncIterator]();
  const answer = async () => {
    const { value, done } = await answers.next();
    if (done) throw new Error('what runs beside the web server has ended');
    return JSON.parse(value);
  };
  await answer();
  const reads = () => (spawnSync('docker', ['logs', name], { encoding: 'utf8', maxBuffer: 1 << 28 }).stderr.match(/config file changed; reloading/g) ?? []).length;
  let rule = 0;
  return {
    inWeb,
    ask: (command) => {
      beside.stdin.write(`${command}\n`);
      return answer();
    },
    // Changes a rule the web server reads, as a build writes the route to search, and settles once
    // it has begun to read its settings again, which it looks at each second.
    reload: async () => {
      const read = reads();
      rule += 1;
      inWeb(`echo 'header /${rule} X-Rule ${rule}' > /srv/search/new && mv /srv/search/new /srv/search/search-route.caddy`);
      for (const until = Date.now() + 10_000; reads() === read; await wait(50)) if (Date.now() > until) throw new Error('the web server did not read its settings again');
    },
    remove: () => {
      beside.stdin.end();
      for (const one of [`${name}-beside`, name]) spawnSync('docker', ['rm', '--force', '--volumes', one], { stdio: 'ignore' });
    },
  };
}

// Each of `saves`, made one after another through `readings` readings of the settings, was answered
// 201, and `took`, what Forgejo took, is each of those once. The kernel resets a connection that
// comes in the very moment the listeners change, before the web server has it, so that it has no
// answer, and Forgejo nothing of it (ADR 0099): one at a reading, at the most.
function eachMadeOnce({ saves, took }, readings) {
  const answered = saves.filter(({ answer }) => answer !== 'ECONNRESET');
  const counts = Object.fromEntries(Object.entries(Object.groupBy(answered, ({ answer }) => answer)).map(([answer, list]) => [answer, list.length]));
  assert.deepEqual(counts, { 201: answered.length });
  assert.ok(saves.length - answered.length <= readings, `${saves.length - answered.length} of ${saves.length} connections were reset`);
  const names = (list) => list.map(({ name }) => Number(name)).sort((a, b) => a - b);
  assert.deepEqual(names(took), names(answered));
}

describe('a save as the web server reads its settings again', () => {
  const CADDYFILE = join(core, 'compose/web/Caddyfile');
  let web;

  before(async () => {
    web = await webServer(`konzilo-saves-reload-${process.pid}`, CADDYFILE);
    for (const until = Date.now() + 30_000; (await web.ask('one')).saves[0].answer !== 201; await wait(200)) if (Date.now() > until) throw new Error('the web server passes no save on');
  });

  after(() => web?.remove());

  test('goes on waiting while a backup holds the saves, and Forgejo takes it once, after the hold', async () => {
    const from = Math.floor(await web.ask('now') / 1000);
    const HELD = 7;
    web.inWeb(`for n in $(seq 0 ${HELD - 1}); do touch /srv/backup-control/saves-held-$((${from} + n)); done`);
    // The web server asks each second whether the saves are held.
    await wait(1500);
    await web.ask('begin 20');
    await web.reload();
    await web.reload();
    await wait(Math.max(0, (from + HELD) * 1000 - Date.now()) + 1500);
    const { saves, took } = await web.ask('end');
    eachMadeOnce({ saves, took }, 2);
    assert.ok(saves.some(({ ms }) => ms > 3000), 'saves waited through both');
    assert.deepEqual(took.filter(({ at }) => at < (from + HELD) * 1000), [], 'none before the hold ended');
  });

  test('goes on waiting while Forgejo is down, and Forgejo takes it once, told whom it is from as any other', async () => {
    await web.ask('begin 20');
    await wait(200);
    await web.ask('down');
    await web.reload();
    await web.reload();
    await web.ask('up');
    await wait(500);
    const { saves, took } = await web.ask('end');
    eachMadeOnce({ saves, took }, 2);
    assert.ok(saves.some(({ ms }) => ms > 1000), 'saves waited through both');
    const told = new Set(took.map(({ headers }) => JSON.stringify([headers.host, headers['x-forwarded-for'], headers['x-forwarded-proto'], headers['x-forwarded-host'], headers['x-real-ip'], headers['x-konzilo-since']])));
    assert.deepEqual([...told], [JSON.stringify(['localhost:9002', '127.0.0.1', 'http', 'localhost:9002', undefined, undefined])]);
  });

  test('is not made again where Forgejo took it and gave no answer', async () => {
    await web.ask('lose');
    const { saves, took } = await web.ask('one');
    await web.ask('keep');
    assert.deepEqual([saves[0].answer, took.length], [502, 1]);
  });
});

describe('a save that waits longer than it may', () => {
  let folder;
  let web;

  before(async () => {
    folder = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-saves-reload-')));
    // The Caddyfile with its wait made short, in each of the two places that name it.
    const text = readFileSync(join(core, 'compose/web/Caddyfile'), 'utf8');
    const parts = text.split(new RegExp(`(?<=lb_try_duration )${WAITS}(?=s\\n)|(?<=\\{vars\\.konzilo_since\\}\\) < )${WAITS}(?=\`)`));
    assert.equal(parts.length, 3, 'the wait, and how long a save is handed on');
    writeFileSync(join(folder, 'Caddyfile'), parts.join(String(WAITS_HERE)));
    web = await webServer(`konzilo-saves-refused-${process.pid}`, join(folder, 'Caddyfile'));
    for (const until = Date.now() + 30_000; (await web.ask('one')).saves[0].answer !== 201; await wait(200)) if (Date.now() > until) throw new Error('the web server passes no save on');
  });

  after(() => {
    web?.remove();
    if (folder) rmSync(folder, { recursive: true, force: true });
  });

  test('is refused, and Forgejo never takes it', async () => {
    await web.ask('down');
    const waiting = web.ask('one');
    await wait(300);
    await web.reload();
    const { saves: [{ answer, ms }], took } = await waiting;
    await web.ask('up');
    assert.deepEqual([answer, took], [502, []]);
    assert.ok(ms >= WAITS_HERE * 1000 && ms < 2 * WAITS_HERE * 1000 + 2000, `it waited its time, ${ms} ms, and no more than twice it`);
  });
});
