// The check in installed browsers, `npm run browsers` (scripts/browsers.js, ADR 0014), but for the
// check itself, which takes the browsers: which browser the computer has and at what version, what
// one waits on and the script that says how, what the run says at its end and how it ends, and what
// it refuses. Safari's driver is a stand-in's.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { BROWSERS, chosen, foundAt, GUIDE, startSafari, Waiting } from '../acceptance/installed/browsers.js';
import { sessionOf } from '../acceptance/installed/handed-over.js';
import { STATUS, statusOf, toldOf } from '../acceptance/installed/outcome.js';

const core = fileURLToPath(new URL('../', import.meta.url));

describe('the browsers a computer has', () => {
  let folder;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-browsers-${process.pid}-`));
    mkdirSync(join(folder, 'own/Firefox.app/Contents'), { recursive: true });
    writeFileSync(join(folder, 'own/Firefox.app/Contents/Info.plist'), '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>162.0.2</string></dict></plist>\n');
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  test('are Google Chrome, Firefox and Safari, each found with its version among all\'s programs or the person\'s own', { skip: process.platform === 'darwin' ? false : 'a program\'s version is read by macOS' }, () => {
    assert.deepEqual(Object.values(BROWSERS).map(({ name }) => name), ['Google Chrome', 'Firefox', 'Safari']);
    const folders = [join(folder, 'all'), join(folder, 'own')];
    assert.deepEqual(foundAt(BROWSERS.firefox, { folders, home: folder }), { app: join(folder, 'own/Firefox.app'), version: '162.0.2' });
    assert.equal(foundAt(BROWSERS.chrome, { folders, home: folder }), null);
  });

  test('have Google Chrome for Testing in Google Chrome\'s place where that is not installed, the newest of those that tools which drive a browser keep, and say what that leaves unproved', { skip: process.platform === 'darwin' ? false : 'a program\'s version is read by macOS' }, () => {
    const home = join(folder, 'home');
    const folders = [join(home, 'Applications')];
    const install = (app, version) => {
      mkdirSync(join(home, app, 'Contents'), { recursive: true });
      writeFileSync(join(home, app, 'Contents/Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>${version}</string></dict></plist>\n`);
      return join(home, app);
    };
    const found = () => foundAt(BROWSERS.chrome, { folders, home });
    // Playwright's own copy is an engine the suite runs in already, and is none of a person's.
    install('Library/Caches/ms-playwright/chromium-1259/chrome-mac-arm64/Google Chrome for Testing.app', '200.0.1.1');
    assert.equal(found(), null);

    const first = install('Applications/Google Chrome for Testing.app', '99.0.7000.200');
    assert.deepEqual([found().app, found().version, found().name], [first, '99.0.7000.200', 'Google Chrome for Testing']);
    const kept = install('.agent-browser/browsers/chrome-152.0.7977.42/Google Chrome for Testing.app', '152.0.7977.42');
    assert.equal(found().app, kept);
    const newest = install('.cache/puppeteer/chrome/mac_arm-152.0.7977.100/chrome-mac-arm64/Google Chrome for Testing.app', '152.0.7977.100');
    assert.equal(found().app, newest);
    // A link to a copy that is gone is no copy.
    mkdirSync(join(home, '.cache/puppeteer/chrome/mac_arm-153.0.1.1/chrome-mac-arm64'), { recursive: true });
    symlinkSync(join(home, 'gone.app'), join(home, '.cache/puppeteer/chrome/mac_arm-153.0.1.1/chrome-mac-arm64/Google Chrome for Testing.app'));
    assert.equal(found().app, newest);
    assert.match(found().but, /in place of Google Chrome, which is not installed.* is not proved/);

    const chrome = install('Applications/Google Chrome.app', '150.0.1.1');
    assert.deepEqual(found(), { app: chrome, version: '150.0.1.1' });
  });

  test('are all checked where none is named, else those named, and no other is taken', () => {
    assert.deepEqual(chosen([]), ['chrome', 'firefox', 'safari']);
    assert.deepEqual(chosen(['safari', 'chrome']), ['chrome', 'safari']);
    assert.throws(() => chosen(['opera']), /no browser opera: chrome, firefox or safari/);
  });
});

