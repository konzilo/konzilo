// A built page as it is printed: the links of its main content as numbered
// notes, with a list of their whole addresses closing the main content, and
// the printed line after a paged list's pager, which says which page of how
// many is printed and where the list is (link-notes.js).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PRINT_STYLE, printedPage } from '../src/astro/link-notes.js';
import { pageMarkdown } from '../src/astro/html-to-markdown.js';

const ORIGIN = 'https://www.example.com';

// A page of the site in `lang`, its main content `main`, beside a header and
// a footer with links of their own.
const page = (main, { lang = 'en-GB', head = '<title>A page</title>' } = {}) => `<!DOCTYPE html><html lang="${lang}"><head>${head}</head><body><header><a href="/">The Quiet Lantern</a></header><main>${main}</main><footer><a href="/privacy/">Privacy</a></footer></body></html>`;

const note = (n) => `<span class="konzilo-link-note" data-konzilo-print>[${n}]</span>`;
const notes = (heading, ...addresses) => `<div class="konzilo-link-notes" data-konzilo-print><p class="konzilo-link-notes-heading">${heading}</p>${addresses.map((address, at) => `<p class="konzilo-link-notes-item"><span class="konzilo-link-notes-number">[${at + 1}]</span> ${address}</p>`).join('')}</div>`;
const STYLE = `<style>${PRINT_STYLE}</style>`;

const printed = (main, options = {}) => printedPage(page(main, options), { path: '/harbour/', origin: ORIGIN, ...options });

test('numbers each link of the main content after its words, one number an address in order of first appearance, and lists the whole addresses at its end', () => {
  const main = '<p>Read <a href="/about/">about the keeper</a>, <a href="https://www.lighthouses.org/fresnel">the lens</a> and <a href="../about/">the keeper again</a>.</p>';
  assert.equal(printed(main), page(`<p>Read <a href="/about/">about the keeper</a>${note(1)}, <a href="https://www.lighthouses.org/fresnel">the lens</a>${note(2)} and <a href="../about/">the keeper again</a>${note(1)}.</p>${notes('Links', 'https://www.example.com/about/', 'https://www.lighthouses.org/fresnel')}`, { head: `<title>A page</title>${STYLE}` }));
});

test('gives no number to a link to a place on the same page, a mailto: or tel: link, or a link whose words are its own address, and no list where nothing took one', () => {
  const main = [
    '<p><a href="#at-dusk">At dusk</a>, <a href="/harbour/#at-dusk">at dusk again</a>, <a href="mailto:keeper@example.com">write</a>, <a href="tel:+46101234567">call</a>.</p>',
    '<p><a href="https://www.lighthouses.org/fresnel/">www.lighthouses.org/fresnel</a> and <a href="/about/">https://www.example.com/about</a> and <a href="http://www.example.com/about/">https://www.example.com/about/</a>.</p>',
  ].join('');
  assert.equal(printed(main), page(main));
});

test('gives no number to links in what the main content leaves out, nor in the header or the footer', () => {
  const main = [
    '<nav aria-label="Breadcrumbs"><a href="/">Home</a></nav>',
    '<nav class="toc"><a href="/elsewhere/">Elsewhere</a></nav>',
    '<dialog><a href="/in-a-dialog/">In a dialog</a></dialog>',
    '<template><a href="/in-a-template/">In a template</a></template>',
    '<div data-konzilo-consent-objection><a href="/object/">Object</a></div>',
    '<p>Kept: <a href="/kept/">kept</a>.</p>',
  ].join('');
  assert.equal(printed(main), page(main.replace('<a href="/kept/">kept</a>', `<a href="/kept/">kept</a>${note(1)}`) + notes('Links', 'https://www.example.com/kept/'), { head: `<title>A page</title>${STYLE}` }));
});

test('numbers a link in a footnote\'s text, but neither the footnote\'s mark nor its way back, and lists the addresses after the footnotes', () => {
  const main = '<article><p>A claim<sup><a href="#user-content-fn-1" id="user-content-fnref-1" data-footnote-ref="" aria-describedby="footnote-label">1</a></sup>.</p><section data-footnotes="" class="footnotes"><ol><li id="user-content-fn-1"><p>See <a href="https://example.com/" target="_blank" rel="noreferrer noopener">the source</a>. <a href="#user-content-fnref-1" data-footnote-backref="" class="data-footnote-backref">↩</a></p></li></ol></section></article>';
  assert.equal(printed(main), page(`${main.replace('the source</a>', `the source</a>${note(1)}`)}${notes('Links', 'https://example.com/')}`, { head: `<title>A page</title>${STYLE}` }));
});

