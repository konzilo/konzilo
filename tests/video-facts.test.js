// A body's embedded videos in the structured data (ADR 0090, ADR 0024): a video of a service
// whose oEmbed endpoint the rule data names is asked of that service once per save, by the
// builder's run that takes up the save, never at an address the post gives and never longer than
// the time limit; what the service gave is kept in the ledger with the source file's hash, handed
// to the intake, written into the post's content file, and made a VideoObject of the page. A
// service that does not answer leaves the video out with a warning until the post is saved again;
// one that refuses the video leaves it out without one; a day it does not give is the post's
// publication date. The services here are stubs: nothing reaches the network.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { headTags } from '../src/astro/search-and-sharing.js';
import { askVideoFacts, videosToAsk } from '../src/intake/videos.js';
import { sha256 } from '../src/intake/source.js';
import { siteDescription } from '../src/site-description.js';
import { asFiles, run, sourcePost, written } from './lib/intake.js';

const declared = {
  language: 'en_GB',
  images: { smallestWidth: 1, displayWidth: 1 },
  types: {
    article: { collection: 'articles', address: '/{slug}/', elements: ['paragraph', 'embed'] },
    note: { label: 'Note', plural: 'Notes', collection: 'notes', address: '/notes/{slug}/', elements: ['paragraph', 'embed'], fields: {} },
  },
};
const site = siteDescription(declared);

const VIMEO = 'https://vimeo.com/76979871';
const YOUTUBE = 'https://www.youtube.com/watch?v=Kz3pQ8vXw1A';
const LOOM = 'https://www.loom.com/share/0123456789abcdef0123456789abcdef';
const PLAYLIST = 'https://www.youtube.com/playlist?list=PL0123456789';
const SPOTIFY = 'https://open.spotify.com/episode/0123456789abcdefghijkl';
const SCREEN9 = 'https://qcnl.tv/e/abc123';

const PATH = 'articles/111111111111.md';
const article = (body, fields = {}) => sourcePost({ title: 'Harbour film', slug: 'harbour-film', status: 'published', date: '2026-10-20T08:00:00Z', headline: 'Harbour film', ...fields }, body);

// A stand-in for every service: its answer to each video's address, by the address the request
// names, `null` for none in time; and the addresses asked, each as the request named it.
function services(answers) {
  const asked = [];
  const fetch = (address, { signal } = {}) => {
    asked.push(address);
    const video = new URL(address).searchParams.get('url');
    const answer = answers[video];
    if (answer === null || answer === undefined) {
      return new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)));
    }
    const { status = 200, body = {} } = answer;
    return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
  };
  return { fetch, asked };
}

const vimeoAnswer = { body: { type: 'video', title: 'The harbour at dusk', thumbnail_url: 'https://i.vimeocdn.com/video/452001751-640.jpg', upload_date: '2013-10-15 14:08:29', duration: 3725, description: 'Boats come in.' } };
const plainAnswer = (title) => ({ body: { type: 'video', title, thumbnail_url: `https://img.example.com/${encodeURIComponent(title)}.jpg` } });

// A save taken up by the builder: what it asks, then the intake handed what the services gave.
async function build(files, answers, { ledger = null, timeLimit = 50 } = {}) {
  const stand = services(answers);
  const toAsk = videosToAsk({ files: asFiles(files), site, ledger });
  const asked = await askVideoFacts(toAsk, { fetch: stand.fetch, timeLimit });
  const result = run(files, site, { ledger, videos: (key) => asked.get(key) ?? null });
  return { result, asked: stand.asked };
}

const factsOf = (result, path = 'articles/harbour-film.md') => {
  const line = /\nvideoFacts: (.*)\n/.exec(written(result)[path] ?? '');
  return line ? JSON.parse(line[1]) : null;
};
const videoWarnings = (result) => result.warnings.filter((warning) => warning.name === 'warning.video-unanswered');

