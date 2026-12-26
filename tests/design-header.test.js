// The header a page's frame has (src/design/frame/header-html.js, header.js), read as a browser reads it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { arrangementGroups, givingWaySteps } from '../src/design/frame/header.js';
import { headerHtml } from '../src/design/frame/header-html.js';
import { headerWords } from '../src/design/words.js';
import { render } from './lib/astro-component.js';

const parse = (html) => new JSDOM(html).window.document;
const all = (within, selector) => [...within.querySelectorAll(selector)];
const one = (within, selector) => within.querySelector(selector);
const name = (node) => node.localName;
const text = (node) => node?.textContent ?? '';
const words = (node) => text(node).replace(/\s+/g, ' ').trim();
// The steps by which a header gives way where its bar is too narrow, in their order.
const STEPS = ['slogan', 'name', 'links', 'word', 'language', 'cta', 'search'];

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
  assert.deepEqual(givingWaySteps(everything), STEPS);
  assert.deepEqual(givingWaySteps({ ...everything, logo: false }), STEPS.filter((step) => step !== 'name'), 'a name without a logo never goes');
  assert.deepEqual(givingWaySteps({ name: true, logo: true, cta: true }), ['name', 'cta']);
  assert.deepEqual(givingWaySteps(), []);
});

const identity = { label: 'Example', href: '/', name: 'Example', slogan: 'Slogan', logo: { light: '/light.svg', dark: '/dark.svg' } };
const menu = [{ label: 'One', href: '/one' }, { label: 'Two', href: '/two', children: [{ label: 'Two A', href: '/two/a' }] }];
const FIT = await readFile(new URL('../src/design/frame/header-fit.js', import.meta.url), 'utf8');
const SCRIPTS = { fit: FIT, scrollTimeline: '/_astro/scroll-timeline-polyfill.js', scrollState: '/_astro/scroll-state-polyfill.js' };
const everything = { identity, menu, linkMenu: true, menuButton: { word: 'Menu' }, languages: [{ label: 'English', code: 'en', href: '/', current: true }, { label: 'Svenska', code: 'sv', href: '/sv/' }], search: { action: '/search/' }, cta: { label: 'Contact', href: '/contact/' } };

