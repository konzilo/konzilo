// How the server test finds the address of a host of the test zone, from the machine that runs it:
// from the zone's own name servers, so that nothing between the test and the site hangs on the name
// server of whatever network the test runs on, nor on this machine's resolver, which may keep a
// failed answer for more than a minute (macOS) and give it as if the name did not exist. That the
// names lead to the server from outside is proved by the CA, which issues each certificate, and by
// the browsers on the server.
//
// Where none of the zone's servers answers, the lookup has failed, and the host is found as this
// machine finds any name, by its resolver, or by its name server asked itself, past what the
// resolver keeps, or by the zone's servers asked again. Each failed lookup is recorded, a line in
// the file's log and a mark in the run's report, with what each of them said, and what the name
// server said at the same moment of a name of another zone, so that a fault of the zone's provider
// can be told from one of the name server's or beyond it. A lookup the zone's servers answered, but
// only after more than a second, as where one of them is silent, is recorded as slow, since it too
// held the test.

import { lookup, Resolver } from 'node:dns/promises';

import { duration, grouped, span } from './record.js';

// A name of another zone, one the run needs anyway, whose address lives as short a time as the test
// zone's records do, a minute, so that a name server asks for it anew about as often.
const OTHER = 'github.com';

const nameServer = async (name) => (await new Resolver({ timeout: 3000, tries: 2 }).resolve4(name))[0];
const machine = async (name) => (await lookup(name, { family: 4 })).address;

// The addresses of the own name servers of the zone `zone`, by this machine's name server.
const whereServersAre = async (zone) => {
  const found = await Promise.allSettled((await new Resolver().resolveNs(zone)).map(nameServer));
  const servers = found.filter(({ status }) => status === 'fulfilled').map(({ value }) => value);
  if (servers.length === 0) throw found[0].reason;
  return servers;
};

// A name server's answer that a name has no address, which another of the zone's would not better.
const NONE = new Set(['ENOTFOUND', 'ENODATA']);

// Asks the own name servers of the zone `zone()` themselves for a name's address, one after another
// until one answers, twice at most, each for `timeout` ms. The one that answered last is asked
// first, so that a silent one is waited for once, and not at every lookup. `where` tells where they
// are, asked at the first lookup, and again until it has told; a failure to tell is said to be that,
// and none of theirs.
export function ownServers(zone, { where = whereServersAre, timeout = 2000 } = {}) {
  let servers = null;
  return async (name) => {
    try {
      servers ??= await where(zone());
    } catch (error) {
      throw Object.assign(new Error(`where the name servers of ${zone()} are: ${error.message}`), { code: `nothing, since its name server said ${error.code ?? error.message} of where they are` });
    }
    let failure;
    for (const server of [...servers, ...servers]) {
      const resolver = new Resolver({ timeout, tries: 1 });
      resolver.setServers([server]);
      try {
        const [address] = await resolver.resolve4(name);
        servers = [server, ...servers.filter((other) => other !== server)];
        return address;
      } catch (error) {
        if (NONE.has(error.code)) throw error;
        failure = error;
      }
    }
    throw failure;
  };
}

// What one who was asked said each time, `answers` in order, the same one after another said once.
const each = (answers) => {
  const told = [];
  for (const answer of answers) {
    if (told.at(-1)?.answer === answer) told.at(-1).times += 1;
    else told.push({ answer, times: 1 });
  }
  return told.map(({ answer, times }) => (times === 1 ? answer : `${answer} ${times} times`)).join(', then ');
};

const lineOf = ({ name, ms, zone, machine: said, nameServer: asked, other, found }) => `a name lookup failed, and held the test ${duration(ms)}${found ? '' : ', until it gave up'}: of ${name}, the zone's own servers said ${each(zone)}; this machine's resolver, ${said}; its name server, ${each(asked)}, and of ${other.name}, another zone's name, asked at the same moment, ${other.said}`;

