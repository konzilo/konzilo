#!/usr/bin/env node
// The gate record (ADR 0102): what each gate ran, kept and found, file by file, and what was found of
// each red since, which the next gate reads to tell which passes it may keep. One file outside any
// clone, ~/.konzilo/gate-record.jsonl unless KONZILO_GATE_RECORD names another, one event a line,
// each added whole as it happens, so that a gate cut short leaves what it did; what the events
// say is scripts/gate-passes.js's to tell.
//
//   node scripts/gate-record.js                                   each open red, and the last gates
//   node scripts/gate-record.js look <file> --cause <cause> [--issue <issue>] [--note <text>] [--gate <gate>]
//                                                                 what was found of a file's red: its
//                                                                 cause in its test, the machine or
//                                                                 the product, or unexplained
//   node scripts/gate-record.js close <file> --because <text>     a red explained and closed, or one
//                                                                 that came again explained and fixed
//   node scripts/gate-record.js settle [--gate <gate>] [--commit <commit>]
//                                                                 whether a red gate is settled in part
//                                                                 on a commit, by waves.md's rule
//   node scripts/gate-record.js budgets [--lower] [--since <gate>]
//                                                                 each acceptance file's time budget
//                                                                 beside its passed runs, and the budget
//                                                                 the rule gives from them; with
//                                                                 --lower, each budget lowered to that,
//                                                                 and one added where a file has none
//                                                                 (ADR 0106)

import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { BUDGETS_FILE, lowered, orphaned, proposalsOf, readBudgets, unbudgeted } from './gate-budgets.js';
import { CAUSES, historyOf, lineOf, outcomeOf, settlementOf, took } from './gate-passes.js';

export const recordPath = (env = process.env) => env.KONZILO_GATE_RECORD || join(homedir(), '.konzilo', 'gate-record.jsonl');

// The record at `path`: append(event) adds an event, with when; events() gives them all, but a
// line a run that was killed left cut; history() what they say.
export const recordAt = (path) => ({
  path,
  append(event) {
    mkdirSync(dirname(path), { recursive: true });
    const line = { at: new Date().toISOString(), ...event };
    appendFileSync(path, `${JSON.stringify(line)}\n`);
    return line;
  },
  events() {
    let text = '';
    try {
      text = readFileSync(path, 'utf8');
    } catch {
      return [];
    }
    return text.split('\n').filter(Boolean).flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
  },
  history() {
    return historyOf(this.events());
  },
});

// The record at hand as a short check reads it: what it adds stays with it, and the record itself
// is left as it was, since a short check keeps no pass and finds no red of the gate's.
export const readOnly = (record) => {
  const added = [];
  return {
    path: null,
    append(event) {
      const line = { at: new Date().toISOString(), ...event };
      added.push(line);
      return line;
    },
    events() {
      return [...record.events(), ...added];
    },
    history() {
      return historyOf(this.events());
    },
  };
};

const git = (args, cwd) => {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return run.status === 0 ? run.stdout.trim() : null;
};

// The line of commits up to `head` in the repository at `cwd`, as lineOf() asks it: whether a
// commit is `head` or one before it, and whether one commit holds another.
export const lineIn = (cwd, head = 'HEAD') => {
  const known = new Map();
  const contains = (earlier, later) => {
    if (!earlier || !later) return false;
    const key = `${earlier} ${later}`;
    if (!known.has(key)) known.set(key, spawnSync('git', ['merge-base', '--is-ancestor', earlier, later], { cwd }).status === 0);
    return known.get(key);
  };
  return { onLine: (commit) => contains(commit, head), contains };
};

// The paths changed from `from` to `to` in the repository at `cwd`, or null where git cannot tell.
export const changedBetween = (cwd, from, to) => {
  const listed = git(['diff', '--name-only', from, to], cwd);
  return listed === null ? null : listed.split('\n').filter(Boolean);
};

const here = fileURLToPath(import.meta.url);

