// What a design's settings and a site's own content make of the page's frame (src/design/frame/design-props.js, brand.js),
// and the page and the components a template uses beside it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { breadcrumbProps, footerBrand, headerProps, identityProps, languageProps, menuProps, pageProps } from '../src/design/frame/design-props.js';
import { footerHtml } from '../src/design/frame/footer-html.js';
import { headerHtml } from '../src/design/frame/header-html.js';
import { pageHtml } from '../src/design/frame/page-html.js';
import { designPage } from '../src/design/render/context.js';
import { followingMenuLoader } from '../src/design/render/table-of-contents.js';
import { render } from './lib/astro-component.js';
import { renderMarkdown, testDesign } from './lib/design.js';

const read = (html) => new JSDOM(html).window.document;
const header = (settings) => testDesign({ header: settings }).settings.header;
const SITE = { name: 'Name', slogan: 'Words', logo: { light: '/logos/logo.svg', dark: '/logos/logo-dark.png' } };

// The shape the core's menus have: an entry with no address only holds others.
const MENU = [
  { title: 'Home', url: '/', items: [] },
  { title: 'About us', url: '/pages/about-us/', items: [{ title: 'Our team', url: '/pages/about-us/team/', items: [{ title: 'Anna', url: '/pages/about-us/team/anna/', items: [] }] }] },
  { title: 'Elsewhere', items: [{ title: 'Shop', url: 'https://shop.example.com/', items: [] }, { title: 'More', items: [{ title: 'Press', url: '/press/', items: [] }] }] },
];

test('a menu of the core\'s becomes the header\'s: one level under each entry, and what has no address gives way to what it holds', () => {
  assert.deepEqual(menuProps(MENU), [
    { label: 'Home', href: '/' },
    { label: 'About us', href: '/pages/about-us/', children: [{ label: 'Our team', href: '/pages/about-us/team/' }, { label: 'Anna', href: '/pages/about-us/team/anna/' }] },
    { label: 'Elsewhere', children: [{ label: 'Shop', href: 'https://shop.example.com/' }, { label: 'Press', href: '/press/' }], linkMenu: false },
  ]);
  assert.deepEqual(menuProps(), []);
  assert.deepEqual(menuProps([{ title: 'No list', url: '/a/' }]), [{ label: 'No list', href: '/a/' }], 'a list need not be there');
  const chosen = menuProps(MENU, { linkMenu: (entry, index) => entry.title !== 'Home' && index < 3 });
  assert.deepEqual(chosen.map(({ linkMenu }) => linkMenu), [false, undefined, false], 'and an entry with no address never stands in the link menu');
  assert.deepEqual(menuProps([
    { title: 'Services', url: '/services/', description: ' What we do for you ', items: [{ title: 'Planning', url: '/services/planning/', description: 'A plan for the year', items: [] }] },
    { title: 'About', url: '/about/', description: '', items: [] },
  ]), [
    { label: 'Services', href: '/services/', description: 'What we do for you', children: [{ label: 'Planning', href: '/services/planning/', description: 'A plan for the year' }] },
    { label: 'About', href: '/about/' },
  ], 'a description where an entry has one, and none where it is empty');
});

test('a menu marks the page itself as current, with or without its last slash, and keeps its addresses under the site\'s base', () => {
  const current = (address, options) => {
    const marked = [];
    const walk = (items) => items.forEach((item) => { if (item.current) marked.push(item.label); walk(item.children ?? []); });
    walk(menuProps(MENU, { current: address, ...options }));
    return marked;
  };
  assert.deepEqual(current('/pages/about-us/'), ['About us'], 'the page itself, and not what stands above it');
  assert.deepEqual(current('/pages/about-us'), ['About us']);
  assert.deepEqual(current('/pages/about-us/team/anna/'), ['Anna']);
  assert.deepEqual(current('/'), ['Home']);
  assert.deepEqual(current('/nowhere/'), []);
  assert.deepEqual(current('/preview/press/', { base: '/preview/' }), ['Press']);
  const inPreview = menuProps(MENU, { base: '/preview' });
  assert.equal(inPreview[1].href, '/preview/pages/about-us/');
  assert.equal(inPreview[2].children[0].href, 'https://shop.example.com/', 'an address elsewhere stays as it is');
});

