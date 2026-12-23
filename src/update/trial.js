// The trial of an update beside the live site (ADR 0013), as `konzilo update` runs it on the server:
// each of its steps in a one-off container of the project's own, by the Compose files and the images
// of the release to be tried (compose.yaml, bin/konzilo-trial.js, bin/konzilo-trial-data.js), before
// anything of the live site is touched. Whatever they leave, two volumes, a network, a container
// and a folder of the site's files beside the site's own, is removed once the trial has ended; what an
// update that was killed left, by the next `konzilo start` or `konzilo update`. A container that is
// still at work where the command is gone ends by itself, its standard input ending with it.

import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';

import { worseSaid } from '../trial/verdict.js';
import { movedParts } from './choice.js';
import { lastWords, TrialFailure, UpdateRefusal } from './refusals.js';

const TRIAL = '/konzilo/bin/konzilo-trial.js';
const DATA = '/konzilo/bin/konzilo-trial-data.js';
const LEFT = { services: ['trial', 'trial-data', 'trial-forgejo'], volumes: ['trial-work', 'trial-data'], networks: ['trial'] };
// The site's files at the commit to be tried, beside the site's folder, where the marks of an
// update and a restore are.
const FILES = 'update-trial-files';

// The check of the rules the trial's build wrote, by the new version's own web server, with its own
// configuration but for where the releases lie: nothing is started, and nothing is written but in the
// container's memory.
const RULES_CHECK = 'sed "s#/srv/site#/srv/trial/public#g" /etc/caddy/Caddyfile >/tmp/Caddyfile && XDG_DATA_HOME=/tmp XDG_CONFIG_HOME=/tmp caddy validate --config /tmp/Caddyfile --adapter caddyfile';

const jsonIn = (line) => {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
};
// The last line of `text` that is JSON, read.
const answerIn = (text) => text.split('\n').map((line) => (line.trim() === '' ? undefined : jsonIn(line))).findLast((value) => value !== undefined);
// The last line a program said, on its standard error.
const lastSaid = (text) => text.trim().split('\n').filter(Boolean).at(-1) ?? '';

// That the update was stopped by the signal `signal`, nothing of the site changed.
const stoppedBy = (signal) => new UpdateRefusal(`the update was stopped by ${signal}, so nothing is updated`);

// Why Caddy does not take a configuration, from what it said: its error, without what led to it.
const rulesSaid = (text) => {
  const line = text.split('\n').findLast((one) => /^Error: /.test(one)) ?? lastSaid(text);
  return line.replace(/^Error: (?:adapting config using caddyfile: )?/, '').replaceAll('/srv/trial/public', '/srv/site');
};

