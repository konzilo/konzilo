// The gate record (scripts/gate-record.js): one file outside any clone, in the folder a setting
// names, each event added whole, and a line a killed run left cut passed over; and its commands,
// which say each open red, record what was found of a red and close it, and tell whether a red
// gate is settled in part on a commit.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { recordAt, recordPath } from '../scripts/gate-record.js';

const script = fileURLToPath(new URL('../scripts/gate-record.js', import.meta.url));

test('lies outside any clone, ~/.konzilo/gate-record.jsonl, unless the setting names another', () => {
  assert.equal(recordPath({}), join(homedir(), '.konzilo', 'gate-record.jsonl'));
  assert.equal(recordPath({ KONZILO_GATE_RECORD: '/somewhere/record.jsonl' }), '/somewhere/record.jsonl');
});

test('adds each event whole, with when, and passes over a line a killed run left cut', () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-gate-record-${process.pid}-`));
  try {
    const record = recordAt(join(folder, 'deeper', 'record.jsonl'));
    assert.deepEqual(record.events(), []);
    record.append({ kind: 'gate', gate: 'g1', commit: 'c1', mode: 'gate' });
    appendFileSync(record.path, '{"kind":"file","gate":"g1","fi');
    appendFileSync(record.path, '\n');
    record.append({ kind: 'file', gate: 'g1', file: 'acceptance/a.test.js', result: 'red', ms: 10 });
    const events = record.events();
    assert.equal(events.length, 2);
    assert.match(events[0].at, /^\d{4}-\d\d-\d\dT/);
    assert.equal(record.history().files['acceptance/a.test.js'].red.gate, 'g1');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('records what was found of a red, closes it, and says why a red gate is not settled in part', () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-gate-record-${process.pid}-`));
  const env = { ...process.env, KONZILO_GATE_RECORD: join(folder, 'record.jsonl') };
  const cli = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: folder, env, encoding: 'utf8' });
  try {
    execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: folder });
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '--quiet', '--allow-empty', '--message=first'], { cwd: folder });
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: folder, encoding: 'utf8' }).trim();
    const record = recordAt(env.KONZILO_GATE_RECORD);
    record.append({ kind: 'gate', gate: 'g1', commit, mode: 'gate' });
    record.append({ kind: 'select', gate: 'g1', identity: { node: 'v26.15.1', docker: '29.9.3' }, own: { 'acceptance/a.test.js': 'a1' }, selected: [{ file: 'acceptance/a.test.js', run: true, why: 'it has no pass' }] });
    record.append({ kind: 'file', gate: 'g1', file: 'acceptance/a.test.js', result: 'red', ms: 10 });
    record.append({ kind: 'end', gate: 'g1', outcome: 'red' });

    assert.match(cli().stdout, /acceptance\/a\.test\.js: an open red, which runs at every gate and keeps no pass, since g1 .*not yet looked into/);
    assert.equal(cli('look', 'acceptance/a.test.js', '--cause', 'everything').status, 2);
    assert.equal(cli('look', 'acceptance/a.test.js', '--cause', 'unexplained', '--issue', '#9001').status, 0);
    assert.match(cli().stdout, /found: unexplained, #9001/);

    const settle = cli('settle');
    assert.equal(settle.status, 1);
    assert.match(settle.stdout, /4\. NOT met: the checks on this machine have not passed/);
    assert.match(settle.stdout, /the gate stays red/);

    // A change to comments alone since the gate is none that a gate has to run; one of code is.
    const commitOf = (text) => {
      writeFileSync(join(folder, 'a.js'), text);
      execFileSync('git', ['add', '--all', 'a.js'], { cwd: folder });
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '--quiet', '--message=next'], { cwd: folder });
    };
    commitOf('// one\nexport const a = 1;\n');
    assert.match(cli('settle').stdout, /3\. NOT met: .*a\.js/);
    record.append({ kind: 'gate', gate: 'g2', commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: folder, encoding: 'utf8' }).trim(), mode: 'gate' });
    record.append({ kind: 'file', gate: 'g2', file: 'acceptance/a.test.js', result: 'red', ms: 10 });
    record.append({ kind: 'end', gate: 'g2', outcome: 'red' });
    commitOf('// two\nexport const a = 1;\n');
    assert.match(cli('settle').stdout, /3\. met: .*comments or layout alone in a\.js/);

    assert.equal(cli('close', 'acceptance/a.test.js').status, 2);
    assert.equal(cli('close', 'acceptance/a.test.js', '--because', 'the test waited for the wrong message').status, 0);
    assert.match(cli().stdout, /no open red/);
    assert.equal(record.history().files['acceptance/a.test.js'].red, null);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