test('a page in several languages shows them, by their own names, and one in a single language shows none', () => {
  const links = [
    { language: { locale: 'sv_SE', tag: 'sv-SE', prefix: 'sv', main: true }, name: 'Svenska', url: '/sv/om-oss/', current: true },
    { language: { locale: 'en_GB', tag: 'en-GB', prefix: 'en', main: false }, name: 'English', url: '/en/about-us/', current: false },
  ];
  const languages = languageProps({ label: 'Språk', links });
  assert.deepEqual(languages, [
    { label: 'Svenska', href: '/sv/om-oss/', code: 'sv-SE', current: true },
    { label: 'English', href: '/en/about-us/', code: 'en-GB' },
  ]);
  assert.deepEqual([languageProps(null), languageProps(undefined)], [[], []]);
  assert.deepEqual(headerProps(header(), SITE, { languages }).languages, languages);
  assert.deepEqual(headerProps(header(), SITE, { languages: languages.slice(0, 1) }).languages, []);
});

test('the header takes the design\'s settings and the site\'s content, and a setting that is off leaves out what the site gives', () => {
  const content = { menu: [{ label: 'One', href: '/one/' }], search: { action: '/search/', links: [{ label: 'Hot', href: '/hot/' }] }, cta: { label: 'Go', href: '/go/' }, home: '/start/', words: { menu: 'Meny' } };
  const props = (settings, given = content) => headerProps(header(settings), SITE, given);
  const on = props({ search: true, cta: true, 'search-links': true, 'menu-button': 'word' });
  assert.deepEqual([on.menu, on.cta, on.words, on.identity.href, on.search.action, on.search.links], [content.menu, content.cta, content.words, '/start/', '/search/', content.search.links]);
  const off = props({ search: false, cta: false });
  assert.deepEqual([off.search, off.cta], [undefined, undefined]);
  assert.equal(props({ search: true, 'search-links': false }).search.links, undefined);
  assert.equal(props({ search: true }, {}).search, undefined, 'a site without a search has none to show');
  assert.equal(props({}, {}).identity.href, '/');
  assert.deepEqual(['word', 'icon', 'off'].map((button) => props({ 'menu-button': button }).menuButton), [{}, { word: '', icon: 'menu' }, false]);
  assert.deepEqual(props({ 'search-close': false, 'search-placeholder': 'icon' }).search.close, false);
  assert.deepEqual(['word', 'icon', 'none'].map((shows) => props({ 'search-placeholder': shows }).search.placeholder), ['word', 'icon', 'none']);
  const flow = props({ attachment: 'flow', start: 'under', autohide: true });
  assert.deepEqual([flow.start, flow.autohide], ['below', false], 'only a sticky header has a page under it and slides away');
  assert.deepEqual([props({ translucent: false }).translucent, props({ translucent: true }).translucent], [false, true]);
});

test('the rows above and below the large menu show where the design has them on and the site gives them something', () => {
  const rows = { above: '<p class="site-above">From the journal</p>', below: '<p class="site-below">Contact us</p>' };
  const shown = (above, below, given = rows) => {
    const html = headerHtml(headerProps(header({ 'menu-above': above, 'menu-below': below }), SITE, { menu: menuProps(MENU) }), given);
    return ['kz-megamenu-above', 'site-above', 'kz-megamenu-below', 'site-below'].map((name) => html.includes(name));
  };
  assert.deepEqual(shown(false, false), [false, false, false, false]);
  assert.deepEqual(shown(true, false), [true, true, false, false]);
  assert.deepEqual(shown(false, true), [false, false, true, true]);
  assert.deepEqual(shown(true, true, {}), [false, false, false, false]);
});

