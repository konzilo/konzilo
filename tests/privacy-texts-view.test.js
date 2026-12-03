// The editor's *Privacy texts* page as it is drawn, on a React of a few lines: on a site in several
// languages, the choice of the texts' language at its top, which asks for the page in the language
// chosen; on a site in one, no choice. The texts, their headings and paragraphs, are marked as in
// the language they are written in, and what the page says round them, the explanation, the state,
// the button and a gap's description, stays in the interface language (WCAG 2.2, SC 3.1.2). What
// the page asks of the service is proved in privacy-texts-client.test.js.

import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';

import { privacyTextsPage } from '../src/cms/privacy-texts/view.js';

// A React of a few lines: elements as plain objects, a component's own elements drawn in place,
// and the hooks of the page, the one component that holds any.
function aReact() {
  const slots = [];
  const effects = [];
  let at = 0;
  let changed = false;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }),
    useState(first) {
      const slot = at;
      at += 1;
      if (!(slot in slots)) slots[slot] = first;
      return [slots[slot], (next) => {
        slots[slot] = typeof next === 'function' ? next(slots[slot]) : next;
        changed = true;
      }];
    },
    useEffect(run, keys) {
      const slot = at;
      at += 1;
      const was = slots[slot];
      if (was && keys.every((key, index) => key === was.keys[index])) return;
      slots[slot] = { keys };
      effects.push(() => {
        was?.cleanup?.();
        slots[slot].cleanup = run();
      });
    },
  };
  const drawn = (node) => {
    if (node === null || node === undefined || node === false || typeof node !== 'object') return node;
    if (typeof node.type === 'function') return drawn(node.type({ ...node.props, children: node.children }));
    return { ...node, children: node.children.map(drawn) };
  };
  return {
    react,
    // The page drawn until it holds still, each answer of the service taken.
    async draw(Page) {
      let tree;
      do {
        changed = false;
        at = 0;
        tree = drawn(react.createElement(Page));
        for (const run of effects.splice(0)) run();
        for (let turn = 0; turn < 5 && !changed; turn += 1) await new Promise(setImmediate);
      } while (changed);
      return tree;
    },
  };
}

// Every element of a tree, each with the language it is in, its own `lang` or its nearest
// ancestor's.
const elementsOf = (node, lang = undefined) => {
  if (node === null || typeof node !== 'object') return [];
  const own = node.props.lang ?? lang;
  return [{ ...node, inLanguage: own }, ...node.children.flatMap((child) => elementsOf(child, own))];
};
const textOf = (node) => (node === null || node === undefined || node === false ? '' : typeof node === 'object' ? node.children.map(textOf).join('') : String(node));
const find = (tree, test) => elementsOf(tree).filter(test);
const byClass = (name) => (element) => element.props.className === name;

const section = (heading, text) => ({
  id: 'hosting',
  heading,
  paragraphs: [[text], ['Backups: ', { gap: heading === 'Who is responsible' ? 'where the backups are kept' : 'var säkerhetskopiorna förvaras' }, '.']],
  explanation: 'Names the publisher.',
  text: `${heading}\n\n${text}`,
  digest: 'a'.repeat(64),
  state: 'new',
});
const PAGES = {
  'en-GB': { language: 'en', untranslated: false, languages: ['en-GB', 'sv-SE'], contentLanguage: 'en-GB', sections: [section('Who is responsible', 'Harbour Books AB is the controller.')] },
  'sv-SE': { language: 'sv', untranslated: false, languages: ['en-GB', 'sv-SE'], contentLanguage: 'sv-SE', sections: [section('Vem som ansvarar', 'Harbour Books AB är personuppgiftsansvarig.')] },
};

// A service that answers with the page in the language asked for, its main one where none is,
// and notes the language each request asked for.
function service(pages) {
  const asked = [];
  globalThis.fetch = async (address) => {
    const chosen = new URL(address, 'http://admin').searchParams.get('contentLanguage');
    asked.push(chosen);
    return { ok: true, status: 200, json: async () => pages[chosen ?? 'main'] };
  };
  return asked;
}

const page = () => privacyTextsPage({ credential: () => 'token anna', clipboard: { writeText: async () => {} } });

afterEach(() => {
  delete globalThis.fetch;
  delete globalThis.__SVELTIA_CMS_REACT__;
});

describe('on a site in several languages', () => {
  test('offers its languages at the top, the main one first and chosen, named by language and region', async () => {
    const { react, draw } = aReact();
    globalThis.__SVELTIA_CMS_REACT__ = react;
    const asked = service({ ...PAGES, main: PAGES['en-GB'] });
    const tree = await draw(page());
    const [select] = find(tree, (element) => element.type === 'select');
    assert.equal(select.props.value, 'en-GB');
    assert.deepEqual(select.children.map((option) => [option.props.value, textOf(option)]), [['en-GB', 'English (UK)'], ['sv-SE', 'Swedish (Sweden)']]);
    const [label] = find(tree, (element) => element.type === 'label');
    assert.equal(label.props.htmlFor, select.props.id, 'the choice has its label');
    assert.deepEqual(asked, [null], 'the page opens on the main language');
  });

  test('asks for the page in the language chosen, and gives its texts marked as in that language', async () => {
    const { react, draw } = aReact();
    globalThis.__SVELTIA_CMS_REACT__ = react;
    const asked = service({ ...PAGES, main: PAGES['en-GB'] });
    const [select] = find(await draw(page()), (element) => element.type === 'select');
    select.props.onChange({ target: { value: 'sv-SE' } });
    const tree = await draw(page());
    assert.deepEqual(asked, [null, 'sv-SE']);
    const [heading] = find(tree, (element) => element.type === 'h2');
    assert.equal(textOf(heading), 'Vem som ansvarar');
    assert.equal(heading.inLanguage, 'sv-SE');
    const paragraphs = find(tree, byClass('konzilo-privacy-text'));
    assert.deepEqual(paragraphs.map((paragraph) => paragraph.inLanguage), ['sv-SE', 'sv-SE']);
    const [gap] = find(tree, (element) => element.type === 'mark');
    assert.equal(gap.inLanguage, 'en-GB', 'a gap\'s description, its title, is in the interface language');
    assert.deepEqual(gap.children.map((part) => [textOf(part), part.props.lang]), [['[var säkerhetskopiorna förvaras]', 'sv-SE']], 'and the words in it in the texts\'');
  });

  test('says round the texts what it says in the interface language', async () => {
    const { react, draw } = aReact();
    globalThis.__SVELTIA_CMS_REACT__ = react;
    service({ ...PAGES, main: PAGES['sv-SE'] });
    const tree = await draw(page());
    for (const part of [byClass('konzilo-privacy-explanation'), byClass('konzilo-privacy-state'), (element) => element.type === 'button', byClass('konzilo-privacy-section')]) {
      const [found] = find(tree, part);
      assert.ok(found, String(part));
      assert.equal(found.inLanguage, undefined, `${found.type}.${found.props.className ?? ''} is in the page's own language`);
    }
  });
});

test('on a site in one language, offers no choice and marks its texts as in its language', async () => {
  const { react, draw } = aReact();
  globalThis.__SVELTIA_CMS_REACT__ = react;
  service({ main: { language: 'sv', untranslated: false, sections: [section('Vem som ansvarar', 'Harbour Books AB är personuppgiftsansvarig.')] } });
  const tree = await draw(page());
  assert.deepEqual(find(tree, (element) => element.type === 'select'), []);
  assert.equal(find(tree, (element) => element.type === 'h2')[0].inLanguage, 'sv');
});
