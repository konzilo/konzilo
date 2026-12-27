// What a raise of a site has to keep (ADR 0014), told by what the site held before it and holds
// after it, as raise/lib/held.js reads both: each person, who signs in with the same second factor,
// in the same role; every file of the source and every save of it; each post, live, scheduled, a
// draft or a coming version, as it stood; what visitors met at an address; each original in Git LFS;
// each submission, consent record, share link, purge and form's settings; the backup's destinations,
// with the snapshots their key opens; and the site's own files, byte for byte, but those the path of
// the raise itself changes. What comes to the site besides is no loss, but a file of its own is, since
// nothing of Konzilo's belongs there (ADR 0011). What it does depends on its arguments alone.
//
// What the release raised to changes on purpose is told from a loss so: of the source, by what the
// release's own steps make of the file as it was, which `brought` gives (raise/lib/brought.js), so that
// any other change is a loss, and so is a step that did not run; of everything else, by reading the
// site's answers, which a step that moves its data to a new shape leaves saying the same.

import { isDeepStrictEqual } from 'node:util';

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Each kind of thing kept: which one it is, among those of its kind, and what it is called.
const KINDS = {
  people: { key: ({ login }) => login, called: ({ login }) => `the person ${login}` },
  posts: { key: ({ path }) => path, called: ({ path }) => `the post ${path}` },
  coming: { key: ({ path }) => path, called: ({ path }) => `the coming version ${path}` },
  saves: { key: ({ sha }) => sha, called: ({ sha }) => `the save ${sha}` },
  met: { key: ({ what }) => what, called: ({ what, address }) => (address ? `${what}, at ${address},` : what) },
  originals: { key: ({ path }) => path, called: ({ path }) => `the original ${path}` },
  submissions: { key: ({ id }) => id, called: ({ id }) => `the submission ${id}` },
  consentRecords: { key: ({ id, chosen }) => `${id} ${chosen}`, called: ({ id, chosen }) => `the consent record ${id} of ${chosen}` },
  shares: { key: ({ id }) => id, called: ({ id }) => `the share link ${id}` },
  forms: { key: ({ name }) => name, called: ({ name }) => `the form ${name}` },
  purges: { key: ({ at }) => at, called: ({ at }) => `the purge of ${at}` },
};

const shortly = (value) => {
  const text = JSON.stringify(value) ?? 'nothing';
  return text.length <= 200 ? text : `${text.slice(0, 200)}…`;
};

// What of `before`, one kind of thing the site held, `after` no longer holds as it was, a line each, each
// thing by its `key` and by what it is `called`.
function lostOf(before, after, { key, called }) {
  const now = new Map(after.map((one) => [key(one), one]));
  return before.flatMap((one) => {
    const same = now.get(key(one));
    if (!same) return [`${called(one)} is gone`];
    return Object.entries(one).filter(([name, was]) => !isDeepStrictEqual(same[name], was)).map(([name, was]) => `${called(one)} has another ${name}: ${shortly(same[name])}, not ${shortly(was)}`);
  });
}

// The site's file that names its major, and what is wrong with it, `is`, as parsed, where it is to be
// what it was, `was`, but for the major `names`.
const MANIFEST = 'package.json';
function misnamed(was, is, names) {
  if (is.engines?.konzilo !== names) return [`the site's file ${MANIFEST} does not name ${names}`];
  return isDeepStrictEqual(is, { ...was, engines: { ...was.engines, konzilo: names } }) ? [] : [`the site's file ${MANIFEST} changed in more than the major it names`];
}

// What of `held`, as a raise filled the site and reads it before it raises it, is not there to lose, a
// line each, none where all is: a raise keeps what never worked as it was, and would be green.
export function notWhole({ people, posts, met, originals }) {
  const { people: person, posts: post, met: thing, originals: original } = KINDS;
  return [
    ...people.filter(({ signsIn }) => signsIn !== true).map((one) => `${person.called(one)} does not sign in: ${one.signsIn}`),
    ...posts.filter(({ shown }) => shown === false).map((one) => `${post.called(one)} does not show its words`),
    ...met.flatMap((one) => {
      if (one.status === 404 || one.status >= 500) return [`${thing.called(one)} answers ${one.status}`];
      if (one.shown === false) return [`${thing.called(one)} does not show its words`];
      return one.picture === null ? [`${thing.called(one)} shows no picture`] : [];
    }),
    ...originals.filter(({ sha256 }) => sha256 === null).map((one) => `${original.called(one)} is not there`),
  ];
}

