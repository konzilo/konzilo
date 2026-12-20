#!/usr/bin/env node
// What a job of a run is doing now, told from the records it and its observer leave, so that a
// run left alone neither waits for hours on silence nor stops work that is healthy: a progress
// log, a line `<moment> <what>` at each step that matters; the job's process; its gate report
// (scripts/gate-report.js), whose samples say whether anything of it moves; its place in the
// machine's turn (scripts/turn.js); and the record of the agent that watches it, one JSON object a
// line, as Claude Code keeps a session's or a subagent's.
//
// A job is checked once 15 minutes have passed without progress, and is then one of
//
//   running          it moves: progress within the quiet minutes, or its report's samples busy
//   queued           it waits for the turn, which it takes by itself once the runs before it end
//   awaiting input   its agent has had a tool call open with nothing after it, which only the
//                    person at the session can answer
//   lost observer    its agent ended its turn before its report, or with a command of its own
//                    still running in the background, so that nobody reads what comes
//   failed           it ended red, or its process is gone with no end in its records
//   stuck            its process lives, it waits for nothing, and nothing of it moves
//   done             it ended well, and its agent, if any, has reported
//
// each with the exact next action and what stays blocked meanwhile. A verdict never comes from the
// time alone, and the next action never stops a job that moves: a long test is healthy while its
// report moves. Everything is read, nothing is changed: a lost monitor is taken up again by
// running this once more against the same records, and no second job is started.
//
//   node scripts/watch.js [--progress <log>] [--log <file>] [--pid <pid>] [--report <folder>|latest]
//                         [--agent <record.jsonl>] [--worktree <path>] [--blocks <what>]…
//                         [--quiet <minutes>] [--wait <seconds>]
//                         [--at <moment> [--turn-log <file> --turn-log-from <moment>]]
//
// --at replays the records as they stood at that moment, reading no process of the machine. --wait
// looks again every ten seconds until the job needs a look or has ended, or the seconds have
// passed, so that a watch in the foreground always ends. It exits 0 where nothing is to be done,
// running, queued or done; 3 where someone must look, awaiting input, lost observer, stuck or
// failed; and 2 where it was used wrongly.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { reportsFolder } from './gate-report.js';
import { shownAt } from './moment.js';
import { folderOf, MACHINE } from './turn.js';

export const QUIET = 15 * 60_000;

// The states that ask someone to look.
const ALERTS = new Set(['awaiting input', 'lost observer', 'stuck', 'failed']);

// Tools an agent waits in for its own work, which may take long with nothing asked of anyone.
const OWN_WORK = new Set(['Agent', 'Task']);

const minutes = (ms) => {
  const whole = Math.round(ms / 60_000);
  return whole < 60 ? `${whole} min` : `${Math.floor(whole / 60)} h ${whole % 60} min`;
};
const short = (command, length = 120) => {
  const line = String(command ?? '').replace(/\s+/g, ' ').trim();
  return line.length > length ? `${line.slice(0, length - 1)}…` : line;
};
const latest = (...moments) => {
  const known = moments.flat().filter((moment) => Number.isFinite(moment));
  return known.length === 0 ? null : Math.max(...known);
};