test('the brand is the logo, the name or both as the design says, the name where there is no logo, and beside one that is a placeholder', () => {
  const shows = (identity, site) => {
    const { name, logo } = identityProps(header({ identity }), site);
    return [logo, name];
  };
  const logo = SITE.logo;
  assert.deepEqual(['logo', 'name', 'both'].map((identity) => shows(identity, SITE)), [[logo, undefined], [undefined, 'Name'], [logo, 'Name']]);
  assert.deepEqual(['logo', 'name', 'both'].map((identity) => shows(identity, { name: 'Name' })), Array(3).fill([undefined, 'Name']));
  assert.deepEqual(shows('logo', { name: 'Name', logo: { ...logo, placeholder: true } }), [logo, 'Name']);
  // One logo stands for both modes.
  assert.deepEqual(shows('logo', { name: 'Name', logo: { light: '/one.svg' } })[0], { light: '/one.svg', dark: '/one.svg' });
  assert.deepEqual(shows('logo', { name: 'Name', logo: { dark: '/one.svg' } })[0], { light: '/one.svg', dark: '/one.svg' });
});

// A site need not have a title, and one in several languages may have it in some of them alone.
test('the header and the footer show the same brand: with no name the logo, whatever the design says, named by its text alternative or else the start page\'s word', () => {
  const OWN = { light: '/own.svg', dark: '/own.svg' };
  const shown = (part, identity, site) => {
    const design = testDesign({ header: { identity } });
    const page = read(part === 'header' ? headerHtml(headerProps(design.settings.header, { homeWord: 'Home', ...site })) : footerBrand(design, { homeWord: 'Home', ...site }));
    const brand = page.querySelector('.kz-brand');
    const [image] = brand.querySelectorAll('img');
    // What the header's link is called, or, of the footer's brand, which is no link, what its picture says or its name.
    const called = part === 'header' ? page.querySelector('.kz-header-identity').getAttribute('aria-label') : image?.getAttribute('alt') || brand.textContent;
    return [image?.getAttribute('src') ?? null, image?.getAttribute('alt') ?? null, brand.querySelector('.kz-brand-name')?.textContent ?? null, called];
  };
  const NAMED = { ...OWN, alt: 'The mark' };
  const PLACED = { ...OWN, placeholder: true };
  for (const part of ['header', 'footer']) {
    const all = (site) => ['logo', 'name', 'both'].map((identity) => shown(part, identity, site));
    assert.deepEqual(all({ logo: NAMED }), Array(3).fill(['/own.svg', 'The mark', null, 'The mark']), `${part}: no name, a logo with words of its own`);
    assert.deepEqual(all({ logo: OWN }), Array(3).fill(['/own.svg', 'Home', null, 'Home']), `${part}: no name, a logo with none`);
    assert.deepEqual(all({ logo: PLACED }), Array(3).fill(['/own.svg', 'Home', null, 'Home']), `${part}: no name, a placeholder`);
    const beside = ['/own.svg', '', 'Name', 'Name'];
    const alone = [null, null, 'Name', 'Name'];
    assert.deepEqual(all({ name: 'Name', logo: NAMED }), [['/own.svg', 'The mark', null, 'The mark'], alone, beside], `${part}: a name and a logo`);
    assert.deepEqual(all({ name: 'Name', logo: OWN }), [['/own.svg', 'Name', null, 'Name'], alone, beside], `${part}: a name and a logo with no words`);
    assert.deepEqual(all({ name: 'Name', logo: PLACED }), [beside, alone, beside], `${part}: a name and a placeholder`);
    assert.deepEqual(all({ name: 'Name' }), Array(3).fill(alone), `${part}: a name alone`);
  }
  assert.equal(footerBrand(testDesign(), { homeWord: 'Home' }), '', 'and nothing where there is neither');
});

