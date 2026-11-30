// What the *Share links* field in a post's form asks of the service and makes of its answers
// (ADR 0032), before it is React: a post's links, a link made and one revoked, each with the
// editor's credential; where the field is offered; the source files a post's links are made for;
// and each link in words; and the *Share links* page's list of every link of the site, filtered
// by kind, maker and open or ended, each link in words and leading to its post's form. The
// service's side is proved in service-shares.test.js, and the two meet
// in a real browser in the Compose acceptance suite.

import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { kindChoices, kindShown, kindsOffered, madeShown, makersOf, makeShare, openingsShown, readShares, readSiteShares, recipientShown, revokeShare, shareEndShown, shareFormOf, sharesFiltered, sharesHint, shareShown, sharedPaths, sharingOffered } from '../src/cms/shares/client.js';

const zone = process.env.TZ;
process.env.TZ = 'Europe/Stockholm';
after(() => {
  process.env.TZ = zone;
  useInterfaceLanguage('en');
});

const SHARE = { id: 'AAAAAAAAAAAAAAAAAAAAAA', kind: 'open', language: null, path: 'articles/a1b2c3d4e5f6.md', madeBy: 'ebba', madeAt: '2026-11-30T10:00:00.000Z', endsAt: '2026-12-03T10:00:00.000Z', revokedAt: null, publishedAt: null, state: 'open' };

function service(status, body) {
  const asked = [];
  const ask = async (address, { method = 'GET', headers, body: sent }) => {
    asked.push({ address, method, headers, body: sent === undefined ? undefined : JSON.parse(sent) });
    return { ok: status < 400, status, json: async () => body };
  };
  return { asked, ask };
}

describe('asking the service', () => {
  test('reads a post\'s links, makes one and revokes one, with the editor\'s credential', async () => {
    const credential = () => 'token mine';
    const listed = service(200, { shares: [SHARE], kinds: ['open', 'personal'], days: 3, personal: true });
    assert.deepEqual(await readShares({ credential, post: 'a1b2c3d4e5f6', ask: listed.ask }), { shares: [SHARE], kinds: ['open', 'personal'], days: 3, personal: true });
    const made = service(201, { link: 'http://localhost:4004/share/#secret', share: SHARE });
    assert.deepEqual(await makeShare({ credential, path: SHARE.path, ask: made.ask }), { link: 'http://localhost:4004/share/#secret', share: SHARE });
    const revoked = service(200, { share: { ...SHARE, state: 'revoked' } });
    assert.deepEqual(await revokeShare({ credential, id: SHARE.id, ask: revoked.ask }), { share: { ...SHARE, state: 'revoked' } });
    assert.deepEqual([...listed.asked, ...made.asked, ...revoked.asked].map(({ address, method, headers, body }) => [address, method, headers.authorization, body]), [
      ['/_konzilo/shares?post=a1b2c3d4e5f6', 'GET', 'token mine', undefined],
      ['/_konzilo/shares', 'POST', 'token mine', { path: SHARE.path }],
      [`/_konzilo/shares/${SHARE.id}`, 'DELETE', 'token mine', undefined],
    ]);
  });

  test('makes a personal link for one address, which the service mails and shows no one', async () => {
    const credential = () => 'token mine';
    const personal = { ...SHARE, kind: 'personal', address: 'adviser@example.org', openings: [] };
    const made = service(201, { share: personal });
    assert.deepEqual(await makeShare({ credential, path: SHARE.path, kind: 'personal', address: 'adviser@example.org', ask: made.ask }), { share: personal });
    assert.deepEqual(made.asked[0].body, { path: SHARE.path, kind: 'personal', address: 'adviser@example.org' });
    assert.deepEqual(await makeShare({ credential, path: SHARE.path, kind: 'personal', address: 'x', ask: service(400, { address: 'not-email' }).ask }), { notEmail: true });
    assert.deepEqual(await makeShare({ credential, path: SHARE.path, kind: 'personal', address: 'a@b.se', ask: service(409, { mailOff: true }).ask }), { mailOff: true });
    assert.deepEqual(await makeShare({ credential, path: SHARE.path, kind: 'personal', address: 'a@b.se', ask: service(502, { mailFailed: true }).ask }), { mailFailed: true });
  });

  test('reads which kinds the server allows, and is told when a kind it does not is asked for', async () => {
    const credential = () => 'token mine';
    const listed = service(200, { shares: [], kinds: ['personal'], days: 5, personal: true });
    assert.deepEqual(await readShares({ credential, post: 'a1b2c3d4e5f6', ask: listed.ask }), { shares: [], kinds: ['personal'], days: 5, personal: true });
    assert.deepEqual(await makeShare({ credential, path: SHARE.path, ask: service(409, { kindOff: true }).ask }), { kindOff: true });
  });

  test('tells why a link was not made, and that the service could not be asked', async () => {
    const credential = () => 'token mine';
    assert.deepEqual(await makeShare({ credential, path: SHARE.path, ask: service(403, { adminOnly: true }).ask }), { adminOnly: true });
    assert.deepEqual(await makeShare({ credential, path: SHARE.path, ask: service(409, { published: true }).ask }), { published: true });
    assert.deepEqual(await makeShare({ credential, path: SHARE.path, ask: service(502, {}).ask }), { failed: true });
    assert.deepEqual(await readShares({ credential, post: 'x', ask: service(403, { adminOnly: true }).ask }), { adminOnly: true }, 'a legal page\'s links are an Admin\'s to list');
    assert.deepEqual(await revokeShare({ credential, id: SHARE.id, ask: service(403, { adminOnly: true }).ask }), { adminOnly: true }, 'and to revoke');
    assert.deepEqual(await readShares({ credential, post: 'x', ask: async () => { throw new TypeError('fetch failed'); } }), { failed: true });
    assert.equal(await readShares({ credential: () => null, post: 'x', ask: () => assert.fail('asks nothing') }), null);
  });
});

