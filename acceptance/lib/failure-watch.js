// When a failure report is taken (acceptance/lib/failure-report.js, ADR 0101): for each site of
// this test file that stands, the moment a test fails, a timeout among them, before anything
// removes it; at its removal, where its start failed outside a test, in a suite's setup, or where
// no test ran after it was made, since its suite's setup then failed; and where the run is
// stopped, by Ctrl-C or a signal, before the site is removed, which then still happens. A start
// that fails within a test that passes, as a test of a refused start does, leaves no report. A
// file with no site of its own but a browser's notes keeps those. What a browser met, the editor's
// session helper notes here.
//
// A run the gate handed this process is told of each site, so that its samples name the site's
// containers (scripts/gate-sampler.js).

import { afterEach, beforeEach } from 'node:test';

import { givenRun } from '../../scripts/gate-report.js';
import { takeReport } from './failure-report.js';

// The profile a site runs under where neither its file nor its test names one: the product's
// limits on processors and memory as it ships them (acceptance/lib/site.js, ADR 0104).
export const PROFILE = 'ceilings';
// Reports a site gives for its failed tests, after which a failed test is only listed.
const REPORTS = 3;
const NOTES = 200;

const live = new Set();
const notes = [];
let testing = null;
let unsited = 0;

const notesSince = (since) => notes.filter(({ at }) => Date.parse(at) >= since);

// What a browser met, as browserNote() gives it, kept for the next report.
export const noteBrowser = (note) => {
  notes.push(note);
  if (notes.length > NOTES) notes.shift();
};

const report = (one, failure) => {
  one.reports += 1;
  takeReport(one.site, { ...failure, since: one.since, browser: notesSince(one.since), later: one.later });
};

const failed = (context) => {
  const cause = context.error?.cause instanceof Error ? context.error.cause : context.error;
  if (live.size === 0) {
    // A file with no site of its own: what its browsers met, if they met anything.
    if (notes.length > 0 && unsited < REPORTS) {
      unsited += 1;
      takeReport(null, { step: 'test', test: context.fullName, error: cause ?? null, browser: notes.slice(-50) });
    }
    return;
  }
  for (const one of live) {
    // A start that failed is the failure, where one did.
    const failure = one.start ? { step: 'start', test: context.fullName, error: one.start.error } : { step: 'test', test: context.fullName, error: cause ?? null };
    one.start = null;
    if (one.reports < REPORTS) report(one, failure);
    else one.later.push({ test: failure.test, error: cause?.message ?? null });
  }
};

// Only in a test file: a script that loads this module has no tests to watch.
const testFile = /\.test\.[cm]?js$/.test(process.argv[1] ?? '');
if (testFile) {
  beforeEach(() => {
    testing = Date.now();
    for (const one of live) one.ran = true;
  });
  afterEach((context) => {
    if (!context.passed) failed(context);
    // A start that failed within a test that passed was what the test asked for.
    else for (const one of live) if (one.start?.within) one.start = null;
    testing = null;
  });
}

const SIGNALS = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };
let stopping = false;

// Each site that still stands, reported on and removed, at once.
const removeAll = (step) => {
  for (const one of [...live]) {
    if (step) report(one, { step, test: null, error: one.start?.error ?? null });
    one.start = null;
    one.ran = true;
    try {
      one.site.remove();
    } catch (error) {
      process.stderr.write(`failure report: ${one.site.project} could not be removed: ${error.message}\n`);
    }
  }
};

const stopped = (signal) => {
  if (stopping) return;
  stopping = true;
  process.stderr.write(`\n${signal}: taking the report of ${[...live].map(({ site }) => site.project).join(', ')} and removing it\n`);
  removeAll('interrupted');
  process.exit(SIGNALS[signal]);
};

let listening = false;
const listen = () => {
  if (listening) return;
  listening = true;
  for (const signal of Object.keys(SIGNALS)) process.on(signal, stopped);
  // A process that ends with a site still standing, by a failure no hook caught, removes it, with
  // a report where it ends with a failure, before the machine's turn is given back at its exit
  // (scripts/turn.js).
  process.prependListener('exit', (code) => {
    if (live.size > 0) removeAll(code !== 0 || process.exitCode ? 'exit' : null);
  });
};

// Watches `site`, as siteIn() makes it, from when it is made until it is removed: `failed(error)`
// for a start that failed, and `removing()` as its removal begins.
export function watchSite(site) {
  const one = { site, since: Date.now(), ran: testing !== null, start: null, reports: 0, later: [] };
  live.add(one);
  listen();
  const run = givenRun();
  run?.mark({ mark: 'site', step: 'made', project: site.project, profile: site.profile ?? PROFILE });
  return {
    // A start of the site failed, with `error`: within a test, its report waits for the test's
    // outcome; outside one, for the site's removal, which comes before anything else of it.
    failed(error) {
      one.start = { error, within: testing !== null };
    },
    removing() {
      if (!live.has(one)) return;
      if (!stopping) {
        if (one.start) report(one, { step: 'start', test: null, error: one.start.error });
        else if (testFile && !one.ran && one.reports === 0) report(one, { step: 'setup', test: null, error: null });
      }
      live.delete(one);
      run?.mark({ mark: 'site', step: 'removed', project: site.project });
    },
  };
}