// The trial's steps for the server's site in `folder`. `current`: the project by the release in use,
// as dockerOf() gives it; `projectAt(core)` by the release in `core`; and `git` the site's own Git.
export function trialOn({ folder, current, projectAt, git }) {
  const files = join(dirname(folder), FILES);
  // The children at work and the signal that stopped them, where one has.
  const children = new Set();
  let stopped = null;
  const goOn = () => {
    if (stopped) throw stoppedBy(stopped);
  };
  // `child` to its end: { status, stdout, stderr }, each line it writes on its standard output given to
  // `onLine` as it comes.
  const toEnd = (child, onLine = () => {}) => new Promise((resolve, reject) => {
    children.add(child);
    const out = [];
    const err = [];
    createInterface({ input: child.stdout }).on('line', (line) => {
      out.push(line);
      onLine(line);
    });
    child.stderr.on('data', (chunk) => err.push(chunk));
    child.stdin.on('error', () => {});
    child.on('error', reject);
    child.on('close', (status) => {
      children.delete(child);
      if (stopped) reject(stoppedBy(stopped));
      else resolve({ status, stdout: out.join('\n'), stderr: Buffer.concat(err).toString() });
    });
  });
  const run = async (project, service, command, { input, ...options } = {}) => {
    goOn();
    const child = project.startService(service, command, options);
    const ended = toEnd(child);
    child.stdin.end(input);
    return ended;
  };
  const answered = async (project, service, command, options) => {
    const { status, stdout, stderr } = await run(project, service, command, options);
    if (status !== 0) throw new Error(`${command.slice(1).join(' ')} failed (${status}): ${lastSaid(stderr)}`);
    return answerIn(stdout);
  };
  const program = (...args) => ['node', TRIAL, ...args];
  const clear = () => {
    current.sweep(LEFT);
    rmSync(files, { recursive: true, force: true });
  };

  return {
    // Does `work()`, during which a signal that ends a program stops the trial's containers and has it
    // throw an UpdateRefusal that says so, and removes what the trial left, however it ended.
    async whole(work, log) {
      stopped = null;
      const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
      const stop = (signal) => {
        stopped ??= signal;
        for (const child of children) child.kill('SIGTERM');
      };
      for (const signal of SIGNALS) process.on(signal, stop);
      try {
        const done = await work();
        goOn();
        return done;
      } finally {
        for (const signal of SIGNALS) process.off(signal, stop);
        try {
          clear();
        } catch (error) {
          log(`what the trial left could not be removed, which the next konzilo update or konzilo start does: ${lastWords(error)}`);
        }
      }
    },
    // Removes what a trial an update that was killed had begun left.
    clear,

    // Why the server has no room for the new version and its trial, before anything of it is fetched,
    // by the release in use, or null.
    room: async () => (await answered(current, 'trial', program('room', 'first'))).refused,

    // Which of Forgejo's and the service's data the release in `next` moves forward, found by taking its
    // steps on a copy: `forgejo` and `service`. Throws a TrialFailure where a step fails.
    async moves(next) {
      const project = projectAt(next);
      const withForgejo = project.project().images.forgejo !== current.project().images.forgejo;
      const failed = (data, message) => {
        const worse = [{ data, message }];
        return new TrialFailure(worse.map(worseSaid).join('; '), { worse });
      };
      try {
        const { service, failed: why } = await answered(project, 'trial-data', ['node', DATA, 'copy', ...(withForgejo ? ['forgejo'] : [])]);
        if (why) throw failed('service', why);
        if (withForgejo) {
          const { status, stderr, stdout } = await run(project, 'trial-forgejo', ['forgejo', 'migrate']);
          if (status !== 0) throw failed('forgejo', lastSaid(stderr) || lastSaid(stdout) || `it ended with ${status}`);
        }
        if (!service && !withForgejo) return [];
        const { live, copy } = await answered(project, 'trial-data', ['node', DATA, 'versions']);
        return movedParts(live, { forgejo: copy.forgejo ?? live.forgejo, service: copy.service ?? live.service });
      } finally {
        current.sweep({ services: ['trial-data', 'trial-forgejo'], volumes: ['trial-data'], networks: [] });
      }
    },

    // Builds a copy of the live site by the release in `next`, with the site's files at the commit
    // `to`, or as they are where it is null, `onCopied()` called once the live site's builds go on:
    // { proven, made, times }, as trialBuild() of src/trial/build.js gives them. Throws a TrialFailure
    // where the site would be the worse for it, and an UpdateRefusal where no trial could be made.
    async build(next, { to, onCopied = () => {}, log = () => {} }) {
      goOn();
      if (to !== null) git.filesAt(to, files);
      const project = projectAt(next);
      const child = project.startService('trial', program('build'), to === null ? {} : { site: files });
      let result = null;
      const { status, stderr } = await toEnd(child, (line) => {
        const said = jsonIn(line);
        if (said?.copied) onCopied();
        if (said?.result) result = said.result;
      });
      if (result === null) {
        const why = lastSaid(stderr);
        throw new TrialFailure(`the trial build ended with ${status}${status === 137 ? ', as where the memory it may take is not enough' : ''}${why ? `: ${why}` : ''}`);
      }
      if (result.refused) throw new UpdateRefusal(`${result.refused}, so nothing is updated`, { what: result.what });
      let { worse } = result;
      if (worse.some(({ source }) => source !== undefined)) {
        // One the live site's own version cannot load either is no worse.
        const already = await answered(current, 'trial', program('loads'));
        worse = worse.filter(({ source }) => source === undefined || !already.includes(source));
      }
      if (result.made !== null) {
        const checked = await run(project, 'web', ['sh', '-c', RULES_CHECK], { volumes: [`${current.project().volumes['trial-work']}:/srv/trial:ro`] });
        if (checked.status !== 0) worse = [...worse, { rules: rulesSaid(checked.stderr) }];
      }
      if (worse.length > 0) throw new TrialFailure(worse.map(worseSaid).join('; '), { worse });
      return result;
    },

    // Puts the pages of the trial that passed in the live builder's work folder, for the builder of the
    // release in `next` to take over.
    async handOver(next) {
      const project = projectAt(next);
      const { status, stderr } = await run(project, 'trial', program('hand-over'), { volumes: [`${current.project().volumes['site-work']}:/into`] });
      if (status !== 0) throw new Error(lastSaid(stderr));
    },

    // What of the posts the trial proved, `proven`, the first build by the release in `at` lost, a
    // phrase each.
    async lost(at, proven) {
      const { status, stdout, stderr } = await run(projectAt(at), 'trial', program('lost'), { input: JSON.stringify(proven) });
      current.sweep({ services: ['trial'], volumes: ['trial-work'], networks: ['trial'] });
      if (status !== 0) throw new Error(lastSaid(stderr));
      return answerIn(stdout);
    },

    // Holds what people save on the site until `end()` is called, or this process is gone, once it
    // holds: { end() }.
    async holdSaves() {
      goOn();
      const { name, volumes, images } = current.project();
      const child = current.start({ name: `${name}-update-hold`, image: images.core, volumes: { [volumes['backup-control']]: '/backup-control' }, command: program('hold') });
      const said = [];
      child.stderr.on('data', (chunk) => said.push(chunk));
      child.stdin.on('error', () => {});
      const closed = new Promise((resolve) => child.on('close', resolve));
      const held = new Promise((resolve) => {
        createInterface({ input: child.stdout }).on('line', (line) => line === 'held' && resolve(true));
      });
      if (await Promise.race([held, closed.then(() => false)]) !== true) throw new UpdateRefusal(`the saves could not be held while the site's data moves, so nothing is updated: ${lastSaid(Buffer.concat(said).toString())}`);
      return {
        async end() {
          child.stdin.end();
          await closed;
        },
      };
    },
  };
}

// The seconds each step of an update took, for its log: { of(name, work), said() }, `work()` timed as
// the step `name`, one timed again added to what it took before.
export function stepTimes({ now = Date.now } = {}) {
  const took = new Map();
  return {
    async of(name, work) {
      const began = now();
      try {
        return await work();
      } finally {
        took.set(name, (took.get(name) ?? 0) + now() - began);
      }
    },
    add: (name, ms) => took.set(name, (took.get(name) ?? 0) + ms),
    said: () => [...took].map(([name, ms]) => `${name} ${(ms / 1000).toFixed(1)}`).join(', '),
  };
}