describe('a post with a Vimeo video, saved against its service', () => {
  test('asks the service\'s endpoint once, keeps what it gave, and writes it into the post\'s content file', async () => {
    const { result, asked } = await build({ [PATH]: article(`Text.\n\n${VIMEO}`) }, { [VIMEO]: vimeoAnswer });
    assert.deepEqual(result.refusals, []);
    assert.equal(asked.length, 1);
    const request = new URL(asked[0]);
    assert.equal(`${request.origin}${request.pathname}`, 'https://vimeo.com/api/oembed.json');
    assert.equal(request.searchParams.get('url'), VIMEO);
    assert.deepEqual(factsOf(result), [{ address: VIMEO, name: 'The harbour at dusk', thumbnailUrl: 'https://i.vimeocdn.com/video/452001751-640.jpg', uploadDate: '2013-10-15', duration: 'PT1H2M5S', description: 'Boats come in.' }]);
    assert.deepEqual(result.ledger.videos, { 111111111111: { source: sha256(article(`Text.\n\n${VIMEO}`)), videos: { [VIMEO]: { name: 'The harbour at dusk', thumbnailUrl: 'https://i.vimeocdn.com/video/452001751-640.jpg', uploadDate: '2013-10-15', duration: 'PT1H2M5S', description: 'Boats come in.' } } } });
    assert.deepEqual(videoWarnings(result), []);
  });

  test('a build of the post unchanged asks nothing and writes the same file from what was kept', async () => {
    const files = { [PATH]: article(`Text.\n\n${VIMEO}`) };
    const first = await build(files, { [VIMEO]: vimeoAnswer });
    const again = await build(files, {}, { ledger: first.result.ledger });
    assert.deepEqual(again.asked, []);
    assert.equal(written(again.result)['articles/harbour-film.md'], written(first.result)['articles/harbour-film.md']);
    // What the intake runs without a builder that asks, a live preview's, keeps the facts too.
    const preview = run(files, site, { ledger: first.result.ledger });
    assert.deepEqual(factsOf(preview), factsOf(first.result));
    assert.deepEqual(preview.ledger.videos, first.result.ledger.videos);
  });

  test('a post the ledger knows unchanged, its videos never asked, as on a site that takes this release, is asked nothing until it is saved again', async () => {
    const files = { [PATH]: article(`Text.\n\n${VIMEO}`) };
    const before = run(files, site);
    assert.equal(before.ledger.videos, undefined);
    const unchanged = await build(files, { [VIMEO]: vimeoAnswer }, { ledger: before.ledger });
    assert.deepEqual(unchanged.asked, []);
    assert.equal(factsOf(unchanged.result), null);
    const saved = await build({ [PATH]: article(`Saved again.\n\n${VIMEO}`) }, { [VIMEO]: vimeoAnswer }, { ledger: unchanged.result.ledger });
    assert.equal(saved.asked.length, 1);
    assert.equal(factsOf(saved.result)[0].name, 'The harbour at dusk');
  });

  test('a draft is not asked, nor a post whose videos no service marks up', async () => {
    const draft = await build({ [PATH]: article(VIMEO, { status: 'draft' }) }, { [VIMEO]: vimeoAnswer });
    assert.deepEqual(draft.asked, []);
    const none = await build({ [PATH]: article(`${PLAYLIST}\n\n${SPOTIFY}\n\n${SCREEN9}`) }, {});
    assert.deepEqual(none.asked, []);
    assert.equal(factsOf(none.result), null);
    assert.equal(none.result.ledger.videos, undefined);
    assert.deepEqual(videoWarnings(none.result), []);
  });
});

describe('a service that does not answer in time', () => {
  test('never holds the save back: the post goes live with a warning naming the video and its service, and no facts', async () => {
    const started = Date.now();
    const { result } = await build({ [PATH]: article(VIMEO) }, { [VIMEO]: null }, { timeLimit: 100 });
    assert.ok(Date.now() - started < 1000);
    assert.equal(result.posts[0].state, 'live');
    assert.equal(factsOf(result), null);
    const [warning, ...more] = videoWarnings(result);
    assert.deepEqual(more, []);
    assert.equal(warning.file, PATH);
    assert.deepEqual(warning.values, { address: VIMEO, service: 'Vimeo' });
    assert.match(warning.message, /Vimeo did not answer in time about the video https:\/\/vimeo\.com\/76979871/);
  });

  test('keeps its warning in later builds until the post is saved again and the service answers', async () => {
    const first = await build({ [PATH]: article(VIMEO) }, { [VIMEO]: null });
    const later = await build({ [PATH]: article(VIMEO) }, { [VIMEO]: vimeoAnswer }, { ledger: first.result.ledger });
    assert.deepEqual(later.asked, []);
    assert.equal(videoWarnings(later.result).length, 1);
    const saved = await build({ [PATH]: article(`Saved again.\n\n${VIMEO}`) }, { [VIMEO]: vimeoAnswer }, { ledger: later.result.ledger });
    assert.equal(saved.asked.length, 1);
    assert.deepEqual(videoWarnings(saved.result), []);
    assert.equal(factsOf(saved.result)[0].name, 'The harbour at dusk');
  });

  test('a scheduled post saved while it does not answer goes live at its moment with the facts and the warning of its last save', async () => {
    const scheduled = article(VIMEO, { status: 'scheduled', date: '2026-11-10T08:00:00Z' });
    const { result: saved } = await build({ [PATH]: scheduled }, { [VIMEO]: null });
    assert.equal(saved.posts[0].state, 'waiting');
    const out = run({ [PATH]: scheduled }, site, { ledger: saved.ledger, now: new Date('2026-11-11T08:00:00Z') });
    assert.equal(out.posts[0].state, 'live');
    assert.equal(videoWarnings(out).length, 1);
  });
});