test('the brand in a cell of the footer has the logo its Surface takes: the dark one on a dark Surface, and both where it follows the mode', () => {
  const logos = (surface, site, band = 'upper') => {
    const design = testDesign({ header: { identity: 'logo' }, footer: { [band]: { ...testDesign().settings.footer[band], surface } } });
    return [...read(footerBrand(design, site, band)).querySelectorAll('img')].map((image) => [image.getAttribute('src'), image.dataset.konziloLogo, image.alt]);
  };
  const site = { ...SITE, name: 'A & B' };
  assert.deepEqual(logos('brand', site), [['/logos/logo-dark.png', undefined, 'A & B']]);
  assert.deepEqual(logos('inverse', site, 'lower'), [['/logos/logo-dark.png', undefined, 'A & B']]);
  assert.deepEqual(logos('page', site), [['/logos/logo.svg', 'light', 'A & B'], ['/logos/logo-dark.png', 'dark', 'A & B']]);
  assert.deepEqual(logos('page', { ...site, logo: { light: '/one.svg' } }), [['/one.svg', undefined, 'A & B']]);
  const named = read(footerBrand(testDesign(), { name: 'A & B' })).body;
  assert.equal(named.textContent, 'A & B');
  assert.equal(named.querySelector('img'), null);
});

test('the breadcrumbs begin at the site\'s name, a word or a house, and a design whose breadcrumbs are off has none', () => {
  const crumbs = (settings, content) => breadcrumbProps(testDesign({ breadcrumbs: settings }).settings.breadcrumbs, 'Name', { homeWord: 'Home', ...content });
  const levels = [{ label: 'Services', href: '/services/' }, { label: 'Here' }];
  assert.deepEqual(crumbs({ home: 'name' }, { levels, home: '/start/' }).items, [{ label: 'Name', href: '/start/' }, ...levels]);
  assert.deepEqual([crumbs({ home: 'word' }, {}).items[0].label, crumbs({ home: 'word' }, {}).home], ['Home', 'word']);
  assert.deepEqual([crumbs({ home: 'icon' }, {}).items[0].label, crumbs({ home: 'icon' }, {}).home], ['Home', 'icon']);
  assert.deepEqual(crumbs({ show: false }, { levels }).items, []);
});

test('the page holds the header, a main the header\'s first link skips to and the footer, and its component writes the same', async () => {
  const props = pageProps({ shadow: true, 'edge-line': true });
  const html = pageHtml(props, { header: '<header></header>', main: '<p>Words.</p>', footer: '<footer></footer>' });
  assert.equal(html, '<div class="kz-page" data-konzilo-surface="page"><header></header><main id="content" tabindex="-1" class="kz-page-main" data-konzilo-shadow="true" data-konzilo-edge-line="true"><p>Words.</p></main><footer></footer></div>');
  const same = (written) => { const page = read(written).querySelector('.kz-page'); return page.outerHTML.replace(/>\s+</g, '><'); };
  assert.equal(same(await render('components/Page', props, { header: '<header></header>', default: '<p>Words.</p>', footer: '<footer></footer>' })), same(html));
  assert.doesNotMatch(pageHtml(pageProps({ shadow: false, 'edge-line': false })), /shadow|edge-line/);
});

test('a text with an aside beside it, an aside with a heading and an icon take a template\'s own attributes and words', async () => {
  const area = async (props, slots = { default: '<p>Words.</p>', aside: '<p>Beside.</p>' }) => read(await render('components/ReadingArea', props, slots)).querySelector('.kz-reading-area');
  const first = await area({ side: 'start', class: 'own', id: 'text' });
  assert.deepEqual([first.className, first.id, first.dataset.konziloSide, first.dataset.konziloStack], ['kz-reading-area own', 'text', 'start', 'before']);
  assert.deepEqual([...first.children].map((one) => [one.className, one.textContent]), [['kz-reading-area-aside', 'Beside.'], ['kz-reading-area-flow', 'Words.']]);
  assert.deepEqual([...(await area({ stack: 'after' })).children].map((one) => one.textContent), ['Words.', 'Beside.']);
  assert.deepEqual([...(await area({}, { default: '<p>Words.</p>' })).children].map((one) => one.className), ['kz-reading-area-flow'], 'nothing beside it');

  const aside = read(await render('components/AsideBlock', { heading: 'Soil & sand', level: 3, sticky: true, surface: 'tint', 'data-own': 'yes' }, { default: '<p>Words.</p>' })).querySelector('aside');
  assert.deepEqual([aside.className, aside.dataset.konziloSticky, aside.dataset.konziloSurface, aside.dataset.own], ['kz-aside-block', 'true', 'tint', 'yes']);
  assert.deepEqual([...aside.children].map((one) => [one.localName, one.textContent]), [['h3', 'Soil & sand'], ['p', 'Words.']]);

  const icon = async (props) => read(await render('components/Icon', props)).querySelector('svg.kz-icon');
  const [plain, named] = [await icon({ name: 'info' }), await icon({ name: 'info', label: 'Good "to" know', class: 'own', id: 'mark' })];
  assert.deepEqual([plain.getAttribute('aria-hidden'), plain.getAttribute('role'), plain.children.length > 0], ['true', null, true]);
  assert.deepEqual([named.getAttribute('aria-hidden'), named.getAttribute('role'), named.getAttribute('aria-label'), named.id, named.classList.contains('own')], [null, 'img', 'Good "to" know', 'mark', true]);
  await assert.rejects(icon({ name: 'no-such-icon' }), /Unknown icon/);
});