// Why removing by `command` asks the person at the session for approval, or null where it names
// each path in full, as literal text, in a command of its own: a wildcard, a variable or a
// command substitution, a relative path, several paths at once, a `cd` before it, or `find
// -delete`.
export function removalAsks(command) {
  const text = String(command ?? '');
  if (/\bfind\b[^|;&]*\s-delete\b/.test(text)) return '`find -delete`';
  const parts = text.split(/&&|\|\||;|\||\n/).map((part) => part.trim()).filter(Boolean);
  let moved = false;
  for (const part of parts) {
    const words = part.split(/\s+/);
    while (['sudo', 'command', 'builtin'].includes(words[0])) words.shift();
    if (words[0] === 'cd' || words[0] === 'pushd') {
      moved = true;
      continue;
    }
    if (!['rm', 'rmdir', 'unlink'].includes(words[0])) continue;
    const paths = words.slice(1).filter((word) => !word.startsWith('-'));
    if (paths.some((path) => /[*?[\]{}]/.test(path))) return 'a wildcard';
    if (paths.some((path) => /\$|`/.test(path))) return 'a variable or a command substitution';
    if (moved) return 'a `cd` before it';
    if (paths.some((path) => !path.replace(/^["']|["']$/g, '').startsWith('/'))) return 'a relative path';
    if (paths.length > 1) return 'several paths in one command';
  }
  return null;
}

// A moment as a progress line writes it, `date '+%Y-%m-%dT%H:%M:%S%z'`, or in any ISO 8601 offset.
const momentOf = (text) => Date.parse(text.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));

// The lines of a progress log, `<moment> <what>`, in their order: [{ at, what }]. A line that
// begins with no moment is passed over.
export function progressOf(text) {
  const lines = [];
  for (const line of String(text ?? '').split('\n')) {
    const [, moment, what] = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\s+(.*)$/.exec(line.trim()) ?? [];
    if (moment && Number.isFinite(momentOf(moment))) lines.push({ at: momentOf(moment), what: what.trim() });
  }
  return lines;
}

const textOf = (content) => (typeof content === 'string' ? content : (content ?? []).map((part) => (typeof part === 'string' ? part : part?.text ?? (typeof part?.content === 'string' ? part.content : textOf(part?.content)))).join('\n'));

// An agent's record as it stood at `at`, its records one object each, as Claude Code writes them:
// { id, last, open, background, ended }. `last` is the moment of its latest message or tool
// result; `open` the tool calls with no result yet, [{ id, tool, command, since }]; `background`
// the commands it moved to the background with no notification of their end yet, [{ id, task,
// command, since }], whose end may be told in a message or an attachment of its own; `ended` its
// turn's end, { at, text }, where its latest message ended its turn with no call open, else null.
export function agentAt(records, at) {
  const open = new Map();
  const background = new Map();
  let id = null;
  let last = null;
  let ended = null;
  for (const record of records) {
    const moment = Date.parse(record?.timestamp);
    if (!Number.isFinite(moment) || moment > at) continue;
    // A notice of a background command's end may come as an attachment of its own.
    if (record.type === 'attachment') {
      for (const [, task] of textOf(record.attachment?.prompt ?? record.attachment?.content).matchAll(/<task-id>(\w+)<\/task-id>/g)) background.delete(task);
      continue;
    }
    if (record.type !== 'user' && record.type !== 'assistant') continue;
    id ??= record.agentId ?? record.sessionId ?? null;
    last = moment;
    const content = record.message?.content;
    if (record.type === 'assistant') {
      for (const part of Array.isArray(content) ? content : []) {
        if (part?.type === 'tool_use') open.set(part.id, { id: part.id, tool: part.name, command: part.input?.command ?? null, since: moment });
      }
      const text = textOf((Array.isArray(content) ? content : []).filter((part) => part?.type === 'text'));
      ended = record.message?.stop_reason === 'end_turn' && open.size === 0 ? { at: moment, text: text || ended?.text || '' } : null;
      continue;
    }
    ended = null;
    for (const part of Array.isArray(content) ? content : []) {
      if (part?.type !== 'tool_result' || !open.has(part.tool_use_id)) continue;
      const call = open.get(part.tool_use_id);
      open.delete(part.tool_use_id);
      const [, task] = /(?:moved to the background|running in background) \(?ID:? (\w+)\)?/i.exec(textOf(part.content)) ?? [];
      if (task) background.set(task, { id: call.id, task, command: call.command, since: call.since });
    }
    for (const [, task] of textOf(content).matchAll(/<task-id>(\w+)<\/task-id>/g)) background.delete(task);
  }
  return { id, last, open: [...open.values()], background: [...background.values()], ended };
}

// Whether anything of a run moved in a sample: its Node processes or Docker's machine at work, by
// the share of a processor the sampler reads, as its heartbeat tells stillness (scripts/gate-sampler.js).
const busy = (sample) => (sample?.rates?.cpu?.node ?? 0) >= 0.01 || (sample?.rates?.cpu?.['docker-vm'] ?? 0) >= 0.05;

// A gate report, { folder, run, samples, marks }, as it stood at `at`: { folder, pid, started,
// ended, outcome, last, lastMark, file, moving }. `last` is its latest sample's moment and `file`
// the file it ran; `moving` whether a sample within the quiet minutes found it at work, or null
// where none was taken in them.
export function reportAt({ folder = null, run = {}, samples = [], marks = [] }, at, { quiet = QUIET } = {}) {
  const until = (list) => list.filter((entry) => Date.parse(entry.at) <= at);
  const taken = until(samples);
  const marked = until(marks);
  const ended = run.ended && Date.parse(run.ended) <= at ? Date.parse(run.ended) : null;
  const recent = taken.filter((entry) => at - Date.parse(entry.at) < quiet);
  return {
    folder,
    pid: run.pid ?? null,
    started: run.started ? Date.parse(run.started) : null,
    ended,
    outcome: ended === null ? null : run.outcome ?? null,
    last: taken.length > 0 ? Date.parse(taken.at(-1).at) : null,
    lastMark: marked.length > 0 ? Date.parse(marked.at(-1).at) : null,
    file: taken.at(-1)?.file ?? null,
    moving: recent.length === 0 ? null : recent.some(busy),
  };
}

const holderOf = (run, gone) => ({ command: run.command, worktree: run.worktree, since: Date.parse(run.since ?? run.queued), gone });

// A run's place in the turn, from the turn folder's tickets, [{ name, record }], found by its
// process `pid` or its `worktree`, with `alive(record)` telling whether a ticket's process runs:
// { place, ahead, holder }, `place` 'holding' or 'waiting', or null where it is in no ticket.
// Read only: a ticket whose process is gone is named so, and left for the turn to release.
export function queueOf(entries, { alive, pid = null, worktree = null }) {
  const tickets = entries.filter(({ name }) => /^ticket-\d{9}-.+\.json$/.test(name)).sort((a, b) => (a.name < b.name ? -1 : 1));
  const bare = (path) => String(path ?? '').replace(/\/+$/, '');
  const index = tickets.findIndex(({ record }) => (pid !== null ? record.pid === pid : bare(record.worktree) === bare(worktree)));
  if (index === -1) return null;
  if (tickets[index].record.since) return { place: 'holding', ahead: 0, holder: null };
  const ahead = tickets.slice(0, index);
  const first = ahead.find(({ record }) => record.since) ?? ahead[0];
  return { place: 'waiting', ahead: ahead.length, holder: first ? holderOf(first.record, !alive(first.record)) : null };
}

// The lines a run waiting for the turn says (scripts/turn.js), replayed from `from`, the moment
// its wait began, to `at`: its place then, as queueOf() gives it, or null before the first line.
export function turnLogAt(text, { from, at }) {
  let place = null;
  for (const line of String(text ?? '').split('\n')) {
    const waited = /^turn: still waiting after (?:(\d+) h )?(\d+) min/.exec(line);
    const taken = /^turn: the turn is free, and taken after (?:(\d+) h )?(\d+) min/.exec(line);
    const first = /^turn: waiting:/.test(line);
    if (!waited && !taken && !first) continue;
    const [, hours = 0, mins = 0] = waited ?? taken ?? [];
    if (from + (Number(hours) * 60 + Number(mins)) * 60_000 > at) break;
    if (taken) {
      place = { place: 'holding', ahead: 0, holder: null };
      continue;
    }
    const [, command, worktree, since, gone] = /held by '(.*)' in (\S+) since (.+?) \(process \d+(, which has ended)?/.exec(line) ?? [];
    const [, one, more] = /; (?:(one) more run waits|(\d+) more runs wait) before this one/.exec(line) ?? [];
    const utc = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) UTC$/.exec(since ?? '');
    place = {
      place: 'waiting',
      ahead: 1 + (one ? 1 : Number(more ?? 0)),
      holder: command ? { command, worktree, since: utc ? Date.parse(`${utc[1]}T${utc[2]}:00Z`) : null, gone: Boolean(gone) } : null,
    };
  }
  return place;
}

// What the job is doing as of `at`, from what its records say:
//
//   progress  its progress lines, [{ at, what }]
//   job       its process, { pid, alive, exit }: `alive` null where it cannot be told, `exit` its
//             status where its log ends with it
//   report    its gate report as of `at` (reportAt()): { folder, started, ended, outcome, last,
//             lastMark, file, moving }
//   queue     its place in the turn (queueOf(), turnLogAt()): { place, ahead, holder }
//   agent     its agent's record as of `at` (agentAt()): { id, last, open, background, ended }
//   blocks    what waits on it
//
// { state, alert, what, next, blocked, last, silent }: `last` the moment of its latest progress,
// `silent` how long since.
export function verdictOf({ at, quiet = QUIET, progress = [], job = null, report = null, queue = null, agent = null, blocks = [] }) {
  const lastProgress = progress.length > 0 ? progress.at(-1) : null;
  const open = (agent?.open ?? []).filter((call) => !OWN_WORK.has(call.tool));
  const waitingOn = (agent?.open ?? []).filter((call) => OWN_WORK.has(call.tool));
  const last = latest(progress.map((line) => line.at), report?.lastMark, report?.moving ? report?.last : null, agent?.last, waitingOn.length > 0 ? at : null);
  const silent = last === null ? null : at - last;
  const quietFor = silent === null || silent >= quiet;
  const ended = report?.ended ?? null;
  const exit = job?.exit ?? (report?.outcome ? (report.outcome === 'passed' ? 0 : 1) : null);
  const gone = job?.alive === false || ended !== null;
  const reported = /\breport(ing|ed)?\b/i.test(lastProgress?.what ?? '') || (progress.length === 0 && Boolean(agent?.ended?.text));
  const verdict = (state, what, next) => ({
    state,
    alert: ALERTS.has(state),
    what,
    next,
    blocked: state === 'done' ? [] : blocks,
    last,
    silent,
  });
  const jobIs = () => {
    if (job?.alive === true) return `its job's process ${job.pid} still runs`;
    if (gone) return `its job ended${ended ? ` at ${shownAt(ended)}` : ''}${exit === null ? '' : exit === 0 ? ', passed' : ', red'}: its log and report hold the result`;
    return null;
  };

  // An agent with a tool call open, and nothing after it, for the quiet minutes.
  const asked = open.find((call) => at - call.since >= quiet && (agent.last ?? call.since) <= call.since);
  if (asked) {
    const why = asked.command ? removalAsks(asked.command) : null;
    return verdict(
      'awaiting input',
      `${agent.id ?? 'the agent'} has waited ${minutes(at - asked.since)} for an answer to its ${asked.tool} call, since ${shownAt(asked.since)}${asked.command ? `: ${short(asked.command)}` : ''}`,
      `only the person at the session can answer it: alert them, and never answer it for them${why ? `; the command removes by ${why}, which asks for approval, and once it is answered each removal is written as one literal full path in a command of its own` : ''}; work that does not wait on it goes on`,
    );
  }

  // An agent that ended its turn, before its report or with a command of its own still running.
  if (agent?.ended) {
    const resume = `resume it with SendMessage to ${agent.id ?? 'its ID'}, saying where it was`;
    const [left] = agent.background ?? [];
    if (left) {
      return verdict(
        'lost observer',
        `${agent.id ?? 'the agent'} ended its turn at ${shownAt(agent.ended.at)} while a command of its own, ${left.task ?? left.id}, has run in the background since ${shownAt(left.since)}: ${short(left.command)}`,
        `where its work is reported, stop that command (TaskStop ${left.task ?? left.id}, or its shell by the pid that ps -Ao pid,ppid,etime,command names); else ${resume}; start no second job`,
      );
    }
    if (!reported) {
      const its = jobIs();
      return verdict(
        'lost observer',
        `${agent.id ?? 'the agent'} ended its turn at ${shownAt(agent.ended.at)} without its report${lastProgress ? `, its last progress ${shownAt(lastProgress.at)}: ${lastProgress.what}` : ''}`,
        `${resume}; start no second job${its ? `: ${its}` : ''}`,
      );
    }
    if (!gone || exit === 0) return verdict('done', `${agent.id ?? 'the agent'} reported at ${shownAt(agent.ended.at)}`, 'nothing: its report is in');
  }

  // A job that has ended.
  if (gone) {
    if (exit === 0) return verdict('done', `it ended${ended ? ` at ${shownAt(ended)}` : ''}, passed`, 'nothing: it ended well');
    const where = report?.folder ? `its failure reports in ${report.folder}/failures and ` : '';
    const what = exit === null && !report?.outcome
      ? `its process${job?.pid ? ` ${job.pid}` : ''} is gone with no end in its records: lost to the machine or stopped`
      : `it ended${ended ? ` at ${shownAt(ended)}` : ''}, ${report?.outcome ?? `exit ${exit}`}`;
    return verdict('failed', what, `read ${where}its log's last lines before running anything again, and record what is found, node scripts/gate-record.js look <file> --cause test|machine|product|unexplained`);
  }

  // A run that waits for the machine's turn.
  if (queue?.place === 'waiting') {
    const holder = queue.holder;
    const before = queue.ahead === 1 ? 'one run before it' : `${queue.ahead} runs before it`;
    return verdict(
      'queued',
      `it waits for the turn${holder ? `, held by '${holder.command}' in ${holder.worktree}${holder.since ? ` since ${shownAt(holder.since)}` : ''}` : ''}, ${before}`,
      `nothing: it takes the turn by itself once the runs before it end, and work that needs no turn goes on${holder?.gone ? "; the holder's process is gone, and the next run that looks releases it" : ''}`,
    );
  }

  // A job that moves, or has moved within the quiet minutes.
  if (!quietFor) {
    const busy = report?.moving && report.file ? `${report.file} runs, its processes busy at ${shownAt(report.last)}` : null;
    const said = lastProgress ? `last progress ${shownAt(lastProgress.at)}: ${lastProgress.what}` : null;
    return verdict('running', busy ?? said ?? `it moved ${minutes(silent)} ago`, `nothing: look again within ${minutes(quiet)}`);
  }

  // Silence for the quiet minutes, with nothing it waits for.
  const where = report?.folder ? `${report.folder}/samples.jsonl and heartbeat.json, ` : '';
  return verdict(
    'stuck',
    `no progress for ${silent === null ? 'as long as its records go back' : minutes(silent)}, waiting neither for the turn nor for an answer${job?.alive ? `, its process ${job.pid} alive` : ''}${report?.file ? `, ${report.file} running and nothing of it moving` : ''}`,
    `look at what it runs now: its log's last lines, ${where}the processes under it (ps -o pid,etime,command -g ${job?.pid ?? '<pid>'}); then alert; never stop it for the time alone`,
  );
}

// Reading the records, for the command below.

const readText = (path) => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
};
const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
};
const readLines = (path) => (readText(path) ?? '').split('\n').filter(Boolean).flatMap((line) => {
  try {
    return [JSON.parse(line)];
  } catch {
    return [];
  }
});