// ADR 0098: a coming version's videos go public with it, so their services are asked when it is
// saved scheduled or published, as a post's are, and what they gave is kept by the version's file.
describe('a coming version with a video', () => {
  const VERSION = 'articles-coming/222222222222.md';
  const MOMENT = '2026-11-10T08:00:00Z';
  const coming = (body, fields = {}) => article(body, { versionOf: '111111111111', status: 'scheduled', moment: MOMENT, ...fields });
  const files = { [PATH]: article('No film yet.'), [VERSION]: coming(`The film.\n\n${VIMEO}`) };
  // A history of saves and builds, each at its moment, from the ledger the last left.
  async function history(...steps) {
    let ledger = null;
    const builds = [];
    for (const [given, now, answers] of steps) {
      const stand = services(answers);
      const asked = await askVideoFacts(videosToAsk({ files: asFiles(given), site, ledger }), { fetch: stand.fetch, timeLimit: 50 });
      const result = run(given, site, { ledger, now: new Date(now), videos: (key) => asked.get(key) ?? null });
      ledger = JSON.parse(written(result)['.post-ids.json']);
      builds.push({ result, asked: stand.asked });
    }
    return builds;
  }

  test('is asked of its service once, when it is saved scheduled, and its post\'s content file holds what the service gave from the moment it goes out', async () => {
    const [saved, again, out] = await history([files, '2026-11-03T12:00:00Z', { [VIMEO]: vimeoAnswer }], [files, '2026-11-04T12:00:00Z', {}], [files, '2026-11-10T08:00:20Z', {}]);
    assert.equal(saved.asked.length, 1);
    assert.equal(new URL(saved.asked[0]).searchParams.get('url'), VIMEO);
    assert.equal(factsOf(saved.result), null, 'nothing of it is public while it waits');
    assert.deepEqual(Object.keys(saved.result.ledger.videos), ['articles-coming/222222222222']);
    assert.equal(saved.result.ledger.videos['articles-coming/222222222222'].source, sha256(files[VERSION]));
    assert.deepEqual(again.asked, [], 'a build of it unchanged asks nothing');
    assert.deepEqual(out.asked, []);
    assert.deepEqual(factsOf(out.result).map(({ address, name }) => ({ address, name })), [{ address: VIMEO, name: 'The harbour at dusk' }]);
    assert.deepEqual(out.result.refusals, []);
    assert.deepEqual(videoWarnings(out.result), []);
  });

  test('that is a draft is not asked, and one whose service did not answer says so under its own path once it is out', async () => {
    const [draft] = await history([{ [PATH]: files[PATH], [VERSION]: coming(VIMEO, { status: 'draft' }) }, '2026-11-03T12:00:00Z', { [VIMEO]: vimeoAnswer }]);
    assert.deepEqual(draft.asked, []);
    const [, out] = await history([files, '2026-11-03T12:00:00Z', { [VIMEO]: null }], [files, '2026-11-10T08:00:20Z', {}]);
    assert.equal(factsOf(out.result), null);
    assert.deepEqual(videoWarnings(out.result).map(({ file }) => file), [VERSION]);
  });
});

