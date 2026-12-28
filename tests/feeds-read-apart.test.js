// An incoming feed read apart from the service that asks (ADR 0079): the service goes on meanwhile,
// whatever the feed holds; an item whose HTML takes too much to read is taken as its text, without its
// format; and an answer that takes too much is no feed the site reads.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { feedBody } from '../src/feeds/body.js';
import { readFeed } from '../src/feeds/read.js';
import { readerApart } from '../src/feeds/read-apart.js';
import { siteDescription } from '../src/site-description.js';

const site = siteDescription({
  language: 'en_GB',
  images: { smallestWidth: 400, displayWidth: 1280 },
  types: { story: { label: 'Story', plural: 'Stories', collection: 'stories', address: '/{slug}/', elements: ['paragraph', 'heading', 'list'] } },
});
const FOR = { site, type: site.types.story, base: 'https://news.example.com/' };
const ADDRESS = 'https://news.example.com/feed.xml';
const rss = (...texts) => `<rss version="2.0"><channel>${texts.map((text, at) => `<item><title>Item ${at}</title><guid>${at}</guid><description><![CDATA[${text}]]></description></item>`).join('')}</channel></rss>`;

// Formats left open, which a parser opens anew in every paragraph that follows.
const leftOpen = (many) => `<p>${Array.from({ length: many }, (_, at) => `<b id=${at}>`).join('')}The first.</p>${'<p>x</p>'.repeat(many)}<p>The last.</p>`;

describe('a feed read apart', () => {
  test('is read as it is here', async () => {
    const reader = readerApart();
    const answer = rss('<h2>One</h2><p>Two <a href="/three">three</a></p>');
    const read = await reader.readFeed(answer, ADDRESS);
    assert.deepEqual(read, readFeed(answer, ADDRESS));
    assert.deepEqual(await reader.feedBody(read.items[0].text, FOR), feedBody(read.items[0].text, FOR));
    assert.deepEqual(await reader.feedBody({ plain: 'One\n\ntwo' }, FOR), { body: 'One\n\ntwo', dropped: [] });
    assert.deepEqual(await reader.readFeed('<html></html>', ADDRESS), { problem: 'not-a-feed' });
  });

  test('gives an item whose formats grow past the memory there is as its text, and reads the next one whole', { timeout: 60_000 }, async () => {
    const reader = readerApart();
    const { items } = await reader.readFeed(rss(leftOpen(2000), '<p>The <b>next</b> one.</p>'), ADDRESS);
    const { body, dropped, textOnly } = await reader.feedBody(items[0].text, FOR);
    assert.match(body, /^The first\.\n\nx\n\nx\n\n[^]*x\n\nThe last\.$/);
    assert.deepEqual([dropped, textOnly], [[], true]);
    assert.deepEqual(await reader.feedBody(items[1].text, FOR), { body: 'The **next** one.', dropped: [] });
  });

  test('gives an item that takes too long as its text', { timeout: 60_000 }, async () => {
    const reader = readerApart({ work: 1 });
    assert.deepEqual(await reader.feedBody({ html: leftOpen(300) }, FOR).then(({ textOnly }) => textOnly), true);
  });

  test('is no feed the site reads where its answer takes too much', { timeout: 60_000 }, async () => {
    const answer = `<rss version="2.0"><channel><item>${'<a>'.repeat(1_600_000)}`;
    assert.deepEqual(await readerApart().readFeed(answer, ADDRESS), { problem: 'too-heavy' });
  });
});

describe('an item\'s body', () => {
  test('is its text alone where its formats make it longer than a post\'s file may be', () => {
    const { body, textOnly } = feedBody({ html: `<p>${'<a href="https://example.com/a-long-address-of-a-page">x</a> '.repeat(60_000)}</p>` }, FOR);
    assert.equal(textOnly, true);
    assert.equal(body, `${'x '.repeat(60_000).trim()}`);
  });
});
