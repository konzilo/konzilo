// The gate's report folder (scripts/gate-report.js): a folder of its own for each run, outside
// any clone, in the folder a setting of the harness names; only the last thirty runs kept, a run
// still going never removed; and no run's report over five megabytes, its samples over three.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { givenRun, openRun, reportsFolder } from '../scripts/gate-report.js';

const folder = () => mkdtempSync(join(tmpdir(), `konzilo-gate-report-${process.pid}-`));

test('lies in a folder of no clone, ~/.konzilo/gate-reports, unless the setting names another', () => {
  assert.equal(reportsFolder({}), join(homedir(), '.konzilo', 'gate-reports'));
  assert.equal(reportsFolder({ KONZILO_GATE_REPORTS: '/somewhere/else' }), '/somewhere/else');
});

test('opens a folder for each run, named by its start, what ran and its process, with what it is', () => {
  const reports = folder();
  try {
    const run = openRun({ label: 'acceptance/compose.test.js', env: { KONZILO_GATE_REPORTS: reports }, now: new Date('2026-12-20T09:05:03Z'), facts: { commit: 'c4a1f3b6' } });
    assert.equal(run.path, join(reports, `20261220T090503Z-compose-${process.pid}`));
    assert.deepEqual(JSON.parse(readFileSync(join(run.path, 'run.json'), 'utf8')), { started: '2026-12-20T09:05:03.000Z', label: 'acceptance/compose.test.js', pid: process.pid, commit: 'c4a1f3b6' });
  } finally {
    rmSync(reports, { recursive: true, force: true });
  }
});

test('hands the run a gate opened to the files it runs, by the setting it gives them', () => {
  const reports = folder();
  try {
    const run = openRun({ label: 'gate', env: { KONZILO_GATE_REPORTS: reports } });
    const given = givenRun(run.env);
    assert.equal(given.path, run.path);
    given.mark({ mark: 'file', file: 'acceptance/compose.test.js' });
    assert.equal(JSON.parse(readFileSync(join(run.path, 'marks.jsonl'), 'utf8')).file, 'acceptance/compose.test.js');
    assert.equal(givenRun({}), null);
  } finally {
    rmSync(reports, { recursive: true, force: true });
  }
});

test('keeps the last thirty runs, and never one whose process still runs', () => {
  const reports = folder();
  try {
    // Forty runs of processes long gone, the oldest first, and one of this process, older still.
    const gone = 999_999;
    for (let at = 0; at < 40; at += 1) mkdirSync(join(reports, `202612${String(10 + Math.floor(at / 24)).padStart(2, '0')}T${String(at % 24).padStart(2, '0')}0000Z-gate-${gone}`));
    mkdirSync(join(reports, `20261201T000000Z-gate-${process.pid}`));
    // What is no run's is never touched.
    writeFileSync(join(reports, 'notes.txt'), 'kept\n');
    openRun({ label: 'gate', env: { KONZILO_GATE_REPORTS: reports }, now: new Date('2026-12-20T00:00:00Z') });
    const left = readdirSync(reports).sort();
    // Forty-two runs: the twelve oldest go, but the one of this process, which still runs.
    assert.equal(left.filter((name) => name.endsWith(`-${gone}`)).length, 29);
    assert.ok(left.includes(`20261201T000000Z-gate-${process.pid}`));
    assert.ok(left.includes('notes.txt'));
    assert.ok(!left.includes(`20261210T100000Z-gate-${gone}`));
    assert.ok(left.includes(`20261210T110000Z-gate-${gone}`));
  } finally {
    rmSync(reports, { recursive: true, force: true });
  }
});

test('writes nothing that would take a run over five megabytes, or its samples over three', () => {
  const reports = folder();
  try {
    const run = openRun({ label: 'gate', env: { KONZILO_GATE_REPORTS: reports } });
    const line = { padding: 'x'.repeat(100_000) };
    let samples = 0;
    while (run.append('samples.jsonl', line)) samples += 1;
    assert.ok(statSync(join(run.path, 'samples.jsonl')).size <= 3 * 1024 * 1024);
    assert.equal(samples, 31);
    let failures = 0;
    while (run.write(`failures/${failures}.json`, { padding: 'y'.repeat(400_000) })) failures += 1;
    const size = (path) => (statSync(path).isDirectory() ? readdirSync(path).reduce((sum, name) => sum + size(join(path, name)), 0) : statSync(path).size);
    assert.ok(size(run.path) <= 5 * 1024 * 1024, `${size(run.path)}`);
    assert.ok(failures >= 4);
    assert.ok(!existsSync(join(run.path, `failures/${failures}.json`)));
    // Something small still fits where something large did not.
    assert.equal(run.write('summary.json', { ok: true }), true);
  } finally {
    rmSync(reports, { recursive: true, force: true });
  }
});
