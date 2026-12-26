// The editor's *Design* page as it is drawn (ADR 0100), on a React of a few lines: which design the site
// has and how far it is on its way, what an import replaces before anything is sent, what came of it,
// every reason a design is refused for, and the question before the design before comes back. What it
// asks of the service is proved in design-client.test.js.

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { afterEach, beforeEach, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { aReact, find, textOf } from './lib/react.js';

registerHooks({
  load: (url, context, next) => (url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context)),
});
const { designPage } = await import('../src/cms/design/view.js');

const TEAL = { file: 'teal.zip', at: '2027-03-01T09:00:00Z', by: 'Anna Admin', commit: 'c1' };
const PLUM = { file: 'plum.zip', at: '2027-03-02T09:00:00Z', by: 'Alva', commit: 'c2' };
const LIVE = { state: 'live' };

let standing;
let answers;
let asked;
beforeEach(() => {
  standing = { now: PLUM, before: TEAL, build: LIVE, most: 1000 };
  answers = {};
  asked = [];
  globalThis.fetch = async (address, { method = 'GET', body } = {}) => {
    const path = address.replace('/_konzilo/design', '').split('?')[0];
    if (path === '') return new Response(JSON.stringify(standing));
    asked.push([method, path, body]);
    const { status = 200, body: said } = await answers[path]();
    return new Response(JSON.stringify(said), { status });
  };
});
afterEach(() => {
  useInterfaceLanguage('en');
  delete globalThis.fetch;
  delete globalThis.__SVELTIA_CMS_REACT__;
});

// The page drawn, and what a person does on it, drawn anew after each. The page's watch looks once at
// its start and again where the page asks it to, never by the clock.
async function page({ question = async () => true } = {}) {
  const { react, draw } = aReact();
  globalThis.__SVELTIA_CMS_REACT__ = react;
  const watch = ({ read, changed }) => {
    const look = async () => changed(await read());
    void look();
    return { look, close: () => {} };
  };
  const Page = designPage({ credential: () => 'token anna', timeZone: 'Europe/Stockholm', question, watch });
  let tree = await draw(Page);
  const button = (words) => find(tree, ({ type, children }) => type === 'button' && textOf({ children }) === words)[0];
  return {
    text: () => textOf(tree),
    said: (role) => find(tree, ({ props }) => props.role === role).map(textOf).filter(Boolean),
    reasons: () => find(tree, ({ type }) => type === 'li').map(textOf),
    button,
    press: async (words) => {
      const done = button(words).props.onClick();
      tree = await draw(Page);
      await done;
      tree = await draw(Page);
    },
    choose: async (file) => {
      find(tree, ({ props }) => props.type === 'file')[0].props.onChange({ target: { files: [file], value: file.name } });
      tree = await draw(Page);
    },
    drop: async (files, items = []) => {
      find(tree, ({ props }) => /kz-design-drop/.test(props.className ?? ''))[0].props.onDrop({ preventDefault: () => {}, dataTransfer: { files, items, types: ['Files'] } });
      tree = await draw(Page);
    },
  };
}

test('says which design the site has and which it had before, when each was chosen and by whom', async () => {
  const { text, button } = await page();
  assert.match(text(), /The site’s designplum\.zipChosen 2 March 2027 at [\d:]+ by Alva\.Visitors see the site in this design\./);
  assert.match(text(), /The previous designteal\.zipChosen 1 March 2027 at [\d:]+ by Anna Admin\./);
  assert.ok(button('Use the previous design') && button('Export the design') && button('Choose a file…'));
  standing = { now: { standard: true }, before: null, build: null, most: 1000 };
  const first = await page();
  assert.match(first.text(), /Konzilo’s default designA new site has it until an Admin imports another\./);
  assert.match(first.text(), /The site has had no other design\./);
  assert.equal(first.button('Use the previous design'), undefined);
});

test('says how far the design is on its way, and, where the site could not be built, that it is as it was and what to do', async () => {
  const shows = async (build) => {
    standing = { ...standing, build };
    return (await page()).said('status')[0];
  };
  assert.match(await shows({ state: 'building' }), /being built with this design\. Until that is done, visitors see the site as it was\./);
  assert.match(await shows({ state: 'unconfirmed' }), /once Forgejo has confirmed that an Admin saved it/);
  assert.equal(await shows({ state: 'failed', reason: { name: 'failure.not-built', values: {} } }), 'This design has not reached visitors: the site could not be built from it, so visitors still see the last version. Import a design that has been put right, or use the previous design, and the site is built again. Nothing else that is saved reaches visitors until the site can be built.');
  assert.match(await shows({ state: 'failed', reason: { name: 'failure.not-read', values: {} } }), /visitors still see the last version\. The Publishing page says how publishing stands\.$/);
  standing = { ...standing, build: { state: 'refused', refusals: [{ file: 'design/design.json', name: 'refusal.design-value-unknown', values: { value: '--kz-x' } }] } };
  const { reasons, said } = await page();
  assert.match(said('status')[0], /does not take this design/);
  assert.deepEqual(reasons(), ['Konzilo has no value ‘--kz-x’; correct its name, or take it out']);
});