test('leaves an embed\'s address as its link\'s words, once', () => {
  const main = '<figure class="konzilo-embed" data-embed="youtube"><p class="konzilo-embed-no-script">The site\'s script has not run.</p><a href="https://www.youtube.com/watch?v=Kz3pQ8vXw1A&amp;t=90s">https://www.youtube.com/watch?v=Kz3pQ8vXw1A&amp;t=90s</a><template><iframe src="https://www.youtube-nocookie.com/embed/Kz3pQ8vXw1A?start=90"></iframe></template></figure>';
  assert.equal(printed(main), page(main));
});

test('gives back as it came a page without a main content, with two, or already printed', () => {
  const none = '<!DOCTYPE html><html lang="en-GB"><head></head><body><div><a href="/about/">About</a></div></body></html>';
  assert.equal(printedPage(none, { path: '/', origin: ORIGIN }), none);
  const two = page('<a href="/about/">About</a></main><main><a href="/team/">Team</a>');
  assert.equal(printedPage(two, { path: '/', origin: ORIGIN }), two);
  const once = printed('<p><a href="/about/">About</a></p>');
  assert.equal(printedPage(once, { path: '/harbour/', origin: ORIGIN }), once);
});

test('takes the element marked data-konzilo-main as the main content, its list closing it', () => {
  const html = '<!DOCTYPE html><html lang="en-GB"><head></head><body><main><aside><a href="/aside/">Aside</a></aside><div data-konzilo-main><a href="/about/">About</a></div></main></body></html>';
  assert.equal(printedPage(html, { path: '/', origin: ORIGIN }), `<!DOCTYPE html><html lang="en-GB"><head>${STYLE}</head><body><main><aside><a href="/aside/">Aside</a></aside><div data-konzilo-main><a href="/about/">About</a>${note(1)}${notes('Links', 'https://www.example.com/about/')}</div></main></body></html>`);
});

test('writes an address of the site\'s own on the public origin without the base a preview is built below, and another site\'s as it is', () => {
  const html = page('<a href="/share/abc/about/">About</a> <a href="team/">Team</a> <a href="https://elsewhere.example/x?y=1#z">Elsewhere</a> <a href="/share/abc/%C3%B6ppettider/">Opening hours</a>');
  const written = printedPage(html, { path: '/share/abc/harbour/', origin: ORIGIN, base: '/share/abc/' });
  assert.match(written, new RegExp(notes('Links', 'https://www.example.com/about/', 'https://www.example.com/harbour/team/', 'https://elsewhere.example/x?y=1#z', 'https://www.example.com/öppettider/').replace(/[[\]?.]/g, '\\$&')));
});

test('writes nothing of the notes with them off, and the list\'s heading in the page\'s language', () => {
  const main = '<p><a href="/about/">Om väktaren</a></p>';
  assert.equal(printed(main, { notes: false }), page(main));
  assert.equal(printed(main, { lang: 'sv-SE' }), page(`<p><a href="/about/">Om väktaren</a>${note(1)}</p>${notes('Länkar', 'https://www.example.com/about/')}`, { lang: 'sv-SE', head: `<title>A page</title>${STYLE}` }));
});

test('leaves what it writes out of the Markdown alternate', () => {
  const written = printed('<p>Read <a href="/about/">about the keeper</a>.</p><nav class="konzilo-pager" aria-label="Pages"><ul><li><a href="/harbour/" aria-label="Page 1">1</a></li><li><a href="/harbour/page/2/" aria-current="page">2</a></li></ul></nav>');
  assert.match(written, /konzilo-link-notes/);
  assert.match(written, /konzilo-printed-page/);
  assert.equal(pageMarkdown({ html: written, url: `${ORIGIN}/harbour/` }).markdown, '\nRead [about the keeper](https://www.example.com/about/).\n');
});

