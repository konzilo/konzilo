// What the editor's *Privacy texts* page asks of the service and makes of its answers, before it is
// React: the sections in the interface language, an Admin's alone; a copy kept, or refused where
// the text changed meanwhile; and a section as the clipboard takes it, its explanation left out.
// The service's side is proved in service-privacy-texts.test.js.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { clipboardOf, copyPrivacyText, readPrivacyTexts } from '../src/cms/privacy-texts/client.js';

const SECTION = {
  id: 'hosting',
  heading: 'Who is responsible & where',
  paragraphs: [['Harbour <Books> AB is the controller.'], ['Backups are kept at ', { gap: 'where the backups are kept' }, '.']],
  explanation: 'Names the publisher.',
  text: 'Who is responsible & where\n\nHarbour <Books> AB is the controller.\n\nBackups are kept at [where the backups are kept].',
  digest: 'a'.repeat(64),
  state: 'new',
};
const PAGE = { language: 'en', untranslated: false, sections: [SECTION] };

// A service that answers as it is told to, and notes what it was asked.
function service(status, body) {
  const asked = [];
  const ask = async (address, { method = 'GET', headers, body: sent }) => {
    const url = new URL(address, 'http://admin');
    asked.push({ path: url.pathname, language: url.searchParams.get('language'), ...(url.searchParams.has('contentLanguage') ? { contentLanguage: url.searchParams.get('contentLanguage') } : {}), method, authorization: headers.authorization, type: headers['content-type'] ?? null, body: sent === undefined ? null : JSON.parse(sent) });
    return { ok: status < 400, status, json: async () => body };
  };
  return { asked, ask };
}

describe('asking the service', () => {
  test('reads the sections with the editor\'s credential, their explanations in the interface language', async () => {
    try {
      useInterfaceLanguage('sv');
      const stand = service(200, PAGE);
      assert.deepEqual(await readPrivacyTexts({ credential: () => 'token mine', ask: stand.ask }), { page: PAGE });
      assert.deepEqual(stand.asked, [{ path: '/_konzilo/privacy-texts', language: 'sv', method: 'GET', authorization: 'token mine', type: null, body: null }]);
    } finally {
      useInterfaceLanguage('en');
    }
  });

  test('keeps a copy by the section and the digest of the text the Admin was shown', async () => {
    const copied = { ...PAGE, sections: [{ ...SECTION, state: 'copied', copiedAt: '2026-11-30T10:00:00.000Z' }] };
    const stand = service(200, copied);
    assert.deepEqual(await copyPrivacyText({ credential: () => 'token mine', section: SECTION, ask: stand.ask }), { page: copied });
    assert.deepEqual(stand.asked, [{ path: '/_konzilo/privacy-texts', language: 'en', method: 'POST', authorization: 'token mine', type: 'application/json', body: { section: 'hosting', digest: SECTION.digest } }]);
  });

  test('on a site in several languages, reads and keeps the sections in the language chosen', async () => {
    const swedish = { ...PAGE, language: 'sv', languages: ['en-GB', 'sv-SE'], contentLanguage: 'sv-SE' };
    const stand = service(200, swedish);
    assert.deepEqual(await readPrivacyTexts({ credential: () => 'token mine', contentLanguage: 'sv-SE', ask: stand.ask }), { page: swedish });
    await copyPrivacyText({ credential: () => 'token mine', section: SECTION, contentLanguage: 'sv-SE', ask: stand.ask });
    assert.deepEqual(stand.asked.map(({ method, contentLanguage }) => ({ method, contentLanguage })), [{ method: 'GET', contentLanguage: 'sv-SE' }, { method: 'POST', contentLanguage: 'sv-SE' }]);
  });

  test('says a text changed before it was copied, with the page as it stands', async () => {
    assert.deepEqual(await copyPrivacyText({ credential: () => 'token mine', section: SECTION, ask: service(409, PAGE).ask }), { stale: true, page: PAGE });
  });

  test('tells an Editor that the page is an Admin\'s, and cannot tell without a credential, a service, or an answer', async () => {
    assert.deepEqual(await readPrivacyTexts({ credential: () => 'token erik', ask: service(403, {}).ask }), { adminOnly: true });
    assert.equal(await readPrivacyTexts({ credential: () => null, ask: () => assert.fail('asks nothing') }), null);
    assert.equal(await readPrivacyTexts({ credential: () => 'token mine', ask: async () => { throw new Error('away'); } }), null);
    assert.equal(await readPrivacyTexts({ credential: () => 'token mine', ask: service(401, {}).ask }), null);
    assert.equal(await copyPrivacyText({ credential: () => 'token mine', section: SECTION, ask: service(404, {}).ask }), null);
  });
});

describe('a section on the clipboard', () => {
  test('is its text as plain text, and as HTML a heading and its paragraphs, each gap in brackets, without the explanation', () => {
    const { plain, html } = clipboardOf(SECTION);
    assert.equal(plain, SECTION.text);
    assert.equal(html, '<h2>Who is responsible &amp; where</h2><p>Harbour &lt;Books&gt; AB is the controller.</p><p>Backups are kept at [where the backups are kept].</p>');
    assert.doesNotMatch(html, /Names the publisher/);
  });
});