describe('the field', () => {
  test('is offered while the post is a draft or scheduled, and not once it is published', () => {
    assert.equal(sharingOffered('draft'), true);
    assert.equal(sharingOffered('scheduled'), true);
    assert.equal(sharingOffered(''), true, 'a post with no status is a draft');
    assert.equal(sharingOffered('published'), false);
  });

  test('makes a link for the post\'s source file, in each of the site\'s languages where it has several', () => {
    assert.deepEqual(sharedPaths('articles', 'a1b2c3d4e5f6', []), [{ path: 'articles/a1b2c3d4e5f6.md', language: null }]);
    assert.deepEqual(sharedPaths('articles', 'a1b2c3d4e5f6', ['en', 'sv']), [{ path: 'articles/en/a1b2c3d4e5f6.md', language: 'en' }, { path: 'articles/sv/a1b2c3d4e5f6.md', language: 'sv' }]);
  });

  test('says each link in words, in the interface language and the reader\'s time zone', () => {
    useInterfaceLanguage('en');
    assert.equal(shareShown(SHARE), 'Open until 3 December 2026 at 11:00, made by ebba');
    assert.equal(shareShown({ ...SHARE, state: 'revoked', revokedAt: '2026-12-01T09:30:00.000Z' }), 'Revoked 1 December 2026 at 10:30');
    assert.equal(shareShown({ ...SHARE, state: 'expired' }), 'Ended 3 December 2026 at 11:00');
    assert.equal(shareShown({ ...SHARE, state: 'published', publishedAt: '2026-12-01T09:30:00.000Z' }), 'Ended when the post was published');
    assert.equal(shareShown({ ...SHARE, language: 'sv' }), 'sv: Open until 3 December 2026 at 11:00, made by ebba', 'a link in one of the site\'s languages');
    useInterfaceLanguage('sv');
    assert.equal(shareShown(SHARE), 'Öppen till 3 december 2026 kl. 11:00, skapad av ebba');
  });

  test('says a personal link\'s recipient, and when each browser opened it', () => {
    useInterfaceLanguage('en');
    const personal = { ...SHARE, kind: 'personal', address: 'adviser@example.org', openings: [] };
    assert.equal(shareShown(personal), 'For adviser@example.org: Open until 3 December 2026 at 11:00, made by ebba');
    assert.deepEqual(openingsShown(personal), ['Not opened yet']);
    assert.deepEqual(openingsShown({ ...personal, openings: ['2026-11-30T10:05:00.000Z', '2026-12-01T08:00:00.000Z'] }), ['Opened 30 November 2026 at 11:05', 'Opened 1 December 2026 at 09:00']);
    assert.deepEqual(openingsShown(SHARE), [], 'an open link tells no one');
    useInterfaceLanguage('sv');
    assert.equal(shareShown(personal), 'Till adviser@example.org: Öppen till 3 december 2026 kl. 11:00, skapad av ebba');
    assert.deepEqual(openingsShown({ ...personal, openings: ['2026-11-30T10:05:00.000Z'] }), ['Öppnad 30 november 2026 kl. 11:05']);
  });

  test('offers the kinds the server allows, a personal link only where the site sends mail', () => {
    assert.deepEqual(kindsOffered(['open', 'personal'], true), ['open', 'personal']);
    assert.deepEqual(kindsOffered(['open', 'personal'], false), ['open']);
    assert.deepEqual(kindsOffered(['personal'], true), ['personal']);
    assert.deepEqual(kindsOffered(['personal'], false), []);
  });

  test('says how many days a link lasts, as the service gives it', () => {
    useInterfaceLanguage('en');
    assert.match(sharesHint(3), /for 3 days,/);
    assert.match(sharesHint(1), /for one day,/);
    assert.match(sharesHint(7), /for 7 days,/);
    useInterfaceLanguage('sv');
    assert.match(sharesHint(3), /i 3 dagar,/);
    assert.match(sharesHint(1), /i en dag,/);
  });
});