// The pager Pager.astro draws on page 2 of 3 of the list at /news/, below `base`.
const pager = (base = '') => `<nav class="konzilo-pager" aria-label="Pages"><ul><li class="konzilo-pager-previous"><a href="${base}/news/" rel="prev">Previous page</a></li><li><a href="${base}/news/" aria-label="Page 1">1</a></li><li><a href="${base}/news/page/2/" aria-label="Page 2" aria-current="page">2</a></li><li><a href="${base}/news/page/3/" aria-label="Page 3">3</a></li><li class="konzilo-pager-next"><a href="${base}/news/page/3/" rel="next">Next page</a></li></ul></nav>`;
const line = (words) => `<p class="konzilo-printed-page" data-konzilo-print>${words}</p>`;

test('writes after a paged list\'s pager which page of how many is printed and the list\'s first page, whole on the public origin, whether the notes are on or off', () => {
  const main = `<ul class="post-list"></ul>${pager()}`;
  const expected = page(`${main}${line('Page 2 of 3 of the list at https://www.example.com/news/')}`, { head: `<title>A page</title>${STYLE}` });
  assert.equal(printedPage(page(main), { path: '/news/page/2/', origin: ORIGIN }), expected);
  assert.equal(printedPage(page(main), { path: '/news/page/2/', origin: ORIGIN, notes: false }), expected);
  const below = printedPage(page(pager('/share/abc')), { path: '/share/abc/news/page/2/', origin: ORIGIN, base: '/share/abc/' });
  assert.equal(below, page(`${pager('/share/abc')}${line('Page 2 of 3 of the list at https://www.example.com/news/')}`, { head: `<title>A page</title>${STYLE}` }));
  const swedish = printedPage(page(pager(), { lang: 'sv-SE' }), { path: '/news/page/2/', origin: ORIGIN });
  assert.match(swedish, /<p class="konzilo-printed-page" data-konzilo-print>Sida 2 av 3 i listan på https:\/\/www\.example\.com\/news\/<\/p>/);
});

test('writes the line after a pager a presentation draws itself, with pages left out, on the first and the last page', () => {
  const own = (current) => `<div class="kn-post-list"><nav class="konzilo-pager"><ol>${[1, 4, 5, 6, 9].map((n) => `<li><a href="/topics/sea/${n === 1 ? '' : `page/${n}/`}"${n === current ? ' aria-current="page"' : ''}>${n}</a></li>`).join('<li class="konzilo-pager-gap" aria-hidden="true">…</li>')}</ol></nav></div>`;
  for (const [current, words] of [[5, 'Page 5 of 9'], [1, 'Page 1 of 9'], [9, 'Page 9 of 9']]) {
    const written = printedPage(page(own(current)), { path: '/topics/sea/', origin: ORIGIN });
    assert.ok(written.includes(`</nav>${line(`${words} of the list at https://www.example.com/topics/sea/`)}</div>`), written);
  }
});

test('writes no line where the pager does not say its page, and hides such a pager on paper all the same', () => {
  const unsaid = '<nav class="konzilo-pager"><a href="/news/">1</a><a href="/news/page/2/">2</a></nav>';
  assert.equal(printedPage(page(unsaid), { path: '/news/', origin: ORIGIN }), page(unsaid, { head: `<title>A page</title>${STYLE}` }));
});

test('gives no number to the links of a pager drawn without a nav, which does not print', () => {
  const main = '<div class="konzilo-pager"><a href="/news/">1</a><a href="/news/page/2/" aria-current="page">2</a></div>';
  assert.equal(printedPage(page(main), { path: '/news/page/2/', origin: ORIGIN }), page(`${main}${line('Page 2 of 2 of the list at https://www.example.com/news/')}`, { head: `<title>A page</title>${STYLE}` }));
});

test('reads the page from a pager that marks it without a link, on the first page and a later one', () => {
  const own = (current) => `<nav class="konzilo-pager"><ul>${[1, 2, 3].map((n) => (n === current ? `<li><span aria-current="page">${n}</span></li>` : `<li><a href="/news/${n === 1 ? '' : `page/${n}/`}">${n}</a></li>`)).join('')}</ul></nav>`;
  assert.ok(printedPage(page(own(1)), { path: '/news/', origin: ORIGIN }).includes(`</nav>${line('Page 1 of 3 of the list at https://www.example.com/news/')}`));
  assert.ok(printedPage(page(own(3)), { path: '/news/page/3/', origin: ORIGIN }).includes(`</nav>${line('Page 3 of 3 of the list at https://www.example.com/news/')}`));
});
