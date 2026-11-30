// What an internal link in the body field leads to, from the service's list of titles (ADR 0035):
// the titles words typed in the link's tooltip find, the address a choice writes, the target an
// address names, and an address of the site's own that becomes an internal link.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { hrefTo, isAddress, isDocument, matchingTitles, ownAddressHref, targetOf } from '../src/cms/body/link-targets.js';

// The list as the service gives it on a site in one language.
const GUIDE = { id: 'aaaaaaaaaaaa', type: 'article', title: 'The harbour guide', status: 'published', published: true, address: '/the-harbour-guide/', anchors: [{ anchor: 'the-quay', text: 'The quay' }] };
const DRAFT = { id: 'bbbbbbbbbbbb', type: 'article', title: 'The lighthouse', status: 'draft', published: false, address: null, anchors: [] };
const ABOUT = { id: 'cccccccccccc', type: 'page', title: 'About the harbour', status: 'published', published: true, address: '/about/', anchors: [] };
const TOPIC = { id: 'dddddddddddd', taxonomy: 'topics', title: 'Harbours', published: true, address: '/topics/harbours/' };
const ÅRE = { id: 'eeeeeeeeeeee', type: 'article', title: 'Åre in winter', status: 'scheduled', published: false, address: null, anchors: [] };
const REPORT = { id: 'd0c000000001', kind: 'document', title: 'Annual report 2026', address: '/documents/annual-report.pdf' };
const TITLES = [GUIDE, DRAFT, ABOUT, TOPIC, ÅRE, REPORT];

// And on one in two.
const SV = { ...GUIDE, language: 'sv', title: 'Hamnguiden', address: '/sv/hamnguiden/' };
const EN = { ...GUIDE, language: 'en', address: '/en/the-harbour-guide/' };
const TWO = [EN, SV];

describe('what is typed in the address field', () => {
  test('is an address where it is a path, a fragment, or begins with a scheme the format takes or an internal link\'s', () => {
    for (const text of ['/a-guide/', '#the-quay', 'https://example.com', 'HTTP://example.com/a', 'mailto:info@example.com', 'tel:+4612345', 'konzilo:aaaaaaaaaaaa', ' /a-guide/ ']) assert.equal(isAddress(text), true, text);
  });

  test('is words otherwise, to search the titles with, a word with a colon or a dot among them', () => {
    for (const text of ['harbour', 'the harbour guide', 'Åre', 'version 2.0 notes', 'a.b', 'Sveltia: a guide', 'Note:', 'Node.js', 'example.com', 'www.example.com/a-page', 'ftp://example.com', 'http:example.com', './a-guide/', '?page=2', '']) assert.equal(isAddress(text), false, text);
  });
});

describe('the titles words find', () => {
  test('are those whose title holds every word, whatever its case and marks, a draft among them', () => {
    assert.deepEqual(matchingTitles(TITLES, 'HARBOUR').map(({ id }) => id), [TOPIC.id, GUIDE.id, ABOUT.id], 'one that starts so first, else in the list\'s order');
    assert.deepEqual(matchingTitles(TITLES, 'light').map(({ id }) => id), [DRAFT.id]);
    assert.deepEqual(matchingTitles(TITLES, 'guide harbour').map(({ id }) => id), [GUIDE.id]);
    assert.deepEqual(matchingTitles(TITLES, 'are').map(({ id }) => id), [ÅRE.id], 'Åre found by "are"');
    assert.deepEqual(matchingTitles(TITLES, 'meadow'), []);
    assert.deepEqual(matchingTitles(TITLES, '  '), []);
  });

  test('are at most as many as asked for', () => {
    assert.equal(matchingTitles(TITLES, 'h', { most: 2 }).length, 2);
  });

  test('are those in the language being edited first, on a site in several', () => {
    assert.deepEqual(matchingTitles([EN, SV, { ...SV, id: 'ffffffffffff', title: 'Guide to the harbour', language: 'sv' }], 'guide', { language: 'sv' }).map(({ id, language }) => `${language}/${id}`), ['sv/ffffffffffff', 'sv/aaaaaaaaaaaa', 'en/aaaaaaaaaaaa']);
  });
});

