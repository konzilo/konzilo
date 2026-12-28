// A post made from an incoming feed's item, as its source file (ADR 0079), which the feed reader
// writes, and which only it changes: published, with the item's title, its text as the body
// elements of its type, its date and the address of the original, a slug no other post of its type
// holds, made from its title as the editor makes one, and, under `feed`, the item's ID in its feed
// and what tells that the item has changed. Released, as its feed is removed, it is the same file
// without `feed`.

import { createHash } from 'node:crypto';
import { parseDocument } from 'yaml';

import { slugFrom } from '../format/article-parts.js';
import { LONGEST_SLUG, slugWithin } from '../format/slug.js';
import { FEED_ITEM, ORIGINAL_ADDRESS } from '../format/feed-post.js';
import { slugOf } from '../intake/post-file.js';
import { postParts } from '../intake/source.js';
import { feedBody } from './body.js';

// What tells that an item has changed: its title, its text, its date and its link, as the feed
// gives them, and nothing else of it.
export const itemVersion = ({ title, text, date, link }) => createHash('sha256').update(JSON.stringify([title, text, date, link])).digest('hex');

// The date of an item's post: its publishing moment, or `seen`, when it was first read, where it
// gives none, or one ahead of `now`.
export const postDate = (item, { seen, now }) => (item.date && item.date <= now ? item.date : seen);

// The last step of a link's path, without a file's extension of letters, such as `.html`, or ''.
const lastStep = (link) => {
  try {
    const steps = new URL(link).pathname.split('/').filter(Boolean);
    return decodeURIComponent(steps.at(-1) ?? '').replace(/\.[a-z]{1,5}$/i, '');
  } catch {
    return '';
  }
};

// A slug of `made` that none of `taken` is: `made`, else with `-2`, `-3` and on after it while that
// is taken, cut at a word where the two together would be too long.
export function freeOf(made, taken) {
  if (!taken.has(made)) return made;
  for (let count = 2; ; count += 1) {
    const slug = `${slugWithin(made, LONGEST_SLUG - `-${count}`.length)}-${count}`;
    if (!taken.has(slug)) return slug;
  }
}

// A slug for a new post of `item` that none of `taken` is: one made from its title, else from the
// last step of its link's path, else `item`, made free as freeOf() makes it.
export function freeSlug(item, taken = new Set()) {
  return freeOf(slugFrom(item.title) || (item.link ? slugFrom(lastStep(item.link)) : '') || 'item', taken);
}

// The slug a post's source file holds, as the build reads it: its own, else one made from its
// title; or null where it holds none the build would take.
export function slugHeld(text) {
  const { fields } = postParts(String(text));
  if (fields === undefined) return null;
  const title = typeof fields.title === 'number' ? String(fields.title) : typeof fields.title === 'string' ? fields.title.trim() : '';
  return slugOf({ fields, title }).slug ?? null;
}

// `item`: as read.js reads it. `site`: the site description, as checked. `type`: the post's.
// `seen`: when the item was first read. `now`: the moment of this read. `slug`: the post's, which
// the feed reader chooses so that no other post of its type holds it, and which a changed title
// keeps, so that its address stays, cut where it is longer than a post can go out with; else one made as freeSlug() makes it.
// `made`: its body, as feedBody() gives it of the item's text. Gives { text, slug,
// date, version, dropped }: the source file, and what it holds of each.
export function feedPostFile(item, { site, type, seen, now, slug: kept = null, made = feedBody(item.text, { site, type, base: item.link ?? undefined }) }) {
  const slug = kept === null ? freeSlug(item) : slugWithin(kept);
  const date = postDate(item, { seen, now });
  const version = itemVersion(item);
  const { body, dropped, textOnly = false } = made;
  const marks = { item: item.id, version, ...(dropped.length > 0 ? { dropped } : {}), ...(textOnly ? { textOnly } : {}) };
  const lines = [
    ['title', JSON.stringify(item.title)],
    ['slug', JSON.stringify(slug)],
    ['status', 'published'],
    ['date', date],
    // An article's main headline, which it requires: the item's title is its headline.
    ...type.fields.filter((field) => field.kind === 'headline').map((field) => [field.name, JSON.stringify(item.title)]),
    ...(item.link ? [[ORIGINAL_ADDRESS, JSON.stringify(item.link)]] : []),
    [FEED_ITEM, JSON.stringify(marks)],
  ];
  const head = lines.map(([key, value]) => `${key}: ${value}`).join('\n');
  return { text: `---\n${head}\n---\n${body === '' ? '' : `\n${body}\n`}`, slug, date, version, dropped };
}

const FRONT_MATTER = /^---[ \t]*\n([\s\S]*?\n)?---([ \t]*(?:\n[\s\S]*)?)$/;

// A post's source file without `feed`, as its feed is removed: a line of its own where the feed
// reader wrote it so, else its front matter written anew without it. A file without it is as it was.
export function releasedFile(text) {
  const found = FRONT_MATTER.exec(String(text).replace(/\r\n?/g, '\n'));
  if (!found) return text;
  const [, head = '', rest] = found;
  const lines = head.split('\n');
  const at = lines.findIndex((line) => line.startsWith(`${FEED_ITEM}:`));
  if (at === -1) return text;
  if (/^feed:[ \t]*\{.*\}[ \t]*$/.test(lines[at]) && !/^[ \t]/.test(lines[at + 1] ?? '')) {
    lines.splice(at, 1);
    return `---\n${lines.join('\n')}---${rest}`;
  }
  const document = parseDocument(head);
  document.delete(FEED_ITEM);
  return `---\n${String(document)}---${rest}`;
}
