// The server test's record of a run (scripts/server.js): each step of its setup and cleanup timed,
// the images' on this machine, each server's and its names', the line's, the certificates', and the
// removal; the certificates its sites obtained, counted, since the production CA's count against
// the test zone's weekly limit; and what the run certifies. Each mark goes into the run's report
// where one is given (scripts/gate-report.js, ADR 0101), and is kept here besides, for the file's
// own summary.

import { performance } from 'node:perf_hooks';

// Times steps of `file`'s setup and cleanup: { time(part, step, work, { of }), marks }, `part`
// `setup` or `cleanup`, `of` what a step is of, such as the version whose image it builds. Each
// gives what `work` gave, or throws what it threw, its time marked either way, with when it began
// on the timer's clock, so that steps run beside each other are seen to be.
export function timerOf({ file, run = null, now = () => performance.now() }) {
  const marks = [];
  const note = (mark) => {
    marks.push(mark);
    run?.mark(mark);
  };
  // Marks the step begun at `begun`, now ended, `ok` or not.
  // Both ends rounded, so that a step that follows another never seems to begin before it ended.
  const ended = (part, step, of, begun, ok) => note({ mark: 'step', file, part, step, ...(of ? { of } : {}), begun: Math.round(begun), ms: Math.round(now()) - Math.round(begun), ok });
  return {
    marks,
    note,
    now,
    ended,
    async time(part, step, work, { of } = {}) {
      const begun = now();
      try {
        const done = await work();
        ended(part, step, of, begun, true);
        return done;
      } catch (error) {
        ended(part, step, of, begun, false);
        throw error;
      }
    },
  };
}

// Each of `steps`, functions by their names, as it is, but timed by `timer` under `part` and `of`:
// one that gives at once gives, or throws, at once, and one that gives a promise gives it.
export function timedEach(steps, timer, { part, of }) {
  return Object.fromEntries(Object.entries(steps).map(([step, work]) => [step, (...args) => {
    const begun = timer.now();
    let given;
    try {
      given = work(...args);
    } catch (error) {
      timer.ended(part, step, of, begun, false);
      throw error;
    }
    if (typeof given?.then !== 'function') {
      timer.ended(part, step, of, begun, true);
      return given;
    }
    return given.then((done) => {
      timer.ended(part, step, of, begun, true);
      return done;
    }, (error) => {
      timer.ended(part, step, of, begun, false);
      throw error;
    });
  }]));
}

