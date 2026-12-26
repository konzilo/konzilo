import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parse } from 'ultrahtml';
import { querySelectorAll as all, querySelector as one } from 'ultrahtml/selector';
import { arrangementGroups, givingWaySteps, GIVING_WAY_ORDER } from '../src/components/header.js';
import { render } from './lib/astro-component.js';

test('arrangements fix group and document order, omitting absent items', () => {
  const all = Object.fromEntries(['links', 'menu', 'search', 'language', 'cta'].map((key) => [key, true]));
  assert.deepEqual(arrangementGroups('A', all), [['identity'], ['search', 'language', 'links', 'menu', 'cta']]);
  assert.deepEqual(arrangementGroups('B', all), [['identity', 'links'], ['search', 'language', 'menu', 'cta']]);
  assert.deepEqual(arrangementGroups('C', all), [['identity', 'links', 'search'], ['language', 'menu', 'cta']]);
  assert.deepEqual(arrangementGroups('C'), [['identity'], []]);
  assert.throws(() => arrangementGroups('D'));
});

test('giving way keeps the required order and leaves out steps with nothing to take', () => {
  const everything = { slogan: true, logo: true, name: true, links: true, word: true, language: true, cta: true, search: true };
  assert.deepEqual(givingWaySteps(everything), GIVING_WAY_ORDER);
  assert.deepEqual(givingWaySteps({ ...everything, logo: false }), GIVING_WAY_ORDER.filter((step) => step !== 'name'), 'a name without a logo never goes');
  assert.deepEqual(givingWaySteps({ name: true, logo: true, cta: true }), ['name', 'cta']);
  assert.deepEqual(givingWaySteps(), []);
});

const identity = { label: 'Example', href: '/', name: 'Example', slogan: 'Slogan', logo: { light: '/light.svg', dark: '/dark.svg' } };
const menu = [{ label: 'One', href: '/one' }, { label: 'Two', href: '/two', children: [{ label: 'Two A', href: '/two/a' }] }];
const everything = { identity, menu, linkMenu: true, menuButton: { word: 'Menu' }, languages: [{ label: 'English', code: 'en', href: '/', current: true }, { label: 'Svenska', code: 'sv', href: '/sv/' }], search: { action: '/search/' }, cta: { label: 'Contact', href: '/contact/' } };