// A gate report's folder as reportAt() reads it.
export const readReport = (folder) => ({ folder, run: readJson(join(folder, 'run.json')) ?? {}, samples: readLines(join(folder, 'samples.jsonl')), marks: readLines(join(folder, 'marks.jsonl')) });

// The newest gate report whose run has not ended, else the newest, so that a watch lost with its
// observer finds the run again without starting another.
export function latestReport(folder = reportsFolder()) {
  let names = [];
  try {
    names = readdirSync(folder).filter((name) => /^\d{8}T\d{6}Z-/.test(name)).sort();
  } catch {
    return null;
  }
  const going = names.filter((name) => !readJson(join(folder, name, 'run.json'))?.ended);
  const name = going.at(-1) ?? names.at(-1);
  return name ? join(folder, name) : null;
}

// The turn folder's tickets, read and never changed.
const ticketsIn = (folder) => {
  try {
    return readdirSync(folder).filter((name) => name.startsWith('ticket-')).map((name) => ({ name, record: readJson(join(folder, name)) })).filter(({ record }) => record);
  } catch {
    return [];
  }
};

const alivePid = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

const USAGE = 'usage: node scripts/watch.js [--progress <log>] [--log <file>] [--pid <pid>] [--report <folder>|latest] [--agent <record.jsonl>] [--worktree <path>] [--blocks <what>]… [--quiet <minutes>] [--wait <seconds>] [--at <moment> [--turn-log <file> --turn-log-from <moment>]]';

