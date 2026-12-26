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

import { isFull } from '../trial/room.js';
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
// container's memory. Caddy takes a configuration whose import finds no file, so the check first
// sees that there is one.
const RULES_CHECK = 'ls /srv/trial/public/current/web-rules*.caddy >/dev/null 2>&1 || { echo "Error: the build wrote no rules" >&2; exit 1; }; sed "s#/srv/site#/srv/trial/public#g" /etc/caddy/Caddyfile >/tmp/Caddyfile && XDG_DATA_HOME=/tmp XDG_CONFIG_HOME=/tmp caddy validate --config /tmp/Caddyfile --adapter caddyfile';

// How many addresses the log names of many.
const NAMED = 10;

const jsonIn = (line) => {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
};
// The last line of `text` that is JSON, read.
const answerIn = (text) => text.split('\n').map((line) => (line.trim() === '' ? undefined : jsonIn(line))).findLast((value) => value !== undefined);
// Why a program failed, from what it wrote on its standard error: the trial's own program's error,
// without the stack below it, else the last line.
const OWN = 'konzilo-trial: ';
const lastSaid = (text) => {
  const lines = text.trim().split('\n').filter(Boolean);
  return lines.findLast((line) => line.startsWith(OWN))?.slice(OWN.length) ?? lines.at(-1) ?? '';
};
// Docker's own words, where it did not start a container, or lost it.
const DOCKERS = /^(?:docker: |unable to |failed to |(?:Error response from|Cannot connect to the Docker) daemon|error (?:during connect|waiting for container|while creating mount))/i;

// That the new version could not be tried, which says nothing of it: `what`, as a clause that opens
// with it, by a container that ended with `status` and wrote `stderr`. A disk that is full is told by
// a name of its own.
function notTried(what, { status, stderr }) {
  const why = lastSaid(stderr);
  if (isFull(stderr)) return new UpdateRefusal(`the server's disk filled as the new version was tried: ${why}, so nothing is updated`, { what: 'room' });
  const ended = status === null || status > 128 ? `${what} was ended by the server (${status ?? 'by a signal'})${status === 137 ? ', as where the memory it may take is not enough' : ''}${why ? `: ${why}` : ''}` : null;
  return new UpdateRefusal(`${ended ?? (why ? `${what} could not be made: ${why}` : `${what} ended with ${status} and said nothing`)}, so nothing is updated`, { what: 'trial' });
}

// That the update was stopped by the signal `signal`, nothing of the site changed.
const stoppedBy = (signal) => new UpdateRefusal(`the update was stopped by ${signal}, so nothing is updated`);

// Why Caddy does not take a configuration, from what it said: its error, without what led to it.
const rulesSaid = (text) => {
  const line = text.split('\n').findLast((one) => /^Error: /.test(one)) ?? lastSaid(text);
  return line.replace(/^Error: (?:adapting config using caddyfile: )?/, '').replaceAll('/srv/trial/public', '/srv/site');
};