// What tells the person's own Safari from a driven one is what macOS says of it.
describe('Safari\'s driver', { skip: process.platform === 'darwin' ? false : 'Safari is on a Mac alone' }, () => {
  let folder;
  // The stand-in for Safari's own program, which no other process has.
  let safari;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-safari-${process.pid}-`));
    mkdirSync(join(folder, 'Safari.app/Contents/MacOS'), { recursive: true });
    safari = join(folder, 'Safari.app/Contents/MacOS/Safari');
    symlinkSync(process.execPath, safari);
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  // A stand-in for safaridriver, started as it is, `-p <port>`, that opens a session or refuses it
  // with `refusal`, the protocol's word and the driver's own, and keeps what it was asked. With a
  // session it starts a stand-in for Safari, unless one runs, a program of its own that outlives it,
  // as macOS starts Safari. Where it is `stuck` nothing is answered once the session is open.
  const standIn = (name, refusal, { stuck = false } = {}) => {
    const file = join(folder, `${name}.mjs`);
    writeFileSync(file, `
      import { spawn } from 'node:child_process';
      import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
      import { createServer } from 'node:http';
      const refusal = ${JSON.stringify(refusal ?? null)};
      createServer((request, response) => {
        appendFileSync(${JSON.stringify(join(folder, `${name}.asked`))}, request.method + ' ' + request.url + '\\n');
        if (request.url === '/session' && !refusal && !existsSync(${JSON.stringify(join(folder, 'safari.pid'))})) {
          const safari = spawn(${JSON.stringify(safari)}, ['-e', 'setInterval(() => {}, 1000)', '--', '--automation'], { detached: true, stdio: 'ignore' });
          writeFileSync(${JSON.stringify(join(folder, 'safari.pid'))}, String(safari.pid));
        }
        if (${stuck} && request.url.startsWith('/session/')) return;
        const [status, value] = request.url === '/session' && refusal ? [500, refusal]
          : request.url === '/session' ? [200, { sessionId: 's1', capabilities: { browserVersion: '27.2' } }]
          : request.url === '/status' ? [200, { ready: true }] : [200, request.url.endsWith('/window') ? 'w1' : null];
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ value }));
      }).listen(Number(process.argv[3]), '127.0.0.1');
    `);
    return [process.execPath, file];
  };
  const safariOf = () => Number(readFileSync(join(folder, 'safari.pid'), 'utf8'));
  const askedOf = (name) => readFileSync(join(folder, `${name}.asked`), 'utf8').trim().split('\n');
  const runs = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  // The leave of whoever uses the computer, which these stand-ins need of nobody.
  beforeEach(() => {
    process.env.KONZILO_MAY_OPEN_SAFARI = '1';
  });
  // The stand-in for Safari is this file's own to end.
  afterEach(async () => {
    delete process.env.KONZILO_MAY_OPEN_SAFARI;
    if (!existsSync(join(folder, 'safari.pid'))) return;
    const pid = safariOf();
    process.kill(pid);
    while (runs(pid)) await new Promise((go) => { setTimeout(go, 20); });
    rmSync(join(folder, 'safari.pid'));
  });

  // Safari opens a window on the screen of whoever uses the computer.
  test('is not started without the leave of whoever uses the computer, given for that run', async () => {
    for (const leave of [undefined, '', '0', 'no']) {
      if (leave === undefined) delete process.env.KONZILO_MAY_OPEN_SAFARI;
      else process.env.KONZILO_MAY_OPEN_SAFARI = leave;
      await assert.rejects(startSafari({ driver: standIn('unasked'), safari }), (error) => error instanceof Waiting && /^the leave of whoever uses this computer/.test(error.message) && error.message.includes('KONZILO_MAY_OPEN_SAFARI=1') && !error.message.includes(GUIDE), String(leave));
      assert.equal(existsSync(join(folder, 'unasked.asked')), false, String(leave));
    }
  });

  // A person who opens Safari while the check's runs has their windows in that very process, and
  // nothing tells that from one with none of theirs.
  test('opens a session of its own, and ends it and the driver, but never Safari itself, and says that it stays', async () => {
    const said = [];
    const session = await startSafari({ driver: standIn('open'), safari, say: (line) => said.push(line) });
    assert.equal(session.browser.version(), '27.2');
    assert.deepEqual([runs(session.driver.pid), runs(safariOf())], [true, true]);
    assert.match(said.join('\n'), /leave Safari alone until/);
    await session.browser.close();
    assert.equal(askedOf('open').at(-1), 'DELETE /session/s1');
    assert.deepEqual([runs(session.driver.pid), runs(safariOf())], [false, true]);
    assert.match(said.at(-1), /Safari still runs, with no window of the check's/);
  });

  test('where a command is not answered in time, asks once for the session\'s end, ends the driver, and says what may stand on the screen', async () => {
    const said = [];
    await assert.rejects(startSafari({ driver: standIn('stuck', null, { stuck: true }), safari, within: 500, say: (line) => said.push(line) }), /did not answer GET \/window within 500 ms/);
    assert.deepEqual(askedOf('stuck').slice(-3), ['POST /session', 'GET /session/s1/window', 'DELETE /session/s1']);
    assert.equal(runs(safariOf()), true);
    assert.match(said.at(-1), /did not answer.*may still show the check's window.*Cancel/);
  });

  test('ends the session, and leaves no driver, where the run is stopped in the midst of it', async () => {
    const script = join(folder, 'the-run.mjs');
    writeFileSync(script, `
      const { startSafari } = await import(${JSON.stringify(new URL('../acceptance/installed/browsers.js', import.meta.url).href)});
      const { driver } = await startSafari(${JSON.stringify({ driver: standIn('stopped'), safari })});
      process.stdout.write(String(driver.pid));
      process.exit(3);
    `);
    const { status, stdout, stderr } = spawnSync(process.execPath, [script], { encoding: 'utf8', timeout: 10_000 });
    assert.equal(status, 3, stderr);
    assert.equal(askedOf('stopped').at(-1), 'DELETE /session/s1');
    for (let tries = 0; runs(Number(stdout)) && tries < 100; tries += 1) await new Promise((go) => { setTimeout(go, 20); });
    assert.deepEqual([runs(Number(stdout)), runs(safariOf())], [false, true]);
  });

  test('drives the Safari that an earlier check left running', async () => {
    await (await startSafari({ driver: standIn('earlier'), safari, say: () => {} })).browser.close();
    const left = safariOf();
    await (await startSafari({ driver: standIn('later'), safari, say: () => {} })).browser.close();
    assert.equal(safariOf(), left);
    assert.equal(askedOf('later').at(-1), 'DELETE /session/s1');
  });

  test('waits, and starts nothing, where the person\'s own Safari runs', async () => {
    const own = spawn(safari, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    try {
      await new Promise((go) => { own.once('spawn', go); });
      await assert.rejects(startSafari({ driver: standIn('beside'), safari }), (error) => error instanceof Waiting && error.message === `the person's own Safari, which runs, to be quit: bash ${GUIDE}`);
      assert.equal(existsSync(join(folder, 'beside.asked')), false);
      assert.equal(runs(own.pid), true);
    } finally {
      own.kill();
      await new Promise((go) => { own.once('exit', go); });
    }
  });

  // The words are Apple's own, as safaridriver of Safari 27 gives them.
  test('waits, naming the script, where its remote automation is not allowed', async () => {
    const driver = standIn('refused', { error: 'session not created', message: "Could not create a session: You must enable 'Allow remote automation' in the Developer section of Safari Settings to control Safari via WebDriver." });
    await assert.rejects(startSafari({ driver, safari }), (error) => error instanceof Waiting && error.message === `its remote automation to be allowed, once: bash ${GUIDE}`);
  });

  test('fails, and does not wait, where a session is refused for anything else', async () => {
    const driver = standIn('paired', { error: 'session not created', message: 'Could not create a session: The Safari instance is already paired with another WebDriver session.' });
    await assert.rejects(startSafari({ driver, safari }), (error) => !(error instanceof Waiting) && /already paired/.test(error.message));
  });

  test('fails where there is no driver to start', async () => {
    await assert.rejects(startSafari({ driver: [join(folder, 'none')], safari }), (error) => !(error instanceof Waiting) && /ENOENT/.test(error.message));
  });
});