test('a template\'s callout is an editor\'s: a note with a status and a style, which says its status by its icon under a heading and in words without one', async () => {
  const callout = async (props, page, slots = { default: '<p>Bring a notebook.</p>' }) => read(await render('components/Callout', props, slots, page)).querySelector('.kz-callout');
  for (const [status, name] of [['info', 'Information'], ['success', 'Success'], ['warning', 'Warning'], ['error', 'Error']]) {
    const one = await callout({ status, heading: 'Soil & sand', level: 4 });
    assert.deepEqual([one.dataset.konziloVariant, one.dataset.konziloSurface, one.getAttribute('role')], [status, `status-${status}`, 'note']);
    assert.deepEqual([one.querySelector('svg').getAttribute('role'), one.querySelector('svg').getAttribute('aria-label')], ['img', name]);
    assert.equal(one.querySelector('h4.kz-callout-title').textContent, 'Soil & sand');
    assert.equal(one.querySelector('.kz-body-text p').textContent, 'Bring a notebook.');
    const bare = await callout({ status });
    assert.deepEqual([bare.querySelector('p.kz-callout-title').textContent, bare.querySelector('svg').getAttribute('aria-hidden')], [name, 'true'], 'the word itself, for one who sees no more in the icon than a shape');
  }
  // A live region only on request, as for what a form answers; and a template's own class and attributes.
  const outlined = await callout({ role: 'status', style: 'outlined', class: 'own', id: 'answer' });
  assert.deepEqual([outlined.getAttribute('role'), outlined.dataset.konziloStyle, outlined.dataset.konziloSurface, outlined.className, outlined.id], ['status', 'outlined', undefined, 'kz-callout own', 'answer']);
  assert.equal((await callout({ heading: 'Alone' }, undefined, {})).querySelector('.kz-callout-content'), null, 'nothing under a heading that stands alone');
  const locals = {};
  designPage({ locals }, { design: testDesign(), title: 'T', language: 'sv-SE' });
  assert.equal((await callout({ status: 'warning' }, { locals })).querySelector('.kz-callout-title').textContent, 'Varning');
});

test('a template\'s sidenote is an editor\'s: a note and no landmark, on a plate where it stands in the text, under a heading where it has one', async () => {
  const sidenote = async (props) => read(await render('components/Sidenote', props, { default: '<p>A week outdoors.</p>' })).querySelector('aside');
  const one = await sidenote({ heading: 'Soil & sand', level: 4, class: 'own', id: 'soil' });
  assert.deepEqual([one.className, one.getAttribute('role'), one.dataset.konziloSurface, one.dataset.konziloType, one.id], ['kz-sidenote own', 'note', 'tint', 'small', 'soil']);
  assert.deepEqual([...one.children].map((part) => [part.localName, part.className, part.textContent]), [['h4', 'kz-sidenote-heading', 'Soil & sand'], ['p', '', 'A week outdoors.']]);
  assert.deepEqual([...(await sidenote({})).children].map((part) => part.localName), ['p']);
});