// The command's options, or { usage } where they are wrong.
export function watchOptions(args) {
  const options = { blocks: [] };
  const single = { '--progress': 'progress', '--log': 'log', '--pid': 'pid', '--report': 'report', '--agent': 'agent', '--worktree': 'worktree', '--quiet': 'quiet', '--wait': 'wait', '--at': 'at', '--turn-log': 'turnLog', '--turn-log-from': 'turnLogFrom' };
  for (let index = 0; index < args.length; index += 1) {
    const [arg, value] = [args[index], args[index + 1]];
    if (arg !== '--blocks' && !single[arg]) return { usage: `no option ${arg}: ${USAGE}` };
    if (value === undefined || value.startsWith('--')) return { usage: `${arg} needs a value: ${USAGE}` };
    if (arg === '--blocks') options.blocks.push(value);
    else options[single[arg]] = value;
    index += 1;
  }
  for (const [key, check] of [['pid', Number.isInteger], ['quiet', (n) => n > 0], ['wait', (n) => n >= 0]]) {
    if (options[key] === undefined) continue;
    options[key] = Number(options[key]);
    if (!check(options[key])) return { usage: `--${key} takes a number: ${USAGE}` };
  }
  for (const key of ['at', 'turnLogFrom']) {
    if (options[key] === undefined) continue;
    options[key] = momentOf(options[key]);
    if (!Number.isFinite(options[key])) return { usage: `--${key === 'at' ? 'at' : 'turn-log-from'} takes a moment, such as 2026-12-20T15:40:00Z: ${USAGE}` };
  }
  if (Boolean(options.turnLog) !== Boolean(options.turnLogFrom) || (options.turnLog && options.at === undefined)) return { usage: `--turn-log goes with --turn-log-from and --at: ${USAGE}` };
  if (!['progress', 'log', 'pid', 'report', 'agent', 'worktree'].some((key) => options[key] !== undefined)) return { usage: `name the job by at least one of its records: ${USAGE}` };
  return options;
}

