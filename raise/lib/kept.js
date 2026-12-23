// What a raise of a site has to keep (ADR 0014), told by what the site held before it and holds
// after it, as raise/lib/filled.js reads both: each person, who signs in with the same second factor
// and may do what they could; each post, its source as it was, and shown to visitors; each
// submission and each consent record; and the site's own files, byte for byte, but those the path of
// the raise itself changes. What comes to the site besides is no loss, but a file of its own is, since
// nothing of Konzilo's belongs there (ADR 0011). What it does depends on its arguments alone.

import { isDeepStrictEqual } from 'node:util';

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Each kind of thing kept: which one it is, among those of its kind, and what it is called.
const KINDS = {
  people: { key: ({ login }) => login, called: ({ login }) => `the person ${login}` },
  posts: { key: ({ path }) => path, called: ({ path }) => `the post ${path}` },
  submissions: { key: ({ id }) => id, called: ({ id }) => `the submission ${id}` },
  consentRecords: { key: ({ id, chosen }) => `${id} ${chosen}`, called: ({ id, chosen }) => `the consent record ${id} of ${chosen}` },
};

const shortly = (value) => {
  const text = JSON.stringify(value) ?? 'nothing';
  return text.length <= 200 ? text : `${text.slice(0, 200)}…`;
};

// What of `before`, what the site held, `after` no longer holds as it was, a line each, none where the
// raise kept everything. `changes`: the site's files the path of the raise changes. A site that held
// nothing of a kind proves nothing of it, so that is an error.
export function lostIn(before, after, { changes = [] } = {}) {
  const lost = [];
  for (const [kind, { key, called }] of Object.entries(KINDS)) {
    if (before[kind].length === 0) throw new Error(`the site held no ${kind} before the raise, which so proves nothing of them`);
    const now = new Map(after[kind].map((one) => [key(one), one]));
    for (const one of before[kind]) {
      const same = now.get(key(one));
      if (!same) {
        lost.push(`${called(one)} is gone`);
        continue;
      }
      for (const [name, was] of Object.entries(one)) {
        if (!isDeepStrictEqual(same[name], was)) lost.push(`${called(one)} has another ${name}: ${shortly(same[name])}, not ${shortly(was)}`);
      }
    }
  }
  if (Object.keys(before.files).length === 0) throw new Error('the site held no files before the raise, which so proves nothing of them');
  for (const path of [...new Set([...Object.keys(before.files), ...Object.keys(after.files)])].sort(byText)) {
    const [was, is] = [before.files[path], after.files[path]];
    if (is === undefined) lost.push(`the site's file ${path} is gone`);
    else if (was === undefined) lost.push(`the site's file ${path} came with the raise`);
    else if (was !== is && !changes.includes(path)) lost.push(`the site's file ${path} changed`);
    else if (was === is && changes.includes(path)) lost.push(`the site's file ${path} is as it was, though the path changes it`);
  }
  return lost;
}

// Where the images a site runs, `running`, service to its image by digest, are not those of its
// release, `wanted`, the same of every service its Compose files have, a line each, none where all
// are: a service that runs another image, or one the release has not; and one of `before`, the
// services that ran before, that runs no more, though the release has it.
export function imagesOff({ running, before, wanted }) {
  return [...new Set([...before, ...Object.keys(running)])].sort(byText).flatMap((service) => {
    if (!(service in running)) return service in wanted ? [`${service} does not run, and ran before`] : [];
    if (!(service in wanted)) return [`${service} runs ${running[service]}, and the release has no such service`];
    return running[service] === wanted[service] ? [] : [`${service} runs ${running[service]}, not ${wanted[service]}`];
  });
}
