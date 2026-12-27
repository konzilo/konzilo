// Where a local copy's demo content comes from (ADR 0025): the site repository's own, in its
// `demo-content/`, published content files as the core's are, else the core's. The command
// that fills a local copy's content folder and Compose's seed both ask here, so that a
// developer's copy and the editor's start from the same fiction. The core's is taken without what
// the site's description does not declare (demo-content-fit.js).
//
// A post of the demo content dated after the moment it is read is a scheduled post: the seed
// makes it a scheduled source file, which the intake publishes at its moment, and a copy
// without Compose, which has no clock that publishes, leaves it out. A post whose frontmatter
// says `status: draft`, a key that only demo content carries, is a draft: the seed makes it a
// draft source file, which the live preview shows and the public site does not, and a copy
// without Compose, which has no live preview, leaves it out, whatever its date. Both ask here
// too, so that they cannot disagree on which post that is. The page for addresses not found is
// neither, whatever its date and status, since it has no address at which it could wait.
//
// A post whose frontmatter lists others under `publishedWith`, by their paths in the demo content,
// a key that only demo content carries too, is set to be published with them, a publishing set
// (ADR 0084), which the seed writes into the file of sets. A copy without Compose leaves the members
// out, each a scheduled post or a draft, and the key out of any post it copies, so that the content
// folder never holds it.
//
// A file below a folder named for a collection with `-coming` after it, which no collection is
// named, is a coming version of a post (ADR 0098), which names its post under `versionOf` by the
// post's path in the demo content: the seed makes it a coming version's source file, beside its
// post's, and a copy without Compose, which has no editor to hold it and no intake to take it out,
// leaves the folder out, whatever the moment.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parse } from 'yaml';
import { siteDescriptionFileOf } from './built-in-templates.js';
import { isObject } from './checks.js';
import { CORE_DEMO_CONTENT, fittedTo } from './demo-content-fit.js';
import { isComingFolder } from './format/coming-version.js';
import { DRAFT } from './format/post-status.js';
import { NOT_FOUND_FILE, NOT_FOUND_FOLDER } from './format/not-found.js';
import { PUBLISHED_WITH } from './format/publishing-sets.js';
import { readSiteDescription } from './site-description.js';

// The folder, in a site repository, that holds its own demo content.
const SITE_DEMO_CONTENT = 'demo-content';

/**
 * @param {string} site the site repository's folder
 * @returns {string} the folder of published demo content a local copy of it starts with
 */
export function demoContentOf(site) {
  const own = join(site, SITE_DEMO_CONTENT);
  return existsSync(own) ? own : CORE_DEMO_CONTENT;
}

/**
 * A post's content file as its frontmatter and its body, the frontmatter read as the YAML the
 * content format writes it in (content-format.md), Windows line endings as the others. A file
 * without frontmatter is all body.
 * @param {string} text a post's content file
 * @returns {{ fields: object, body: string }}
 */
export function readPost(text) {
  const unix = text.replace(/\r\n/g, '\n');
  const match = /^---\n(?:([\s\S]*?)\n)?---(?:\n|$)([\s\S]*)$/.exec(unix);
  if (!match) return { fields: {}, body: unix };
  const fields = (match[1] ?? '').trim() === '' ? {} : parse(match[1]);
  return { fields: isObject(fields) ? fields : {}, body: match[2] };
}

/**
 * @param {object} fields a post's frontmatter, as readPost() gives it
 * @param {Date} now the moment it is read
 * @returns {boolean} whether the post is dated after that moment, and so is scheduled for its date
 */
export function isScheduled(fields, now) {
  const { date } = fields;
  return (typeof date === 'string' || date instanceof Date) && new Date(date) > now;
}

/**
 * @param {object} fields a post's frontmatter, as readPost() gives it
 * @returns {boolean} whether the post says it is a draft, which it is whatever its date
 */
export function isDraft(fields) {
  return fields.status === DRAFT;
}

// The key at the start of a line of frontmatter, bare or quoted, as YAML may write it.
const PUBLISHED_WITH_KEY = new RegExp(`^(["']?)${PUBLISHED_WITH}\\1[ \\t]*:`);

/**
 * A post's content file without the publishing set demo content may say in its frontmatter: the
 * key `publishedWith`, bare or quoted, and its value, the lines below it that go on with it, blank
 * ones among them, the rest of the file as it is, Windows line endings as the others.
 * @param {string} text a post's content file
 * @returns {string}
 */
