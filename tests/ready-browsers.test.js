// The guided script that makes a Mac's browsers ready for `npm run browsers`
// (scripts/ready-browsers.sh, ADR 0014), with stand-ins on its PATH for what it runs, `node`, which
// says whether a browser is ready, `open` and `sudo`: what it finds done it says and leaves alone,
// it asks for the rest only where the answer says that a person is waited for, and looks again, and
// at its end it says what is still to be done.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/ready-browsers.sh', import.meta.url));

describe('the guided script for the installed browsers', () => {
  let folder;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-ready-${process.pid}-`));
    mkdirSync(join(folder, 'bin'));
    // The script stands in a repository of its own here, whose packages are installed.
    mkdirSync(join(folder, 'core/scripts'), { recursive: true });
    mkdirSync(join(folder, 'core/node_modules/playwright-core'), { recursive: true });
    copyFileSync(script, join(folder, 'core/scripts/ready-browsers.sh'));
    // What a browser's answer is stands in a file with its name, one line for each time it is asked,
    // the last for good; `ready` without one. The Node the command runs on is said before it.
    standIn('node', `
      echo "node: the one it runs on"
      echo "$3 $KONZILO_MAY_OPEN_SAFARI" >> "$FOLDER/leaves"
      file="$FOLDER/$3"
      answer=ready
      if [ -e "$file" ]; then
        answer=$(head -n 1 "$file")
        if [ "$(wc -l < "$file")" -gt 1 ]; then tail -n +2 "$file" > "$file.next"; mv "$file.next" "$file"; fi
      fi
      printf '%b\\n' "$3 1.0: $answer"
      case "$answer" in ready*) exit 0;; waits*) exit 2;; *) exit 1;; esac`);
    for (const name of ['xdg-open', 'wslview', 'explorer.exe', 'open']) standIn(name, 'echo "open $*" >> "$FOLDER/ran"');
    standIn('sudo', 'echo "sudo $*" >> "$FOLDER/ran"');
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  const standIn = (name, line) => {
    writeFileSync(join(folder, 'bin', name), `#!/bin/sh\n${line}\n`);
    chmodSync(join(folder, 'bin', name), 0o755);
  };
  const answers = (name, ...lines) => writeFileSync(join(folder, name), `${lines.join('\n')}\n`);
  const INSTALL = 'waits for it to be installed: bash scripts/ready-browsers.sh';
  const ALLOW = 'waits for its remote automation to be allowed, once: bash scripts/ready-browsers.sh';
  const QUIT = "waits for the person's own Safari, which runs, to be quit: bash scripts/ready-browsers.sh";
  const run = ({ enters = 12, path = `${join(folder, 'bin')}:/usr/bin:/bin` } = {}) => {
    const { status, stdout, stderr } = spawnSync('bash', [join(folder, 'core/scripts/ready-browsers.sh')], { encoding: 'utf8', input: '\n'.repeat(enters), timeout: 20_000, env: { PATH: path, FOLDER: folder } });
    return { status, said: `${stdout}${stderr}`, ran: existsSync(join(folder, 'ran')) ? readFileSync(join(folder, 'ran'), 'utf8').trim().split('\n') : [] };
  };

  test('says of each browser that it is done, Safari\'s remote automation among it, opens nothing and asks for no password, where all are ready', () => {
    const { status, said, ran } = run();
    assert.deepEqual([status, ran], [0, []]);
    assert.equal(said.match(/Nothing to do/g).length, 3);
    assert.match(said, /remote automation is allowed already/);
    assert.match(said, /All three browsers are ready/);
  });

  test('allows Safari to be driven, and then finds it ready', () => {
    answers('safari', ALLOW, 'ready');
    const { status, said, ran } = run();
    assert.deepEqual([status, ran], [0, ['sudo safaridriver --enable']]);
    assert.match(said, /All three browsers are ready/);
  });

  test('opens the page of the browser that is missing, and names at its end what is still to be done', () => {
    answers('chrome', INSTALL);
    answers('safari', ALLOW);
    const { status, said, ran } = run();
    assert.deepEqual([status, ran], [2, ['open https://www.google.com/chrome/', 'sudo safaridriver --enable']]);
    assert.match(said, /under Developer.*Allow remote automation/s);
    assert.match(said, /Still to be done:\n.*Google Chrome.*\n.*Safari/);
  });

  test('gives Google Chrome for Testing as the other way where Google Chrome is missing, and takes it for ready', () => {
    answers('chrome', INSTALL, 'ready, in place of Google Chrome, which is not installed');
    answers('firefox', INSTALL, 'ready');
    const { status, said } = run();
    assert.equal(status, 0, said);
    assert.equal(said.match(/npx @puppeteer\/browsers install chrome@stable --path ~\/\.cache\/puppeteer/g).length, 1, 'said of Chrome alone');
    assert.match(said, /ready, in place of Google Chrome, which is not installed/);
    assert.match(said, /All three browsers are ready/);
  });

  test('opens Safari only once it has said so and the person has gone on, and gives that leave for Safari alone', () => {
    const { said } = run();
    assert.deepEqual(readFileSync(join(folder, 'leaves'), 'utf8').split('\n').slice(0, 3), ['chrome ', 'firefox ', 'safari 1']);
    assert.match(said, /Safari opens a window.*Leave it alone.*Press Enter to let it/s);
    rmSync(join(folder, 'leaves'));
    assert.equal(run({ enters: 1 }).status, 1);
    assert.deepEqual(readFileSync(join(folder, 'leaves'), 'utf8'), 'chrome \nfirefox \n', 'nobody answered, so that no leave was given');
  });

  // What is private, or written and not sent, is lost with the Safari that is quit.
  test('asks for the person\'s own Safari to be quit only once it has said what is lost, and looks again', () => {
    answers('safari', QUIT, 'ready');
    const { status, said, ran } = run();
    assert.deepEqual([status, ran], [0, []]);
    assert.ok(said.indexOf('private windows') > 0 && said.indexOf('private windows') < said.indexOf('⌘Q'), said);
  });

  // Neither an installation nor a password mends a browser that is there and does not start.
  for (const browser of ['chrome', 'firefox', 'safari']) {
    test(`stops with the whole answer, and asks for nothing, where ${browser} fails for anything else`, () => {
      answers(browser, 'browserType.launch: it ended at once\\nCall log:\\n  - its own words');
      const { status, said, ran } = run();
      assert.deepEqual([status, ran], [1, []]);
      assert.match(said, /it ended at once\n.*Call log:\n.*its own words/);
    });
  }

  test('stops before it asks anything where the repository\'s packages, or Node, are not there', () => {
    rmSync(join(folder, 'core/node_modules'), { recursive: true });
    assert.deepEqual([run().status, run().ran], [1, []]);
    assert.match(run().said, /npm ci/);
    mkdirSync(join(folder, 'core/node_modules/playwright-core'), { recursive: true });
    rmSync(join(folder, 'bin/node'));
    const { status, said } = run({ path: `${join(folder, 'bin')}:/usr/bin:/bin` });
    assert.equal(status, 1);
    assert.match(said, /no `node`/);
  });

  test('ends, and asks no browser again, where there is nobody to answer it', () => {
    answers('safari', QUIT);
    const { status, said } = run({ enters: 2 });
    assert.equal(status, 1);
    assert.match(said, /in a terminal/);
  });
});