// Safari's sign-in form is never touched, so its session is had by the form's own requests.
describe('a session of Forgejo\'s to hand over', () => {
  // A stand-in for Forgejo's sign-in: a password, then a code, the first of which it refuses.
  let forgejo;
  let origin;
  let asked;
  before(async () => {
    forgejo = createServer(async (request, response) => {
      const fields = Object.fromEntries(new URLSearchParams(Buffer.concat(await request.toArray()).toString()));
      const cookie = request.headers.cookie ?? '';
      asked.push([request.method, request.url, cookie, fields]);
      const answer = (status, headers = {}) => response.writeHead(status, headers).end();
      if (request.method === 'GET') return cookie.includes('session=whole') ? answer(303, { location: '/' }) : answer(200, { 'set-cookie': ['session=none; Path=/; HttpOnly; SameSite=Lax', 'csrf=x; Path=/'] });
      if (request.url === '/user/login') return fields.password === 'a password' ? answer(303, { location: '/user/two_factor', 'set-cookie': 'session=half; Path=/; HttpOnly; SameSite=Lax' }) : answer(200);
      return fields.passcode === '222222' ? answer(303, { location: '/', 'set-cookie': ['session=whole; Path=/; HttpOnly; Secure; SameSite=Lax', 'csrf=; Path=/; Max-Age=0'] }) : answer(200);
    });
    await new Promise((go) => { forgejo.listen(0, '127.0.0.1', go); });
    origin = `http://127.0.0.1:${forgejo.address().port}`;
  });
  after(() => forgejo.close());
  beforeEach(() => {
    asked = [];
  });

  test('is one signed in with both factors, as cookies a browser can be given', async () => {
    const codes = ['111111', '222222'];
    const cookies = await sessionOf(origin, { login: 'berit', password: 'a password', code: () => codes.shift() });
    assert.deepEqual(cookies, [{ name: 'session', value: 'whole', path: '/', httpOnly: true, secure: true, sameSite: 'Lax' }]);
    assert.deepEqual(asked.map(([method, url]) => `${method} ${url}`), ['GET /user/login', 'POST /user/login', 'POST /user/two_factor', 'POST /user/two_factor', 'GET /user/login']);
  });

  test('is none where Forgejo refuses the password, and the password is not told', async () => {
    await assert.rejects(sessionOf(origin, { login: 'berit', password: 'wrong words', code: () => '222222' }), (error) => /did not sign berit in/.test(error.message) && !error.message.includes('wrong words'));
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

  test('says of a browser that was handed its session that the sign-in form is not proved there', () => {
    assert.equal(toldOf([{ ...passed, name: 'Safari', version: '27.2', but: 'its session handed over, so that Forgejo\'s sign-in form is not proved there' }], 'https://example.org')[1], '  Safari 27.2: passed in 41 s, its session handed over, so that Forgejo\'s sign-in form is not proved there');
    assert.match(BROWSERS.safari.but, /sign-in form is not proved there/);
    assert.deepEqual([BROWSERS.chrome.but, BROWSERS.firefox.but], [undefined, undefined]);
  });

  test('says of Google Chrome for Testing that Google Chrome, in whose place it is, is not proved', () => {
    const { name, but } = BROWSERS.chrome.standIn;
    assert.equal(toldOf([{ ...passed, name, but, version: '152.0.7977.42' }], 'https://example.org')[1], '  Google Chrome for Testing 152.0.7977.42: passed in 41 s, in place of Google Chrome, which is not installed, so that Chrome as people have it, which updates itself, is not proved');
  });

  test('ends well only where every browser passed, and tells one that waits from one that failed', () => {
    assert.deepEqual([statusOf([passed]), statusOf([passed, waits]), statusOf([passed, waits, failed])], [0, 2, 1]);
    assert.deepEqual(STATUS, { passed: 0, failed: 1, waits: 2 });
    assert.equal(statusOf([]), 1, 'a run of none proves nothing');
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

  // The command as it is, on this Mac's own Safari, but where it would start a driver, or Docker for
  // a site, that is written down and refused.
  for (const args of [['--ready', 'safari'], ['safari']]) {
    test(`starts no driver, and makes no site, for \`${args.join(' ')}\` without the leave of whoever uses the computer`, { skip: process.platform === 'darwin' ? false : 'only a Mac has Safari' }, () => {
      const folder = mkdtempSync(join(tmpdir(), `konzilo-leave-${process.pid}-`));
      try {
        const started = join(folder, 'started');
        writeFileSync(join(folder, 'guard.mjs'), `
          import child from 'node:child_process';
          import { appendFileSync } from 'node:fs';
          import { syncBuiltinESMExports } from 'node:module';
          for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
            const real = child[name];
            child[name] = (program, ...rest) => {
              if (!/safaridriver|docker/.test(JSON.stringify([program, ...rest.filter(Array.isArray)]))) return real(program, ...rest);
              appendFileSync(${JSON.stringify(started)}, program + '\\n');
              throw new Error('refused: ' + program);
            };
          }
          syncBuiltinESMExports();
        `);
        const { status, stdout, stderr } = run(args, { NODE_OPTIONS: `--import=${join(folder, 'guard.mjs')}`, KONZILO_TURN_FOLDER: join(folder, 'turn'), KONZILO_TURN: '', KONZILO_MAY_OPEN_SAFARI: '' });
        assert.equal(existsSync(started) ? readFileSync(started, 'utf8') : '', '');
        assert.equal(status, 2, stderr);
        assert.match(stdout, /Safari [\d.]+: waits for the leave of whoever uses this computer/);
        assert.doesNotMatch(stdout, /ready-browsers/);
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    });
  }

  // An installed browser trusts what the computer trusts, and no check of a certificate is turned off.
  test('refuses a live copy whose certificates only given roots vouch for, before anything starts', () => {
    const folder = mkdtempSync(join(tmpdir(), `konzilo-copy-${process.pid}-`));
    try {
      const copy = join(folder, 'copy.json');
      writeFileSync(copy, JSON.stringify({
        name: 'site',
        origins: { site: 'https://example.org', admin: 'https://cms.example.org', git: 'https://git.cms.example.org', preview: 'https://preview.cms.example.org' },
        mailbox: 'http://127.0.0.1:4002',
        asOperator: ['ssh'],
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