describe('a document of the document library', () => {
  test('is found by its title, beside posts and terms, and marked as a document', () => {
    assert.deepEqual(matchingTitles(TITLES, 'annual'), [REPORT]);
    assert.deepEqual(matchingTitles(TITLES, 'report 2026'), [REPORT]);
    assert.equal(isDocument(REPORT), true);
    for (const entry of [GUIDE, TOPIC, null]) assert.equal(isDocument(entry), false);
  });

  test('is written by its ID alone, whatever the language being edited', () => {
    assert.equal(hrefTo(REPORT, 'sv'), 'konzilo:d0c000000001');
    assert.equal(targetOf('konzilo:d0c000000001', TITLES, 'sv').entry, REPORT);
  });

  test('is what its address becomes, typed or pasted, and one with a fragment stays as typed, as a link to a document has none', () => {
    const site = { hosts: ['www.example.com'] };
    assert.equal(ownAddressHref('/documents/annual-report.pdf', TITLES, site), 'konzilo:d0c000000001');
    assert.equal(ownAddressHref('https://www.example.com/documents/annual-report.pdf', TITLES, site), 'konzilo:d0c000000001');
    assert.equal(ownAddressHref('/documents/annual-report.pdf#page=2', TITLES, site), null);
  });
});

describe('the address a choice writes', () => {
  test('is the target by its ID', () => {
    assert.equal(hrefTo(GUIDE, null), 'konzilo:aaaaaaaaaaaa');
    assert.equal(hrefTo(TOPIC, null), 'konzilo:dddddddddddd');
  });

  test('names the target\'s language where it is another than the one being edited, or that one is not known', () => {
    assert.equal(hrefTo(EN, 'en'), 'konzilo:aaaaaaaaaaaa');
    assert.equal(hrefTo(SV, 'en'), 'konzilo:sv/aaaaaaaaaaaa');
    assert.equal(hrefTo(SV, null), 'konzilo:sv/aaaaaaaaaaaa');
  });

  test('leads to a heading where one is chosen', () => {
    assert.equal(hrefTo(GUIDE, null, 'the-quay'), 'konzilo:aaaaaaaaaaaa#the-quay');
    assert.equal(hrefTo(SV, 'en', 'the-quay'), 'konzilo:sv/aaaaaaaaaaaa#the-quay');
  });
});

describe('what an address leads to', () => {
  test('is the listed post or term an internal link names, and its anchor', () => {
    assert.deepEqual(targetOf('konzilo:aaaaaaaaaaaa', TITLES, null), { id: GUIDE.id, entry: GUIDE, anchor: null });
    assert.deepEqual(targetOf('konzilo:aaaaaaaaaaaa#the-quay', TITLES, null), { id: GUIDE.id, entry: GUIDE, anchor: 'the-quay' });
    assert.deepEqual(targetOf('konzilo:dddddddddddd', TITLES, null), { id: TOPIC.id, entry: TOPIC, anchor: null });
  });

  test('is the one in the language being edited, or in the language it names', () => {
    assert.equal(targetOf('konzilo:aaaaaaaaaaaa', TWO, 'sv').entry, SV);
    assert.equal(targetOf('konzilo:aaaaaaaaaaaa', TWO, 'en').entry, EN);
    assert.equal(targetOf('konzilo:sv/aaaaaaaaaaaa', TWO, 'en').entry, SV);
  });

  test('names its anchor as the heading gives it, whether the address encodes its letters or not', () => {
    const titles = [{ ...GUIDE, anchors: [{ anchor: 'kajen-i-åre', text: 'Kajen i Åre' }] }];
    assert.equal(targetOf('konzilo:aaaaaaaaaaaa#kajen-i-%C3%A5re', titles, null).anchor, 'kajen-i-åre');
    assert.equal(targetOf('konzilo:aaaaaaaaaaaa#kajen-i-åre', titles, null).anchor, 'kajen-i-åre');
    assert.equal(targetOf('konzilo:aaaaaaaaaaaa#100%', titles, null).anchor, '100%', 'and one that is no valid encoding as it is');
  });

  test('is none listed where the target is gone, with its ID', () => {
    assert.deepEqual(targetOf('konzilo:999999999999#a', TITLES, null), { id: '999999999999', entry: null, anchor: 'a' });
    assert.deepEqual(targetOf('konzilo:fr/aaaaaaaaaaaa', TWO, 'en'), { id: 'aaaaaaaaaaaa', entry: null, anchor: null });
  });

  test('is nothing of the list for any other address', () => {
    for (const href of ['/the-harbour-guide/', 'https://example.com/', '', null]) assert.equal(targetOf(href, TITLES, null), null);
  });
});