const provesNothing = (kind) => new Error(`the site held no ${kind} before the raise, which so proves nothing of them`);

// What of `before`, what the site held, `after` no longer holds as it was, a line each, none where the
// raise kept everything. `names`: the major the path of the raise has the site's package.json name, or
// null where it names none. `brought`: what the release's own steps make of files of the source as they
// were, { path: the ID of what it then holds }. `written`: what the site's developer wrote in its own
// files for the release, { path: its SHA-256 } (raise/lib/made-for.js), a new one among them. A site that held nothing of a
// kind proves nothing of it, so that is an error.
export function lostIn(before, after, { names = null, brought = {}, written = {} } = {}) {
  const lost = [];
  for (const [kind, how] of Object.entries(KINDS)) {
    if (before[kind].length === 0) throw provesNothing(kind);
    lost.push(...lostOf(before[kind], after[kind], how));
  }
  if (Object.keys(before.source).length === 0) throw provesNothing('source files');
  for (const path of Object.keys(before.source).sort(byText)) {
    const [was, is] = [before.source[path], after.source[path]];
    if (is === undefined) lost.push(`the source file ${path} is gone`);
    else if (is !== (brought[path] ?? was)) lost.push(is === was ? `the source file ${path} is as it was, though the release's own steps change it` : `the source file ${path} changed`);
  }
  lost.push(...backupLost(before.backup, after.backup));
  if (Object.keys(before.files).length === 0) throw provesNothing('files');
  for (const path of [...new Set([...Object.keys(before.files), ...Object.keys(written), ...Object.keys(after.files)])].sort(byText)) {
    const [was, is] = [before.files[path], after.files[path]];
    if (is === undefined) lost.push(`the site's file ${path} is gone`);
    else if (was === undefined && !(path in written)) lost.push(`the site's file ${path} came with the raise`);
    else if (names !== null && path === MANIFEST) lost.push(...misnamed(before.manifest, after.manifest, names));
    else if (is !== (written[path] ?? was)) lost.push(`the site's file ${path} changed`);
  }
  return lost;
}

// The same of the site's backup, as raise/lib/backed-up.js reads it before and after: each destination,
// its level and when it is due, and the snapshots its key opened there. A snapshot taken since is no loss.
export function backupLost(before, after) {
  if (before.length === 0) throw provesNothing('backup destination');
  const called = ({ destination }) => `the backup destination ${destination}`;
  const standing = (all) => all.map(({ snapshots, ...one }) => one);
  const held = new Map(after.map(({ destination, snapshots }) => [destination, new Set(snapshots.map(({ id }) => id))]));
  return [
    ...lostOf(standing(before), standing(after), { key: ({ destination }) => destination, called }),
    ...before.flatMap((one) => one.snapshots.filter(({ id }) => held.has(one.destination) && !held.get(one.destination).has(id)).map(({ id, time }) => `${called(one)} no longer holds the snapshot ${id} of ${time}`)),
  ];
}

// Where what a site runs, `running`, as raise/lib/running.js reads it, is not its release, a line each,
// none where all is: a service on another image than `wanted` has, the image by digest of every service
// its Compose files have, or one the release has not; one of `services`, those the release starts on
// this site, that has no container, so that a new one that never came is told of; and one that ended
// with an error, that ran `before` and has ended, that starts over and over, or that is not well.
export function servicesOff({ running, before = {}, wanted, services }) {
  return [...new Set([...services, ...Object.keys(running)])].sort(byText).flatMap((service) => {
    if (!running[service]) return [`${service} does not run, though the release starts it`];
    const { image, status, exit, health } = running[service];
    if (!(service in wanted)) return [`${service} runs ${image}, and the release has no such service`];
    const off = image === wanted[service] ? [] : [`${service} runs ${image}, not ${wanted[service]}`];
    if (status === 'exited') {
      if (exit !== 0) off.push(`${service} has ended with ${exit}`);
      else if (before[service] && before[service].status !== 'exited') off.push(`${service} has ended, and ran before`);
    } else if (status !== 'running') off.push(`${service} is ${status}`);
    else if (health === 'unhealthy') off.push(`${service} is unhealthy`);
    return off;
  });
}