// What the records say at `at`, read now, or as they stood then where `replay` says so, when no
// process of the machine is read.
export function factsOf(options, { at, replay }) {
  const quiet = (options.quiet ?? 15) * 60_000;
  const until = (lines) => lines.filter((line) => line.at <= at);
  const progress = options.progress ? until(progressOf(readText(options.progress))) : [];
  let exit = null;
  if (options.log) {
    const stat = (() => {
      try {
        return statSync(options.log);
      } catch {
        return null;
      }
    })();
    if (stat && stat.mtimeMs <= at) {
      progress.push({ at: stat.mtimeMs, what: `${basename(options.log)} grew` });
      progress.sort((a, b) => a.at - b.at);
      const [, status] = /(?:^|\s)exit (\d+)\b[^\n]*\s*$/.exec(readText(options.log) ?? '') ?? [];
      if (status !== undefined) exit = Number(status);
    }
  }
  const folder = options.report === 'latest' ? latestReport() : options.report ?? null;
  const report = folder ? reportAt(readReport(folder), at, { quiet }) : null;
  const pid = options.pid ?? report?.pid ?? null;
  let alive = null;
  if (!replay && pid !== null) alive = alivePid(pid);
  else if (report?.started !== null && report?.started !== undefined && report.started <= at) alive = report.ended === null;
  if (exit !== null) alive = false;
  const job = pid !== null || exit !== null ? { pid, alive, exit } : null;
  const agent = options.agent ? agentAt(readLines(options.agent), at) : null;
  let queue = null;
  if (options.turnLog) queue = turnLogAt(readText(options.turnLog), { from: options.turnLogFrom, at });
  else if (!replay && (options.pid !== undefined || options.worktree)) {
    const folderOfTurn = folderOf();
    queue = queueOf(ticketsIn(folderOfTurn), { alive: (record) => MACHINE.alive(record), pid: options.pid ?? null, worktree: options.worktree ? resolve(options.worktree) : null });
  }
  return { at, quiet, progress, job, report, queue, agent, blocks: options.blocks };
}

