// A body's embedded videos for the structured data (ADR 0090, ADR 0024): what their services
// say of them, asked once for each save of a post, kept in the ledger with the hash of the
// source file it was asked for, and written into the post's content file, from which the page
// makes a VideoObject of each.
//
// The builder's run of the intake asks, for each post on the site's way, published or
// scheduled, whose source file is not one the ledger knows (videosToAsk()), each
// video's service at the oEmbed endpoint the rule data fixes for it, never at an address the post
// gives, all at once and none longer than the time limit (askVideoFacts()). The intake, which
// asks nothing, is handed what they gave by the post's key, and takes what the ledger kept for the
// same source file otherwise: a live preview, the check of waiting posts, a share link's build
// and a build of a post not saved since all use what was kept.
//
// A coming version's videos go public with it (ADR 0098), so it is asked as a post is, published
// or scheduled, and what its services gave is kept by its file's path without its extension, as
// the ledger names it, while the file stands. Its post's content file holds them from the build
// the version goes out in. The save that brings the version into its post's own file is no save of
// an editor's: the build of it asks nothing, and what was kept for the version's file is kept for
// the post's own from then on, so that the content file is the same before and after the save.
//
// What is kept of a post: { source, videos }, the SHA-256 of its source file and, by each
// video's address, its facts, { name, thumbnailUrl, uploadDate, duration, description }, the last
// three where the service gives them; { refused: true } where the service refused it, as for a
// video that is private or gone, or gave too little to mark it up; or { unanswered: true } where
// it did not answer within the time limit, which the intake warns of, since saving again can help.

import { embedOf, VIDEO_FACTS } from '../format/embeds.js';
import rules from '../format/rules.json' with { type: 'json' };
import { versionKeyOf } from '../format/coming-version.js';
import { DRAFT } from '../format/post-status.js';
import { reader as siteReader } from './reader.js';
import { ownOf } from './run.js';
import { readSource } from './source.js';
import { say } from './words.js';

// How long a save waits at most for a service, in milliseconds: every service is asked at once.
export const VIDEO_TIME_LIMIT = 5000;

// The most of an answer that is read, in bytes: an oEmbed answer is a few hundred.
const ANSWER_MOST = 256 * 1024;

const isComment = (node) => node.type === 'html' && ['<!-- -->', '<!---->'].includes(node.value.trim());

// The blocks of a body, none where it cannot be read, which the intake refuses it for.
function blocksOf(body, reader) {
  try {
    return reader.tree(body).children ?? [];
  } catch {
    return [];
  }
}

// The videos of a body that are marked up, in order, each once: { address, service, name, oembed },
// an address alone in a paragraph at the body's top level that a service takes as a video whose
// facts its oEmbed endpoint gives (format/embeds.js), as the body's check reads an embed.
export function videosIn(body, reader = siteReader) {
  if (typeof body !== 'string' || !body.includes('https://')) return [];
  const found = new Map();
  for (const node of blocksOf(body, reader)) {
    if (node.type !== 'paragraph') continue;
    const [link, ...rest] = node.children.filter((child) => !isComment(child));
    if (rest.length > 0 || link?.type !== 'link' || link.title || link.children.length !== 1) continue;
    if (link.children[0].type !== 'text' || link.children[0].value !== link.url) continue;
    if (body.slice(link.position?.start?.offset, link.position?.end?.offset).startsWith('[')) continue;
    const embed = embedOf(link.url, rules);
    if (embed.reason || !embed.video?.oembed || found.has(link.url)) continue;
    found.set(link.url, { address: link.url, service: embed.service, name: embed.name, oembed: embed.video.oembed });
  }
  return [...found.values()];
}

// What the builder's run asks: each post and each coming version of the source files `files`, as
// the site description `site` reads them, published or scheduled, whose source file the ledger
// `ledger` does not know, with the videos it marks up: [{ key, source, videos }]. The ledger knows
// a source file it kept a post's videos' facts for, and one the intake last took the post from, so
// that a post not saved since is asked nothing, whether its videos were asked before or not, as on
// a site that takes the release that marks videos up. `changes`: who last changed what, as the
// intake takes it: a post's file that the version writer's save wrote, bringing a coming version
// into it, is asked nothing, since the coming version was.
export function videosToAsk({ files, site, ledger, changes = {} }) {
  const known = (post) => [ledger?.videos?.[post.key]?.source, ledger?.posts?.[post.key]?.source].includes(post.hash) || Boolean(changes?.[post.path]?.versionFile);
  const source = readSource(files, site);
  return [...source.posts, ...source.versions]
    .filter((post) => post.hash && !known(post))
    .filter((post) => post.fields?.status !== undefined && post.fields.status !== null && post.fields.status !== DRAFT)
    .map((post) => ({ key: post.key, source: post.hash, videos: videosIn(post.body) }))
    .filter((post) => post.videos.length > 0);
}

// What each video's service says of it, for the posts `toAsk`, as videosToAsk() gives them: a
// map, by a post's key, of what is kept of it, { source, videos }. Every service is asked at once,
// by `fetch`, each no longer than `timeLimit` milliseconds, and follows no redirect.
export async function askVideoFacts(toAsk, { fetch = globalThis.fetch, timeLimit = VIDEO_TIME_LIMIT } = {}) {
  const asked = new Map();
  await Promise.all(toAsk.map(async ({ key, source, videos }) => {
    const answers = await Promise.all(videos.map(async (video) => [video.address, await askOne(video, fetch, timeLimit)]));
    asked.set(key, { source, videos: Object.fromEntries(answers) });
  }));
  return asked;
}

