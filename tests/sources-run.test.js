// One run of a data source's module, in a process of its own (ADR 0044): the module's answer comes
// back whole, or a failure, `timeout` past the time a run may take, `threw` with the module's
// message, `too-large` for an answer or what it fetched over the limit; and once the run is over,
// nothing it started is left running.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import { endLeftOver, runSource } from '../src/sources/run.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-source-run-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));

const moduleOf = (name, text) => {
  const file = join(folder, `${name}.mjs`);
  writeFileSync(file, text);
  return file;
};
const run = (module, given = {}) => runSource({ module, state: null, settings: {}, now: '2026-12-05T17:30:00Z', cwd: folder, ...given });

// Whether a process of this ID still runs.
const running = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
// Whether a process ended is gone within a second: one killed is still found until whatever took it
// in has reaped it, which a busy machine may take a moment to do.
const goneSoon = async (pid) => {
  for (const deadline = Date.now() + 1000; Date.now() < deadline; await new Promise((go) => setTimeout(go, 20))) if (!running(pid)) return true;
  return !running(pid);
};

describe('a run of a data source', () => {
  test('gives back the module\'s answer whole, handed its state, its settings, now and the core\'s fetch', async () => {
    const module = moduleOf('exchange', `
      export async function read({ state, settings, now, fetch }) {
        return {
          posts: [{ key: 'release-17', type: 'release', title: 'Year-end report', date: now.toISOString(), body: 'Net sales rose by **12 percent**.' }],
          rows: { 'share-price': { put: [{ date: '2026-12-05', close: 118.25 }] } },
          state: { seen: state, market: settings.market, now: now instanceof Date, fetch: typeof fetch, global: globalThis.fetch === fetch },
        };
      }
    `);
    assert.deepEqual(await run(module, { state: { since: 'yesterday' }, settings: { market: 'XSTO' } }), {
      answer: {
        posts: [{ key: 'release-17', type: 'release', title: 'Year-end report', date: '2026-12-05T17:30:00.000Z', body: 'Net sales rose by **12 percent**.' }],
        rows: { 'share-price': { put: [{ date: '2026-12-05', close: 118.25 }] } },
        state: { seen: { since: 'yesterday' }, market: 'XSTO', now: true, fetch: 'function', global: true },
      },
    });
  });

  test('hands the module none of the environment the program that runs it has, but the mark of its run', async () => {
    process.env.KONZILO_SOURCE_TEST_SECRET = 'not for the module';
    try {
      const module = moduleOf('environment', 'export const read = () => ({ state: Object.keys(process.env) });');
      const { answer } = await run(module);
      assert.ok(!answer.state.includes('KONZILO_SOURCE_TEST_SECRET'));
      // macOS gives every process its text encoding, whatever its parent hands it.
      assert.deepEqual(answer.state.filter((name) => name !== '__CF_USER_TEXT_ENCODING').sort(), ['KONZILO_SOURCE_RUN', 'PATH']);
    } finally {
      delete process.env.KONZILO_SOURCE_TEST_SECRET;
    }
  });

  test('marks its process, and what that process starts, with a mark that names the run, another for each run', async () => {
    const module = moduleOf('marked', `
      import { execFileSync } from 'node:child_process';
      export function read() {
        const started = execFileSync(process.execPath, ['-e', 'process.stdout.write(process.env.KONZILO_SOURCE_RUN)'], { encoding: 'utf8' });
        return { state: { own: process.env.KONZILO_SOURCE_RUN, started } };
      }
    `);
    const first = (await run(module)).answer.state;
    const second = (await run(module)).answer.state;
    assert.match(first.own, /^[0-9a-f-]{36}$/);
    assert.equal(first.started, first.own);
    assert.equal(second.started, second.own);
    assert.notEqual(second.own, first.own);
  });

  test('gives timeout for a module that runs past the limit, and leaves nothing it started running', async () => {
    const pids = join(folder, 'timeout-pids');
    const module = moduleOf('slow', `
      import { spawn } from 'node:child_process';
      import { writeFileSync } from 'node:fs';
      export function read() {
        const sleeper = spawn('sleep', ['30'], { stdio: 'ignore' });
        writeFileSync(${JSON.stringify(pids)}, JSON.stringify([process.pid, sleeper.pid]));
        setInterval(() => {}, 1000);
        return new Promise(() => {});
      }
    `);
    const started = Date.now();
    assert.deepEqual(await run(module, { timeLimit: 1500 }), { failure: 'timeout' });
    assert.ok(Date.now() - started < 10_000);
    const [own, sleeper] = JSON.parse(readFileSync(pids, 'utf8'));
    assert.equal(await goneSoon(own), true, 'the run\'s process');
    assert.equal(await goneSoon(sleeper), true, 'a process the module started');
  });

  test('leaves nothing running after a run that answered, though the module left work behind', async () => {
    const pids = join(folder, 'answered-pids');
    const module = moduleOf('untidy', `
      import { spawn } from 'node:child_process';
      import { writeFileSync } from 'node:fs';
      export function read() {
        const sleeper = spawn('sleep', ['30'], { stdio: 'ignore' });
        writeFileSync(${JSON.stringify(pids)}, JSON.stringify([process.pid, sleeper.pid]));
        setInterval(() => {}, 1000);
        return { state: 1 };
      }
    `);
    assert.deepEqual(await run(module), { answer: { state: 1 } });
    const [own, sleeper] = JSON.parse(readFileSync(pids, 'utf8'));
    assert.equal(await goneSoon(own), true);
    assert.equal(await goneSoon(sleeper), true);
  });

  test('ends what the module left over where it is told how, once the run\'s process has ended and before it answers', async () => {
    const pids = join(folder, 'after-pids');
    const module = moduleOf('detaches', `
      import { spawn } from 'node:child_process';
      import { writeFileSync } from 'node:fs';
      export function read() {
        const sleeper = spawn('sleep', ['30'], { stdio: 'ignore', detached: true });
        sleeper.unref();
        writeFileSync(${JSON.stringify(pids)}, JSON.stringify([process.pid, sleeper.pid]));
        return { state: 1 };
      }
    `);
    let seen = null;
    const result = await run(module, { afterRun: () => {
      const [own, sleeper] = JSON.parse(readFileSync(pids, 'utf8'));
      seen = { own: running(own), sleeper: running(sleeper) };
      process.kill(sleeper, 'SIGKILL');
    } });
    assert.deepEqual(result, { answer: { state: 1 } });
    assert.deepEqual(seen, { own: false, sleeper: true }, 'a process in a session of its own outlives the run\'s group');
  });

  test('gives threw with the module\'s message for a module that throws, or rejects', async () => {
    assert.deepEqual(await run(moduleOf('throws', 'export function read() { throw new Error(\'the key was refused\'); }')), { failure: 'threw', message: 'the key was refused' });
    assert.deepEqual(await run(moduleOf('rejects', 'export async function read() { throw new RangeError(\'no prices today\'); }')), { failure: 'threw', message: 'no prices today' });
    assert.deepEqual(await run(moduleOf('throws-text', 'export function read() { throw \'plain words\'; }')), { failure: 'threw', message: 'plain words' });
  });

  test('gives threw, saying why, for a module that cannot be read, has no read(), or ends its process', async () => {
    const broken = await run(moduleOf('broken', 'export function read( {'));
    assert.equal(broken.failure, 'threw');
    assert.match(broken.message, /SyntaxError|Unexpected/);
    assert.deepEqual(await run(moduleOf('none', 'export const other = 1;')), { failure: 'threw', message: 'the module exports no function read({ state, settings, now, fetch })' });
    const ended = await run(moduleOf('exits', 'export function read() { process.exit(3); }'));
    assert.equal(ended.failure, 'threw');
    assert.match(ended.message, /ended before it answered/);
  });

  test('gives too-large for an answer over the limit, naming its size', async () => {
    const result = await run(moduleOf('large', 'export const read = () => ({ state: null, posts: [{ key: \'k\', body: \'x\'.repeat(10_000_001) }] });'));
    assert.equal(result.failure, 'too-large');
    assert.deepEqual(result.reasons.map(({ at, reason }) => [at, reason.name]), [['answer', 'sourceAnswer.tooLargeAnswer']]);
  });

  test('gives too-large for a run whose fetches hold more than the limit, whatever the module makes of it', async () => {
    const big = Buffer.alloc(1_000_000, 'x');
    const { createServer } = await import('node:http');
    const server = createServer((incoming, outgoing) => outgoing.end(big)).listen(0, '127.0.0.1');
    await new Promise((go) => server.once('listening', go));
    try {
      const address = `http://127.0.0.1:${server.address().port}/`;
      const module = moduleOf('fetches', `
        export async function read({ fetch }) {
          for (let read = 0; read < 12; read += 1) {
            try { await (await fetch(${JSON.stringify(address)})).arrayBuffer(); } catch {}
          }
          return { state: 'caught it all' };
        }
      `);
      const result = await run(module, { privateHosts: ['127.0.0.1'] });
      assert.equal(result.failure, 'too-large');
      assert.deepEqual(result.reasons.map(({ at, reason }) => [at, reason.name]), [['fetch', 'sourceAnswer.tooLargeFetched']]);
    } finally {
      server.close();
    }
  });

  test('refuses, through the core\'s fetch, an address on a private network the setting does not name', async () => {
    const module = moduleOf('inward', `
      export async function read({ fetch }) {
        try { await fetch('http://127.0.0.1:1/'); return { state: 'reached' }; } catch (error) { return { state: error.message }; }
      }
    `);
    const { answer } = await run(module);
    assert.match(answer.state, /private network/);
  });

  // On a server, the data sources' proxy is the one way out of the network a run is in (ADR 0087),
  // here on the loopback, which lets a stand-in through by the name its setting names alone.
  test('hands the module the proxy it is given, which its fetch, node:http, node:https and what it starts go through', async () => {
    const { createServer } = await import('node:http');
    const { sourcesProxy } = await import('../src/sources/proxy.js');
    const standIn = createServer((incoming, outgoing) => outgoing.end(`{"heard":"${incoming.url}"}`)).listen(0, '127.0.0.1');
    const proxy = sourcesProxy({ privateHosts: ['localhost'], log: () => {} }).listen(0, '127.0.0.1');
    await Promise.all([standIn, proxy].map((server) => new Promise((go) => server.once('listening', go))));
    try {
      const at = standIn.address().port;
      const through = `http://127.0.0.1:${proxy.address().port}`;
      const module = moduleOf('behind-proxy', `
        import { execFileSync } from 'node:child_process';
        import { get } from 'node:http';
        import { get as getSecure } from 'node:https';
        const asked = (getter, address) => new Promise((done) => {
          getter(address, (answer) => {
            let body = '';
            answer.on('data', (chunk) => { body += chunk; });
            answer.on('end', () => done({ status: answer.statusCode, proxyStatus: answer.headers['proxy-status'] ?? null, body }));
          }).on('error', (error) => done({ refused: error.code ?? error.message }));
        });
        const fetched = (fetch, address) => fetch(address).then(async (answer) => ({ status: answer.status, body: await answer.text() }), (error) => ({ refused: error.message }));
        export async function read({ fetch }) {
          return { state: {
            environment: Object.keys(process.env).filter((name) => name !== '__CF_USER_TEXT_ENCODING').sort(),
            named: await asked(get, 'http://localhost:${at}/named'),
            unnamed: await asked(get, 'http://127.0.0.1:${at}/unnamed'),
            tunnelled: await asked(getSecure, 'https://127.0.0.1:${at}/unnamed'),
            fetchedNamed: await fetched(fetch, 'http://localhost:${at}/fetched'),
            fetchedUnnamed: await fetched(fetch, 'http://127.0.0.1:${at}/fetched'),
            started: execFileSync(process.execPath, ['-e', ${JSON.stringify(`require('node:http').get('http://127.0.0.1:${at}/started', (a) => process.stdout.write(String(a.statusCode)))`)}], { encoding: 'utf8' }),
          } };
        }
      `);
      const { answer } = await run(module, { proxies: { http: through, https: through } });
      const { state } = answer;
      assert.deepEqual(state.environment, ['HTTPS_PROXY', 'HTTP_PROXY', 'KONZILO_SOURCE_RUN', 'NODE_USE_ENV_PROXY', 'PATH', 'http_proxy', 'https_proxy']);
      assert.deepEqual(state.named, { status: 200, proxyStatus: null, body: '{"heard":"/named"}' });
      assert.equal(state.unnamed.status, 502);
      assert.equal(state.unnamed.proxyStatus, 'konzilo-sources-proxy; error=destination_ip_prohibited');
      assert.match(state.unnamed.body, /127\.0\.0\.1:\d+ leads to a private network/);
      assert.equal(state.tunnelled.refused, 'ERR_PROXY_TUNNEL');
      assert.deepEqual(state.fetchedNamed, { status: 200, body: '{"heard":"/fetched"}' });
      assert.match(state.fetchedUnnamed.refused, /^127\.0\.0\.1:\d+ leads to a private network/);
      assert.equal(state.started, '502', 'a program the module starts goes through the proxy too');
    } finally {
      standIn.close();
      proxy.close();
    }
  });

  test('gives threw, saying why, for a message of the module\'s own that is no answer, and never breaks', async () => {
    for (const [name, message] of [['half', '{ text: \'{\' }'], ['nothing', 'null'], ['bare', '{ answer: { state: 1 } }'], ['number', '{ text: 3 }'], ['failure', '{ failure: \'threw\', message: 4 }']]) {
      const module = moduleOf(`sends-${name}`, `export function read() { process.send(${message}); return new Promise(() => {}); }`);
      const result = await run(module);
      assert.equal(result.failure, 'threw', name);
      assert.match(result.message, /the run sent its parent something that is no answer/, name);
    }
  });

  test('gives too-large for an answer the module sends itself over the limit', async () => {
    const module = moduleOf('sends-large', 'export function read() { process.send({ text: JSON.stringify({ state: \'x\'.repeat(10_000_001) }) }); return new Promise(() => {}); }');
    const result = await run(module);
    assert.equal(result.failure, 'too-large');
    assert.deepEqual(result.reasons.map(({ at, reason }) => [at, reason.name]), [['answer', 'sourceAnswer.tooLargeAnswer']]);
  });

  test('gives invalid for an answer JSON cannot carry', async () => {
    const result = await run(moduleOf('circular', 'export function read() { const answer = { state: null }; answer.self = answer; return answer; }'));
    assert.equal(result.failure, 'invalid');
    assert.deepEqual(result.reasons.map(({ reason }) => reason.name), ['sourceAnswer.invalidJson']);
  });
});