export const duration = (ms) => (ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${(ms / 60_000).toFixed(1)} min`);
const sum = (marks) => marks.reduce((total, { ms }) => total + ms, 0);
// The time `marks` took together: where each says when it began, the time any of them ran, steps
// run beside each other counted once; else their sum.
export const span = (marks) => {
  if (!marks.every(({ begun }) => typeof begun === 'number')) return sum(marks);
  let total = 0;
  let reached = -Infinity;
  for (const { begun, ms } of [...marks].sort((a, b) => a.begun - b.begun)) {
    total += Math.max(0, begun + ms - Math.max(begun, reached));
    reached = Math.max(reached, begun + ms);
  }
  return total;
};
// Whether two marks ran beside each other for a while.
const overlap = (a, b) => typeof a.begun === 'number' && typeof b.begun === 'number' && a.begun < b.begun + b.ms && b.begun < a.begun + a.ms;
const listed = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

// Groups `marks` by `key`, each group in the order its first came.
export const grouped = (marks, key) => {
  const groups = new Map();
  for (const mark of marks) {
    const name = key(mark);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(mark);
  }
  return [...groups];
};

// Each step of `marks` with its time, in the order it came, and the steps before it that it ran
// beside.
const steps = (marks) => grouped(marks, ({ step }) => step).map(([step, each], at, all) => {
  const beside = all.slice(0, at).filter(([, before]) => each.some((one) => before.some((other) => overlap(one, other)))).map(([name]) => name);
  return `${step} ${duration(sum(each))}${beside.length > 0 ? ` beside ${listed(beside)}` : ''}`;
}).join(', ');

// A line for each file's setup and each its cleanup, in the order they came, with each step's
// time, the steps of what a step is of, such as a version's images, together, and the time they
// took, steps run beside each other counted once; and a line of both in all. No line where nothing
// was timed. A step of no file is not the server test's: the acceptance suite's, whose live run notes
// its sign-ins in the same record.
export function summaryOf(marks) {
  const timed = marks.filter(({ mark, file }) => mark === 'step' && file !== undefined);
  if (timed.length === 0) return [];
  const lines = grouped(timed, ({ file, part }) => `${file}, ${part}`).map(([name, each]) => {
    const parts = each.some(({ of }) => of)
      ? grouped(each, ({ of }) => of ?? '').map(([of, under]) => (of ? `${of} ${duration(span(under))} (${steps(under)})` : steps(under))).join(', ')
      : steps(each);
    return `${name} ${duration(span(each))}: ${parts}`;
  });
  const total = (part) => duration(grouped(timed.filter((mark) => mark.part === part), ({ file }) => file).reduce((all, [, each]) => all + span(each), 0));
  return [...lines, `setup ${total('setup')} and cleanup ${total('cleanup')} in all`];
}

// Each certificate that the web server's log `text` says it obtained: { name, issuer }, a line of
// Caddy's own JSON, as the server's journal keeps it or Compose prints it after the container's name.
export function certificatesIn(text) {
  const found = [];
  for (const line of text.split('\n')) {
    const at = line.indexOf('{');
    if (at < 0 || !line.includes('certificate obtained successfully')) continue;
    try {
      const { msg, identifier, issuer } = JSON.parse(line.slice(at));
      if (msg === 'certificate obtained successfully' && identifier) found.push({ name: identifier, issuer: issuer ?? null });
    } catch {
      // Not one of Caddy's lines.
    }
  }
  return found;
}

// The command by which a server's journal gives what certificatesIn() reads of the site `site`: it
// keeps a container's log across the container's making again.
export const certificateJournal = (site) => `journalctl --no-pager -o cat CONTAINER_NAME=${site}-web-1 | grep -F 'certificate obtained successfully' || true`;

// The certificates of the server `server()` of the file `file`, counted from its web server's log as
// `read` gives it at each look(), each certificate once, by its line, which holds its moment: a
// server's journal lets its oldest lines go to keep within its bounds, so the last look alone may
// find none of them. What a look finds that none before it did it marks at once by `note`, so that
// the record has it however the file ends, and the marks together hold each certificate once. A look
// that fails, or has no answer within `within` milliseconds, finds nothing, and holds up no removal.
// found() gives what the looks found, as certificatesIn() does.
export function certificateCount({ file, server, read, note = () => {}, within = 60_000 }) {
  const lines = new Set();
  return {
    look: async () => {
      let over;
      const text = await Promise.race([
        (async () => read())().catch(() => ''),
        new Promise((go) => { over = setTimeout(go, within, ''); }),
      ]).finally(() => clearTimeout(over));
      const fresh = new Set(text.split('\n').filter((line) => !lines.has(line)));
      for (const line of fresh) lines.add(line);
      const found = certificatesIn([...fresh].join('\n'));
      if (found.length > 0) note({ mark: 'certificates', file, server: server(), found });
    },
    found: () => certificatesIn([...lines].join('\n')),
  };
}

const CA = (issuer) => (/letsencrypt\.org/.test(issuer ?? '') ? (/staging/.test(issuer) ? 'from Let\'s Encrypt\'s staging CA' : 'from its production CA') : `from ${issuer ?? 'an issuer not named'}`);

// A line of how many certificates `found` holds, by the CA each came from.
export function certificatesLine(found) {
  if (found.length === 0) return 'no certificate obtained';
  const by = grouped(found, ({ issuer }) => CA(issuer)).map(([from, each]) => `${each.length} ${from}`);
  return `${found.length} ${found.length === 1 ? 'certificate' : 'certificates'} obtained: ${by.join(', ').replace(/from its production CA/, (text) => (by.length === 1 ? 'from Let\'s Encrypt\'s production CA' : text))}`;
}

// What a run certifies, { certifies, text }: a release only where it had no focus, passed, took
// Let's Encrypt's production certificates, measured the budgets with 1,000 articles more than the
// demo content, skipped no test, took each of the budgets' four measures with every sample, and ran
// on a commit with nothing beside it in the tree (docs/agents/release.md). A run that failed says
// where first, by the name of the test, `first`, since those after it may have been skipped for it.
export function verdictOf({ focus, production, articles, clean, version, commit, passed, skipped, measures, first = null }) {
  const failed = `failed${first ? `, first at "${first}"` : ''}`;
  if (focus) return { certifies: false, text: `a focused check of ${focus} ${passed ? 'passed' : failed}, and certifies no release` };
  if (!passed) return { certifies: false, text: `the server test ${failed}, and certifies nothing` };
  const lacks = [
    ...(production ? [] : ['its certificates were from Let\'s Encrypt\'s staging CA']),
    ...(articles === 1000 ? [] : [`its budgets were measured on the demo content alone${articles ? ` and ${articles.toLocaleString('en-GB')} articles` : ''}, not with 1,000 articles more`]),
    ...(skipped > 0 ? [`${skipped} of its tests were skipped`] : []),
    ...(measures === 4 ? [] : [`${measures} of the budgets' 4 measures were taken with every sample`]),
    ...(clean ? [] : ['its tree held changes no commit holds']),
  ];
  if (lacks.length === 0) return { certifies: true, text: `the whole server test passed on ${commit}, and certifies the release of ${version}` };
  return { certifies: false, text: `the whole server test passed, which proves a change before it merges, and certifies no release: ${lacks.join('; ')}` };
}