test('a header writes its bar once, with the giving-way steps it can take for its script to measure', async () => {
  const tree = parse(headerHtml(everything, SCRIPTS));
  const header = one(tree, '.kz-header');
  assert.equal(header.getAttribute('data-konzilo-header-steps'), STEPS.join(' '));
  assert.ok(!header.hasAttribute('data-konzilo-header-step'), 'no step is written: without the script the bar shows its narrowest');
  assert.equal(all(tree, '.kz-header-row').length, 1);
  assert.equal(all(tree, '.kz-header-identity').length, 1);
  assert.equal(all(tree, '.kz-header-link-menu').length, 1);
  assert.equal(all(tree, '[inert], .kz-header-copy, .kz-header-probe, .kz-header-slack').length, 0, 'no hidden copy of the bar');
  const row = one(tree, '.kz-header-row');
  assert.ok(one(row, 'dialog.kz-megamenu') && one(row, 'dialog.kz-header-search-overlay'), 'the panels lie in the row');
  // The giving-way script inline, as the header's last child but the polyfill loaders, so it runs before the page paints.
  const scripts = all(tree, 'script[data-konzilo-header-fit]');
  assert.equal(scripts.length, 1);
  assert.ok(!scripts[0].hasAttribute('src') && !scripts[0].hasAttribute('type'), 'a classic inline script');
  const code = text(scripts[0]);
  assert.match(code, /^\(\(\) => \{/, 'wrapped, so two headers on a page share no global names');
  assert.match(code, /window\.konziloHeaderFit \?\?= setup\(\)/, 'and set up once');
  assert.match(code, /document\.currentScript\?\.closest\('\.kz-header\[data-konzilo-header-steps\]'\)/, 'each fitting its own header');
  assert.doesNotMatch(code, /^\s*\/\//m, 'without its comments');
  const children = [...header.children];
  assert.equal(children.find((node) => name(node) === 'script').hasAttribute('data-konzilo-header-fit'), true);
  const plain = parse(headerHtml({ identity: { label: 'Name', href: '/', name: 'Name' } }));
  assert.equal(one(plain, '.kz-header').getAttribute('data-konzilo-header-steps'), '', 'a name without a logo never goes, and nothing else is there');
});

test('the panels open with no script: dialogs by the invoker command, the languages by a popover', async () => {
  const tree = parse(headerHtml(everything));
  const row = one(tree, '.kz-header-row');
  const menuButton = one(row, '[data-konzilo-trigger="menu"]');
  const search = one(row, '[data-konzilo-trigger="search"]');
  for (const trigger of [menuButton, search]) {
    assert.equal(name(trigger), 'button');
    assert.equal(trigger.getAttribute('command'), 'show-modal');
    assert.equal(trigger.getAttribute('aria-haspopup'), 'dialog');
    assert.equal(trigger.getAttribute('commandfor'), trigger.getAttribute('aria-controls'));
    const dialog = one(tree, `#${trigger.getAttribute('commandfor')}`);
    assert.equal(name(dialog), 'dialog');
    assert.equal(dialog.getAttribute('closedby'), 'any');
    assert.ok(!trigger.hasAttribute('aria-expanded'), 'no state written that the browser does not keep');
  }
  // The search field takes the focus by its place, with no `autofocus`: it is the first thing in its dialog that takes
  // a focus at all, the close button stands last in the box, and the button behind the box after it.
  assert.equal(all(tree, '[autofocus]').length, 0, 'no autofocus, which a browser blocks in a frame from another origin');
  const takesFocus = (node) => (name(node) === 'input' ? 'the field' : node.getAttribute('class')?.match(/kz-header-search-(close|dismiss)/)?.[1] ?? (node.getAttribute('type') === 'submit' ? 'search' : 'a link'));
  const withLinks = parse(headerHtml({ ...everything, search: { action: '/search/', links: [{ label: 'Opening hours', href: '/hours/' }] } }));
  assert.deepEqual(all(withLinks, '.kz-header-search-overlay :is(input, button, a)').map(takesFocus), ['the field', 'search', 'a link', 'close', 'dismiss']);
  const box = one(withLinks, '.kz-header-search-overlay');
  assert.equal(name(one(box, `#${box.getAttribute('aria-labelledby')}`)), 'h2', 'named by its heading');
  assert.equal(one(tree, '.kz-header-search-dismiss').getAttribute('command'), 'close');
  const globe = one(row, '[data-konzilo-trigger="language"]');
  assert.equal(one(tree, `#${globe.getAttribute('popovertarget')}`).getAttribute('popover'), 'auto');
  const cta = headerHtml({ ...everything, cta: { label: 'Write to us', dialog: 'contact' } });
  assert.match(cta, /<button[^>]*commandfor="contact"[^>]*command="show-modal"[^>]*class="[^"]*kz-header-cta/);
});

test('the search box writes its close button and what its empty field shows as the site asks, and closes without the button too', async () => {
  const fields = (tree) => all(tree, '.kz-search-field').map((field) => ({ placeholder: one(field, 'input').getAttribute('placeholder'), icon: !!one(field, 'svg.kz-icon'), shows: field.getAttribute('data-konzilo-placeholder'), surface: field.getAttribute('data-konzilo-surface') }));
  // By default the close button, and the label as the word in the empty field, in the box and in the menu.
  const plain = parse(headerHtml({ ...everything, search: { action: '/search/', label: 'Search the site' } }));
  assert.ok(one(plain, '.kz-header-search-overlay [data-konzilo-close]'));
  assert.deepEqual(fields(plain), Array(2).fill({ placeholder: 'Search the site', icon: false, shows: 'word', surface: 'page' }));
  // The site's own word, which the label still names.
  const word = parse(headerHtml({ ...everything, search: { action: '/search/', label: 'Sök på webbplatsen', word: 'Sök' } }));
  assert.deepEqual(fields(word).map(({ placeholder }) => placeholder), ['Sök', 'Sök']);
  assert.equal(one(word, '.kz-header-search-overlay input').getAttribute('aria-label'), 'Sök på webbplatsen');
  // A magnifier, with a placeholder of one space for the CSS to tell an empty field by; or nothing.
  const icon = parse(headerHtml({ ...everything, search: { action: '/search/', placeholder: 'icon' } }));
  assert.deepEqual(fields(icon), Array(2).fill({ placeholder: ' ', icon: true, shows: 'icon', surface: 'page' }));
  assert.equal(one(icon, '.kz-search-field svg').getAttribute('aria-hidden'), 'true');
  const none = parse(headerHtml({ ...everything, search: { action: '/search/', placeholder: 'none', close: false } }));
  assert.deepEqual(fields(none).map(({ placeholder, icon: shown }) => [placeholder, shown]), [[null, false], [null, false]]);
  // Without the close button, Esc closes the dialog, and a click beside the box lands on the dismissing button.
  assert.equal(one(none, '[data-konzilo-close]'), null);
  assert.equal(one(none, '.kz-header-search-dismiss').getAttribute('command'), 'close');
  assert.equal(one(none, '.kz-header-search-overlay').getAttribute('closedby'), 'any');
});

test('only a sticky header loads a polyfill, and only one that slides away loads the scroll-state one', async () => {
  const scripts = async (props) => all(parse(headerHtml({ ...everything, ...props }, SCRIPTS)), 'script').map((script) => script.getAttribute('data-konzilo-polyfill'));
  const polyfills = async (props) => (await scripts(props)).filter(Boolean);
  assert.deepEqual(await polyfills({}), []);
  assert.deepEqual(await polyfills({ autohide: true }), [], 'a flow header neither sticks nor slides away');
  assert.deepEqual(await polyfills({ attachment: 'sticky' }), ['scroll-timeline']);
  assert.deepEqual(await polyfills({ attachment: 'sticky', autohide: true }), ['scroll-timeline', 'scroll-state']);
  const loader = headerHtml({ ...everything, attachment: 'sticky', autohide: true }, SCRIPTS);
  // The scroll timelines' polyfill also where the browser's style queries miss what they set, as Firefox's do, which the
  // loader tests as the polyfill does, word for word.
  assert.match(loader, /\nif \(!CSS\.supports\('animation-timeline: scroll\(\)'\) \|\| !follows\(\)\) import\(src\);/);
  const polyfill = await readFile(new URL('../src/design/frame/scroll-timeline-polyfill.js', import.meta.url), 'utf8');
  assert.ok(loader.includes(`\n${polyfill.match(/^const follows = .*$/m)[0]}\n`), 'the loader\'s test is the polyfill\'s');
  assert.match(loader, /if \(!CSS\.supports\('container-type: scroll-state'\)\) import\(src\);/);
  const flow = parse(headerHtml({ ...everything, start: 'under', autohide: true }, SCRIPTS));
  assert.equal(one(flow, '.kz-header').getAttribute('data-konzilo-start'), 'below', 'page start and sliding away are a sticky header\'s only');
  assert.equal(one(flow, '.kz-header').getAttribute('data-konzilo-autohide'), 'false');
  // A translucent header says so on itself, for its CSS.
  assert.equal(one(flow, '.kz-header').getAttribute('data-konzilo-translucent'), 'false');
  assert.equal(one(parse(headerHtml({ ...everything, translucent: true }, SCRIPTS)), '.kz-header').getAttribute('data-konzilo-translucent'), 'true');
});

test('an empty list of links writes nothing, in the search box and under an entry of the large menu', async () => {
  const html = headerHtml({ ...everything, menu: [{ label: 'One', href: '/one', children: [] }, { label: 'Two', href: '/two', children: [{ label: 'Two A', href: '/two/a' }] }], search: { action: '/search/', links: [] } });
  const tree = parse(html);
  const box = one(tree, '.kz-header-search-box');
  assert.ok(!one(box, '.kz-header-search-links'));
  assert.doesNotMatch(text(box), /\b0\b/, 'no stray count in the search box');
  const menu = one(tree, '.kz-megamenu');
  assert.doesNotMatch(text(menu), /\b0\b/, 'no stray count under an entry with no children');
  assert.ok(all(menu, 'ul').every((list) => all(list, 'li').length > 0), 'no empty list');
  const links = parse(headerHtml({ ...everything, search: { action: '/search/', links: [{ label: 'Opening hours', href: '/hours/' }] } }));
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
  const tree = parse(headerHtml({ ...everything, menu: items, numbered: true }));
  const menu = one(tree, '.kz-megamenu');
  const columns = all(menu, '.kz-megamenu-column');
  assert.deepEqual(columns.map((column) => text(one(column, '.kz-megamenu-heading a')).replace(/\s+/g, '')), ['01/Services', '02/Visit'], 'a column for each entry with entries under it, numbered among the columns');
  assert.match(one(menu, '.kz-megamenu-columns').getAttribute('style'), /--kz-header-menu-columns:\s*2/);
  assert.equal(text(one(columns[0], 'p.kz-megamenu-description')), 'What we do for you');
  assert.deepEqual(all(columns[0], 'li .kz-megamenu-description').map(text), ['A plan for the year']);
  const row = all(menu, '.kz-megamenu-links a');
  assert.deepEqual(row.map((link) => link.getAttribute('href')), ['/', '/journal/'], 'the others stand in a row after the columns, an entry with no address left out');
  assert.equal(text(one(row[1], '.kz-megamenu-description')), 'What we are reading');
  const only = parse(headerHtml({ ...everything, menu: [{ label: 'Home', href: '/' }, { label: 'About', href: '/about/' }] }));
  assert.ok(!one(only, '.kz-megamenu-columns'), 'no columns where no entry has entries under it');
  assert.equal(all(only, '.kz-megamenu-links a').length, 2);
});

test('the header says its words in the page\'s language, and in the site\'s own where it gives them', () => {
  const said = (html) => {
    const page = parse(html);
    const label = (selector) => one(page, selector)?.getAttribute('aria-label');
    return {
      skip: text(one(page, '.kz-skip-link')),
      menuButton: label('.kz-header-menu-button'),
      menu: label('.kz-megamenu'),
      mainMenu: label('.kz-megamenu-inner'),
      linkMenu: label('.kz-header-link-menu'),
      openSearch: label('.kz-header-search-trigger'),
      search: all(page, 'button[type="submit"]').map(words),
      searchHeading: text(one(page, '.kz-header-search-box [id$="-heading"]')),
      searchLabel: label('.kz-header-search-box input'),
      closeSearch: label('.kz-header-search-close'),
      languages: label('.kz-header-moved-languages'),
      language: label('[data-konzilo-trigger="language"]'),
    };
  };
  const drawn = (...given) => said(headerHtml({ ...everything, menuButton: undefined, words: headerWords(...given) }));
  const english = { skip: 'Skip to content', menuButton: 'Menu', menu: 'Menu', mainMenu: 'Main menu', linkMenu: 'Main', openSearch: 'Search', search: ['Search', 'Search'], searchHeading: 'Search', searchLabel: 'Search', closeSearch: 'Close search', languages: 'Languages', language: 'Language: English' };
  const swedish = { skip: 'Hoppa till innehållet', menuButton: 'Meny', menu: 'Meny', mainMenu: 'Huvudmeny', linkMenu: 'Huvudlänkar', openSearch: 'Sök', search: ['Sök', 'Sök'], searchHeading: 'Sök', searchLabel: 'Sök', closeSearch: 'Stäng sökrutan', languages: 'Språk', language: 'Språk: English' };
  assert.deepEqual(drawn(), english);
  assert.deepEqual(drawn({}, 'sv-SE'), swedish);
  assert.deepEqual(drawn({ frame: { skip: 'Till texten' }, search: { title: 'Sök på webbplatsen' }, languageSwitcher: 'Språkval' }, 'sv'), { ...swedish, skip: 'Till texten', searchHeading: 'Sök på webbplatsen', languages: 'Språkval' });
  // A menu button that shows a word of the site's own is named by it.
  assert.equal(said(headerHtml({ ...everything, menuButton: { word: 'Contents' } })).menuButton, 'Contents');
});

test('a header with neither a logo nor a name is refused, and a name shown beside a logo leaves the logo with no words of its own', () => {
  assert.throws(() => headerHtml({ identity: { label: 'Example', href: '/' } }), /shows the site's logo or its name, and it was given neither/);
  assert.throws(() => headerHtml({ identity: { label: 'Example', href: '/', logo: { dark: '/dark.svg' } } }), /the address of its light version/);
  const alts = (identity) => all(parse(headerHtml({ identity })), '[data-konzilo-logo]').map((image) => image.getAttribute('alt'));
  assert.deepEqual(alts({ label: 'Example', href: '/', logo: identity.logo }), ['Example', 'Example']);
  assert.deepEqual(alts({ ...identity }), ['', '']);
});

test('what a site gives is written as text, and never as markup', () => {
  const html = headerHtml({ ...everything, identity: { ...identity, name: 'A <b> & "C"' }, menu: [{ label: '<i>One</i>', href: '/?a=1&b="2"' }], cta: { label: '<u>Go</u>', href: '/go/' } });
  const page = parse(html);
  assert.equal(all(page, 'b, i, u').length, 0);
  assert.equal(text(one(page, '.kz-brand-name')), 'A <b> & "C"');
  assert.equal(one(page, '.kz-header-link-menu a').getAttribute('href'), '/?a=1&b="2"');
});

test('a page\'s Header writes what headerHtml() does, with its scripts and the rows of the large menu its slots give', async () => {
  const drawn = await render('components/Header', { ...everything, attachment: 'sticky', autohide: true }, { 'menu-above': '<p>Above</p>', 'menu-below': ' ' });
  assert.equal(drawn.trim(), headerHtml({ ...everything, attachment: 'sticky', autohide: true }, { ...SCRIPTS, above: '<p>Above</p>' }).trim());
  assert.match(drawn, /<div class="kz-megamenu-above"><p>Above<\/p><\/div>/);
  assert.doesNotMatch(drawn, /kz-megamenu-below/);
});
