// What each file of the server test does alike (server/lib/run.js): works run beside each other, as
// the budgets' content is written while their server is made; a host asked at the address found for
// its name; and a foreign host's refusal told from any other failure.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createServer } from 'node:tls';

import { asking, refused, together, wait } from '../server/lib/run.js';

// A run that has made a server says `up`, and removes it in some time; `signals` reach it, one after
// the other, with `hungUp` the terminal it writes to is gone first, and with `turn`, a folder, it takes
// the machine's turn there before it says `up`: whether it was removed.
const removedOn = (signals, { hungUp = false, turn = null } = {}) => new Promise((resolve) => {
  const child = spawn(process.execPath, ['--input-type=module', '--eval', `
    import { writeSync } from 'node:fs';
    import { removedOnce } from ${JSON.stringify(new URL('../server/lib/run.js', import.meta.url).href)};
    removedOnce(async () => {
      for (let at = 0; at < 5; at += 1) {
        process.stdout.write('removing\\n');
        await new Promise((go) => setTimeout(go, 50));
      }
      writeSync(3, 'removed');
    });
    if (process.env.KONZILO_TURN_FOLDER) await (await import(${JSON.stringify(new URL('../scripts/turn.js', import.meta.url).href)})).takeTurn({ command: 'a run' });
    process.stdout.write('up');
    setInterval(() => {}, 1000);
  `], { stdio: ['ignore', 'pipe', 'ignore', 'pipe'], env: { ...process.env, KONZILO_TURN: '', KONZILO_TURN_FOLDER: turn ?? '' } });
  let removed = '';
  child.stdio[3].on('data', (chunk) => { removed += chunk; });
  child.stdout.once('data', async () => {
    if (hungUp) child.stdout.destroy();
    for (const signal of signals) {
      child.kill(signal);
      await wait(20);
    }
  });
  child.on('close', () => resolve(removed));
});

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  test(`removes what a run made on ${signal}`, async () => {
    assert.equal(await removedOn([signal]), 'removed');
  });

  test(`removes what a run made on ${signal} where it has taken the machine's turn`, async () => {
    const turn = mkdtempSync(join(tmpdir(), `konzilo-server-run-${process.pid}-`));
    try {
      assert.equal(await removedOn([signal], { turn }), 'removed');
    } finally {
      rmSync(turn, { recursive: true, force: true });
    }
  });
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  test(`removes what a run made where ${signal} comes again before that is done, as one to its group and one to itself`, async () => {
    assert.equal(await removedOn([signal, signal]), 'removed');
  });
}

test('removes what a run made where its terminal is closed, which says so more than once and takes no more words', async () => {
  assert.equal(await removedOn(['SIGHUP', 'SIGHUP'], { hungUp: true }), 'removed');
});

test('runs works beside each other, giving what each gave once all have ended', async () => {
  const order = [];
  const given = await together(async () => {
    order.push('content begun');
    await wait(30);
    order.push('content ended');
    return 'articles';
  }, async () => {
    order.push('server begun');
    await wait(5);
    order.push('server ended');
    return 'server';
  });
  assert.deepEqual(given, ['articles', 'server']);
  assert.deepEqual(order, ['content begun', 'server begun', 'server ended', 'content ended']);
});

test('throws what failed only once every work has ended, so that none goes on beside the cleanup', async () => {
  let ended = false;
  await assert.rejects(together(() => {
    throw new Error('no location has room for ccx13');
  }, async () => {
    await wait(20);
    ended = true;
  }), /no location has room for ccx13/);
  assert.equal(ended, true, 'the other work ended first');
  await assert.rejects(together(async () => {
    await wait(10);
    throw new Error('the content');
  }, async () => {
    throw new Error('the server');
  }), /the content/, 'the first work\'s failure where more than one failed');
});

test('asks a host at the address found for its name, by that name, checked against the CA\'s roots', async () => {
  const asked = [];
  const ask = asking(['the roots'], { find: async (name) => (name === 'git.example.org' ? '192.0.2.7' : assert.fail(`${name} is looked up`)), by: async (options) => {
    asked.push(options);
    return { status: 200 };
  } });
  assert.deepEqual(await ask({ name: 'git.example.org', path: '/api/healthz' }), { status: 200 });
  assert.deepEqual(asked, [{ ca: ['the roots'], address: '192.0.2.7', name: 'git.example.org', path: '/api/healthz' }]);
});

test('throws what the lookup threw, asking no host, and what the host\'s own answer threw, as it is', async () => {
  const unfound = Object.assign(new Error('getaddrinfo ENOTFOUND git.example.org'), { code: 'ENOTFOUND' });
  await assert.rejects(asking(undefined, { find: () => Promise.reject(unfound), by: () => assert.fail('a host is asked') })({ name: 'git.example.org' }), unfound);
  const unverified = Object.assign(new Error('unable to verify the first certificate'), { code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' });
  await assert.rejects(asking(undefined, { find: async () => '192.0.2.7', by: () => Promise.reject(unverified) })({ name: 'git.example.org' }), unverified);
});

// A server that has no certificate for any name, as a site's web server has none for a foreign one:
// it ends the handshake with an alert.
const refusing = async (work) => {
  const server = createServer({});
  server.on('tlsClientError', () => {});
  await new Promise((listening) => server.listen(0, '127.0.0.1', listening));
  try {
    await work(asking(undefined, { find: async () => '127.0.0.1' })({ name: 'elsewhere.example.org', port: server.address().port }));
  } finally {
    server.close();
  }
};

test('takes a server\'s own refusal of a foreign host, its alert, for a refusal', async () => {
  await refusing((asked) => refused(asked, 'no certificate for it'));
  // As the site's web server words it, by when the alert came to be read.
  for (const error of [
    Object.assign(new Error('40E2AFEE01000000:error:0A000438:SSL routines:ssl3_read_bytes:tlsv1 alert internal error:ssl/record/rec_layer_s3.c:921:SSL alert number 80\n'), { code: 'ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR' }),
    Object.assign(new Error('write EPROTO 40E2AFEE01000000:error:0A000438:SSL routines:ssl3_read_bytes:tlsv1 alert internal error:ssl/record/rec_layer_s3.c:921:SSL alert number 80\n'), { code: 'EPROTO' }),
  ]) await refused(Promise.reject(error), 'no certificate for it');
});

test('takes neither a failed lookup, nor a server that is away, nor an answer, for a foreign host\'s refusal', async () => {
  const lookup = Object.assign(new Error('getaddrinfo ENOTFOUND elsewhere.example.org'), { code: 'ENOTFOUND' });
  await assert.rejects(refused(Promise.reject(lookup), 'no certificate for it'), /no certificate for it: .*not refused by the server, but: getaddrinfo ENOTFOUND elsewhere\.example\.org/);
  await assert.rejects(refused(Promise.reject(Object.assign(new Error('connect ECONNREFUSED 192.0.2.7:443'), { code: 'ECONNREFUSED' })), 'no certificate for it'), /ECONNREFUSED/);
  await assert.rejects(refused(Promise.resolve({ status: 200 }), 'no certificate for it'), /no certificate for it: it answered with 200/);
});
