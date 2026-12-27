// What the editor's *Design* page asks of the service and makes of its answers (ADR 0100), before it
// is React: which design the site has, an import of a file as it is, the one before brought back, an
// export, and the words of each. The service's side is proved in service-design-page.test.js, and the
// two meet in a real browser in the Compose acceptance suite.

import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';

import { broughtBack, chosenShown, designNamed, exported, importedDesign, onItsWay, readStanding, leftShown, replacedShown } from '../src/cms/design/client.js';
import { useInterfaceLanguage } from '../src/cms/interface-language.js';

afterEach(() => useInterfaceLanguage('en'));

const credential = () => 'token mine';
function service(status, body, headers = {}) {
  const asked = [];
  const ask = async (address, init) => {
    asked.push({ address, ...init });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
  };
  return { asked, ask };
}

describe('asking the service', () => {
  test('sends a design as it is, by its name, with the editor\'s credential', async () => {
    const stand = service(200, { saved: { commit: 'c1', images: ['logo'] } });
    const file = new File(['{}'], 'plåt & plum.json');
    assert.deepEqual(await importedDesign({ credential, file, ask: stand.ask }), { saved: { commit: 'c1', images: ['logo'] } });
    const [{ address, method, headers, body }] = stand.asked;
    assert.equal(address, `/_konzilo/design/import?file=${encodeURIComponent('plåt & plum.json')}`);
    assert.deepEqual([method, headers.authorization, headers['content-type']], ['POST', 'token mine', 'application/octet-stream']);
    assert.equal(body, file);
  });

  test('brings a design back in the place of the one that was shown', async () => {
    const stand = service(200, { saved: { commit: 'c2', images: [], file: 'teal.zip' } });
    assert.equal((await broughtBack({ credential, from: 'c1', ask: stand.ask })).saved.file, 'teal.zip');
    const [{ address, method, body }] = stand.asked;
    assert.deepEqual([address, method, JSON.parse(body)], ['/_konzilo/design/previous', 'POST', { from: 'c1' }]);
  });

  test('tells apart a design refused, one too large, another under way, saves held, no Admin and no answer', async () => {
    const file = new File(['{}'], 'a.json');
    const refusals = [{ name: 'refusal.design-shape', values: {} }];
    for (const [status, body, told] of [[422, { refusals }, { refusals }], [413, {}, { tooLarge: true }], [409, { busy: true }, { busy: true }], [503, '', { held: true }], [403, {}, { adminOnly: true }], [502, {}, null]]) {
      assert.deepEqual(await importedDesign({ credential, file, ask: service(status, body).ask }), told, String(status));
    }
    assert.equal(await importedDesign({ credential, file, ask: async () => { throw new TypeError('offline'); } }), null);
  });

  test('reads which design stands, and gives an export with its name', async () => {
    const standing = { now: { standard: true }, before: null, build: null, most: 50_000_000 };
    assert.deepEqual(await readStanding({ credential, ask: service(200, standing).ask }), { design: standing });
    assert.deepEqual(await readStanding({ credential, ask: service(403, {}).ask }), { adminOnly: true });
    const { blob, name } = await exported({ credential, ask: service(200, 'PK', { 'content-disposition': 'attachment; filename="harbour-design.zip"' }).ask });
    assert.deepEqual([name, await blob.text()], ['harbour-design.zip', 'PK']);
  });
});

describe('in words', () => {
  test('names a design by its file, Konzilo\'s own as that, and one that came in no file as unnamed', () => {
    assert.equal(designNamed({ file: 'teal.zip' }), 'teal.zip');
    assert.equal(designNamed({ standard: true, file: null }), 'Konzilo’s default design');
    assert.equal(designNamed({ file: null }), 'an unnamed design');
    useInterfaceLanguage('sv');
    assert.equal(designNamed({ standard: true }), 'Konzilos standarddesign');
  });

  test('says when a design was chosen and by whom, as far as either is known', () => {
    const at = '2027-03-01T09:00:00Z';
    const timeZone = 'Europe/Stockholm';
    assert.equal(chosenShown({ at, by: 'Anna Admin' }, timeZone), 'Chosen 1 March 2027 at 10:00 by Anna Admin.');
    assert.equal(chosenShown({ at, by: null }, timeZone), 'Chosen 1 March 2027 at 10:00.');
    assert.equal(chosenShown({ standard: true }, timeZone), '');
    useInterfaceLanguage('sv');
    assert.equal(chosenShown({ at, by: 'Anna Admin' }, timeZone), 'Vald 1 mars 2027 kl. 10:00 av Anna Admin.');
  });

  test('names the site\'s images that a design changed', () => {
    assert.equal(replacedShown([]), '');
    assert.equal(leftShown(), '');
    assert.equal(leftShown(['icon']), 'The site’s earlier icon could not be brought back, since the file is gone from the site’s history too. The site keeps what it has now.');
    assert.equal(leftShown(['logo-dark', 'icon'], ['logo']), 'The site’s earlier logo for dark backgrounds and icon could not be brought back, since the file is gone from the site’s history too. The site keeps what it has now, and its logo too, so that the two logos match.');
    assert.equal(replacedShown(['icon']), 'It changed the site’s icon too.');
    assert.equal(replacedShown(['logo', 'logo-dark', 'icon']), 'It changed the site’s logo, logo for dark backgrounds and icon too.');
    useInterfaceLanguage('sv');
    assert.equal(replacedShown(['logo', 'icon']), 'Den ändrade också webbplatsens logotyp och ikon.');
  });

  test('looks again soon while the design is on its way to visitors, and not else', () => {
    assert.deepEqual(['building', 'unconfirmed', 'live', 'failed', 'refused'].map((state) => onItsWay({ design: { build: { state } } })), [true, true, false, false, false]);
    assert.deepEqual([onItsWay(null), onItsWay({ design: { build: null } })], [false, false]);
  });
});