test('a style a template gives as an object is written as CSS, as Astro writes one, on each part that takes a template\'s attributes', async () => {
  const given = { color: 'red', marginTop: 0, '--own-size': '2rem', '--ownCase': 'a "b"', width: null, height: '' };
  for (const [component, selector] of [['Sidenote', '.kz-sidenote'], ['AsideBlock', '.kz-aside-block'], ['ReadingArea', '.kz-reading-area'], ['Callout', '.kz-callout']]) {
    const styleOf = async (style) => read(await render(`components/${component}`, { style }, { default: '<p>Words.</p>' })).querySelector(selector).getAttribute('style');
    assert.equal(await styleOf(given), 'color:red;margin-top:0;--own-size:2rem;--ownCase:a "b"', component);
    assert.equal(await styleOf([{ color: 'red' }, 'margin:0']), 'color:red;margin:0', component);
    assert.equal(await styleOf('color: red'), 'color: red', component);
    assert.equal(await styleOf({}), null, component);
  }
  const outlined = read(await render('components/Callout', { style: 'outlined' }, { default: '<p>Words.</p>' })).querySelector('.kz-callout');
  assert.deepEqual([outlined.dataset.konziloStyle, outlined.getAttribute('style')], ['outlined', null], 'the callout\'s own setting');
});

test('a heading a template gives a level HTML has none of is the nearest it has, and one of a level that is no number is of the part\'s own', async () => {
  for (const [component, own] of [['Sidenote', 'h3'], ['AsideBlock', 'h2'], ['Callout', 'h3']]) {
    const headingOf = async (level) => read(await render(`components/${component}`, { heading: 'Soil', level }, { default: '<p>Words.</p>' })).querySelector('h1, h2, h3, h4, h5, h6, h9, h0')?.localName;
    assert.deepEqual([await headingOf(9), await headingOf(0), await headingOf('4'), await headingOf(5)], ['h6', 'h1', 'h4', 'h5'], component);
    for (const none of [undefined, null, '', 'x']) assert.equal(await headingOf(none), own, `${component}, ${none}`);
  }
});

test('a callout and a sidenote are drawn the same from a template and from a body', async () => {
  const same = (html) => html.trim().replace(/ id="save-first"/, '').replace(/>\s+</g, '><');
  for (const [component, props, opening] of [
    ['Callout', { status: 'warning', heading: 'Save first' }, 'callout{status="warning"}'],
    ['Callout', { status: 'error', style: 'outlined', heading: 'Save first' }, 'callout{status="error" style="outlined"}'],
    ['Callout', {}, 'callout'],
    ['Sidenote', { heading: 'Save first' }, 'sidenote'],
    ['Sidenote', {}, 'sidenote'],
  ]) {
    const body = renderMarkdown(`:::${opening}\n\n${props.heading ? '### Save first\n\n' : ''}Words.\n\n:::`);
    assert.equal(same(await render(`components/${component}`, props, { default: '<p>Words.</p>' })), same(body), opening);
  }
});

test('a video is the browser\'s own player in a figure, which does not play by itself, with its captions and a link where it cannot play', async () => {
  const page = read(await render('components/VideoPlayer', { title: 'Garden walk', width: 'full', caption: 'At the garden.', poster: '/poster.svg', sources: [{ src: '/walk.webm', type: 'video/webm' }], tracks: [{ src: '/en.vtt', language: 'en', label: 'English', default: true }] }));
  assert.match(page.querySelector('figure').className, /kz-figure kz-video/);
  const video = page.querySelector('video');
  assert.deepEqual([video.hasAttribute('controls'), video.hasAttribute('autoplay'), video.getAttribute('preload'), video.getAttribute('aria-label')], [true, false, 'metadata', 'Garden walk']);
  const track = page.querySelector('track');
  assert.deepEqual([track.kind, track.srclang, track.label], ['captions', 'en', 'English']);
  assert.equal(video.querySelector('a').getAttribute('href'), '/walk.webm');
  assert.equal(page.querySelector('figcaption').textContent.trim(), 'At the garden.');
  assert.equal(page.querySelector('script'), null);
  await assert.rejects(render('components/VideoPlayer', { title: '' }), /title/);
});