export function withoutPublishedWith(text) {
  const lines = text.split('\n');
  const fence = (line) => /^---\r?$/.test(line);
  if (!fence(lines[0] ?? '')) return text;
  const end = lines.findIndex((line, at) => at > 0 && fence(line));
  if (end === -1) return text;
  const kept = [];
  let within = false;
  for (const [at, line] of lines.entries()) {
    if (at > 0 && at < end) {
      if (PUBLISHED_WITH_KEY.test(line)) {
        within = true;
        continue;
      }
      // A line that goes on with the value: blank, indented or an item of a list.
      if (within && /^(?:\s*$|[ \t]|-(?:[ \t]|\r?$))/.test(line)) continue;
    }
    within = false;
    kept.push(line);
  }
  return kept.join('\n');
}

/**
 * A post's content file without its publishing set, as withoutPublishedWith() gives it, checked
 * by reading its frontmatter as YAML again.
 * @param {string} text a post's content file
 * @param {string} path the post's path in the demo content, which an error names
 * @returns {string}
 * @throws {Error} where the frontmatter left still holds the key, or is no longer YAML
 */
function unmarked(text, path) {
  const left = withoutPublishedWith(text);
  let fields;
  try {
    ({ fields } = readPost(left));
  } catch (error) {
    throw new Error(`${path}: its frontmatter is no YAML once ${PUBLISHED_WITH} is taken out of it: ${error.message}`);
  }
  if (Object.hasOwn(fields, PUBLISHED_WITH)) throw new Error(`${path}: ${PUBLISHED_WITH} is written where a copy cannot take it out, so write it as a key on a line of its own`);
  return left;
}

/**
 * Copy a site repository's demo content into a content folder, all but each post that is a
 * draft or scheduled at `now`, the page for addresses not found never among them, and each folder
 * of coming versions, and a post's publishing set out of each post it copies; and of the core's demo
 * content what the site's description does not declare. Where that description cannot be read, which
 * Astro says at its start, the demo content is copied as it is.
 * @param {string} site the site repository's folder
 * @param {string} content the content folder to fill
 * @param {{ now?: Date }} [options] `now`, the moment of copying, after which a post's date makes it scheduled
 * @returns {{ from: string, scheduled: string[], drafts: string[], versions: string[], unmarked: string[], fitted: string|null }} the folder copied; each post left out, scheduled or a draft; each coming version left out; each post copied without the publishing set it said, by its path in it; and the line that tells what the site does not declare, or null
 */
export function copyDemoContent(site, content, { now = new Date() } = {}) {
  const from = demoContentOf(site);
  const fresh = !existsSync(content);
  try {
    return copied(from, content, now, fitOf(site, from));
  } catch (error) {
    // A content folder only partly filled would be kept as it is by the next run.
    if (fresh) rmSync(content, { recursive: true, force: true });
    throw error;
  }
}

function fitOf(site, from) {
  let description;
  try {
    description = readSiteDescription(siteDescriptionFileOf(site));
  } catch {
    return { without: [], texts: new Map(), said: null };
  }
  return fittedTo(description, from);
}

function copied(from, content, now, fit) {
  const scheduled = [];
  const drafts = [];
  const marked = [];
  const versions = [];
  const texts = new Map(fit.texts);
  const textOf = (inner) => texts.get(inner) ?? readFileSync(join(from, inner), 'utf8');
  cpSync(from, content, {
    recursive: true,
    filter: (path) => {
      const inner = path.slice(from.length + 1);
      // A folder of coming versions, at the demo content's root, is left out whole.
      if (isComingFolder(inner) && !inner.includes('/') && statSync(path).isDirectory()) {
        versions.push(...readdirSync(path, { recursive: true }).filter((name) => name.endsWith('.md')).map((name) => `${inner}/${name}`));
        return false;
      }
      if (fit.without.includes(inner)) return false;
      // What is written below in other words than it is.
      if (!path.endsWith('.md')) return !texts.has(inner);
      const { fields } = readPost(readFileSync(path, 'utf8'));
      const always = inner === NOT_FOUND_FILE || inner.startsWith(`${NOT_FOUND_FOLDER}/`);
      const left = always ? null : isDraft(fields) ? drafts : isScheduled(fields, now) ? scheduled : null;
      left?.push(inner);
      if (left !== null) {
        texts.delete(inner);
        return false;
      }
      // Written below without it.
      if (Object.hasOwn(fields, PUBLISHED_WITH)) marked.push(inner);
      return !Object.hasOwn(fields, PUBLISHED_WITH) && !texts.has(inner);
    },
  });
  for (const inner of marked) texts.set(inner, unmarked(textOf(inner), inner));
  for (const [inner, text] of texts) {
    mkdirSync(dirname(join(content, inner)), { recursive: true });
    writeFileSync(join(content, inner), text);
  }
  return { from, scheduled: scheduled.sort(), drafts: drafts.sort(), versions: versions.sort(), unmarked: marked.sort(), fitted: fit.said };
}
