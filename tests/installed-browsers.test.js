// The check in installed browsers, `npm run browsers` (scripts/browsers.js, ADR 0014), but for the
// check itself, which takes the browsers: which browser the computer has and at what version, what
// one waits on and the script that says how, what the run says at its end and how it ends, and what
// it refuses. Safari's driver is a stand-in's.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { BROWSERS, chosen, foundAt, GUIDE, startSafari, Waiting } from '../acceptance/installed/browsers.js';
import { asLiveResult, STATUS, statusOf, toldOf } from '../acceptance/installed/outcome.js';

const core = fileURLToPath(new URL('../', import.meta.url));

describe('the browsers a computer has', () => {
  let folder;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), 'konzilo-browsers-'));
    mkdirSync(join(folder, 'own/Firefox.app/Contents'), { recursive: true });
    writeFileSync(join(folder, 'own/Firefox.app/Contents/Info.plist'), '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>162.0.2</string></dict></plist>\n');
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  test('are Google Chrome, Firefox and Safari, each found with its version among all\'s programs or the person\'s own', { skip: process.platform === 'darwin' ? false : 'a program\'s version is read by macOS' }, () => {
    assert.deepEqual(Object.values(BROWSERS).map(({ name }) => name), ['Google Chrome', 'Firefox', 'Safari']);
    const folders = [join(folder, 'all'), join(folder, 'own')];
    assert.deepEqual(foundAt(BROWSERS.firefox, { folders }), { app: join(folder, 'own/Firefox.app'), version: '162.0.2' });
    assert.equal(foundAt(BROWSERS.chrome, { folders }), null);
  });

  test('are all checked where none is named, else those named, and no other is taken', () => {
    assert.deepEqual(chosen([]), ['chrome', 'firefox', 'safari']);
    assert.deepEqual(chosen(['safari', 'chrome']), ['chrome', 'safari']);
    assert.throws(() => chosen(['opera']), /no browser opera: chrome, firefox or safari/);
  });
});

describe('Safari\'s driver', () => {
  let folder;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), 'konzilo-safari-'));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  // A stand-in for safaridriver, started as it is, `-p <port>`, that opens a session or refuses it
  // with `refusal`, the protocol's word and the driver's own.
  const standIn = (name, refusal) => {
    const file = join(folder, `${name}.mjs`);
    writeFileSync(file, `
      import { createServer } from 'node:http';
      const refusal = ${JSON.stringify(refusal ?? null)};
      createServer((request, response) => {
        const [status, value] = request.url === '/session' && refusal ? [500, refusal]
          : request.url === '/session' ? [200, { sessionId: 's1', capabilities: { browserVersion: '27.2' } }]
          : request.url === '/status' ? [200, { ready: true }] : [200, request.url.endsWith('/window') ? 'w1' : null];
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ value }));
      }).listen(Number(process.argv[3]), '127.0.0.1');
    `);
    return [process.execPath, file];
  };
  const runs = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  test('opens a session of its own, and is stopped with it', async () => {
    const session = await startSafari({ driver: standIn('open') });
    assert.equal(session.browser.version(), '27.2');
    assert.equal(runs(session.driver.pid), true);
    await session.browser.close();
    assert.equal(runs(session.driver.pid), false);
  });

  // The words are Apple's own, as safaridriver of Safari 27 gives them.
  test('waits, naming the script, where its remote automation is not allowed', async () => {
    const driver = standIn('refused', { error: 'session not created', message: "Could not create a session: You must enable 'Allow remote automation' in the Developer section of Safari Settings to control Safari via WebDriver." });
    await assert.rejects(startSafari({ driver }), (error) => error instanceof Waiting && error.message === `its remote automation to be allowed, once: bash ${GUIDE}`);
  });

  test('fails, and does not wait, where a session is refused for anything else', async () => {
    const driver = standIn('paired', { error: 'session not created', message: 'Could not create a session: The Safari instance is already paired with another WebDriver session.' });
    await assert.rejects(startSafari({ driver }), (error) => !(error instanceof Waiting) && /already paired/.test(error.message));
  });

  test('fails where there is no driver to start', async () => {
    await assert.rejects(startSafari({ driver: [join(folder, 'none')] }), (error) => !(error instanceof Waiting) && /ENOENT/.test(error.message));
  });
});