describe('the Share links page', () => {
  const PERSONAL = { ...SHARE, id: 'BBBBBBBBBBBBBBBBBBBBBB', kind: 'personal', madeBy: 'anna', address: 'adviser@example.org', openings: ['2026-11-30T10:05:00.000Z'], post: 'a1b2c3d4e5f6', title: 'A draft' };
  const ENDED = { ...SHARE, id: 'CCCCCCCCCCCCCCCCCCCCCC', state: 'revoked', revokedAt: '2026-12-01T09:30:00.000Z', post: 'b1b2c3d4e5f6', path: 'pages/sv/b1b2c3d4e5f6.md', language: 'sv', title: 'Om oss' };
  const OPEN = { ...SHARE, post: 'a1b2c3d4e5f6', title: 'A draft' };
  const ALL = [ENDED, PERSONAL, OPEN];

  test('reads every link of the site with the Admin\'s credential, an Editor told only that it is an Admin\'s', async () => {
    const credential = () => 'token mine';
    const listed = service(200, { shares: ALL, kinds: ['personal'] });
    assert.deepEqual(await readSiteShares({ credential, ask: listed.ask }), { shares: ALL, kinds: ['personal'] }, 'with the kinds the server allows');
    assert.deepEqual(listed.asked.map(({ address, method, headers }) => [address, method, headers.authorization]), [['/_konzilo/shares', 'GET', 'token mine']]);
    assert.deepEqual(await readSiteShares({ credential, ask: service(403, { adminOnly: true }).ask }), { adminOnly: true });
    assert.equal(await readSiteShares({ credential, ask: service(500, {}).ask }), null, 'where the service cannot tell');
    assert.equal(await readSiteShares({ credential, ask: async () => { throw new TypeError('fetch failed'); } }), null);
    assert.equal(await readSiteShares({ credential: () => null, ask: () => assert.fail('asks nothing') }), null);
  });

  test('filters the links by kind, by maker and by open or ended', () => {
    const ids = (shares) => shares.map(({ id }) => id);
    assert.deepEqual(ids(sharesFiltered(ALL, {})), ids(ALL), 'every link, unfiltered');
    assert.deepEqual(ids(sharesFiltered(ALL, { kind: 'personal' })), [PERSONAL.id]);
    assert.deepEqual(ids(sharesFiltered(ALL, { kind: 'open' })), [ENDED.id, OPEN.id]);
    assert.deepEqual(ids(sharesFiltered(ALL, { maker: 'ebba' })), [ENDED.id, OPEN.id]);
    assert.deepEqual(ids(sharesFiltered(ALL, { state: 'open' })), [PERSONAL.id, OPEN.id]);
    assert.deepEqual(ids(sharesFiltered(ALL, { state: 'ended' })), [ENDED.id]);
    assert.deepEqual(ids(sharesFiltered(ALL, { kind: 'open', maker: 'ebba', state: 'open' })), [OPEN.id]);
    assert.deepEqual(makersOf(ALL), ['anna', 'ebba'], 'whom a link can be filtered by, each once');
  });

  test('offers a filter by kind only of the kinds the server allows, and none where it allows one or none', () => {
    useInterfaceLanguage('en');
    assert.deepEqual(kindChoices(['open', 'personal']), [['open', 'Open links'], ['personal', 'Personal links']]);
    assert.deepEqual(kindChoices(['personal']), [], 'no choice of one kind');
    assert.deepEqual(kindChoices(['open']), []);
    assert.deepEqual(kindChoices([]), [], 'where personal links\' records outlive the setting');
  });

  test('leads each link to its post\'s form', () => {
    assert.equal(shareFormOf(OPEN), '#/collections/articles/entries/a1b2c3d4e5f6');
    assert.equal(shareFormOf(ENDED), '#/collections/pages/entries/b1b2c3d4e5f6', 'a post in one of the site\'s languages');
  });

  test('says each link\'s kind, maker, recipient and end in words, in the interface language and the reader\'s time zone', () => {
    useInterfaceLanguage('en');
    assert.deepEqual([kindShown(OPEN), kindShown(PERSONAL)], ['Open', 'Personal']);
    assert.equal(madeShown(OPEN), 'ebba, 30 November 2026 at 11:00');
    assert.equal(recipientShown(PERSONAL), 'adviser@example.org', 'a personal link\'s recipient');
    assert.equal(recipientShown(OPEN), 'Whoever holds it');
    assert.equal(shareEndShown(OPEN), 'Open until 3 December 2026 at 11:00');
    assert.equal(shareEndShown(ENDED), 'Revoked 1 December 2026 at 10:30');
    assert.equal(shareEndShown({ ...OPEN, state: 'expired' }), 'Ended 3 December 2026 at 11:00');
    assert.equal(shareEndShown({ ...OPEN, state: 'published' }), 'Ended when the post was published');
    useInterfaceLanguage('sv');
    assert.deepEqual([kindShown(OPEN), kindShown(PERSONAL)], ['Öppen', 'Personlig']);
    assert.equal(recipientShown(OPEN), 'Den som har länken');
    assert.equal(shareEndShown(OPEN), 'Öppen till 3 december 2026 kl. 11:00');
  });
});