// The lookups of the file `file` of the server test: { find(name), marks }, `find` the address of
// `name`, a host of the zone `zoneName()`, and `marks` the mark of each lookup so far that failed,
// or that took more than `long` ms, `slow`, which `note` is given too as it ends, with its line. A
// lookup that failed is asked again every `every` ms, for `within` ms at most, and then throws what
// this machine's resolver said. `zone`, `machine` and `nameServer` each ask one of the three, and
// `other` is the other zone's name, as a test puts others in their place.
export function lookupsOf({ file, zoneName, note = () => {}, every = 5000, within = 180_000, long = 1000, zone = ownServers(zoneName), other = OTHER, ...ways }) {
  const marks = [];
  const marked = (mark, line) => {
    marks.push(mark);
    note(mark, line);
  };
  // An answer of `way` for `name`: { address, said }, or { error, said }, `said` the address or the
  // failure's code.
  const answer = async (way, name) => {
    try {
      const address = await way(name);
      return { address, said: address };
    } catch (error) {
      return { error, said: error.code ?? error.message };
    }
  };
  const [ofMachine, ofNameServer] = [ways.machine ?? machine, ways.nameServer ?? nameServer];
  return {
    marks,
    async find(name) {
      const begun = Date.now();
      const first = await answer(zone, name);
      if (first.address) {
        const ms = Date.now() - begun;
        if (ms > long) marked({ mark: 'lookup', slow: true, file, name, zone: [first.said], found: first.address, begun, ms }, `a name lookup was slow, and held the test ${duration(ms)}: of ${name}, which the zone's own servers answered`);
        return first.address;
      }
      const [here, there, elsewhere] = await Promise.all([answer(ofMachine, name), answer(ofNameServer, name), answer(ofNameServer, other)]);
      const mark = { mark: 'lookup', file, name, zone: [first.said], machine: here.said, nameServer: [there.said], other: { name: other, said: elsewhere.said }, found: here.address ?? there.address ?? null };
      while (!mark.found && Date.now() - begun < within) {
        await new Promise((go) => setTimeout(go, every));
        const [own, again] = await Promise.all([answer(zone, name), answer(ofNameServer, name)]);
        mark.zone.push(own.said);
        mark.nameServer.push(again.said);
        mark.found = own.address ?? again.address ?? null;
      }
      Object.assign(mark, { begun, ms: Date.now() - begun });
      marked(mark, lineOf(mark));
      if (!mark.found) throw here.error;
      return mark.found;
    },
  };
}

const lookups = (count) => `${count} ${count === 1 ? 'name lookup' : 'name lookups'}`;

// A line of the lookups among a run's `marks` that failed or were slow, each kind by itself: how
// many, how long they held the run, those at the same time counted once, and how many of each name,
// with, of a failed one, whether the zone's own servers answered once they were asked again; or null
// where there were none of either.
export function lookupsLine(marks) {
  const all = marks.filter(({ mark }) => mark === 'lookup');
  const [failed, slow] = [all.filter((mark) => !mark.slow), all.filter((mark) => mark.slow)];
  const answered = ({ zone }) => zone.some((said) => /^\d/.test(said));
  const names = grouped(failed, ({ name }) => name).map(([name, ofName], at) => {
    const by = at === 0 ? 'the zone\'s own servers' : 'they';
    const count = ofName.filter(answered).length;
    const times = count > 0 && count < ofName.length ? `, ${count} of ${ofName.length} times` : '';
    return `${ofName.length} of ${name}, which ${by} ${count === 0 ? 'never answered' : 'answered once asked again'}${times}`;
  });
  const told = [];
  if (failed.length > 0) told.push(`${lookups(failed.length)} failed, and held the run ${duration(span(failed))} in all: ${names.join('; ')}`);
  if (slow.length > 0) told.push(`${lookups(slow.length)} ${slow.length === 1 ? 'was' : 'were'} slow, and held the run ${duration(span(slow))} in all: ${grouped(slow, ({ name }) => name).map(([name, ofName]) => `${ofName.length} of ${name}`).join('; ')}`);
  return told.join('. ') || null;
}

// What a sample taken while the lookups of `marks` failed or were slow says of them: { mark, said },
// what its mark holds besides, and the end of its line; nothing of either where there were none.
export function heldBy(marks) {
  if (marks.length === 0) return { mark: {}, said: '' };
  const heldMs = span(marks);
  const slow = marks.filter((mark) => mark.slow).length;
  const failed = marks.length - slow;
  const kinds = [[failed, 'failed'], [slow, 'slow']].filter(([count]) => count > 0).map(([count, kind]) => `${count} ${kind}`).join(' and ');
  return { mark: { lookups: { failed, slow, heldMs } }, said: `; taken across ${kinds} ${marks.length === 1 ? 'name lookup' : 'name lookups'}, which held this machine ${duration(heldMs)} of it, so its time is not the site's alone` };
}