async function askOne({ address, oembed }, fetch, timeLimit) {
  const request = new URL(oembed);
  request.searchParams.set('url', address);
  request.searchParams.set('format', 'json');
  try {
    const response = await fetch(request.href, { signal: AbortSignal.timeout(timeLimit), redirect: 'error', headers: { accept: 'application/json' } });
    // A service that fails, or is asked too often, may answer when the post is saved again; one
    // that refuses the video will not.
    if (response.status === 429 || response.status >= 500) return { unanswered: true };
    if (!response.ok) return { refused: true };
    const text = await response.text();
    if (text.length > ANSWER_MOST) return { refused: true };
    return factsOf(JSON.parse(text));
  } catch (error) {
    return error instanceof SyntaxError ? { refused: true } : { unanswered: true };
  }
}

// What an oEmbed answer says of a video: its title as its name and its thumbnail, without which
// it is not marked up, and its day, duration and description, where it gives them.
export function factsOf(answer) {
  if (answer === null || typeof answer !== 'object') return { refused: true };
  const name = typeof answer.title === 'string' ? answer.title.trim() : '';
  const thumbnailUrl = httpsAddress(answer.thumbnail_url);
  if (name === '' || thumbnailUrl === null) return { refused: true };
  const day = typeof answer.upload_date === 'string' ? /^\d{4}-\d{2}-\d{2}/.exec(answer.upload_date)?.[0] : undefined;
  const seconds = Number(answer.duration);
  const description = typeof answer.description === 'string' ? answer.description.trim() : '';
  return {
    name,
    thumbnailUrl,
    ...(day ? { uploadDate: day } : {}),
    ...(Number.isFinite(seconds) && seconds >= 1 ? { duration: isoDuration(seconds) } : {}),
    ...(description ? { description } : {}),
  };
}

function httpsAddress(given) {
  if (typeof given !== 'string') return null;
  try {
    return new URL(given).protocol === 'https:' ? given : null;
  } catch {
    return null;
  }
}

// A number of seconds as ISO 8601's duration, PT1H2M5S, to the second.
function isoDuration(seconds) {
  const whole = Math.round(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = whole % 60;
  return `PT${hours ? `${hours}H` : ''}${minutes ? `${minutes}M` : ''}${rest || (!hours && !minutes) ? `${rest}S` : ''}`;
}

// What is kept of a post's videos in this run: what the builder asked for its source file, else
// what the ledger kept for the same file, else, for a post's file as the version writer's save
// wrote it, what the ledger kept for the coming version the save brought into it (ADR 0098), else
// null.
export function keptVideos(post, run) {
  const asked = run.videos(post.key);
  if (asked && asked.source === post.hash) return asked;
  const kept = run.ledger.videos?.[post.key];
  if (kept && kept.source === post.hash) return kept;
  const versionFile = post.path === undefined ? undefined : run.changes?.[post.path]?.versionFile;
  const brought = typeof versionFile === 'string' ? run.ledger.videos?.[versionKeyOf(versionFile)] : undefined;
  return brought ? { source: post.hash, videos: brought.videos } : null;
}

// A post's videos in its content file: { line, warnings }, the line [VIDEO_FACTS, JSON] of the
// videos its service gave facts of, in the body's order, each with its address and with
// `published`, the post's publication date, as its day where the service gave none; null where
// there are none. A video whose service did not answer is warned of. A post read from its coming
// version has what is kept of the version's file.
export function videoFactsOf(post, run, published) {
  const kept = keptVideos(post.version ? { key: post.version.key, hash: post.hash } : post, run);
  if (kept === null) return { line: null, warnings: [] };
  const facts = [];
  const warnings = [];
  for (const video of videosIn(post.body, run.reader)) {
    const given = kept.videos?.[video.address];
    if (given?.unanswered) warnings.push({ reason: say('warning.video-unanswered', { address: video.address, service: video.name }) });
    if (!given?.name) continue;
    const { name, thumbnailUrl, uploadDate = published, duration, description } = given;
    facts.push({ address: video.address, name, thumbnailUrl, uploadDate, ...(duration ? { duration } : {}), ...(description ? { description } : {}) });
  }
  return { line: facts.length === 0 ? null : [VIDEO_FACTS, JSON.stringify(facts)], warnings };
}

// What the ledger keeps of the posts' videos, by their keys, sorted: each post in source that has
// any, as this run took it, for a post read from its coming version what is kept for the post's own
// source file, and each coming version in source that has any, by its file's path without its
// extension (ADR 0098).
export function videosLedger(run) {
  const entries = [...run.source.posts.filter((post) => !post.gone).map((post) => ({ key: post.key, path: ownOf(post).path, hash: ownOf(post).hash })), ...run.source.versions]
    .map((post) => [post.key, keptVideos(post, run)])
    .filter(([, kept]) => kept !== null && Object.keys(kept.videos ?? {}).length > 0);
  return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