describe('an address of the site\'s own', () => {
  const site = { hosts: ['www.example.com'] };

  test('that is a listed post\'s or term page\'s current address becomes an internal link, keeping its anchor', () => {
    assert.equal(ownAddressHref('/the-harbour-guide/', TITLES, site), 'konzilo:aaaaaaaaaaaa');
    assert.equal(ownAddressHref('https://www.example.com/the-harbour-guide/', TITLES, site), 'konzilo:aaaaaaaaaaaa');
    assert.equal(ownAddressHref('http://WWW.example.com/the-harbour-guide/#the-quay', TITLES, site), 'konzilo:aaaaaaaaaaaa#the-quay');
    assert.equal(ownAddressHref('/topics/harbours/', TITLES, site), 'konzilo:dddddddddddd');
    assert.equal(ownAddressHref('/the-harbour-guide', TITLES, site), 'konzilo:aaaaaaaaaaaa', 'without its last slash too');
  });

  test('is read as the browser writes it, its letters percent-encoded', () => {
    const titles = [{ ...GUIDE, address: '/hamnen-i-åre/' }];
    assert.equal(ownAddressHref('https://www.example.com/hamnen-i-%C3%A5re/', titles, site), 'konzilo:aaaaaaaaaaaa');
  });

  test('keeps its anchor as the heading gives it, its letters not percent-encoded', () => {
    assert.equal(ownAddressHref('https://www.example.com/the-harbour-guide/#kajen-i-%C3%A5re', TITLES, site), 'konzilo:aaaaaaaaaaaa#kajen-i-åre');
    assert.equal(ownAddressHref('/the-harbour-guide/#kajen-i-%C3%A5re', TITLES, site), 'konzilo:aaaaaaaaaaaa#kajen-i-åre');
  });

  test('is one on any of the site\'s public hosts', () => {
    const local = { hosts: ['localhost:4321', '127.0.0.1:4321', '[::1]:4321'] };
    for (const href of ['http://localhost:4321/the-harbour-guide/', 'http://127.0.0.1:4321/the-harbour-guide/', 'http://[::1]:4321/the-harbour-guide/']) assert.equal(ownAddressHref(href, TITLES, local), 'konzilo:aaaaaaaaaaaa', href);
    assert.equal(ownAddressHref('http://localhost:4322/the-harbour-guide/', TITLES, local), null, 'and not on another port');
  });

  test('names the target\'s language where it is another than the one being edited', () => {
    assert.equal(ownAddressHref('/sv/hamnguiden/', TWO, { ...site, language: 'en' }), 'konzilo:sv/aaaaaaaaaaaa');
    assert.equal(ownAddressHref('/sv/hamnguiden/', TWO, { ...site, language: 'sv' }), 'konzilo:aaaaaaaaaaaa');
  });

  test('stays as typed where no listed page is there, it asks a query, or it is another site\'s', () => {
    for (const href of ['/somewhere/', '/the-harbour-guide/?page=2', 'https://example.org/the-harbour-guide/', 'https://www.example.com.evil.org/the-harbour-guide/', '//www.example.com/the-harbour-guide/', 'mailto:info@example.com', 'konzilo:aaaaaaaaaaaa', '#the-quay', '']) {
      assert.equal(ownAddressHref(href, TITLES, site), null, href);
    }
    assert.equal(ownAddressHref('/the-harbour-guide/', null, site), null, 'or no list is held');
  });
});