describe('what a service answers', () => {
  test('a refusal, as for a private video or one that is gone, leaves the video out with no warning', async () => {
    for (const status of [401, 403, 404]) {
      const { result } = await build({ [PATH]: article(VIMEO) }, { [VIMEO]: { status, body: {} } });
      assert.equal(factsOf(result), null, String(status));
      assert.deepEqual(videoWarnings(result), [], String(status));
    }
  });

  test('an answer that lacks its day gives the post\'s date, and on a type with no date the moment the post was first published', async () => {
    const answer = { [VIMEO]: { body: { ...vimeoAnswer.body, upload_date: undefined } } };
    const { result } = await build({ [PATH]: article(VIMEO) }, answer);
    assert.equal(factsOf(result)[0].uploadDate, '2026-10-20T08:00:00Z');
    const note = { 'notes/222222222222.md': sourcePost({ title: 'Quay', slug: 'quay', status: 'published' }, VIMEO) };
    const stand = services(answer);
    const asked = await askVideoFacts(videosToAsk({ files: asFiles(note), site, ledger: null }), { fetch: stand.fetch, timeLimit: 50 });
    const first = run(note, site, { videos: (key) => asked.get(key) ?? null });
    assert.equal(factsOf(first, 'notes/quay.md')[0].uploadDate, '2026-11-03T12:00:00Z');
    const later = run(note, site, { ledger: first.ledger, now: new Date('2026-11-20T12:00:00Z') });
    assert.equal(factsOf(later, 'notes/quay.md')[0].uploadDate, '2026-11-03T12:00:00Z');
  });

  test('a YouTube and a Loom video that give no day each take the post\'s date; a playlist and a Spotify episode have none', async () => {
    const body = [YOUTUBE, LOOM, PLAYLIST, SPOTIFY].join('\n\n');
    const { result, asked } = await build({ [PATH]: article(body) }, { [YOUTUBE]: plainAnswer('Harbour'), [LOOM]: plainAnswer('Quay') });
    assert.deepEqual(asked.map((address) => new URL(address).origin + new URL(address).pathname), ['https://www.youtube.com/oembed', 'https://www.loom.com/v1/oembed']);
    assert.deepEqual(factsOf(result).map(({ address, uploadDate }) => [address, uploadDate]), [[YOUTUBE, '2026-10-20T08:00:00Z'], [LOOM, '2026-10-20T08:00:00Z']]);
  });

  test('an answer without a title or with a thumbnail at no https address leaves the video out with no warning', async () => {
    for (const body of [{ thumbnail_url: 'https://img.example.com/a.jpg' }, { title: 'A', thumbnail_url: 'http://img.example.com/a.jpg' }, { title: 'A' }]) {
      const { result } = await build({ [PATH]: article(VIMEO) }, { [VIMEO]: { body } });
      assert.equal(factsOf(result), null);
      assert.deepEqual(videoWarnings(result), []);
    }
  });

  test('a service that fails, or follows its answer elsewhere, counts as one that did not answer', async () => {
    const { result } = await build({ [PATH]: article(VIMEO) }, { [VIMEO]: { status: 503, body: {} } });
    assert.equal(videoWarnings(result).length, 1);
  });
});

describe('the page of a post with a video', () => {
  const ORIGIN = 'https://www.example.com';
  const PAGE = `${ORIGIN}/harbour-film/`;
  const graphOf = async (data) => {
    const entry = { id: 'harbour-film', collection: 'articles', body: `Text.\n\n${VIMEO}`, data: { title: 'Harbour film', date: new Date('2026-10-20T08:00:00Z'), authors: [], category: [], topics: [], ...data } };
    const tags = await headTags(
      { entry, path: '/harbour-film/', settings: { title: 'The Quiet Lantern', search: { separator: '–' } }, site, origin: ORIGIN, locale: 'en_GB', languageTag: 'en-GB' },
      { getImage: () => assert.fail('no image to make'), getEntries: async () => [] },
    );
    return JSON.parse(tags.at(-1).text)['@graph'];
  };

  test('names each video it keeps the facts of as its video, a VideoObject with the privacy-friendlier player as its embedUrl', async () => {
    const facts = [{ address: VIMEO, name: 'The harbour at dusk', thumbnailUrl: 'https://i.vimeocdn.com/video/1.jpg', uploadDate: '2013-10-15', duration: 'PT1M', description: 'Boats come in.' }, { address: YOUTUBE, name: 'Harbour', thumbnailUrl: 'https://img.example.com/2.jpg', uploadDate: '2026-10-20T08:00:00Z' }];
    const nodes = await graphOf({ videoFacts: facts });
    const webpage = nodes.find((node) => node['@id'] === `${PAGE}#webpage`);
    assert.deepEqual(webpage.video, [{ '@id': `${PAGE}#video-1` }, { '@id': `${PAGE}#video-2` }]);
    assert.deepEqual(nodes.filter((node) => node['@type'] === 'VideoObject'), [
      { '@type': 'VideoObject', '@id': `${PAGE}#video-1`, name: 'The harbour at dusk', description: 'Boats come in.', thumbnailUrl: 'https://i.vimeocdn.com/video/1.jpg', uploadDate: '2013-10-15', duration: 'PT1M', embedUrl: 'https://player.vimeo.com/video/76979871?dnt=1' },
      { '@type': 'VideoObject', '@id': `${PAGE}#video-2`, name: 'Harbour', thumbnailUrl: 'https://img.example.com/2.jpg', uploadDate: '2026-10-20T08:00:00Z', embedUrl: 'https://www.youtube-nocookie.com/embed/Kz3pQ8vXw1A' },
    ]);
  });

  test('without kept facts has no video', async () => {
    const nodes = await graphOf({});
    assert.equal(nodes.some((node) => node['@type'] === 'VideoObject'), false);
    assert.equal(nodes.find((node) => node['@id'] === `${PAGE}#webpage`).video, undefined);
  });
});
