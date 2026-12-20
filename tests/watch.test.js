// What a job of a run is doing, told from its records (scripts/watch.js): a healthy long test
// apart from a run queued for the machine's turn, an agent waiting for an answer, an observer that
// stopped, a job that failed and one that is stuck, each with the next action and what stays
// blocked, and never a verdict from the time alone. Every record here is made up, in the shapes
// the gate report, the turn, a progress log and an agent's record have.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { agentAt, progressOf, queueOf, removalAsks, reportAt, turnLogAt, verdictOf } from '../scripts/watch.js';

const at = (clock) => Date.parse(`2026-12-20T${clock}Z`);
const eve = (clock) => Date.parse(`2026-12-19T${clock}Z`);
const MIN = 60_000;

test('calls a long test healthy while its report moves, though nothing else has said a word for an hour', () => {
  const verdict = verdictOf({
    at: at('15:40:00'),
    progress: [{ at: at('14:30:00'), what: 'holding the turn for the whole gate' }],
    job: { pid: 4242, alive: true },
    report: { started: at('13:50:00'), ended: null, outcome: null, last: at('15:39:30'), file: 'acceptance/compose.test.js', moving: true },
  });
  assert.equal(verdict.state, 'running');
  assert.equal(verdict.alert, false);
  assert.equal(verdict.last, at('15:39:30'));
  assert.match(verdict.what, /acceptance\/compose\.test\.js/);
  assert.match(verdict.next, /^nothing/);
});

test('calls a job stuck once nothing of it has moved for 15 minutes, its process alive and nothing it waits for, and stops nothing', () => {
  const verdict = verdictOf({
    at: at('15:40:00'),
    job: { pid: 4242, alive: true },
    report: { started: at('13:50:00'), ended: null, outcome: null, last: at('15:39:30'), lastMark: at('15:20:00'), file: 'acceptance/language-panes.test.js', moving: false },
  });
  assert.equal(verdict.state, 'stuck');
  assert.equal(verdict.alert, true);
  assert.equal(verdict.silent, 20 * MIN);
  assert.match(verdict.what, /acceptance\/language-panes\.test\.js/);
  assert.match(verdict.next, /never stop it for the time alone/);
  assert.doesNotMatch(verdict.next, /\bkill\b/);
});

test('keeps a job running, not stuck, until 15 minutes have passed without progress, or the minutes it is given', () => {
  const facts = { job: { pid: 7, alive: true }, progress: [{ at: at('10:00:00'), what: 'red test written' }] };
  assert.equal(verdictOf({ ...facts, at: at('10:14:59') }).state, 'running');
  assert.equal(verdictOf({ ...facts, at: at('10:15:00') }).state, 'stuck');
  assert.equal(verdictOf({ ...facts, at: at('10:05:00'), quiet: 5 * MIN }).state, 'stuck');
});

test('calls a run that waits for the turn queued, says who holds it and how many go first, and leaves it to take the turn by itself', () => {
  const verdict = verdictOf({
    at: at('12:18:00'),
    progress: [{ at: at('12:01:21'), what: 'focused check queued for the turn' }],
    queue: { place: 'waiting', ahead: 3, holder: { command: 'npm run acceptance -- acceptance/compose.test.js', worktree: '/work/350-358', since: at('12:06:13'), gone: false } },
    blocks: ['the release', 'the demo'],
  });
  assert.equal(verdict.state, 'queued');
  assert.equal(verdict.alert, false);
  assert.match(verdict.what, /npm run acceptance -- acceptance\/compose\.test\.js/);
  assert.match(verdict.what, /3 runs before it/);
  assert.match(verdict.next, /takes the turn by itself/);
  assert.deepEqual(verdict.blocked, ['the release', 'the demo']);
});

test('says of a queue whose holder has ended that the next run that looks releases it', () => {
  const verdict = verdictOf({
    at: at('12:18:00'),
    queue: { place: 'waiting', ahead: 1, holder: { command: 'npm run gate', worktree: '/work/package-350', since: at('11:00:00'), gone: true } },
  });
  assert.equal(verdict.state, 'queued');
  assert.match(verdict.next, /process is gone.*next run that looks releases it/);
});

