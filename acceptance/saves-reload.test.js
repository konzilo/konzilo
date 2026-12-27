// A save as the web server reads its settings again, which it does when a release that changes its
// rules goes live (ADR 0099): real Caddy of the pinned build, with the core's own Caddyfile, before a
// stand-in for Forgejo that counts each save it takes. A save that waits, while a backup holds the
// saves or Forgejo is down, waits on through each reading, and Forgejo takes it once; one Forgejo
// took and never answered is not sent again; and one that has waited its time is refused. On every
// processor of the machine, and on one, as a small server has, where the settings are in force for a
// while before anything they do beside a request has come to pass. One container, without Compose, and
// one beside it in its network, for the stand-in and for what saves, each removed by its name.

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
// by its name, and answers a question about its health, which is none; and a save each few milliseconds, each on a connection of its own, as so many people's.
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
      if (asked.method === 'GET') { answering -= 1; answer.end(); return; }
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
    answer.on('end', () => go({ name, answer: answer.statusCode, from, ms: Date.now() - from }));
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

// A web server of `caddyfile`, its container within `limits`, with what runs beside it: { ask(command),
// reload(), inWeb(script), remove() }.
async function webServer(name, caddyfile, limits = []) {
  const ports = ['SITE', 'ADMIN', 'GIT', 'PREVIEW'].flatMap((host, at) => ['--env', `KONZILO_PORT_${host}=${9000 + at}`]);
  const settings = { KONZILO_ADMIN_ORIGIN: 'http://localhost:9001', KONZILO_PEER_FORGEJO: 'http://127.0.0.1:3000', KONZILO_REPOSITORY: 'org/source', KONZILO_CONTENT_REPOSITORY: 'org/content' };
  execFileSync('docker', ['run', '--detach', '--name', name, '--tmpfs', '/tmp', ...limits, ...ports, ...Object.entries(settings).flatMap(([key, value]) => ['--env', `${key}=${value}`]),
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
// answer, and Forgejo nothing of it (ADR 0099): a few at each reading, at the most, since a server
// with one processor takes some milliseconds over that moment.
function eachMadeOnce({ saves, took }, readings) {
  const answered = saves.filter(({ answer }) => answer !== 'ECONNRESET');
  const counts = Object.fromEntries(Object.entries(Object.groupBy(answered, ({ answer }) => answer)).map(([answer, list]) => [answer, list.length]));
  assert.deepEqual(counts, { 201: answered.length });
  assert.ok(saves.length - answered.length <= 3 * readings, `${saves.length - answered.length} of ${saves.length} connections were reset`);
  const names = (list) => list.map(({ name }) => Number(name)).sort((a, b) => a - b);
  assert.deepEqual(names(took), names(answered));
}

for (const [where, limits] of [['on every processor', []], ['on one processor', ['--cpuset-cpus', '0']]]) describe(`a save as the web server reads its settings again, ${where}`, () => {
  const CADDYFILE = join(core, 'compose/web/Caddyfile');
  let web;

  before(async () => {
    web = await webServer(`konzilo-saves-reload-${process.pid}`, CADDYFILE, limits);
    for (const until = Date.now() + 30_000; (await web.ask('one')).saves[0].answer !== 201; await wait(200)) if (Date.now() > until) throw new Error('the web server passes no save on');
  });

  after(() => web?.remove());

  test('goes on waiting while a backup holds the saves, and Forgejo takes it once, after the hold', async () => {
    const now = Math.floor(await web.ask('now') / 1000);
    web.inWeb(`for n in $(seq 0 59); do touch /srv/backup-control/saves-held-$((${now} + n)); done`);
    await web.ask('begin 20');
    await web.reload();
    await web.reload();
    await wait(1000);
    const over = await web.ask('now');
    web.inWeb('rm /srv/backup-control/saves-held-*');
    await wait(1500);
    const { saves, took } = await web.ask('end');
    const early = took.filter(({ at }) => at < over).length;
    assert.equal(early, 0, `${early} of ${saves.length} went to Forgejo in the hold`);
    eachMadeOnce({ saves, took }, 2);
    assert.ok(saves[0].from + saves[0].ms >= over, 'the first waited through both');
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
    const told = new Set(took.map(({ headers }) => JSON.stringify([headers.host, headers['x-forwarded-for'], headers['x-forwarded-proto'], headers['x-forwarded-host'], headers['x-real-ip'], headers['x-konzilo-since'], headers.expect])));
    assert.deepEqual([...told], [JSON.stringify(['localhost:9002', '127.0.0.1', 'http', 'localhost:9002', undefined, undefined, undefined])]);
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
    // The Caddyfile with its wait made short, in each of the three places that name it.
    const text = readFileSync(join(core, 'compose/web/Caddyfile'), 'utf8');
    const parts = text.split(new RegExp(`(?<=lb_try_duration )${WAITS}(?=s\\n)|(?<=\\{vars\\.konzilo_since\\}\\) < )${WAITS}(?=\`)`));
    assert.equal(parts.length, 4, 'how long it asks, whether it asks again, and whether it is handed on');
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
    // Counted in whole seconds from the one it came in.
    assert.ok(ms > (WAITS_HERE - 1) * 1000 && ms < (WAITS_HERE + 1) * 1000 + 1000, `it waited its time, ${ms} ms, the settings read again meanwhile or not`);
  });
});