// The verdict as lines to read.
export function linesOf(verdict, at) {
  const lines = [`watch: ${verdict.state} at ${shownAt(at)}: ${verdict.what}`];
  lines.push(`  last progress: ${verdict.last === null ? 'none in its records' : `${shownAt(verdict.last)}, ${minutes(verdict.silent)} ago`}`);
  lines.push(`  next: ${verdict.next}`);
  if (verdict.blocked.length > 0) lines.push(`  blocked meanwhile: ${verdict.blocked.join(', ')}`);
  if (verdict.alert) lines.push('  alert: someone must look; independent work goes on meanwhile');
  return lines;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = watchOptions(process.argv.slice(2));
  if (options.usage) {
    console.error(`watch: ${options.usage}`);
    process.exit(2);
  }
  const replay = options.at !== undefined;
  const began = Date.now();
  const look = () => {
    const at = replay ? options.at : Date.now();
    return { at, verdict: verdictOf(factsOf(options, { at, replay })) };
  };
  let seen = look();
  while (!replay && options.wait && ['running', 'queued'].includes(seen.verdict.state) && Date.now() - began + 10_000 <= options.wait * 1000) {
    await new Promise((done) => setTimeout(done, 10_000));
    seen = look();
  }
  console.log(linesOf(seen.verdict, seen.at).join('\n'));
  process.exit(seen.verdict.alert ? 3 : 0);
}