// The trial's steps for the server's site in `folder`. `current`: the project by the release in use,
// as dockerOf() gives it; `projectAt(core)` by the release in `core`; and `git` the site's own Git.
//
// A step that shows the new version at fault throws a TrialFailure, which is recorded, so that the
// version is not taken to the site by itself. One the server ended or never began, or whose end does
// not show what it was, throws an UpdateRefusal, and the version is tried again: a trial made again
// costs minutes, and a version passed over for good may cost a security fix.
export function trialOn({ folder, current, projectAt, git }) {
  const files = join(dirname(folder), FILES);
  // The children at work and the signal that stopped them, where one has.
  const children = new Set();
  let stopped = null;
  // What is said of what the trial cannot remove, by whole()'s log.
  let tell = () => {};
  // How much of the disk the update's backup takes beside the trial, as room() found it.
  let beside = 0;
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
  // The answer of a service's program, `what` it is to the update.
  const answered = async (what, project, service, command, options) => {
    const done = await run(project, service, command, options);
    if (done.status !== 0) throw notTried(what, done);
    return answerIn(done.stdout);
  };
  const program = (...args) => ['node', TRIAL, ...args];
  // Does `work()`, during which a signal that ends a program stops the children at work and has it throw
  // an UpdateRefusal that says so.
  const stoppable = async (work) => {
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
    } catch (error) {
      goOn();
      throw error;
    } finally {
      for (const signal of SIGNALS) process.off(signal, stop);
    }
  };
  // The time and the memory the site gives its builder, which the trial's build has too
  // (compose.yaml).
  const asBuilder = () => {
    const { limit, memory } = current.project().builder;
    return { settings: memory ? { KONZILO_TRIAL_MEMORY: memory } : {}, environment: limit ? { KONZILO_COMMAND_TIME_LIMIT: limit } : {} };
  };
  // Lays the site's files at the commit `to` beside its folder.
  const lay = (to) => {
    try {
      git.filesAt(to, files);
    } catch (error) {
      if (isFull(error.message)) throw notTried('', { status: 1, stderr: error.message });
      throw new UpdateRefusal(`the site's files to be tried could not be laid beside its folder: ${lastWords(error)}, so nothing is updated`, { what: 'trial' });
    }
  };
  const clear = () => {
    current.sweep(LEFT);
    rmSync(files, { recursive: true, force: true });
  };
  // Removes by `remove()` what the trial left, which is said by `log` where it cannot be, and never
  // stands in the way of what came of the trial.
  const cleared = (remove, log) => {
    try {
      remove();
    } catch (error) {
      log(`what the trial left could not be removed, which the next konzilo update or konzilo start does: ${lastWords(error)}`);
    }
  };

  return {
    // Does `work()`, during which a signal that ends a program stops the trial's containers and has it
    // throw an UpdateRefusal that says so, and removes what the trial left, however it ended.
    async whole(work, log) {
      tell = log ?? tell;
      try {
        return await stoppable(work);
      } finally {
        cleared(clear, tell);
      }
    },
    // Removes what a trial an update that was killed had begun left.
    clear,

    // Why the server has no room for the new version and its trial, by the release in use, or null:
    // { refused, what }, `what` the name of what is short, `room`, the disk, or `memory`. `held`:
    // whether the server holds the new version's images already; `laid`: whether the site's files are
    // to be laid beside its folder, as build() does for another commit's, and so are copied twice, the
    // second time into the trial's own work.
    async room({ held = false, laid = false } = {}) {
      const { refused, what = 'room', beside: taken = 0 } = await answered('the look at the server\'s room', current, 'trial', program('room', ...(held ? [] : ['first']), String(git.laidSize() * (laid ? 2 : 1))), { ...asBuilder(), volumes: [`${current.project().volumes['forgejo-data']}:/live/forgejo:ro`] });
      beside = taken;
      return refused === null ? null : { refused, what };
    },

    // Which of Forgejo's and the service's data the release in `next` moves forward, found by taking
    // its steps on a copy: `forgejo` and `service`. Throws a TrialFailure where a step fails, and an
    // UpdateRefusal where none could be taken.
    async moves(next) {
      const project = projectAt(next);
      const withForgejo = project.project().images.forgejo !== current.project().images.forgejo;
      const what = 'the trial of the data\'s steps, on a copy,';
      const failed = (data, message) => {
        if (isFull(message)) return notTried(what, { status: 1, stderr: message });
        const worse = [{ data, message }];
        return new TrialFailure(worse.map(worseSaid).join('; '), { worse });
      };
      try {
        const { service, failed: why } = await answered(what, project, 'trial-data', ['node', DATA, 'copy', ...(withForgejo ? ['forgejo'] : [])]);
        if (why) throw failed('service', why);
        if (withForgejo) {
          const done = await run(project, 'trial-forgejo', ['forgejo', 'migrate']);
          const said = lastSaid(done.stderr) || lastSaid(done.stdout);
          if (done.status !== 0 && (done.status === null || done.status >= 125 || DOCKERS.test(said))) throw notTried(what, done);
          if (done.status !== 0) throw failed('forgejo', said || `it ended with ${done.status}`);
        }
        if (!service && !withForgejo) return [];
        const { live, copy } = await answered(what, project, 'trial-data', ['node', DATA, 'versions']);
        return movedParts(live, { forgejo: copy.forgejo ?? live.forgejo, service: copy.service ?? live.service });
      } finally {
        cleared(() => current.sweep({ services: ['trial-data', 'trial-forgejo'], volumes: ['trial-data'], networks: [] }), tell);
      }
    },

    // Builds a copy of the live site by the release in `next`, with the site's files at the commit
    // `to`, or as they are where it is null, `onCopied()` called once the live site's builds go on:
    // { proven, made, times }, as trialBuild() of src/trial/build.js gives them. Where what
    // `onCopied()` gives fails, as the backup taken beside it, the trial ends at once with its error.
    // Throws a TrialFailure where the site would be the worse for it, and an UpdateRefusal where no
    // trial could be made. Where nothing is worse but that addresses have no page, the release in use
    // builds the site too, and one it makes no page at either is not held against the new version: a
    // template may make a page by the clock, which the live site shows until its next build. Where
    // the release in use makes no site there is nothing to compare with, and the new version, which may
    // be what mends the site, is held to the addresses the site's content gives alone, a post's own
    // page among them. The pages of the trial are gone then, so that `made` is null.
    async build(next, { to, onCopied = () => {}, log = () => {} }) {
      goOn();
      if (to !== null) lay(to);
      const project = projectAt(next);
      let failedBeside = null;
      const endFor = (error) => {
        failedBeside = error;
        for (const child of children) child.kill('SIGTERM');
      };
      const builtBy = async (what, one, { site, onCopied: tellCopied = () => {} } = {}) => {
        const child = one.startService('trial', program('build', ...(beside > 0 ? [String(beside)] : [])), { ...asBuilder(), ...(site ? { site } : {}) });
        let result = null;
        let copied = false;
        const done = await toEnd(child, (line) => {
          const said = jsonIn(line);
          if (said?.copied) {
            copied = true;
            Promise.resolve(tellCopied()).catch(endFor);
          }
          if (said?.waits) log(said.waits);
          if (said?.result) result = said.result;
        });
        if (failedBeside) throw failedBeside;
        if (result === null) {
          // The new version's own program, once it had its copy, says itself what it broke on.
          const own = copied && done.status === 1 && done.stderr.includes(OWN) && !DOCKERS.test(lastSaid(done.stderr)) && !isFull(done.stderr);
          throw own ? new TrialFailure(`${what} ended with ${done.status}: ${lastSaid(done.stderr)}`) : notTried(what, done);
        }
        if (result.refused) throw new UpdateRefusal(`${result.refused}, so nothing is updated`, { what: result.what });
        return result;
      };
      // Those of the addresses the entries `worse` name that the release in use makes a page at, or,
      // where it makes no site, those the site's content gives: all of an entry that does not say
      // which they are.
      const alone = async (worse) => {
        const addresses = worse.flatMap((one) => one.addresses);
        const unbuilt = () => {
          const lost = worse.flatMap((one) => one.ofContent ?? one.addresses);
          const letGo = addresses.filter((address) => !lost.includes(address));
          if (letGo.length > 0) log(`the version in use makes no site, so there is nothing to compare ${letGo.length === 1 ? 'the address with, and it is' : 'the addresses with, and they are'} not held against the new version: ${letGo.slice(0, NAMED).join(', ')}${letGo.length > NAMED ? ` and ${letGo.length - NAMED} more` : ''}`);
          return lost;
        };
        log(`${addresses.length === 1 ? 'an address' : `${addresses.length} addresses`} the live site answers ${addresses.length === 1 ? 'has' : 'have'} no page in the trial, so the version in use builds a copy of the site too, to say whether it still makes ${addresses.length === 1 ? 'it' : 'them'}`);
        cleared(() => current.sweep({ services: ['trial'], volumes: ['trial-work'], networks: [] }), log);
        try {
          const { made } = await builtBy('the build by the version in use', current);
          if (made === null) return unbuilt();
        } catch (error) {
          if (error instanceof TrialFailure) return unbuilt();
          throw error;
        }
        const lacking = await answered('the look at what the version in use builds', current, 'trial', program('lacking'), { input: JSON.stringify(addresses) });
        return addresses.filter((address) => !lacking.includes(address));
      };
      const building = async () => {
        const result = await builtBy('the trial build', project, { site: to === null ? undefined : files, onCopied });
        let { worse } = result;
        if (worse.some(({ source }) => source !== undefined)) {
          // One the live site's own version cannot load either is no worse.
          const already = await answered('the look at the data sources', current, 'trial', program('loads'));
          worse = worse.filter(({ source }) => source === undefined || !already.includes(source));
        }
        if (result.made !== null) {
          // By its name in Docker, since Compose names no volume that no service that runs uses.
          const checked = await run(project, 'web', ['sh', '-c', RULES_CHECK], { volumes: [`${current.project().name}_trial-work:/srv/trial:ro`] });
          if (checked.status === null || checked.status >= 125 || (checked.status !== 0 && DOCKERS.test(lastSaid(checked.stderr)))) throw notTried('the check of the web server\'s rules', checked);
          if (checked.status !== 0) worse = [...worse, { rules: rulesSaid(checked.stderr) }];
        }
        if (worse.length > 0 && worse.every(({ addresses }) => addresses)) {
          const lost = await alone(worse);
          if (lost.length === 0) return { ...result, worse: [], made: null };
          worse = [{ addresses: lost }];
        }
        if (worse.length > 0) throw new TrialFailure(worse.map(worseSaid).join('; '), { worse });
        return result;
      };
      try {
        const result = await building();
        if (failedBeside) throw failedBeside;
        return result;
      } catch (error) {
        throw failedBeside ?? error;
      }
    },

    // Puts the pages of the trial that passed in the live builder's work folder, for the builder of the
    // release in `next` to take over.
    async handOver(next) {
      const { status, stderr } = await run(projectAt(next), 'trial', program('hand-over'), { volumes: [`${current.project().volumes['site-work']}:/into`] });
      if (status !== 0) throw new Error(lastSaid(stderr) || `it ended with ${status}`);
    },

    // What of the posts the trial proved, `proven`, the first build by the release in `at` lost, a
    // phrase each. Throws where it cannot be told, which says nothing of the site.
    async lost(at, proven, log) {
      const { status, stdout, stderr } = await run(projectAt(at), 'trial', program('lost'), { input: JSON.stringify(proven) });
      cleared(() => current.sweep({ services: ['trial'], volumes: ['trial-work'], networks: ['trial'] }), log);
      if (status !== 0) throw new Error(lastSaid(stderr) || `it ended with ${status}`);
      return answerIn(stdout);
    },

    // Claims the site's builds for the update until `end()` is called, or this process is gone, and waits
    // until nothing holds them, saying by `log` what does (src/trial/claim.js): { end() }.
    // Throws an UpdateRefusal where they are held for as long as it waits, by a name of its own, since
    // that passes by itself. `atMost`: given where an update that was stopped is finished, how long it
    // waits, in ms, after which it goes on all the same, saying so, as it does where they cannot be
    // claimed, since the site may be down until it has ended; and `purges` then, whether the purge's
    // program runs, without which it goes on past a purge at once.
    async claim(log, { atMost = null, purges = true } = {}) {
      const { name, volumes, images } = current.project();
      const child = current.start({ name: `${name}-update-claim`, image: images.core, volumes: { [volumes['build-control']]: '/live/control' }, command: program('claim', ...(atMost === null ? [] : [String(atMost), ...(purges ? [] : ['past-purge'])])) });
      let ended;
      await stoppable(async () => {
        const first = await new Promise((resolve, reject) => {
          ended = toEnd(child, (line) => {
            const said = jsonIn(line);
            if (said?.waits) log(said.waits);
            else if (said) resolve(said);
          });
          ended.then((done) => resolve({ done }), reject);
        });
        if (first.refused) throw new UpdateRefusal(`${first.refused}, which the new version's first build would wait for, so nothing is updated`, { what: 'builds' });
        const failed = first.taken ? null : notTried('the wait for what holds the site\'s builds', first.done);
        if (failed && atMost === null) throw failed;
        if (failed) log(`the site's builds could not be claimed, so a purge may begin before the site's first build: ${lastSaid(first.done.stderr)}`);
        if (first.despite) log(`${first.despite}, which the site's first build waits for`);
      });
      children.delete(child);
      return {
        async end() {
          child.stdin.end();
          await ended.catch(() => {});
        },
      };
    },

    // Holds what people save on the site until `end()` is called, or this process is gone, once it
    // holds, which waits until the site's builds and backups are at rest: { broken(), end() }.
    // `broken()` says whether a save may have gone through since: where the hold is gone, where its
    // program says that it did not stand all the while, or where it does not answer `within` ms. It
    // asks, since this process hears nothing while a command it waits for runs. `log`: says what it waits
    // for before it holds.
    async holdSaves({ within = 10_000, log = () => {} } = {}) {
      const { name, volumes, images } = current.project();
      const child = current.start({ name: `${name}-update-hold`, image: images.core, volumes: { [volumes['backup-control']]: '/backup-control', [volumes['build-control']]: '/live/control:ro' }, command: program('hold') });
      const said = [];
      child.stderr.on('data', (chunk) => said.push(chunk));
      child.stdin.on('error', () => {});
      const answers = [];
      const waiting = [];
      createInterface({ input: child.stdout }).on('line', (line) => (waiting.length > 0 ? waiting.shift()(line) : answers.push(line)));
      const closed = new Promise((resolve) => child.on('close', () => resolve(null)));
      const answer = () => Promise.race([answers.length > 0 ? answers.shift() : new Promise((resolve) => waiting.push(resolve)), closed]);
      const first = await stoppable(async () => {
        children.add(child);
        for (;;) {
          const line = await answer();
          if (line === null || line === 'held') return line;
          log(line);
        }
      }).finally(() => children.delete(child));
      if (first !== 'held') {
        const why = lastSaid(Buffer.concat(said).toString());
        throw new UpdateRefusal(`what people save could not be held while the site's data moves, so nothing is updated: ${why}`, { what: isFull(why) ? 'room' : 'trial' });
      }
      let whole = true;
      let ended = false;
      const ask = async () => {
        if (ended || !whole) return;
        let timer;
        const silence = new Promise((resolve) => {
          timer = setTimeout(resolve, within, null);
        });
        child.stdin.write('held?\n');
        whole = await Promise.race([answer(), silence]) === 'whole' && whole;
        clearTimeout(timer);
      };
      return {
        async broken() {
          await ask();
          return !whole;
        },
        async end() {
          await ask();
          ended = true;
          child.stdin.end();
          await closed;
        },
      };
    },
  };
}

// The seconds each step of an update took, for its log: { of(name, work), add(name, ms), said() },
// `work()` timed as the step `name`, or `ms` of it that was timed elsewhere, one timed again added to
// what it took before.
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