// A template may hand a part an address from a post's field, which the intake has not read as one. A browser would run a
// `javascript:` address, which no Content Security Policy can allow, so one in a page ends the build of the whole site.
test('the header, the footer and a film take an address a browser would run as code as none, and name the page', async () => {
  const code = 'javascript:alert(1)';
  const drawnOn = async (component, props) => {
    const warned = [];
    const locals = {};
    designPage({ locals, url: new URL('https://example.com/contact/') }, { design: testDesign(), title: 'Contact', warn: (message) => warned.push(message) });
    const html = await render(`components/${component}`, props, undefined, { locals });
    assert.doesNotMatch(html, /javascript:/);
    return { page: read(html), warned };
  };
  const frame = headerProps(header({}), SITE, { menu: menuProps(MENU) });
  const plain = read(await render('components/Header', frame)).querySelector('header').outerHTML;
  const { page, warned } = await drawnOn('Header', { ...frame, cta: { label: 'Book a visit', href: code } });
  assert.equal(page.querySelector('header').outerHTML, plain, 'as with no button');
  assert.equal(warned.length, 1);
  assert.match(warned[0], /^on the page \/contact\/, .*"Book a visit".*"javascript:alert\(1\)"/);

  const { page: menu, warned: ofMenu } = await drawnOn('Header', { ...frame, menu: [{ label: 'Us', href: '/us/', children: [{ label: 'Maps', href: code }] }] });
  assert.ok(menu.querySelector('.kz-megamenu-columns a[href="/us/"]'));
  assert.equal(ofMenu.length, 1);

  const footer = (links) => ({ lower: { surface: 'inverse', cells: { a1: { links } } } });
  const { page: foot, warned: ofFoot } = await drawnOn('Footer', footer([{ label: 'Book', href: code }, { label: 'Us', href: '/us/' }]));
  assert.deepEqual([...foot.querySelectorAll('.kz-footer-links a')].map((link) => link.getAttribute('href')), ['/us/']);
  assert.match(ofFoot.join(), /"Book"/);

  const film = { title: 'Garden walk', sources: [{ src: code, type: 'video/webm' }, { src: '/walk.mp4', type: 'video/mp4' }], poster: code };
  const { page: video, warned: ofFilm } = await drawnOn('VideoPlayer', film);
  assert.deepEqual([...video.querySelectorAll('[src], a')].map((one) => one.getAttribute('src') ?? one.getAttribute('href')), ['/walk.mp4', '/walk.mp4', '/walk.mp4']);
  assert.equal(ofFilm.length, 2);
});

test('a part on a page whose template called no designPage() warns in the console, with the page\'s name', async (t) => {
  const said = t.mock.method(console, 'warn', () => {});
  await render('page-parts/Actions', { links: [{ label: 'Book a visit', href: 'javascript:alert(1)' }] });
  assert.equal(said.mock.callCount(), 1);
  assert.match(said.mock.calls[0].arguments[0], /^Konzilo: on the page \/.*, .*"Book a visit"/);
});

// A page left while a polyfill is on its way ends the import, which Firefox then tells as an error of
// the page's unless something holds it. Node's test runner fails a test that leaves one unhandled.
test('a polyfill that never comes is no error of the page\'s', async () => {
  const nowhere = 'data:text/javascript,throw new Error("cut off")';
  const given = { scrollTimeline: nowhere, scrollState: nowhere };
  const drawn = [
    headerHtml(headerProps(header({ sticky: true }), SITE, { menu: menuProps(MENU) }), given),
    footerHtml({ attachment: 'reveal', upper: { cells: { a1: { text: 'Address' } } } }, given),
    followingMenuLoader(nowhere),
  ];
  const loaders = drawn.flatMap((html) => [...read(html).querySelectorAll('script[data-konzilo-polyfill]')]);
  assert.deepEqual([...new Set(loaders.map((one) => one.dataset.konziloPolyfill))].sort(), ['scroll-markers', 'scroll-state', 'scroll-timeline']);
  assert.equal(loaders.length, 4, 'two of the header\'s, the footer\'s and a following menu\'s');
  const lacksAll = { supports: () => false };
  for (const { textContent } of loaders) new Function('CSS', textContent)(lacksAll);
  await new Promise((go) => setTimeout(go, 200));
});