describe('what a run left over in the container', () => {
  // A folder as /proc lays out the processes: each by its ID, with its `stat`, of which the
  // parent's ID is the fourth field, after a name in brackets that may hold spaces and brackets,
  // and its `environ`, its environment as it started, each variable ended by a NUL, or none where
  // it may not be read, as a process of another user's.
  const processes = (tree) => {
    const proc = mkdtempSync(join(folder, 'proc-'));
    mkdirSync(join(proc, 'self'));
    for (const [pid, [name, parent, environment]] of Object.entries(tree)) {
      mkdirSync(join(proc, pid));
      writeFileSync(join(proc, pid, 'stat'), `${pid} (${name}) S ${parent} ${pid} ${pid} 0 -1 4194560 0 0\n`);
      if (environment !== undefined) writeFileSync(join(proc, pid, 'environ'), environment.map((line) => `${line}\0`).join(''));
    }
    return proc;
  };
  const RUN = 'KONZILO_SOURCE_RUN=0b7e2c1a-5d1f-4c3e-9a8b-2f6d4e1c7a90';
  const ended = (proc) => {
    const killed = [];
    endLeftOver({ proc, kill: (pid, signal) => {
      killed.push([pid, signal]);
      rmSync(join(proc, String(pid)), { recursive: true });
    } });
    return killed.sort(([a], [b]) => a - b);
  };

  test('in a container shared under a supervisor, is ended, a process the run left under its own and one the first process took in, and nothing else', () => {
    const proc = processes({
      1: ['tini', 0, ['PATH=/usr/bin']],
      2: ['supervisord', 1, ['PATH=/usr/bin']],
      3: ['forgejo', 2, ['PATH=/usr/bin', 'USER=git']],
      4: ['caddy', 2, ['PATH=/usr/bin']],
      5: ['node', 2, ['PATH=/usr/bin']],
      7: ['node', 2, ['PATH=/usr/bin']],
      20: ['node', 1, ['PATH=/usr/bin', RUN]],
      21: ['sleep', 20, ['PATH=/usr/bin', RUN]],
      30: ['a (strange) name)', 1, [RUN, 'PATH=/usr/bin']],
      40: ['test', 0, ['PATH=/usr/bin']],
      50: ['runuser', 1],
    });
    assert.deepEqual(ended(proc), [[20, 'SIGKILL'], [21, 'SIGKILL'], [30, 'SIGKILL']]);
  });

  test('in a container of its own, is ended, while the container\'s first, the program and the health check are spared', () => {
    const proc = processes({
      1: ['docker-init', 0, []],
      7: ['node', 1, ['PATH=/usr/bin']],
      20: ['node', 1, ['PATH=/usr/bin', RUN]],
      21: ['sleep', 20, ['PATH=/usr/bin', RUN]],
      30: ['test', 0, ['PATH=/usr/bin']],
      31: ['sh', 30, ['PATH=/usr/bin']],
    });
    assert.deepEqual(ended(proc), [[20, 'SIGKILL'], [21, 'SIGKILL']]);
  });

  test('spares what the supervisor starts while the run is going, and a process whose environment only resembles the mark', () => {
    const proc = processes({
      1: ['tini', 0, ['PATH=/usr/bin']],
      2: ['supervisord', 1, ['PATH=/usr/bin']],
      8: ['caddy', 2, ['PATH=/usr/bin']],
      9: ['node', 2, ['KONZILO_SOURCE_RUNS=1', 'NOT_KONZILO_SOURCE_RUN=1', 'X=KONZILO_SOURCE_RUN=1']],
      20: ['node', 1, ['PATH=/usr/bin', RUN]],
    });
    assert.deepEqual(ended(proc), [[20, 'SIGKILL']]);
  });

  test('is ended again, as long as it starts more, a few rounds at most', () => {
    const proc = processes({ 1: ['docker-init', 0, []], 7: ['node', 1, []], 20: ['node', 1, [RUN]] });
    let next = 100;
    const killed = [];
    endLeftOver({ proc, kill: (pid) => {
      killed.push(pid);
      rmSync(join(proc, String(pid)), { recursive: true });
      if (next < 103) {
        mkdirSync(join(proc, String(next)));
        writeFileSync(join(proc, String(next), 'stat'), `${next} (node) S 1 0 0\n`);
        writeFileSync(join(proc, String(next), 'environ'), `${RUN}\0`);
        next += 1;
      }
    } });
    assert.deepEqual(killed, [20, 100, 101, 102]);
  });

  test('passes over a process gone before it was read or ended', () => {
    const proc = processes({ 1: ['docker-init', 0, []], 7: ['node', 1, []], 20: ['node', 1, [RUN]] });
    mkdirSync(join(proc, '25'));
    assert.doesNotThrow(() => endLeftOver({ proc, kill: () => {
      const error = new Error('no such process');
      error.code = 'ESRCH';
      throw error;
    } }));
  });
});