test('calls an agent with a tool call open for 15 minutes and nothing after it awaiting input, names the command, and never answers for the person', () => {
  const verdict = verdictOf({
    at: at('03:00:00'),
    agent: {
      id: 'a4646f',
      last: eve('23:31:58'),
      open: [{ id: 'toolu_1', tool: 'Bash', command: 'mkdir -p /scratch/peek && cd /scratch/peek && rm -rf * && echo done', since: eve('23:31:58') }],
      background: [],
      ended: null,
    },
    blocks: ['the merge', 'the gate'],
  });
  assert.equal(verdict.state, 'awaiting input');
  assert.equal(verdict.alert, true);
  assert.match(verdict.what, /Bash/);
  assert.match(verdict.what, /rm -rf \*/);
  assert.match(verdict.next, /only the person at the session can answer it/);
  assert.match(verdict.next, /never answer it for them/);
  assert.match(verdict.next, /a wildcard/);
  assert.deepEqual(verdict.blocked, ['the merge', 'the gate']);
});

test('keeps an agent that waits on its own subagent running, not awaiting input', () => {
  const verdict = verdictOf({
    at: at('03:00:00'),
    agent: { id: 'o1', last: at('02:00:00'), open: [{ id: 'toolu_2', tool: 'Agent', command: null, since: at('02:00:00') }], background: [], ended: null },
  });
  assert.equal(verdict.state, 'running');
});

test('calls an agent that ended its turn before its report a lost observer, and resumes it without a second job', () => {
  const verdict = verdictOf({
    at: at('09:00:00'),
    progress: [{ at: at('08:10:00'), what: 'holding the turn' }],
    job: { pid: 9191, alive: true },
    agent: { id: 'a07cca', last: at('08:12:00'), open: [], background: [], ended: { at: at('08:12:00'), text: 'The acceptance file runs; the monitor will report when it ends.' } },
  });
  assert.equal(verdict.state, 'lost observer');
  assert.equal(verdict.alert, true);
  assert.match(verdict.next, /SendMessage to a07cca/);
  assert.match(verdict.next, /start no second job/);
  assert.match(verdict.next, /process 9191 still runs/);
});

test('calls an agent that ended its turn with a command of its own still in the background a lost observer, to stop that command or resume it', () => {
  const verdict = verdictOf({
    at: at('08:30:00'),
    agent: {
      id: 'a07cca',
      last: at('07:57:27'),
      open: [],
      background: [{ id: 'toolu_3', task: 'b77hr7fh4', command: 'until grep -q "^exit" /scratch/t258/test2.log; do sleep 20; done', since: at('07:56:32') }],
      ended: { at: at('07:57:27'), text: 'The ticket is built on its branch.' },
    },
  });
  assert.equal(verdict.state, 'lost observer');
  assert.match(verdict.what, /b77hr7fh4/);
  assert.match(verdict.next, /TaskStop b77hr7fh4/);
  assert.match(verdict.next, /SendMessage to a07cca/);
});

test('calls an agent that ended its turn after its report, with nothing of its own left running, done', () => {
  const verdict = verdictOf({
    at: at('10:00:00'),
    progress: [{ at: at('09:01:00'), what: 'reporting' }],
    agent: { id: 'a46', last: at('09:02:12'), open: [], background: [], ended: { at: at('09:02:12'), text: 'The report is built and committed.' } },
  });
  assert.equal(verdict.state, 'done');
  assert.equal(verdict.alert, false);
});

test('calls a job that ended red failed, and sends whoever looks to its failure reports before anything runs again', () => {
  const verdict = verdictOf({
    at: at('17:30:00'),
    job: { pid: 4242, alive: false },
    report: { folder: '/reports/20261220T135037Z-gate-4242', started: at('13:50:00'), ended: at('16:25:44'), outcome: 'failed', last: at('16:25:44'), file: null, moving: null },
    blocks: ['the release'],
  });
  assert.equal(verdict.state, 'failed');
  assert.equal(verdict.alert, true);
  assert.match(verdict.next, /\/reports\/20261220T135037Z-gate-4242\/failures/);
  assert.match(verdict.next, /gate-record\.js look/);
  assert.deepEqual(verdict.blocked, ['the release']);
});