describe('what a run in installed browsers says at its end', () => {
  const passed = { name: 'Firefox', version: '162.0.2', outcome: 'passed', seconds: 41.4 };
  const failed = { name: 'Firefox', version: '162.0.2', outcome: 'failed', why: 'waited 30000 ms in vain for the button "Save"', seconds: 60 };
  const waits = { name: 'Safari', version: '27.2', outcome: 'waits', why: `its remote automation to be allowed, once: bash ${GUIDE}` };
  const missing = { name: 'Google Chrome', version: null, outcome: 'waits', why: `it to be installed: bash ${GUIDE}` };

  test('names each browser with its version and what came of it, and says that one that waits has not passed', () => {
    assert.deepEqual(toldOf([missing, passed, waits], 'a site in Compose on this computer'), [
      'sign-in with both factors, a save and a publish in the browsers installed here, against a site in Compose on this computer:',
      `  Google Chrome, not installed: waits for it to be installed: bash ${GUIDE}`,
      '  Firefox 162.0.2: passed in 41 s',
      `  Safari 27.2: waits for its remote automation to be allowed, once: bash ${GUIDE}`,
      '1 passed, 0 failed, 2 wait: a browser that waits has not passed',
    ]);
    assert.deepEqual(toldOf([passed, failed], 'https://example.org').slice(1), [
      '  Firefox 162.0.2: passed in 41 s',
      '  Firefox 162.0.2: failed: waited 30000 ms in vain for the button "Save"',
      '1 passed, 1 failed, 0 wait',
    ]);
  });

  test('ends well only where every browser passed, and tells one that waits from one that failed', () => {
    assert.deepEqual([statusOf([passed]), statusOf([passed, waits]), statusOf([passed, waits, failed])], [0, 2, 1]);
    assert.deepEqual(STATUS, { passed: 0, failed: 1, waits: 2 });
    assert.equal(statusOf([]), 1, 'a run of none proves nothing');
  });

  test('gives the server test what it reads of a part of the live run, one that waits among what was left out', () => {
    assert.deepEqual(asLiveResult([passed, failed, waits]), {
      passed: 1,
      failed: ['Firefox 162.0.2: waited 30000 ms in vain for the button "Save"'],
      skipped: [{ name: 'Safari 27.2', why: `Safari 27.2 waits for its remote automation to be allowed, once: bash ${GUIDE}`, waits: true }],
    });
  });
});

describe('npm run browsers', () => {
  const run = (args, env = {}) => spawnSync(process.execPath, [join(core, 'scripts/browsers.js'), ...args], { encoding: 'utf8', env: { ...process.env, KONZILO_LIVE_COPY: '', ...env } });

  test('refuses a browser it does not know, before anything starts', () => {
    const { status, stderr } = run(['opera']);
    assert.equal(status, 1);
    assert.match(stderr, /no browser opera/);
    assert.match(stderr, /usage: npm run browsers \[-- \[--ready\] \[chrome\] \[firefox\] \[safari\]\]/);
  });

  // An installed browser trusts what the computer trusts, and no check of a certificate is turned off.
  test('refuses a live copy whose certificates only given roots vouch for, before anything starts', () => {
    const folder = mkdtempSync(join(tmpdir(), 'konzilo-copy-'));
    try {
      const copy = join(folder, 'copy.json');
      writeFileSync(copy, JSON.stringify({
        name: 'site',
        origins: { site: 'https://example.org', admin: 'https://cms.example.org', git: 'https://git.cms.example.org', preview: 'https://preview.cms.example.org' },
        mailbox: 'http://127.0.0.1:4002',
        operator: ['ssh'],
        compose: 'konzilo compose',
        password: 'a password',
        roots: [join(core, 'server/roots/none.pem')],
      }));
      const { status, stderr } = run([], { KONZILO_LIVE_COPY: copy });
      assert.equal(status, 1);
      assert.match(stderr, /certificates come from a CA this computer does not trust/);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