test('a header writes its bar once, with the giving-way steps it can take for its script to measure', async () => {
  const tree = parse(await render('Header', everything));
  const header = one(tree, '.kz-header');
  assert.equal(header.attributes['data-konzilo-header-steps'], GIVING_WAY_ORDER.join(' '));
  assert.ok(!('data-konzilo-header-step' in header.attributes), 'no step is written: without the script the bar shows its narrowest');
  assert.equal(all(tree, '.kz-header-row').length, 1);
  assert.equal(all(tree, '.kz-header-identity').length, 1);
  assert.equal(all(tree, '.kz-header-link-menu').length, 1);
  assert.equal(all(tree, '[inert], .kz-header-copy, .kz-header-probe, .kz-header-slack').length, 0, 'no hidden copy of the bar');
  const row = one(tree, '.kz-header-row');
  assert.ok(one(row, 'dialog.kz-megamenu') && one(row, 'dialog.kz-header-search-overlay'), 'the panels lie in the row');
  // The giving-way script inline, as the header's last child but the polyfill loaders, so it runs before the page paints.
  const scripts = all(tree, 'script[data-konzilo-header-fit]');
  assert.equal(scripts.length, 1);
  assert.ok(!('src' in scripts[0].attributes) && !('type' in scripts[0].attributes), 'a classic inline script');
  const code = scripts[0].children.map((node) => node.value).join('');
  assert.match(code, /^\(\(\) => \{/, 'wrapped, so two headers on a page share no global names');
  assert.match(code, /window\.knHeaderFit \?\?= setup\(\)/, 'and set up once');
  assert.match(code, /document\.currentScript\?\.closest\('\.kz-header\[data-konzilo-header-steps\]'\)/, 'each fitting its own header');
  assert.doesNotMatch(code, /^\s*\/\//m, 'without its comments');
  const children = header.children.filter((node) => node.type === 1);
  assert.equal(children.find((node) => node.name === 'script').attributes['data-konzilo-header-fit'] !== undefined, true);
  const plain = parse(await render('Header', { identity: { label: 'Name', href: '/', name: 'Name' } }));
  assert.equal(one(plain, '.kz-header').attributes['data-konzilo-header-steps'], '', 'a name without a logo never goes, and nothing else is there');
});

test('the panels open with no script: dialogs by the invoker command, the languages by a popover', async () => {
  const tree = parse(await render('Header', everything));
  const row = one(tree, '.kz-header-row');
  const menuButton = one(row, '[data-konzilo-trigger="menu"]');
  const search = one(row, '[data-konzilo-trigger="search"]');
  for (const trigger of [menuButton, search]) {
    assert.equal(trigger.name, 'button');
    assert.equal(trigger.attributes.command, 'show-modal');
    assert.equal(trigger.attributes['aria-haspopup'], 'dialog');
    assert.equal(trigger.attributes.commandfor, trigger.attributes['aria-controls']);
    const dialog = one(tree, `#${trigger.attributes.commandfor}`);
    assert.equal(dialog.name, 'dialog');
    assert.equal(dialog.attributes.closedby, 'any');
    assert.ok(!('aria-expanded' in trigger.attributes), 'no state written that the browser does not keep');
  }
  // The search field takes the focus by its place, with no `autofocus`: it is the first thing in its dialog that takes
  // a focus at all, the close button stands last in the box, and the button behind the box after it (issue #80).
  assert.equal(all(tree, '[autofocus]').length, 0, 'no autofocus, which a browser blocks in a frame from another origin');
  const takesFocus = (node) => (node.name === 'input' ? 'the field' : node.attributes.class?.match(/kz-header-search-(close|dismiss)/)?.[1] ?? (node.attributes.type === 'submit' ? 'search' : 'a link'));
  const withLinks = parse(await render('Header', { ...everything, search: { action: '/search/', links: [{ label: 'Opening hours', href: '/hours/' }] } }));
  assert.deepEqual(all(withLinks, '.kz-header-search-overlay :is(input, button, a)').map(takesFocus), ['the field', 'search', 'a link', 'close', 'dismiss']);
  const box = one(withLinks, '.kz-header-search-overlay');
  assert.equal(one(box, `#${box.attributes['aria-labelledby']}`).name, 'h2', 'named by its heading, as before');
  assert.equal(one(tree, '.kz-header-search-dismiss').attributes.command, 'close');
  const globe = one(row, '[data-konzilo-trigger="language"]');
  assert.equal(one(tree, `#${globe.attributes.popovertarget}`).attributes.popover, 'auto');
  const cta = await render('Header', { ...everything, cta: { label: 'Write to us', dialog: 'contact' } });
  assert.match(cta, /<button[^>]*commandfor="contact"[^>]*command="show-modal"[^>]*class="[^"]*kz-header-cta/);
});

test('the search box writes its close button and what its empty field shows as the site asks, and closes without the button too', async () => {
  const fields = (tree) => all(tree, '.kz-search-field').map((field) => ({ placeholder: one(field, 'input').attributes.placeholder, icon: !!one(field, 'svg.kz-icon'), shows: field.attributes['data-konzilo-placeholder'], surface: field.attributes['data-konzilo-surface'] }));
  // By default, as before: the close button, and the label as the word in the empty field, in the box and in the menu.
  const plain = parse(await render('Header', { ...everything, search: { action: '/search/', label: 'Search the site' } }));
  assert.ok(one(plain, '.kz-header-search-overlay [data-konzilo-close]'));
  assert.deepEqual(fields(plain), Array(2).fill({ placeholder: 'Search the site', icon: false, shows: 'word', surface: 'page' }));
  // The site's own word, which the label still names.
  const word = parse(await render('Header', { ...everything, search: { action: '/search/', label: 'Sök på webbplatsen', word: 'Sök' } }));
  assert.deepEqual(fields(word).map(({ placeholder }) => placeholder), ['Sök', 'Sök']);
  assert.equal(one(word, '.kz-header-search-overlay input').attributes['aria-label'], 'Sök på webbplatsen');
  // A magnifier, with a placeholder of one space for the CSS to tell an empty field by; or nothing.
  const icon = parse(await render('Header', { ...everything, search: { action: '/search/', placeholder: 'icon' } }));
  assert.deepEqual(fields(icon), Array(2).fill({ placeholder: ' ', icon: true, shows: 'icon', surface: 'page' }));
  assert.equal(one(icon, '.kz-search-field svg').attributes['aria-hidden'], 'true');
  const none = parse(await render('Header', { ...everything, search: { action: '/search/', placeholder: 'none', close: false } }));
  assert.deepEqual(fields(none).map(({ placeholder, icon: shown }) => [placeholder, shown]), [[undefined, false], [undefined, false]]);
  // Without the close button, Esc closes the dialog as before, and a click beside the box lands on the dismissing button.
  assert.equal(one(none, '[data-konzilo-close]'), undefined);
  assert.equal(one(none, '.kz-header-search-dismiss').attributes.command, 'close');
  assert.equal(one(none, '.kz-header-search-overlay').attributes.closedby, 'any');
});

test('only a sticky header loads a polyfill, and only one that slides away loads the scroll-state one', async () => {
  const scripts = async (props) => all(parse(await render('Header', { ...everything, ...props })), 'script').map((script) => script.attributes['data-konzilo-polyfill']);
  const polyfills = async (props) => (await scripts(props)).filter(Boolean);
  assert.deepEqual(await polyfills({}), []);
  assert.deepEqual(await polyfills({ autohide: true }), [], 'a flow header neither sticks nor slides away');
  assert.deepEqual(await polyfills({ attachment: 'sticky' }), ['scroll-timeline']);
  assert.deepEqual(await polyfills({ attachment: 'sticky', autohide: true }), ['scroll-timeline', 'scroll-state']);
  const loader = await render('Header', { ...everything, attachment: 'sticky', autohide: true });
  // The scroll timelines' polyfill also where the browser's style queries miss what they set, as Firefox's do, which the
  // loader tests as the polyfill does, word for word.
  assert.match(loader, /\nif \(!CSS\.supports\('animation-timeline: scroll\(\)'\) \|\| !follows\(\)\) import\(src\);/);
  const polyfill = await readFile(new URL('../src/components/scroll-timeline-polyfill.js', import.meta.url), 'utf8');
  assert.ok(loader.includes(`\n${polyfill.match(/^const follows = .*$/m)[0]}\n`), 'the loader\'s test is the polyfill\'s');
  assert.match(loader, /if \(!CSS\.supports\('container-type: scroll-state'\)\) import\(src\);/);
  const flow = parse(await render('Header', { ...everything, start: 'under', autohide: true }));
  assert.equal(one(flow, '.kz-header').attributes['data-konzilo-start'], 'below', 'page start and sliding away are a sticky header\'s only');
  assert.equal(one(flow, '.kz-header').attributes['data-konzilo-autohide'], 'false');
  // A translucent header says so on itself, for its CSS (the owner, 2026-11-12).
  assert.equal(one(flow, '.kz-header').attributes['data-konzilo-translucent'], 'false');
  assert.equal(one(parse(await render('Header', { ...everything, translucent: true })), '.kz-header').attributes['data-konzilo-translucent'], 'true');
});

const text = (node) => node?.value ?? node?.children?.map(text).join('') ?? '';

test('an empty list of links writes nothing, in the search box and under an entry of the large menu', async () => {
  const html = await render('Header', { ...everything, menu: [{ label: 'One', href: '/one', children: [] }, { label: 'Two', href: '/two', children: [{ label: 'Two A', href: '/two/a' }] }], search: { action: '/search/', links: [] } });
  const tree = parse(html);
  const box = one(tree, '.kz-header-search-box');
  assert.ok(!one(box, '.kz-header-search-links'));
  assert.doesNotMatch(text(box), /\b0\b/, 'no stray count in the search box');
  const menu = one(tree, '.kz-megamenu');
  assert.doesNotMatch(text(menu), /\b0\b/, 'no stray count under an entry with no children');
  assert.ok(all(menu, 'ul').every((list) => all(list, 'li').length > 0), 'no empty list');
  const links = parse(await render('Header', { ...everything, search: { action: '/search/', links: [{ label: 'Opening hours', href: '/hours/' }] } }));
  assert.equal(all(links, '.kz-header-search-links a').length, 1, 'links where there are some');
});

test('in the large menu an entry without entries under it is a link in a row after the columns, and a description shows under its entry', async () => {
  const items = [
    { label: 'Home', href: '/' },
    { label: 'Services', href: '/services/', description: 'What we do for you', children: [{ label: 'Planning', href: '/services/planning/', description: 'A plan for the year' }, { label: 'Pruning', href: '/services/pruning/' }] },
    { label: 'Journal', href: '/journal/', description: 'What we are reading', children: [] },
    { label: 'Visit', href: '/visit/', children: [{ label: 'Workshops', href: '/visit/workshops/' }] },
    { label: 'Nowhere' },
  ];
  const tree = parse(await render('Header', { ...everything, menu: items, numbered: true }));
  const menu = one(tree, '.kz-megamenu');
  const columns = all(menu, '.kz-megamenu-column');
  assert.deepEqual(columns.map((column) => text(one(column, '.kz-megamenu-heading a')).replace(/\s+/g, '')), ['01/Services', '02/Visit'], 'a column for each entry with entries under it, numbered among the columns');
  assert.match(one(menu, '.kz-megamenu-columns').attributes.style, /--kz-header-menu-columns:\s*2/);
  assert.equal(text(one(columns[0], 'p.kz-megamenu-description')), 'What we do for you');
  assert.deepEqual(all(columns[0], 'li .kz-megamenu-description').map(text), ['A plan for the year']);
  const row = all(menu, '.kz-megamenu-links a');
  assert.deepEqual(row.map((link) => link.attributes.href), ['/', '/journal/'], 'the others stand in a row after the columns, an entry with no address left out');
  assert.equal(text(one(row[1], '.kz-megamenu-description')), 'What we are reading');
  const only = parse(await render('Header', { ...everything, menu: [{ label: 'Home', href: '/' }, { label: 'About', href: '/about/' }] }));
  assert.ok(!one(only, '.kz-megamenu-columns'), 'no columns where no entry has entries under it');
  assert.equal(all(only, '.kz-megamenu-links a').length, 2);
});

test('a site gives the header\'s own words in its language, and each it leaves out is the English one', async () => {
  const words = { skip: 'Hoppa till innehållet', menu: 'Meny', mainMenu: 'Huvudmeny', linkMenu: 'Huvudlänkar', openSearch: 'Öppna sökningen', search: 'Sök', searchHeading: 'Sök på webbplatsen', closeSearch: 'Stäng sökningen', languages: 'Språk', language: 'Språkval' };
  const said = (html) => {
    const tree = parse(html);
    const label = (selector) => one(tree, selector)?.attributes['aria-label'];
    return {
      skip: text(one(tree, '.kz-skip-link')),
      menuButton: label('.kz-header-menu-button'),
      menu: label('.kz-megamenu'),
      mainMenu: label('.kz-megamenu-inner'),
      linkMenu: label('.kz-header-link-menu'),
      openSearch: label('.kz-header-search-trigger'),
      search: [...all(tree, 'button[type="submit"]')].map(text).map((word) => word.trim()),
      searchHeading: text(one(tree, '.kz-header-search-box [id$="-heading"]')),
      closeSearch: label('.kz-header-search-close'),
      languages: label('.kz-header-moved-languages'),
      language: label('[data-konzilo-trigger="language"]'),
    };
  };
  const swedish = said(await render('Header', { ...everything, menuButton: undefined, words }));
  assert.deepEqual(swedish, { skip: words.skip, menuButton: 'Meny', menu: 'Meny', mainMenu: 'Huvudmeny', linkMenu: 'Huvudlänkar', openSearch: 'Öppna sökningen', search: ['Sök', 'Sök'], searchHeading: 'Sök på webbplatsen', closeSearch: 'Stäng sökningen', languages: 'Språk', language: 'Språkval: English' });
  const english = said(await render('Header', { ...everything, menuButton: undefined }));
  assert.deepEqual(english, { skip: 'Skip to content', menuButton: 'Menu', menu: 'Menu', mainMenu: 'Main menu', linkMenu: 'Main', openSearch: 'Search', search: ['Search', 'Search'], searchHeading: 'Search', closeSearch: 'Close search', languages: 'Languages', language: 'Language: English' }, 'nothing changes for a site that gives no words');
  // A menu button that shows a word of the site's own is named by it.
  assert.equal(said(await render('Header', { ...everything, menuButton: { word: 'Meny' } })).menuButton, 'Meny');
});