test('calls a job whose process is gone with no end in its records failed, lost or stopped', () => {
  const verdict = verdictOf({ at: at('11:00:00'), job: { pid: 77, alive: false }, progress: [{ at: at('10:59:00'), what: 'holding the turn' }] });
  assert.equal(verdict.state, 'failed');
  assert.match(verdict.what, /gone/);
});

test('calls a job that ended well done, and leaves nothing blocked', () => {
  const verdict = verdictOf({ at: at('17:30:00'), job: { pid: 4242, alive: false, exit: 0 }, blocks: ['the release'] });
  assert.equal(verdict.state, 'done');
  assert.deepEqual(verdict.blocked, []);
});

test('puts an answer awaited before a job that ended, and an ended job before its place in the queue', () => {
  const agent = { id: 'x', last: at('01:00:00'), open: [{ id: 't', tool: 'Bash', command: 'rm -rf /scratch/a/*', since: at('01:00:00') }], background: [], ended: null };
  assert.equal(verdictOf({ at: at('02:00:00'), agent, job: { pid: 1, alive: false, exit: 1 } }).state, 'awaiting input');
  const queue = { place: 'waiting', ahead: 0, holder: { command: 'npm run gate', worktree: '/w', since: at('00:00:00'), gone: false } };
  assert.equal(verdictOf({ at: at('02:00:00'), queue, job: { pid: 1, alive: false, exit: 0 } }).state, 'done');
});

test('reads a progress log by its moments, in any offset, and passes over a line with none', () => {
  const lines = progressOf('2026-12-20T21:00:05+0100 started\nnot a progress line\n2026-12-20T20:30:00Z red test written\n2026-12-20T21:45:00+01:00 holding the turn\n');
  assert.deepEqual(lines, [
    { at: at('20:00:05'), what: 'started' },
    { at: at('20:30:00'), what: 'red test written' },
    { at: at('20:45:00'), what: 'holding the turn' },
  ]);
});

test('knows a removal that asks for approval from one that names one literal full path in a command of its own', () => {
  assert.equal(removalAsks('rm -rf /Users/me/.kntnt/run/scratch/363/trial-1'), null);
  assert.equal(removalAsks('rm /scratch/a.log && rm /scratch/b.log'), null);
  assert.equal(removalAsks('git status && ls /tmp'), null);
  assert.equal(removalAsks('cd /scratch/peek && rm -rf *'), 'a wildcard');
  assert.equal(removalAsks('rm -rf "$DIR"'), 'a variable or a command substitution');
  assert.equal(removalAsks('rm -rf $(mktemp -d)'), 'a variable or a command substitution');
  assert.equal(removalAsks('cd /scratch && rm -rf peek'), 'a `cd` before it');
  assert.equal(removalAsks('rm -rf peek'), 'a relative path');
  assert.equal(removalAsks('rm /scratch/a /scratch/b'), 'several paths in one command');
  assert.equal(removalAsks('find /scratch -name "*.log" -delete'), '`find -delete`');
});

// An agent's record, as Claude Code keeps it: one object a line, each with its moment.
const assistant = (moment, content, stop = 'tool_use') => ({ type: 'assistant', agentId: 'a07cca', timestamp: new Date(moment).toISOString(), message: { role: 'assistant', stop_reason: stop, content } });
const user = (moment, content) => ({ type: 'user', agentId: 'a07cca', timestamp: new Date(moment).toISOString(), message: { role: 'user', content } });
const call = (id, command) => ({ type: 'tool_use', id, name: 'Bash', input: { command } });
const result = (id, text) => ({ type: 'tool_result', tool_use_id: id, content: text });