test('says what an import replaces before anything is sent, the site\'s logo and icon among it, and sends nothing until told to', async () => {
  const { choose, text, button, press, said } = await page();
  await choose(new File(['{}'], 'gold.zip'));
  assert.match(text(), /Import gold\.zip\?It replaces plum\.zip whole: every colour, typeface and other choice\./);
  assert.match(text(), /If the design has a logo or an icon, it replaces the site’s own in the site settings too\./);
  assert.deepEqual(asked, []);
  await press('Cancel');
  assert.equal(button('Import and replace'), undefined);
  assert.deepEqual(asked, []);
  await choose(new File(['{}'], 'gold.zip'));
  answers['/import'] = () => {
    standing = { now: { file: 'gold.zip', at: null, by: 'Anna Admin', commit: 'c3' }, before: PLUM, build: { state: 'building' }, most: 1000 };
    return { body: { saved: { commit: 'c3', images: ['logo', 'icon'] } } };
  };
  await press('Import and replace');
  assert.deepEqual(asked.map(([method, path]) => [method, path]), [['POST', '/import']]);
  assert.ok(said('status').includes('gold.zip is now the site’s design. It changed the site’s logo and icon too.'), said('status').join(' | '));
  assert.match(said('status')[0], /being built/, 'and the design is on its way');
  assert.equal(button('Import and replace'), undefined, 'the file is put away');
});

test('shows every reason a design is refused for, in the reader\'s language, and that nothing was changed', async () => {
  useInterfaceLanguage('sv');
  const { choose, press, reasons, text } = await page();
  await choose(new File(['{}'], 'guld.zip'));
  const refusals = Array.from({ length: 40 }, (_, at) => ({ name: 'refusal.design-value-unknown', values: { value: `--kz-x${at}` } }));
  answers['/import'] = () => ({ status: 422, body: { refusals } });
  await press('Importera och ersätt');
  assert.match(text(), /guld\.zip importerades inte, och ingenting ändrades:/);
  assert.equal(reasons().length, 40);
  assert.equal(reasons()[39], 'Konzilo har inget värde ”--kz-x39”; rätta namnet eller ta bort det');
});

test('takes one file dropped, and says so of several, of a folder and of one too large, with nothing sent', async () => {
  const { drop, text, said } = await page();
  await drop([new File(['{}'], 'gold.json')]);
  assert.match(text(), /Import gold\.json\?/);
  await drop([new File(['{}'], 'a.json'), new File(['x'], 'b.svg')]);
  assert.deepEqual(said('alert'), ['Drop one file: the design’s zip file, or its JSON file alone.']);
  assert.doesNotMatch(text(), /Import gold\.json\?/);
  await drop([new File([], 'design')], [{ webkitGetAsEntry: () => ({ isDirectory: true }) }]);
  assert.deepEqual(said('alert'), ['Drop one file: the design’s zip file, or its JSON file alone.']);
  await drop([new File(['x'.repeat(2500)], 'huge.zip')]);
  assert.deepEqual(said('alert'), ['huge.zip is 2.5\u00a0kB, and a design may be 1\u00a0kB at most. Pack only the design and the files it names.']);
  assert.deepEqual(asked, []);
});

test('says so where another design is being saved, where an update holds the saves, and where it cannot tell, and keeps the file to try again', async () => {
  const { choose, press, said, button } = await page();
  await choose(new File(['{}'], 'gold.zip'));
  for (const [status, words] of [[409, /^Another design is being saved just now/], [503, /^Konzilo is being updated/], [502, /^It could not be told whether the design was saved\. Look at which design the site has/]]) {
    answers['/import'] = () => ({ status, body: {} });
    await press('Import and replace');
    assert.match(said('alert')[0], words);
    assert.ok(button('Import and replace'));
  }
});

test('asks before it brings the design before back, naming it, when and by whom, and holds it to the one shown', async () => {
  let question;
  let yes = false;
  const { press, said } = await page({ question: async (given) => {
    question = given;
    return yes;
  } });
  await press('Use the previous design');
  assert.equal(question.title, 'Use the previous design?');
  assert.match(question.words, /^This brings back teal\.zip\. Chosen 1 March 2027 at [\d:]+ by Anna Admin\. It replaces plum\.zip whole, and the logo and icon that came with plum\.zip are changed back too\. You can change your mind the same way\.$/);
  assert.deepEqual(question.answers.map(({ words }) => words), ['Cancel', 'Use the previous design']);
  assert.deepEqual(asked, [], 'and does nothing at a no');
  yes = true;
  answers['/previous'] = () => ({ body: { saved: { commit: 'c4', images: ['logo'], file: 'teal.zip' } } });
  await press('Use the previous design');
  assert.deepEqual(asked, [['POST', '/previous', '{"from":"c2"}']]);
  assert.ok(said('status').includes('teal.zip is the site’s design again. It changed the site’s logo too.'));
});

test('says what happened where another Admin came first, and shows the design there is now', async () => {
  const { press, text, reasons } = await page();
  answers['/previous'] = () => {
    standing = { ...standing, now: { ...PLUM, file: 'gold.zip', commit: 'c9' } };
    return { status: 422, body: { refusals: [{ name: 'refusal.design-moved', values: {} }] } };
  };
  await press('Use the previous design');
  assert.match(text(), /The site’s designgold\.zip/);
  assert.match(text(), /The previous design was not brought back, and nothing was changed:/);
  assert.deepEqual(reasons(), ['the site’s design was changed meanwhile, so none was brought back; look at which stands now']);
});

test('says to one who is no Admin that the page is not theirs', async () => {
  globalThis.fetch = async () => new Response('{}', { status: 403 });
  assert.equal((await page()).text(), 'Only an Admin may see and change the site’s design.');
});