if (process.argv[1] && resolve(process.argv[1]) === here) {
  const record = recordAt(recordPath());
  const [command, ...rest] = process.argv.slice(2);
  const option = (name) => {
    const at = rest.indexOf(`--${name}`);
    return at === -1 ? null : rest[at + 1] ?? null;
  };
  const file = rest[0] && !rest[0].startsWith('--') ? rest[0].replace(/^\.\//, '') : null;
  const fail = (message) => {
    console.error(`gate-record: ${message}`);
    process.exit(2);
  };
  const history = record.history();
  const gates = [...history.gates.values()];
  const cwd = process.cwd();

  if (!command) {
    console.log(`the gate record: ${record.path}`);
    const reds = Object.entries(history.files).filter(([, state]) => state.red);
    if (reds.length === 0) console.log('no open red');
    for (const [name, { red }] of reds) {
      const look = history.looks[red.gate]?.[name];
      console.log(`${name}: ${red.again ? 'its red came again, and holds every gate red until it is explained, fixed and closed' : 'an open red, which runs at every gate and keeps no pass'}, since ${red.gate} on ${red.commit?.slice(0, 8)}${look ? `; found: ${look.cause}${look.issue ? `, ${look.issue}` : ''}` : '; not yet looked into'}${red.settled ? '; settled in part' : ''}`);
    }
    for (const one of gates.slice(-5)) {
      const outcome = one.outcome ?? 'unended';
      const { ran, kept, failed } = outcomeOf(history, one.id);
      console.log(`${one.id} on ${one.commit?.slice(0, 8)}: ${outcome}, ${ran.length} ran, ${kept.length} kept, ${failed.length} red${one.phases.length > 0 ? `, ${took(one.phases.reduce((sum, { ms }) => sum + (ms ?? 0), 0))} in its phases` : ''}`);
    }
  } else if (command === 'look') {
    if (!file) fail('look <file> --cause <cause>');
    const cause = option('cause');
    if (!CAUSES.includes(cause)) fail(`--cause is one of ${CAUSES.join(', ')}`);
    // The latest gate the file went red in, or the runs alone that opened its red, unless another is named.
    const open = history.files[file]?.red;
    const gate = option('gate') ?? (open?.repeat ? open.gate : gates.filter((one) => one.files[file]?.result === 'red').at(-1)?.id);
    if (!gate) fail(`${file} has no red in the record`);
    record.append({ kind: 'look', gate, file, cause, issue: option('issue'), note: option('note') });
    console.log(`gate-record: ${file}'s red in ${gate}: ${cause}${option('issue') ? `, ${option('issue')}` : ''}`);
  } else if (command === 'close') {
    if (!file || !option('because')) fail('close <file> --because <text>');
    if (!history.files[file]?.red) fail(`${file} has no open red`);
    record.append({ kind: 'close', file, because: option('because') });
    console.log(`gate-record: ${file}'s red closed; it runs at the next gate, and keeps a pass from then on`);
  } else if (command === 'settle') {
    const commit = git(['rev-parse', option('commit') ?? 'HEAD'], cwd);
    if (!commit) fail('no such commit');
    const line = lineIn(cwd, commit);
    const gate = option('gate') ?? gates.filter((one) => one.outcome === 'red' && line.onLine(one.commit)).at(-1)?.id;
    if (!gate) fail(`no red gate on the line of ${commit.slice(0, 8)} in the record`);
    if (lineOf(history, line) === 'settled') console.log(`gate-record: the latest gate on this line is settled in part already`);
    // This machine's present Node and Docker, as the gate's checks on the commit read them.
    const checks = history.checks.filter((one) => one.commit === commit && one.passed).at(-1);
    const now = { node: checks?.node ?? null, docker: checks?.docker ?? null };
    const result = settlementOf({ history, gate, commit, changedSince: (from) => changedBetween(cwd, from, commit), now });
    console.log(`${gate}, red, on ${history.gates.get(gate).commit.slice(0, 8)}, for ${commit.slice(0, 8)}:`);
    for (const { rule, met, says } of result.conditions) console.log(`  ${rule}. ${met ? 'met' : 'NOT met'}: ${says}`);
    if (!result.settled) {
      console.log('the gate stays red: fix what is not met, or run a whole gate');
      process.exit(1);
    }
    record.append({ kind: 'settled', gate, commit, files: result.files });
    // What the merge rests on, for the closing comment.
    const later = history.gates.get(gate);
    const stat = git(['diff', '--stat', later.commit, commit], cwd);
    console.log(`settled in part: ${result.files.join(', ')} stay open, and run at every gate until each is explained and closed\n`);
    console.log('For the closing comment:');
    for (const one of result.gates.map((name) => history.gates.get(name))) {
      const { ran, failed } = outcomeOf(history, one.id);
      console.log(`- ${one.id} on ${one.commit}, Node ${one.identity.node}, Docker ${one.identity.docker}: ${ran.length - failed.length} of ${ran.length} files passed${failed.length > 0 ? `, red: ${failed.map((name) => `${name} (${history.looks[one.id]?.[name]?.cause ?? 'not looked into'}${history.looks[one.id]?.[name]?.issue ? `, ${history.looks[one.id][name].issue}` : ''})`).join(', ')}` : ''}`);
    }
    console.log(`- git diff --stat ${later.commit.slice(0, 8)} ${commit.slice(0, 8)}:${stat ? `\n${stat.split('\n').map((line) => `    ${line}`).join('\n')}` : ' nothing'}`);
    console.log(`- ${result.conditions[3].says}`);
  } else if (command === 'budgets') {
    // The working tree's files and budgets, so that a new file's budget is told before it is committed.
    const root = fileURLToPath(new URL('../', import.meta.url));
    const since = option('since');
    if (rest.includes('--since') && !since) fail('budgets [--lower] [--since <gate>]');
    if (since && !history.gates.has(since)) fail(`no gate ${since} in the record`);
    const files = readdirSync(join(root, 'acceptance')).filter((name) => /\.test\.[cm]?js$/.test(name)).map((name) => `acceptance/${name}`).sort();
    const budgets = readBudgets(root);
    const proposals = proposalsOf({ files, budgets, history, since });
    console.log(`${BUDGETS_FILE}${budgets ? `, set on ${budgets.setOn ?? '?'}` : ', which cannot be read'}, beside the passed runs in ${record.path}${since ? ` from ${since} on` : ''}:`);
    for (const { file, budget, times, proposed } of proposals) {
      const runs = times.length === 0 ? 'no passed run in the record' : `${times.length} passed ${times.length === 1 ? 'run' : 'runs'}, the latest ${took(times[0])}, the slowest ${took(Math.max(...times))}, for which the rule gives ${took(proposed * 1000)}`;
      console.log(`  ${file}: ${budget === null ? 'no budget' : took(budget * 1000)}; ${runs}`);
    }
    const gone = orphaned(files, budgets);
    for (const file of gone) console.log(`  ${file}: a budget for a file that is gone`);
    console.log(`the budgets come to ${took(proposals.reduce((sum, { budget }) => sum + (budget ?? 0), 0) * 1000)}, against a whole gate's target of two hours, its phases and files together`);
    if (rest.includes('--lower')) {
      const next = lowered(budgets ?? { seconds: {} }, proposals, new Date().toISOString().slice(0, 10));
      if (next === budgets || (budgets === null && Object.keys(next.seconds).length === 0)) console.log('gate-record: no budget lowered or added');
      else {
        writeFileSync(join(root, BUDGETS_FILE), `${JSON.stringify(next, null, 2)}\n`);
        for (const [file, seconds] of Object.entries(next.seconds)) {
          const before = budgets?.seconds?.[file];
          if (before !== seconds) console.log(`gate-record: ${file}'s budget ${before === undefined ? 'set at' : `lowered from ${took(before * 1000)} to`} ${took(seconds * 1000)}`);
        }
      }
    }
    const missing = unbudgeted(files, budgets);
    if (missing.length > 0) console.log(`gate-record: no budget for ${missing.join(', ')}, which the gate refuses`);
    if (missing.length > 0 || gone.length > 0) process.exit(1);
  } else fail(`no command ${command}: look, close, settle or budgets`);
}