test('reads from an agent\'s record the tool call still open at a moment, and nothing of what came after it', () => {
  const records = [
    { type: 'api-request', timestamp: new Date(eve('23:31:47')).toISOString() },
    assistant(eve('23:31:58'), [call('toolu_1', 'cd /scratch/peek && rm -rf *')]),
    user(at('08:30:30'), [result('toolu_1', 'done')]),
  ];
  const waiting = agentAt(records, at('03:00:00'));
  assert.equal(waiting.id, 'a07cca');
  assert.equal(waiting.last, eve('23:31:58'));
  assert.deepEqual(waiting.open, [{ id: 'toolu_1', tool: 'Bash', command: 'cd /scratch/peek && rm -rf *', since: eve('23:31:58') }]);
  assert.equal(waiting.ended, null);
  const answered = agentAt(records, at('08:31:00'));
  assert.deepEqual(answered.open, []);
  assert.equal(answered.last, at('08:30:30'));
});

test('reads a command moved to the background as running until its notification comes, and a turn ended with its text', () => {
  const records = [
    assistant(at('07:53:32'), [call('toolu_3', 'until grep -q "^exit" /scratch/t258/test2.log; do sleep 20; done')]),
    user(at('07:56:32'), [result('toolu_3', 'Command was moved to the background (ID: b77hr7fh4) after running for 180s. You will be notified when it completes.')]),
    assistant(at('07:57:16'), [{ type: 'thinking', thinking: '' }], 'end_turn'),
    assistant(at('07:57:27'), [{ type: 'text', text: 'The ticket is built.' }], 'end_turn'),
    user(at('13:53:59'), '<task-notification>\n<task-id>b77hr7fh4</task-id>\n<status>failed</status>\n</task-notification>'),
  ];
  const left = agentAt(records, at('08:30:00'));
  assert.deepEqual(left.background, [{ id: 'toolu_3', task: 'b77hr7fh4', command: 'until grep -q "^exit" /scratch/t258/test2.log; do sleep 20; done', since: at('07:53:32') }]);
  assert.deepEqual(left.ended, { at: at('07:57:27'), text: 'The ticket is built.' });
  assert.equal(left.last, at('07:57:27'));
  const told = agentAt([...records.slice(0, 2), { type: 'attachment', timestamp: new Date(at('07:57:00')).toISOString(), attachment: { type: 'queued_command', prompt: '<task-notification>\n<task-id>b77hr7fh4</task-id>\n<status>completed</status>\n</task-notification>' } }], at('08:30:00'));
  assert.deepEqual(told.background, [], 'an attachment tells the end too');
  const notified = agentAt(records, at('14:00:00'));
  assert.deepEqual(notified.background, []);
  assert.equal(notified.ended, null);
});

// A gate report as the gate writes it, with a sample each half minute.
const sample = (moment, file, cpu) => ({ at: new Date(moment).toISOString(), why: 'interval', phase: 'acceptance', file, rates: { cpu } });
const report = {
  folder: '/reports/20261220T135037Z-gate-4242',
  run: { started: '2026-12-20T13:50:37.365Z', label: 'gate', pid: 4242, commit: '004e1493', ended: '2026-12-20T16:25:44.039Z', outcome: 'passed' },
  marks: [{ at: '2026-12-20T13:50:37.725Z', mark: 'phase', name: 'clone' }, { at: '2026-12-20T15:20:00.000Z', mark: 'site', step: 'made' }],
  samples: [sample(at('15:30:00'), 'acceptance/compose.test.js', { node: 0.2, 'docker-vm': 1.1 }), sample(at('15:39:30'), 'acceptance/compose.test.js', { node: 0, 'docker-vm': 0.01 })],
};

test('reads a gate report as it stood at a moment: begun, not yet ended, its last mark and whether anything moved in the quiet minutes', () => {
  assert.deepEqual(reportAt(report, at('15:40:00')), {
    folder: '/reports/20261220T135037Z-gate-4242', pid: 4242, started: Date.parse(report.run.started), ended: null, outcome: null,
    last: at('15:39:30'), lastMark: at('15:20:00'), file: 'acceptance/compose.test.js', moving: true,
  });
  assert.equal(reportAt(report, at('15:50:00')).moving, false, 'its one busy sample is past the quiet minutes');
  assert.equal(reportAt(report, at('15:50:00'), { quiet: 25 * MIN }).moving, true);
  const after = reportAt(report, at('17:00:00'));
  assert.equal(after.ended, Date.parse(report.run.ended));
  assert.equal(after.outcome, 'passed');
  assert.equal(reportAt({ ...report, samples: [] }, at('15:40:00')).moving, null, 'no sample says nothing either way');
});

// The turn's folder, as scripts/turn.js keeps it: a ticket for each run that holds it or waits.
const ticket = (number, id, run) => ({ name: `ticket-${String(number).padStart(9, '0')}-${id}.json`, record: { id, start: '', ...run } });

test('finds a run\'s place in the turn by its process or its worktree, with the holder and how many go before it', () => {
  const entries = [
    ticket(3, '303-a', { pid: 303, worktree: '/work/350-375', command: 'npm run acceptance -- acceptance/x.test.js', queued: '2026-12-20T12:00:00.000Z', since: null }),
    ticket(1, '101-a', { pid: 101, worktree: '/work/350-358', command: 'npm run acceptance -- acceptance/compose.test.js', queued: '2026-12-20T11:58:00.000Z', since: '2026-12-20T12:06:13.000Z' }),
    ticket(2, '202-a', { pid: 202, worktree: '/work/350-374', command: 'npm run gate -- --short acceptance/sources.test.js', queued: '2026-12-20T11:59:00.000Z', since: null }),
  ];
  const alive = ({ pid }) => pid !== 101;
  assert.deepEqual(queueOf(entries, { alive, pid: 303 }), {
    place: 'waiting', ahead: 2,
    holder: { command: 'npm run acceptance -- acceptance/compose.test.js', worktree: '/work/350-358', since: at('12:06:13'), gone: true },
  });
  assert.deepEqual(queueOf(entries, { alive, worktree: '/work/350-358' }), { place: 'holding', ahead: 0, holder: null });
  assert.equal(queueOf(entries, { alive, worktree: '/work/350-375/' }).place, 'waiting', 'a worktree named with its slash at the end, as the turn names it');
  assert.equal(queueOf(entries, { alive, pid: 999 }), null);
});

test('replays a turn\'s log line by line from the moment its wait began', () => {
  const log = [
    "turn: waiting: the turn on this machine is held by 'npm run acceptance -- acceptance/field.test.js' in /work/148-334 since 2026-12-20 12:58:48 (process 74444); 7 more runs wait before this one",
    "turn: still waiting after 16 min: the turn is held by 'npm run gate -- --short acceptance/lock.test.js' in /work/148-333 since 2026-12-20 12:11 UTC (process 31466); 2 more runs wait before this one",
    "turn: still waiting after 19 min: the turn is held by 'npm run gate' in /work/148-346 since 2026-12-20 12:19 UTC (process 24840, which has ended, though one process it started still runs); one more run waits before this one",
    'turn: the turn is free, and taken after 24 min',
  ].join('\n');
  const from = at('12:01:23');
  assert.deepEqual(turnLogAt(log, { from, at: at('12:05:00') }), { place: 'waiting', ahead: 8, holder: { command: 'npm run acceptance -- acceptance/field.test.js', worktree: '/work/148-334', since: null, gone: false } });
  assert.deepEqual(turnLogAt(log, { from, at: at('12:18:00') }), { place: 'waiting', ahead: 3, holder: { command: 'npm run gate -- --short acceptance/lock.test.js', worktree: '/work/148-333', since: at('12:11:00'), gone: false } });
  assert.equal(turnLogAt(log, { from, at: at('12:21:00') }).holder.gone, true);
  assert.deepEqual(turnLogAt(log, { from, at: at('12:30:00') }), { place: 'holding', ahead: 0, holder: null });
  assert.equal(turnLogAt(log, { from, at: at('12:00:00') }), null);
});
