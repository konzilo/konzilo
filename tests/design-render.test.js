// The renderers of Konzilo's components (src/design/render/): each component's Markdown, read by the core's own reader into
// the tree it hands a component, drawn with the marks of the live preview kept, ids unique, Surfaces by their ground, and
// a section's body taken from its slot as the core draws it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { htmlToHast } from 'satteri';
import { bodyHtml, renderBody, renderMarkdown, testDesign, treeOf } from './lib/design.js';
import { render } from './lib/astro-component.js';
import { pageContext, designPage, contextOf } from '../src/design/render/context.js';
import { blockSlots, groupEyebrows, raisedHtml, renderDirective, withMark } from '../src/design/render/render.js';
import { toHtml } from '../src/design/render/html.js';
import { topElements } from '../src/design/render/scan.js';
import { iconHtml } from '../src/design/directives/icons.js';
import { isPlace, seriesPicture } from '../src/design/images.js';
import components from '../src/format/konzilo-components.json' with { type: 'json' };

const md = String.raw;
// The core's levels, the page's own hidden, as a type's setting leaves it by default.
const LEVELS = [{ name: 'Home', href: '/' }, { name: 'Guides', href: '/guides/' }, { name: 'Planning a garden', href: '/guides/planning/', hidden: true }];
// HTML without the white space Astro leaves between a body's blocks.
const tight = (html) => html.replace(/>\s+</g, '><').trim();
const unmarked = (html) => html.replace(/ data-konzilo-block="[^"]*"/g, '');
const ids = (html) => [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
// A body's Markdown drawn as a page draws it, with the page's context.
const page = (markdown, options = {}) => renderMarkdown(markdown, { breadcrumbs: LEVELS, ...options });
// A part of the page's HTML, from the first element of a class to its end.
function part(html, selector) {
  const element = topElementsDeep(html).find((one) => (one.attributes.class ?? '').split(/\s+/).includes(selector));
  assert.ok(element, `no .${selector} in ${html.slice(0, 200)}`);
  return html.slice(element.start, element.end);
}
function topElementsDeep(html, offset = 0) {
  return topElements(html).flatMap((element) => {
    const inner = html.slice(element.open.end, element.end - element.name.length - 3);
    return [{ ...element, start: element.start + offset, end: element.end + offset }, ...topElementsDeep(inner, offset + element.open.end)];
  });
}

test('the renderer draws every component konzilo-components.json declares, and no other', () => {
  const ctx = pageContext({ design: testDesign(), title: 'A title' });
  for (const name of Object.keys(components)) assert.doesNotThrow(() => renderDirective(name, {}, { type: 'root', children: [] }, ctx), name);
  assert.throws(() => renderDirective('post-list', {}, { type: 'root', children: [] }, ctx), /draws no component post-list/);
});

test('a section in columns keeps the core\'s post list, quotation and source in its slot, with the preview\'s marks', () => {
  const markdown = md`:::section{body="columns" surface="tint" anchor="courtyard"}

::eyebrow[Case study]

## A courtyard made for growing

A garden for the people around it.

::post-list{type="article" number="1" presentation="cards"}

> We stop to see what has grown.
>
> <cite>A. Gardener, resident</cite>

:::`;
  const ordinary = page(markdown);
  assert.match(ordinary, /^<section class="kz-band kz-section" id="courtyard" data-konzilo-surface="tint" data-konzilo-body="columns">/);
  assert.match(ordinary, /<header class="kz-section-head">.*<h2[^>]*>A courtyard made for growing<\/h2>.*<p class="kz-heading-group-deck"[^>]*>A garden for the people around it\.<\/p>.*<\/header>/s);
  assert.match(ordinary, /<div class="kz-section-body kz-body-text"><div class="test-post-list" data-presentation="cards"><\/div>\s*<blockquote>\s*<p>We stop to see what has grown\.<\/p>\s*<p><cite>A\. Gardener, resident<\/cite><\/p>\s*<\/blockquote><\/div>/);
  const preview = page(markdown, { preview: true });
  assert.equal(tight(unmarked(preview)), tight(ordinary));
  for (const [element, mark] of [['section', '0'], ['h2', '0.1'], ['div class="test-post-list"', '0.3'], ['blockquote', '0.4']]) {
    assert.match(preview, new RegExp(`<${element}[^>]*data-konzilo-block="${mark.replaceAll('.', '\\.')}"`), element);
  }
  assert.doesNotMatch(page(markdown.replace('body="columns" ', '')), /data-konzilo-body/);
});

test('a section with align="center" says so on its band, and one at the start edge writes nothing', () => {
  const markdown = md`:::section{align="center" surface="brand"}

## Ready for the first bed?

Tell us where you live, and we will send what grows there.

::form{name="start"}

:::`;
  assert.match(page(markdown), /^<section class="kz-band kz-section" data-konzilo-surface="brand" data-konzilo-align="center"><div class="kz-band-content"><header class="kz-section-head">/);
  // The core hands a section its default, start, where the editor writes none.
  for (const start of [markdown.replace('align="center" ', ''), markdown.replace('"center"', '"start"')]) {
    assert.match(page(start), /^<section class="kz-band kz-section" data-konzilo-surface="brand"><div class="kz-band-content">/);
  }
});

// A call to action stands on the section's Surface and with its anchor, the eyebrow and heading in a heading group over the one paragraph, and the actions after them, every mark kept.
test('a section of the type cta is a call to action: its eyebrow, heading and paragraph as its text, its actions at the end side, every mark kept', () => {
  const markdown = md`::::section{type="cta" surface="accent" anchor="visit"}

::eyebrow[No cost]

## Ready for the first bed?

We visit your garden at no cost.

:::list{type="actions"}

- **[Book a visit](/contact/)**
- [See the plans](/plans/)

:::

::::`;
  const html = page(markdown);
  assert.equal(tight(html), [
    '<section class="kz-band kz-cta-band" id="visit" data-konzilo-surface="accent"><div class="kz-band-content kz-cta-band-content">',
    '<div class="kz-cta-band-text"><hgroup class="kz-heading-group"><p class="kz-heading-group-eyebrow" data-konzilo-type="label">No cost</p><h2 class="kz-heading-group-heading" data-konzilo-type="heading-3" id="ready-for-the-first-bed">Ready for the first bed?</h2></hgroup><p>We visit your garden at no cost.</p></div>',
    '<div class="kz-cta-band-actions"><ul class="kz-actions" role="list"><li><a class="kz-action" href="/contact/" data-konzilo-main-action>Book a visit</a></li><li><a class="kz-action" href="/plans/">See the plans</a></li></ul></div>',
    '</div></section>',
  ].join(''));
  const preview = page(markdown, { preview: true });
  assert.equal(unmarked(preview), html);
  for (const [element, mark] of [['section', '0'], ['p class="kz-heading-group-eyebrow"', '0.0'], ['h2', '0.1'], ['p', '0.2'], ['ul class="kz-actions"', '0.3.0']]) {
    assert.match(preview, new RegExp(`<${element}[^>]*data-konzilo-block="${mark.replaceAll('.', '\\.')}"`), element);
  }
  // It asks the core for no slot where all it holds has its place: it draws that from its tree.
  const ctx = pageContext({ design: testDesign(), title: 'T', warn: () => {} });
  assert.deepEqual(blockSlots('section', { type: 'cta' }, treeOf(markdown).content, ctx), []);
  // On the page, with no eyebrow and no paragraph, and the section's anchor winning over its heading's id of that name.
  assert.equal(tight(page(md`::::section{type="cta" anchor="ready"}

## Ready

:::list{type="actions"}

- [Write to us](/contact/)

:::

::::`)), '<section class="kz-band kz-cta-band" id="ready"><div class="kz-band-content kz-cta-band-content"><div class="kz-cta-band-text"><hgroup class="kz-heading-group"><h2 class="kz-heading-group-heading" data-konzilo-type="heading-3">Ready</h2></hgroup></div><div class="kz-cta-band-actions"><ul class="kz-actions" role="list"><li><a class="kz-action" href="/contact/">Write to us</a></li></ul></div></div></section>');
});

test('a call to action draws its heading alike at every level a body takes, the element as written', () => {
  const written = (marks) => md`::::section{type="cta" surface="accent" anchor="visit"}

::eyebrow[No cost]

${marks} Ready for the first bed?

We visit your garden at no cost.

:::list{type="actions"}

- **[Book a visit](/contact/)**
- [See the plans](/plans/)

:::

::::`;
  const second = page(written('##'));
  for (const level of [3, 4, 5, 6]) {
    const warnings = [];
    const html = page(written('#'.repeat(level)), { warn: (message) => warnings.push(message) });
    assert.match(html, new RegExp(`<h${level} class="kz-heading-group-heading" data-konzilo-type="heading-3" id="ready-for-the-first-bed">Ready for the first bed\\?</h${level}>`));
    assert.equal(html.replaceAll(`h${level}`, 'h2'), second, `h${level}`);
    assert.deepEqual(warnings, [], `h${level}`);
    // In the live preview its heading keeps its block's mark, and it asks the core for no slot.
    assert.match(page(written('#'.repeat(level)), { preview: true }), new RegExp(`<h${level}[^>]*data-konzilo-block="0\\.1"`));
    const ctx = pageContext({ design: testDesign(), title: 'T', warn: () => {} });
    assert.deepEqual(blockSlots('section', { type: 'cta' }, treeOf(written('#'.repeat(level))).content, ctx), []);
  }
});

test('a call to action draws its words as written, with no warning: no heading, no actions, and any block among its words', () => {
  const warnings = [];
  const drawn = (markdown) => tight(page(markdown, { warn: (message) => warnings.push(message) }));
  const actions = ':::list{type="actions"}\n\n- [Write to us](/contact/)\n\n:::';
  const band = (text, buttons = '<div class="kz-cta-band-actions"><ul class="kz-actions" role="list"><li><a class="kz-action" href="/contact/">Write to us</a></li></ul></div>') => `<section class="kz-band kz-cta-band"><div class="kz-band-content kz-cta-band-content"><div class="kz-cta-band-text">${text}</div>${buttons}</div></section>`;
  const group = '<hgroup class="kz-heading-group"><h2 class="kz-heading-group-heading" data-konzilo-type="heading-3" id="ready">Ready?</h2></hgroup>';
  assert.equal(drawn(`::::section{type="cta"}\n\nWe visit your garden.\n\n${actions}\n\n::::`), band('<p>We visit your garden.</p>'));
  assert.equal(drawn('::::section{type="cta"}\n\n## Ready?\n\nWe visit your garden.\n\n::::'), band(`${group}<p>We visit your garden.</p>`, ''));
  assert.equal(drawn(`::::section{type="cta"}\n\nBefore.\n\n## Ready?\n\nWe visit your garden.\n\nA second paragraph.\n\n### More\n\n${actions}\n\n::::`),
    band(`<p>Before.</p>${group}<p>We visit your garden.</p><p>A second paragraph.</p><h3 id="more">More</h3>`));
  assert.deepEqual(warnings, []);
});

test('a call to action written otherwise than the check takes is drawn with a warning: a block after its actions before them, columns and centring left out', () => {
  const warnings = [];
  const html = page(md`::::section{type="cta" align="center" body="columns"}

## Ready?

We visit your garden.

:::list{type="actions"}

- [Write to us](/contact/)

:::

::small[No strings attached.]

::::`, { warn: (message) => warnings.push(message) });
  assert.match(tight(html), /^<section class="kz-band kz-cta-band"><div class="kz-band-content kz-cta-band-content"><div class="kz-cta-band-text"><hgroup class="kz-heading-group"><h2[^>]*>Ready\?<\/h2><\/hgroup><p>We visit your garden\.<\/p><p class="kz-fine-print" data-konzilo-type="small">No strings attached\.<\/p><\/div><div class="kz-cta-band-actions">/);
  assert.deepEqual(warnings, [
    'a :::section of the type cta holds a block after its actions; it is drawn among its words, before them',
    'a :::section of the type cta stands neither in columns nor centred, since its actions stand beside its words; it is drawn at the start edge, in one row',
  ]);
  // A block among its words that the tree holds only as the core's plain rendering stands there as any item's block
  // does, through its slot where it is a form, a post list, a component or a picture: the core draws it.
  const stray = md`::::section{type="cta"}

## Go

One

::form{name="contact"}

:::list{type="actions"}

- [Write to us](/contact/)

:::

::::`;
  const ctx = pageContext({ design: testDesign(), title: 'T', warn: () => {} });
  assert.deepEqual(blockSlots('section', { type: 'cta' }, treeOf(stray).content, ctx).map((slot) => slot.name), ['block-2']);
});

test('the serialiser writes the core\'s tree as HTML: classes, labels, data and aria, booleans, SVG, void elements, a template\'s content and escaping', () => {
  const html = '<p class="a b" data-konzilo-block="1.2" aria-label="x &amp; y" tabindex="0">A &lt;b&gt; &amp; <b>c</b><br>d</p><label for="q">L</label><details open name="n"><summary>S</summary></details><svg viewBox="0 0 24 24" stroke-width="2" class="i"><path d="M1"></path></svg><template><iframe src="https://example.com/e" allowfullscreen title="v"></iframe></template><img src="a.webp" srcset="a.webp 1x, b.webp 2x" sizes="100vw" width="10" height="20" loading="lazy" decoding="async" alt=""><input type="checkbox" checked disabled><a href="x" rel="prev next">A</a>';
  const written = toHtml(htmlToHast(html, { fragment: true }));
  assert.equal(written, '<p class="a b" data-konzilo-block="1.2" aria-label="x &amp; y" tabindex="0">A &lt;b&gt; &amp; <b>c</b><br>d</p><label for="q">L</label><details open name="n"><summary>S</summary></details><svg viewBox="0 0 24 24" stroke-width="2" class="i"><path d="M1"></path></svg><template><iframe src="https://example.com/e" allowfullscreen title="v"></iframe></template><img src="a.webp" srcset="a.webp 1x, b.webp 2x" sizes="100vw" width="10" height="20" loading="lazy" decoding="async" alt><input type="checkbox" checked disabled><a href="x" rel="prev next">A</a>');
  // hast's own form of a template, its content apart, is written too.
  assert.equal(toHtml({ type: 'element', tagName: 'template', properties: {}, children: [], content: { type: 'root', children: [{ type: 'text', value: 'kept' }] } }), '<template>kept</template>');
});

test('a hero draws the post\'s title, its breadcrumbs, logo, eyebrow, deck, actions and small print, and its picture by the design', () => {
  const markdown = md`::::hero{surface="tint"}

::breadcrumbs

![Example Gardens](/media/logo.svg)

::eyebrow[A guide]

Start small and let the beds **widen** year by year.

:::list{type="actions"}

- **[Get started](/start/)**
- [Read more](/more/)

:::

::small[Free for the first month.]

![Raised beds in the spring](/media/beds.webp)

::::`;
  const beside = page(markdown, { design: testDesign({ hero: { picture: 'end', h1: 'hero', type: 'heading-1', height: 'two-thirds', place: 'center', align: 'start' } }) });
  assert.equal(tight(unmarked(beside).replace(iconHtml('house', 'kz-breadcrumbs-house'), '<house>')), [
    '<section class="kz-band kz-hero" data-konzilo-surface="tint" data-konzilo-picture="end" data-konzilo-height="two-thirds"><div class="kz-band-content kz-hero-content"><div class="kz-hero-text">',
    '<nav class="kz-breadcrumbs" aria-label="Breadcrumbs" data-konzilo-type="small" data-konzilo-separator="slash" data-konzilo-home="word" data-konzilo-current="true" data-konzilo-narrow="whole"><ol role="list"><li><a href="/"><house><span class="kz-breadcrumbs-label">Home</span></a></li><li><span class="kz-breadcrumbs-separator" aria-hidden="true"></span><a href="/guides/"><span class="kz-breadcrumbs-label">Guides</span></a></li><li><span class="kz-breadcrumbs-separator" aria-hidden="true"></span><span aria-current="page">Planning a garden</span></li></ol></nav>',
    '<span class="kz-logo kz-one-color" style="--kz-one-color-shape: url(&quot;/media/logo.svg&quot;)"><img class="kz-hero-logo" src="/media/logo.svg" alt="Example Gardens" loading="eager"></span>',
    '<hgroup class="kz-heading-group"><p class="kz-heading-group-eyebrow" data-konzilo-type="label">A guide</p><h1 class="kz-heading-group-heading" data-konzilo-type="heading-1">Planning a garden</h1><p class="kz-heading-group-deck" data-konzilo-type="lead">Start small and let the beds <strong>widen</strong> year by year.</p></hgroup>',
    '<ul class="kz-actions" role="list"><li><a class="kz-action" href="/start/" data-konzilo-main-action>Get started</a></li><li><a class="kz-action" href="/more/">Read more</a></li></ul>',
    '<p class="kz-fine-print" data-konzilo-type="small">Free for the first month.</p>',
    '</div><div class="kz-hero-media"><img src="/media/beds.webp" alt="Raised beds in the spring" loading="eager"></div></div></section>',
  ].join(''));

  // The design's picture behind: the picture's Surface for both, its picture the band's, after its content.
  const behind = page(markdown, { design: testDesign({ hero: { picture: 'behind', overlay: 'dark' } }) });
  assert.match(behind, /^<section class="kz-band kz-hero" data-konzilo-surface="picture-dark"[^>]*>/);
  // No style but the logo's shape, a one-colour picture's.
  assert.deepEqual([...behind.matchAll(/\sstyle="([^"]*)"/g)].map(([, value]) => value), ['--kz-one-color-shape: url(&quot;/media/logo.svg&quot;)']);
  assert.match(unmarked(behind), /<\/div><\/div><img class="kz-band-picture" src="\/media\/beds\.webp" alt="Raised beds in the spring" loading="eager"><\/section>\s*$/);
  assert.doesNotMatch(behind, /kz-hero-media/);
  // Left out, the surface is the design's; the design's none is no Surface at all.
  const own = md`::::hero

Words.

::::`;
  assert.match(page(own, { design: testDesign({ hero: { surface: 'raised', picture: 'none' } }) }), /^<section class="kz-band kz-hero" data-konzilo-surface="raised"/);
  assert.match(page(own, { design: testDesign({ hero: { surface: 'none', picture: 'none' } }) }), /^<section class="kz-band kz-hero"(?! data-konzilo-surface)/);
  assert.doesNotMatch(page(md`::::hero{surface="page"}

Words.

::::`), /data-konzilo-surface/);
  // A design with no side for the picture puts it at Hero's default side, since chosen content is never dropped.
  assert.match(page(markdown, { design: testDesign({ hero: { picture: 'none' } }) }), /data-konzilo-picture="end"/);
  // The H1 under the hero: the hero's heading is a plain paragraph in a plain block.
  assert.match(page(own, { design: testDesign({ hero: { h1: 'below', type: 'display', picture: 'none' } }) }), /<div class="kz-heading-group"><p class="kz-heading-group-heading" data-konzilo-type="display">Planning a garden<\/p><p class="kz-heading-group-deck" data-konzilo-type="lead">Words\.<\/p><\/div>/);
  // A hero needs the post's title, which only the page's template knows.
  assert.throws(() => renderMarkdown(own, { title: undefined }), /designPage\(Astro, \{ title \}\)/);
});

test('a hero takes the height its editor writes, and the design\'s where none is written', () => {
  const design = testDesign({ hero: { picture: 'none', height: 'two-thirds' } });
  const opening = (attributes) => page(`::::hero${attributes}\n\nWords.\n\n::::`, { design });
  assert.match(opening(''), /^<section class="kz-band kz-hero" data-konzilo-height="two-thirds"[ >]/);
  assert.match(opening('{height="full"}'), /^<section class="kz-band kz-hero" data-konzilo-height="full"[ >]/);
  assert.match(opening('{height="third" surface="tint"}'), /^<section class="kz-band kz-hero" data-konzilo-surface="tint" data-konzilo-height="third"[ >]/);
  // A value the core would have refused never reaches the stylesheet as a height it has no rule for.
  assert.match(opening('{height="tall"}'), /^<section class="kz-band kz-hero" data-konzilo-height="two-thirds"[ >]/);
});

test('a section draws its media, its head and its body by the six rules\' groups, and its own id wins over its heading\'s', () => {
  const html = page(md`:::::section{surface="tint" anchor="plans"}

![A shed with tools](/media/shed.webp)

![Award one](/media/award-1.svg)

![Award two](/media/award-2.svg)

::eyebrow[Tools]

## Plans

Everything in one shed, the tools, the seeds and the soil, delivered at once to your door in spring.

:::list{type="actions"}

- **[See the plans](/plans/)**

:::

Each shed holds what a garden of its size needs.

::::cards

### Small

For a balcony.

### Large

For an acre.

::::

:::::`);
  assert.equal(tight(html), [
    '<section class="kz-band kz-section" id="plans" data-konzilo-surface="tint"><div class="kz-band-content">',
    '<div class="kz-section-media"><img class="kz-section-picture" src="/media/shed.webp" alt="A shed with tools"><ul class="kz-section-badges" role="list"><li><img src="/media/award-1.svg" alt="Award one"></li><li><img src="/media/award-2.svg" alt="Award two"></li></ul></div>',
    '<header class="kz-section-head"><hgroup class="kz-heading-group"><p class="kz-heading-group-eyebrow" data-konzilo-type="label">Tools</p><h2 class="kz-heading-group-heading" data-konzilo-type="heading-2">Plans</h2><p class="kz-heading-group-deck" data-konzilo-type="lead" data-konzilo-deck="long">Everything in one shed, the tools, the seeds and the soil, delivered at once to your door in spring.</p></hgroup><ul class="kz-actions" role="list"><li><a class="kz-action" href="/plans/" data-konzilo-main-action>See the plans</a></li></ul></header>',
    '<div class="kz-section-body kz-body-text"><p>Each shed holds what a garden of its size needs.</p><div class="kz-card-grid kz-cards"><article class="kz-card"><h3 class="kz-card-heading" data-konzilo-type="heading-5" id="small">Small</h3><p class="kz-card-text" data-konzilo-type="small">For a balcony.</p></article><article class="kz-card"><h3 class="kz-card-heading" data-konzilo-type="heading-5" id="large">Large</h3><p class="kz-card-text" data-konzilo-type="small">For an acre.</p></article></div></div>',
    '</div></section>',
  ].join(''));
  // No head without its heading; eyebrows then are labels in the body.
  const loose = page(md`:::section

::eyebrow[Note]

Words only.

:::`);
  assert.equal(tight(loose), '<section class="kz-band kz-section"><div class="kz-band-content"><div class="kz-section-body kz-body-text"><p data-konzilo-type="label">Note</p><p>Words only.</p></div></div></section>');
});

test('a section takes its body from its slot after the elements the core drew for its media and head: a figure with its dialog, eyebrows, the heading, the deck and actions', () => {
  const markdown = md`:::::section

![A shed](/media/shed.webp)

::eyebrow[Plans]

## Plans

::::list{type="actions"}

Where to go

- **[See the plans](/plans/)**

Or write to us.

::::

::post-list{type="article" presentation="cards"}

::form{name="contact"}

![A bed](/media/bed.webp)

:::::`;
  const html = page(markdown);
  const body = part(html, 'kz-section-body');
  // The body holds what the core drew, the post list, the form and a picture with its lightbox, and nothing of the head.
  assert.match(body, /^<div class="kz-section-body kz-body-text"><div class="test-post-list" data-presentation="cards"><\/div>\n?<form class="kz-form" data-name="contact"><\/form>\n?<figure><button class="kz-lightbox-open"[^>]*><img src="\/media\/bed\.webp" alt="A bed"><\/button><\/figure><dialog class="kz-modal kz-lightbox"/);
  assert.doesNotMatch(body, /Plans|Where to go|Or write to us|shed\.webp/);
  // The intro and outro of the head's actions stand in the head, drawn from the tree.
  assert.match(part(html, 'kz-section-head'), /<p data-konzilo-type="label">Where to go<\/p><ul class="kz-actions"[^>]*>.*<\/ul><p>Or write to us\.<\/p>/);
  // The same in the live preview, where the marks find the body's first block, and the same page less the marks.
  const preview = page(markdown, { preview: true });
  assert.equal(unmarked(preview), html);
  assert.match(part(preview, 'kz-section-body'), /^<div class="kz-section-body kz-body-text"><div class="test-post-list" data-konzilo-block="0\.4"/);
});

test('a section\'s photo keeps the caption the editor gave it, under the picture, and a photo without one is the bare picture', () => {
  const markdown = md`:::::section

![A shed with tools](/media/shed.webp)\
The shed in May, *before* the [beds](/beds/).

![Award one](/media/award-1.svg)\
A caption a badge drops.

## Plans

Each shed holds what a garden of its size needs.

![A bed](/media/bed.webp)\
A picture in the body keeps the core's caption.

:::::`;
  const html = page(markdown);
  assert.equal(tight(part(html, 'kz-section-media')), [
    '<div class="kz-section-media"><figure class="kz-section-figure"><img class="kz-section-picture" src="/media/shed.webp" alt="A shed with tools">',
    '<figcaption class="kz-section-caption" data-konzilo-type="small">The shed in May, <em>before</em> the <a href="/beds/">beds</a>.</figcaption></figure>',
    '<ul class="kz-section-badges" role="list"><li><img src="/media/award-1.svg" alt="Award one"></li></ul></div>',
  ].join(''));
  // The body begins after the media and the head, its deck with it, and keeps the core's own figure and caption.
  assert.match(part(html, 'kz-section-body'), /^<div class="kz-section-body kz-body-text"><figure><button class="kz-lightbox-open"[^>]*><img src="\/media\/bed\.webp" alt="A bed"><\/button><figcaption>A picture in the body keeps the core's caption\.<\/figcaption><\/figure><dialog/);
  // In the live preview the block's mark stays where it stood, on the picture, and the page is the same less the marks.
  const preview = page(markdown, { preview: true });
  assert.equal(unmarked(preview), html);
  assert.match(part(preview, 'kz-section-media'), /<figure class="kz-section-figure"><img class="kz-section-picture" src="\/media\/shed\.webp" alt="A shed with tools" data-konzilo-block="0\.0"><figcaption class="kz-section-caption" data-konzilo-type="small">/);
  assert.match(part(preview, 'kz-section-body'), /^<div class="kz-section-body kz-body-text"><figure data-konzilo-block="0\.4">/);
  // Without a caption the photo is drawn alone.
  const bare = page(markdown.replace('\\\nThe shed in May, *before* the [beds](/beds/).', ''));
  assert.match(bare, /<div class="kz-section-media"><img class="kz-section-picture" src="\/media\/shed\.webp" alt="A shed with tools"><ul class="kz-section-badges"/);
  assert.doesNotMatch(part(bare, 'kz-section-media'), /figure|caption/);
});

test('a hero, a card and a band of logos drop a picture\'s caption without a warning', () => {
  const warnings = [];
  const warn = (message) => warnings.push(message);
  const hero = page(md`::::hero

Words.

![Raised beds in the spring](/media/beds.webp)\
A caption from the library.

::::`, { design: testDesign({ hero: { picture: 'end' } }), warn });
  assert.match(hero, /<div class="kz-hero-media"><img src="\/media\/beds\.webp" alt="Raised beds in the spring" loading="eager"><\/div>/);
  const cards = page(md`::::cards

![A balcony box](/media/box.webp)\
A caption from the library.

### A balcony

For a small space.

::::`, { warn });
  assert.match(cards, /<article class="kz-card"><img class="kz-card-picture" src="\/media\/box\.webp" alt="A balcony box"[^>]*><h3/);
  const logos = page(md`:::list{type="logos"}

- ![A name](/media/a.svg)\
  A caption from the library.

:::`, { warn });
  assert.match(logos, /<li><span class="kz-logo kz-one-color" style="--kz-one-color-shape: url\(&quot;\/media\/a\.svg&quot;\)"><img src="\/media\/a\.svg" alt="A name"><\/span><\/li>/);
  for (const html of [hero, cards, logos]) assert.doesNotMatch(html, /figcaption|A caption from the library/);
  assert.deepEqual(warnings, []);
});

test('a section and each item ask for each block\'s slot with the place it stands in, which the core hands what the slot renders', () => {
  const ctx = pageContext({ design: testDesign(), title: 'T', warn: () => {} });
  const given = new Map();
  const postList = (attributes, place) => {
    given.set(attributes.number, place);
    return '<div class="test-post-list"></div>';
  };
  const list = (number) => `::post-list{type="article" number="${number}" presentation="cards"}`;
  renderBody(bodyHtml(md`
${list(1)}

::::section

![A bed](bed.webp)

## Beside its photo

${list(2)}

::::

::::section{align="center"}

## Centred

${list(3)}

::::

::::section{body="columns"}

## In columns

${list(4)}

> A quotation.

::::

:::::section

## An accordion alone beside the head

::::accordion

### Plans

${list(5)}

::::

:::::

:::::section

## Across

::::tabs

### One

${list(6)}

::::

::::cards

### A card

${list(7)}

### Another

Words.

::::

:::::

::::accordion

### Loose

${list(8)}

::::

::::::section

## Questions

:::::accordion

### Why plan?

::::tabs

### Deeper

${list(9)}

::::

### When to plan?

Early.

:::::

::::::
`), ctx, { dialogs: 0, postList });
  assert.deepEqual(Object.fromEntries(given), {
    // At the top of a template's body no part says where it stands.
    1: undefined,
    // A section says its body's row.
    2: 'beside', 3: 'narrow', 4: 'columns',
    // An accordion is told its row, here alone beside the section's head, and says its answer's.
    5: { accordion: 'head' },
    // Deeper than a known place an item says the parts a list stands within, from the outermost in.
    6: { within: ['tabs'] }, 7: { within: [{ series: 2 }] }, 8: { within: ['accordion'] }, 9: { within: ['accordion', 'tabs'] },
  });
});

test('a section takes each block of its body from its slot, the media and head from its tree, and draws its body from the tree where the core gives no slots', () => {
  const ctx = pageContext({ design: testDesign(), title: 'T', warn: () => {} });
  const tree = htmlToHast('<figure><img src="a.webp" alt="A"></figure>\n<h2 id="h">H</h2>\n<div data-directive="form" data-name="contact"></div>\n<p>Rest</p>', { fragment: true });
  // The media and the head are drawn from the tree, so the section asks for the slots of its body's blocks alone, by
  // their indexes in the tree, white space among them.
  // Each is asked for with the place it stands in, here beside the section's photo.
  assert.deepEqual(blockSlots('section', {}, tree, ctx), [{ name: 'block-4', place: 'beside' }, { name: 'block-6', place: 'beside' }]);
  const drawn = renderDirective('section', {}, tree, ctx, { slots: { 'block-4': '<form class="kz-form"></form>', 'block-6': '<p>Rest</p>' } });
  assert.match(drawn, /<div class="kz-section-body kz-body-text"><form class="kz-form"><\/form>\n<p>Rest<\/p><\/div>/);
  assert.doesNotMatch(drawn, /data-directive/);
  // Without its slots, as the core gives none where raw HTML in the body reads otherwise than its tree, the body is the
  // tree's, the form its plain rendering.
  assert.match(renderDirective('section', {}, tree, ctx), /<div class="kz-section-body kz-body-text"><div data-directive="form" data-name="contact"><\/div><p>Rest<\/p><\/div>/);
  // A leaf, and a container whose blocks need none of the core's drawing, ask for none.
  assert.deepEqual(blockSlots('eyebrow', {}, htmlToHast('A label', { fragment: true }), ctx), []);
  assert.deepEqual(blockSlots('accordion', {}, htmlToHast('<h3 id="q">Q</h3><p>A.</p>', { fragment: true }), ctx), []);
  // Asking draws a copy of the tree: the tree, ids and warnings stay untouched.
  const tabs = htmlToHast('<h3 id="one">One</h3><h4 id="more">More</h4><div data-directive="form" data-name="contact"></div>', { fragment: true });
  const before = JSON.stringify(tabs);
  assert.deepEqual(blockSlots('tabs', {}, tabs, ctx), [{ name: 'block-2', place: { within: ['tabs'] } }]);
  assert.equal(JSON.stringify(tabs), before);
  assert.equal(ctx.id('tabs'), 'tabs-1');
});

test('under a tab or an answer, the headings in what a slot drew are raised a level, as the tree\'s are', () => {
  assert.equal(raisedHtml('<aside class="kz-fact-box"><h3 class="kz-fact-box-heading" id="x">X</h3><h2>Kept</h2><div><h6>Six</h6></div></aside><script>"<h4>"</script>'),
    '<aside class="kz-fact-box"><h2 class="kz-fact-box-heading" id="x">X</h2><h2>Kept</h2><div><h5>Six</h5></div></aside><script>"<h4>"</script>');
  const html = page(md`:::::choice

### Yes

::::aside

### In short

Words.

::::

### No

Words.

:::::`);
  assert.match(html, /<div class="kz-choice-panel" data-konzilo-surface="raised"><aside class="kz-fact-box" data-konzilo-surface="tint"><h2 class="kz-fact-box-heading" data-konzilo-type="heading-5" id="in-short">In short<\/h2>/);
});

// ---------- a callout and a sidenote ----------

const calloutOf = (markdown, options) => part(page(markdown, options), 'kz-callout');
const icon = (name, words) => iconHtml(name, 'kz-callout-icon', words);

test('a callout stands on its status\'s Surface, its first heading its title beside an icon that says the status, and its blocks after', () => {
  const html = calloutOf(md`:::callout{status="warning"}

### Save _first_

An import replaces every value.

- One
- Two

:::`);
  assert.equal(tight(html), [
    '<div class="kz-callout" role="note" data-konzilo-variant="warning" data-konzilo-style="filled" data-konzilo-surface="status-warning">',
    `<div class="kz-callout-heading">${tight(icon('triangle-alert', 'Warning'))}<h3 class="kz-callout-title" data-konzilo-type="heading-6" id="save-first">Save <em>first</em></h3></div>`,
    '<div class="kz-callout-content kz-body-text"><p>An import replaces every value.</p><ul><li>One</li><li>Two</li></ul></div></div>',
  ].join(''));
});

test('a callout of each status and style is drawn as itself, in the page\'s language, info and filled where the editor writes neither', () => {
  const statuses = { info: ['info', 'Information', 'Information'], success: ['circle-check', 'Success', 'Klart'], warning: ['triangle-alert', 'Warning', 'Varning'], error: ['circle-x', 'Error', 'Fel'] };
  for (const [status, [name, english, swedish]] of Object.entries(statuses)) for (const style of ['filled', 'outlined']) for (const [language, words] of [['en-GB', english], ['sv-SE', swedish]]) {
    const html = calloutOf(`:::callout{status="${status}" style="${style}"}\n\n### Title\n\nWords.\n\n:::`, { language });
    const surface = style === 'filled' ? ` data-konzilo-surface="status-${status}"` : '';
    assert.ok(html.startsWith(`<div class="kz-callout" role="note" data-konzilo-variant="${status}" data-konzilo-style="${style}"${surface}><div class="kz-callout-heading">${icon(name, words)}<h3 `), html);
  }
  assert.equal(calloutOf(':::callout\n\nWords.\n\n:::'), calloutOf(':::callout{status="info" style="filled"}\n\nWords.\n\n:::'));
  // A value the core refuses, which reaches the renderer all the same.
  const { content } = treeOf(':::callout\n\nWords.\n\n:::');
  assert.match(renderDirective('callout', { status: 'danger', style: 'boxed' }, content, pageContext({ design: testDesign() })), /data-konzilo-variant="info" data-konzilo-style="filled" data-konzilo-surface="status-info"/);
});

test('a callout with no title says its status in words where the title stands, and its icon then says nothing more', () => {
  const html = calloutOf(md`:::callout{status="error"}

The import failed.

### What to do

Try again.

:::`, { language: 'sv' });
  assert.match(tight(html), /<div class="kz-callout-heading"><svg class="kz-icon kz-callout-icon"[^>]* aria-hidden="true"[^>]*>.*?<\/svg><p class="kz-callout-title" data-konzilo-type="heading-6">Fel<\/p><\/div>/);
  assert.match(tight(html), /<div class="kz-callout-content kz-body-text"><p>The import failed\.<\/p><h3 id="what-to-do">What to do<\/h3><p>Try again\.<\/p><\/div>/, 'a heading further down stays where it is written');
});

test('a callout\'s eyebrow stands over its title, and a callout of a title alone has no empty box under it', () => {
  const html = calloutOf(md`:::callout

::eyebrow[Before you begin]

### Save first

:::`);
  assert.match(html, /<hgroup class="kz-heading-group"><p class="kz-heading-group-eyebrow" data-konzilo-type="label">Before you begin<\/p><h3 class="kz-callout-title" data-konzilo-type="heading-6" id="save-first">Save first<\/h3><\/hgroup><\/div><\/div>$/);
});

test('what a callout holds is drawn by the core, a form, a picture, a post list and a component in it, on the ground it stands on', () => {
  const html = calloutOf(md`::::callout{status="success"}

### Thank you

![A bed](../media/bed.webp)

::form{name="contact"}

::post-list{type="article" presentation="rows"}

:::cards

### [One](/one/)

Words.

:::

::site-note[Hello]

::::`);
  assert.match(html, /<form class="kz-form" data-name="contact"><\/form>/);
  assert.match(html, /<dialog[^>]*>/, 'the picture opens in the lightbox');
  assert.match(html, /<div class="test-post-list" data-presentation="rows"><\/div>/);
  assert.match(html, /<div class="kz-card-grid kz-cards">/);
  assert.match(html, /<p class="test-own" data-component="site-note">/);
});

test('a post list in a callout is told that it stands in one, which its presentation takes as a place', () => {
  const places = [];
  const ctx = pageContext({ design: testDesign(), title: 'T' });
  renderBody(bodyHtml(':::callout\n\n### Read on\n\n::post-list{type="article" presentation="cards"}\n\n:::'), ctx, { dialogs: 0, postList: (attributes, place) => { places.push(place); return ''; } });
  assert.deepEqual(places, [{ within: ['callout'] }]);
  assert.equal(isPlace(places[0]), true);
});

test('a sidenote is a note after the block before it, its heading small, its paragraphs as written, on a fact box\'s plate', () => {
  const html = page(md`Tomatoes need warmth.

:::sidenote

### Hardening _off_

A week outdoors by day, [as here](/hardening/).

A **second** line.

:::

They need water too.`);
  assert.equal(tight(html), '<p>Tomatoes need warmth.</p><aside class="kz-sidenote" role="note" data-konzilo-type="small" data-konzilo-surface="tint"><h3 class="kz-sidenote-heading" data-konzilo-type="heading-6" id="hardening-off">Hardening <em>off</em></h3><p>A week outdoors by day, <a href="/hardening/">as here</a>.</p><p>A <strong>second</strong> line.</p></aside><p>They need water too.</p>');
  const plain = page(':::sidenote\n\nWords.\n\n:::');
  assert.equal(tight(plain), '<aside class="kz-sidenote" role="note" data-konzilo-type="small" data-konzilo-surface="tint"><p>Words.</p></aside>');
});

test('in the live preview a callout and a sidenote hold their block\'s mark, and each block in them its own', () => {
  const html = page(':::callout\n\n### Title\n\nWords.\n\n:::\n\n:::sidenote\n\n### Note\n\nMore.\n\n:::', { preview: true });
  const marks = [...html.matchAll(/<(\w+)(?=[^>]*data-konzilo-block="([\d.]+)")(?:[^>]* class="([^"]*)")?/g)].map(([, name, mark, className]) => [mark, name, className]);
  assert.deepEqual(marks, [['0', 'div', 'kz-callout'], ['0.0', 'h3', 'kz-callout-title'], ['0.1', 'p', undefined], ['1', 'aside', 'kz-sidenote'], ['1.0', 'h3', 'kz-sidenote-heading'], ['1.1', 'p', undefined]]);
});

test('in a body the core drew, eyebrows right before a heading join it in a heading group, and a list\'s label does not', () => {
  assert.equal(groupEyebrows('<p data-konzilo-type="label">One</p>\n<p data-konzilo-type="label" data-konzilo-block="2">Two</p>\n<h3 id="x">Heading</h3><p data-konzilo-type="label">Intro</p><dl></dl>'),
    '<hgroup class="kz-heading-group"><p class="kz-heading-group-eyebrow" data-konzilo-type="label">One</p><p class="kz-heading-group-eyebrow" data-konzilo-type="label" data-konzilo-block="2">Two</p><h3 class="kz-heading-group-heading" id="x">Heading</h3></hgroup><p data-konzilo-type="label">Intro</p><dl></dl>');
  assert.equal(groupEyebrows('<p data-konzilo-type="label">Alone</p><p>Text</p>'), '<p data-konzilo-type="label">Alone</p><p>Text</p>');
});

test('an aside is a fact box on its plate, with its label, its small heading and its anchor', () => {
  const html = page(md`:::aside{anchor="in-short"}

::eyebrow[In short]

### In short

- Water early.
- Mulch.

:::`);
  assert.equal(part(html, 'kz-fact-box'), '<aside class="kz-fact-box" id="in-short" data-konzilo-surface="tint"><p class="kz-fact-box-label" data-konzilo-type="label">In short</p><h3 class="kz-fact-box-heading" data-konzilo-type="heading-5">In short</h3><ul>\n<li>Water early.</li>\n<li>Mulch.</li>\n</ul></aside>');
  // A part drawn through a slot is drawn by its own component, which knows nothing of the plate around it, so it takes
  // the Surface it takes on the page, and the stylesheet finds its ground: a card that is a link on a raised answer stands raised in the HTML. Drawn from the tree, where the core
  // gives no slot, it stands on the plate around it, the page's.
  const choice = md`::::choice

### One

:::aside

Facts.

:::

### Two

:::cards

### [A page](/a/)

:::

::::`;
  assert.match(page(choice), /<div class="kz-choice-panel" data-konzilo-surface="raised"><aside class="kz-fact-box" data-konzilo-surface="tint">.*<div class="kz-choice-panel" data-konzilo-surface="raised"><div class="kz-card-grid kz-cards"><article class="kz-card" data-konzilo-surface="raised">/s);
  const { attributes, content } = treeOf(choice);
  assert.match(renderDirective('choice', attributes, content, pageContext({ design: testDesign(), title: 'T' })), /<div class="kz-choice-panel" data-konzilo-surface="raised"><div class="kz-card-grid kz-cards"><article class="kz-card" data-konzilo-surface="page">/);
});

// A logo's colours where it stands (`logoColors` on `hero`, `colors` on `type="logos"`): the attribute is written as
// `data-konzilo-colors` on the logo or the list of logos, which logos.css reads over the design's `logos.colors`; left out, or
// with a value the core refuses, nothing is written.
test('a hero\'s logoColors and a list of logos\' colors are written as data-konzilo-colors, and nothing where left out', () => {
  const hero = (attributes) => page(`::::hero${attributes}\n\n![Example Gardens](/media/logo.svg)\n\nWords.\n\n::::`);
  const logos = (attributes) => page(`:::list{type="logos"${attributes}}\n\n- ![A name](/media/a.svg)\n\n:::`);
  for (const colors of ['one', 'own']) {
    assert.match(hero(`{logoColors="${colors}"}`), new RegExp(`<span class="kz-logo kz-one-color" data-konzilo-colors="${colors}" style="--kz-one-color-shape: url\\(&quot;/media/logo\\.svg&quot;\\)"><img class="kz-hero-logo"`));
    assert.match(logos(` colors="${colors}"`), new RegExp(`<div class="kz-logos" data-konzilo-colors="${colors}"><ul class="kz-logos-list" role="list"><li><span class="kz-logo kz-one-color" style="--kz-one-color-shape: url\\(&quot;/media/a\\.svg&quot;\\)"><img src="/media/a\\.svg" alt="A name"></span></li></ul></div>`));
  }
  assert.equal(hero('{logoColors="two"}'), hero(''));
  assert.equal(logos(' colors="two"'), logos(''));
  assert.doesNotMatch(hero('') + logos(''), /data-konzilo-colors/);
  // A hero without a logo has none to colour.
  assert.doesNotMatch(page('::::hero{logoColors="own"}\n\nWords.\n\n::::'), /data-konzilo-colors/);
  // A value the core refuses, which reaches the renderer all the same, is the design's own choice.
  assert.equal(hero('{logoColors="two"}'), hero(''));
  assert.equal(logos(' colors="two"'), logos(''));
});

test('a list is drawn by its type: markers, description, values, logos and actions with a known service', () => {
  assert.match(page(md`:::list{markers="1./a)"}

1. First
   1. A sub-item

:::`), /<ol data-konzilo-numbering="decimal" data-konzilo-punctuation="period">\n<li>First\n<ol data-konzilo-numbering="lower-latin" data-konzilo-punctuation="parenthesis">/);
  assert.match(page(md`:::list{markers="v"}

- Included

:::`), /<ul data-konzilo-sign="check">/);
  assert.match(page(md`:::list{type="description"}

Words we use

- A term
  - What it means.
  - What else it means.

:::`), /<p data-konzilo-type="label">Words we use<\/p><dl class="kz-description-list"><div class="kz-description-list-item"><dt data-konzilo-type="heading-6">A term<\/dt><dd>What it means\.<\/dd><dd>What else it means\.<\/dd><\/div><\/dl>/);
  assert.match(page(md`:::list{type="values"}

- Opening hours
  - 8–17
- Write
  - [hello@gardens.example](mailto:hello@gardens.example)

:::`), /<dl class="kz-value-list"><div class="kz-value-list-item"><dt data-konzilo-type="small">Opening hours<\/dt><dd class="kz-value-list-value">8–17<\/dd><\/div><div class="kz-value-list-item"><dt data-konzilo-type="small">Write<\/dt><dd class="kz-value-list-value"><a href="mailto:hello@gardens\.example" data-konzilo-contact="email">hello@<wbr>gardens<wbr>\.example<\/a><\/dd><\/div><\/dl>/);
  const logos = page(md`:::list{type="logos"}

Trusted by

- ![A name](/media/a.svg)
- [![Another name](/media/b.svg)](https://b.example/)

:::`);
  assert.match(logos, /<div class="kz-logos"><p class="kz-logos-label" id="logos-1" data-konzilo-type="label">Trusted by<\/p><ul class="kz-logos-list" role="list" aria-labelledby="logos-1"><li><span class="kz-logo kz-one-color" style="--kz-one-color-shape: url\(&quot;\/media\/a\.svg&quot;\)"><img src="\/media\/a\.svg" alt="A name"><\/span><\/li><li><a href="https:\/\/b\.example\/"><span class="kz-logo kz-one-color" style="--kz-one-color-shape: url\(&quot;\/media\/b\.svg&quot;\)"><img src="\/media\/b\.svg" alt="Another name"><\/span><\/a><\/li><\/ul><\/div>/);
  // A logo with versions: the mask reads the narrowest that covers the widest a logo is drawn at, 18rem in a list and
  // 16rem in a hero, at density 2, or the widest where none does.
  const logoOf = (html) => /<span class="kz-logo kz-one-color" style="--kz-one-color-shape: url\(&quot;([^&]+)&quot;\)"><img [^>]*src="\/_astro\/m_1600\.webp"/.exec(html)?.[1];
  const versioned = (sizes) => `<img src="/_astro/m_1600.webp" srcset="${sizes.map((width) => `/_astro/m_${width}.webp ${width}w`).join(', ')}" alt="A mark" width="1600" height="400">`;
  const listed = (sizes) => renderDirective('list', { type: 'logos' }, htmlToHast(`<ul><li>${versioned(sizes)}</li></ul>`, { fragment: true }), pageContext({ design: testDesign(), title: 'T' }));
  assert.equal(logoOf(listed([360, 509, 720, 1018, 1600])), '/_astro/m_720.webp');
  assert.equal(logoOf(listed([360, 509])), '/_astro/m_509.webp');
  const opening = renderDirective('hero', {}, htmlToHast(`<p>${versioned([360, 509, 720, 1600])}</p><p>Words.</p>`, { fragment: true }), pageContext({ design: testDesign(), title: 'T' }));
  assert.equal(logoOf(opening), '/_astro/m_720.webp');
  assert.equal(logoOf(renderDirective('hero', {}, htmlToHast(`<p>${versioned([360, 512, 1600])}</p><p>Words.</p>`, { fragment: true }), pageContext({ design: testDesign(), title: 'T' }))), '/_astro/m_512.webp');
  assert.match(page(md`:::list{type="actions"}

- [LinkedIn](https://www.linkedin.com/company/example)

:::`), new RegExp(`<a class="kz-action" href="https://www\\.linkedin\\.com/company/example" data-konzilo-service="linkedin">${iconHtml('linkedin').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}<span class="kz-action-label">LinkedIn</span></a>`));
});

// A list under a value or under a description: drawn inside the value's or the description's element,
// after its own words, as a list in body text is.
test('a list written under a value is drawn inside the value, after its own words', () => {
  assert.equal(tight(page(md`:::list{type="values"}

- Label
  - Value
    - Deeper

:::`)), '<dl class="kz-value-list"><div class="kz-value-list-item"><dt data-konzilo-type="small">Label</dt><dd class="kz-value-list-value">Value<ul><li>Deeper</li></ul></dd></div></dl>');
});

test('a list written under a description is drawn inside the description, after its own words', () => {
  assert.equal(tight(page(md`:::list{type="description"}

- Label
  - Value
    - Deeper
  - Another

:::`)), '<dl class="kz-description-list"><div class="kz-description-list-item"><dt data-konzilo-type="heading-6">Label</dt><dd>Value<ul><li>Deeper</li></ul></dd><dd>Another</dd></div></dl>');
});

test('a list under a value is drawn as written: numbered from its start, every level under it, and an item\'s marks and links', () => {
  assert.equal(tight(page(md`:::list{type="values"}

- Opening hours
  - 8–17
    1. Weekdays, *not* on [holidays](/holidays/)
       - Closed for lunch
    2. Saturdays

:::`)), '<dl class="kz-value-list"><div class="kz-value-list-item"><dt data-konzilo-type="small">Opening hours</dt><dd class="kz-value-list-value">8–17<ol><li>Weekdays, <em>not</em> on <a href="/holidays/">holidays</a><ul><li>Closed for lunch</li></ul></li><li>Saturdays</li></ol></dd></div></dl>');
  // A list that begins at another number than 1 the core's intake refuses in every body; a tree that holds one keeps it.
  const from = (type) => renderDirective('list', { type }, htmlToHast('<ul><li>Label<ul><li>Value<ol start="3"><li>Third<ol start="2"><li>Below</li></ol></li></ol></li></ul></li></ul>', { fragment: true }), pageContext({ design: testDesign(), title: 'T' }));
  assert.match(from('values'), /<dd class="kz-value-list-value">Value<ol start="3"><li>Third<ol start="2"><li>Below<\/li><\/ol><\/li><\/ol><\/dd>/);
  assert.match(from('description'), /<dd>Value<ol start="3"><li>Third<ol start="2"><li>Below<\/li><\/ol><\/li><\/ol><\/dd>/);
});

test('a value\'s own words are drawn as ever where a list follows them: a link alone as the key fact it is, an address breaking where it may', () => {
  assert.equal(tight(page(md`:::list{type="values"}

- Write
  - [hello@gardens.example](mailto:hello@gardens.example)
    - Answered on weekdays
- Call
  - [+1 555 0100](tel:+15550100)
    - 8–17

:::`)), [
    '<dl class="kz-value-list">',
    '<div class="kz-value-list-item"><dt data-konzilo-type="small">Write</dt><dd class="kz-value-list-value"><a href="mailto:hello@gardens.example" data-konzilo-contact="email">hello@<wbr>gardens<wbr>.example</a><ul><li>Answered on weekdays</li></ul></dd></div>',
    '<div class="kz-value-list-item"><dt data-konzilo-type="small">Call</dt><dd class="kz-value-list-value"><a href="tel:+15550100" data-konzilo-contact="phone">+1 555 0100</a><ul><li>8–17</li></ul></dd></div>',
    '</dl>'].join(''));
});

// The core marks a list's items, each by its path, and no list under an item (its block-marks.js).
test('in the live preview each item of a list under a value or a description keeps its mark, and is drawn alike without them', () => {
  for (const type of ['values', 'description']) {
    const markdown = md`:::list{type="${type}"}

- Label
  - Value
    - Deeper
      - Deepest

:::`;
    const preview = page(markdown, { preview: true });
    assert.equal(tight(unmarked(preview)), tight(page(markdown)), type);
    assert.match(tight(preview), /<dd[^>]* data-konzilo-block="0\.0\.0\.0">Value<ul><li data-konzilo-block="0\.0\.0\.0\.0">Deeper\s*<ul><li data-konzilo-block="0\.0\.0\.0\.0\.0">Deepest<\/li><\/ul><\/li><\/ul><\/dd>/, type);
  }
});

test('a list of figures is Key Figures: the label before the value, the value without its bold, and a note from the item\'s sub-item, every mark kept', () => {
  const markdown = md`:::list{type="figures"}

In numbers

- **120** gardens planted
- **15** years in [the trade](/trade/)
  - Since the first bed in *2011*.

:::`;
  assert.equal(tight(page(markdown)), [
    '<p data-konzilo-type="label">In numbers</p><dl class="kz-key-figures">',
    '<div class="kz-key-figures-item"><dt data-konzilo-type="small">gardens planted</dt><dd class="kz-key-figures-value" data-konzilo-type="heading-1">120</dd></div>',
    '<div class="kz-key-figures-item"><dt data-konzilo-type="small">years in <a href="/trade/">the trade</a></dt><dd class="kz-key-figures-value" data-konzilo-type="heading-1">15</dd>',
    '<dd class="kz-key-figures-note" data-konzilo-type="small">Since the first bed in <em>2011</em>.</dd></div></dl>',
  ].join(''));
  const preview = page(markdown, { preview: true });
  const given = [...bodyHtml(markdown, { preview: true }).matchAll(/data-konzilo-block="([^"]+)"/g)].map((match) => match[1]);
  const kept = new Set([...preview.matchAll(/data-konzilo-block="([^"]+)"/g)].map((match) => match[1]));
  // The directive's own level has no element but its list's, and the list's mark stands there.
  for (const mark of given) if (mark !== '0') assert.ok(kept.has(mark), `the mark ${mark} is kept`);
  assert.match(preview, /<p data-konzilo-type="label" data-konzilo-block="0\.0">In numbers<\/p><dl class="kz-key-figures" data-konzilo-block="0\.1"><div class="kz-key-figures-item" data-konzilo-block="0\.1\.0">/);
  assert.match(preview, /<dd class="kz-key-figures-note" data-konzilo-type="small" data-konzilo-block="0\.1\.1\.0">/);
  assert.equal(unmarked(preview), page(markdown));
});

test('cards: open, a link as a whole, an action card, a number and an address, steps, reasons, navigation, behind and symbols', () => {
  const html = page(md`::::cards

### [A page](/a/)

![A picture](/media/a.webp)

::eyebrow[An eyebrow]

Its text.

### An office

12 Example Street

[+44 20 7946 0000](tel:+442079460000)

### Something else?

Ask us.

:::list{type="actions"}

- **[Write](/write/)**

:::

::::`);
  // Loose at the top of a body, as here, the series stands alone; the page's template puts it in a band.
  assert.equal(tight(html), [
    '<div class="kz-card-grid kz-cards">',
    '<article class="kz-card" data-konzilo-surface="raised"><img class="kz-card-picture" src="/media/a.webp" alt="A picture"><p class="kz-card-eyebrow" data-konzilo-type="label">An eyebrow</p><h3 class="kz-card-heading" data-konzilo-type="heading-5" id="a-page"><a class="kz-card-link" href="/a/">A page</a></h3><p class="kz-card-text" data-konzilo-type="small">Its text.</p></article>',
    '<article class="kz-card"><h3 class="kz-card-heading" data-konzilo-type="heading-5" id="an-office">An office</h3><p class="kz-card-text" data-konzilo-type="small">12 Example Street</p><p class="kz-card-text" data-konzilo-type="small"><a href="tel:+442079460000" data-konzilo-contact="phone">+44 20 7946 0000</a></p></article>',
    '<article class="kz-card" data-konzilo-surface="tint"><h3 class="kz-card-heading" data-konzilo-type="heading-5" id="something-else">Something else?</h3><p class="kz-card-text" data-konzilo-type="small">Ask us.</p><ul class="kz-actions" role="list"><li><a class="kz-action" href="/write/" data-konzilo-main-action>Write</a></li></ul></article>',
    '</div>',
  ].join(''));
  assert.match(page(md`::::cards{markers="A."}

### We talk

Over coffee.

### We plant

::::`), /<ol class="kz-timeline" data-konzilo-numbering="upper-latin" data-konzilo-punctuation="period"><li class="kz-timeline-item"><h3 class="kz-timeline-heading" data-konzilo-type="heading-5" id="we-talk">We talk<\/h3><p>Over coffee\.<\/p><\/li>/);
  assert.match(page(md`::::cards{markers="x"}

### A reason

::::`), /<ul class="kz-reasons" role="list" data-konzilo-sign="cross"><li class="kz-reason"><h3 class="kz-reason-heading" data-konzilo-type="heading-5" id="a-reason">A reason<\/h3><\/li><\/ul>/);
  const navigation = page(md`::::cards{type="navigation"}

Where next

### [A page](/a/)

Its text.

::::`);
  assert.match(navigation, new RegExp(`<nav class="kz-cards-nav" aria-labelledby="navigation-1"><div class="kz-cards-label" id="navigation-1"><p data-konzilo-type="label">Where next</p></div><ul class="kz-card-grid kz-cards" role="list"><li><article class="kz-card" data-konzilo-variant="link" data-konzilo-surface="raised">.*${iconHtml('arrow-right', 'kz-card-arrow').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</article></li></ul></nav>`));
  // Markers, which the check refuses, are left out with a warning: the cards still lead on, with no steps or marks.
  for (const markers of ['heading', '1.', 'v']) {
    const warnings = [];
    const marked = page(`::::cards{type="navigation" markers="${markers}"}\n\n### [A page](/a/)\n\nIts text.\n\n### [Another](/b/)\n\n::::`, { warn: (message) => warnings.push(message) });
    assert.match(marked, /^<nav class="kz-cards-nav"><ul class="kz-card-grid kz-cards" role="list"><li><article class="kz-card" data-konzilo-variant="link"/);
    assert.doesNotMatch(marked, /kz-timeline|kz-reasons|data-konzilo-marker|data-konzilo-numbering|data-konzilo-sign/);
    assert.deepEqual(warnings, [`a :::cards of the type navigation takes no markers; markers="${markers}" is left out, and each card is drawn as a link card`]);
  }
  assert.match(page(md`::::cards{picture="behind"}

### [A page](/a/)

![A picture](/media/a.webp)

### No picture

::::`), /<div class="kz-card-grid kz-cards" data-konzilo-picture="behind"><article class="kz-card" data-konzilo-surface="picture-dark"><img class="kz-card-picture"[^>]*>.*<article class="kz-card"><h3/);
  const symbols = page(md`::::cards{symbol="heading"}

### A heading

![A symbol](/media/s.svg)

::::`);
  assert.match(symbols, /<div class="kz-card-grid kz-cards" data-konzilo-symbol="heading"><article class="kz-card"><h3 class="kz-card-heading" data-konzilo-type="heading-5" id="a-heading"><span class="kz-card-symbol kz-one-color" style="--kz-one-color-shape: url\(&quot;\/media\/s\.svg&quot;\)"><img src="\/media\/s\.svg" alt><\/span>A heading<\/h3><\/article>/);
  assert.match(page(md`::::cards{symbol="item" markers="v"}

### A heading

![A symbol](/media/s.svg)

::::`), /<div class="kz-card-grid kz-cards" data-konzilo-sign="check" data-konzilo-symbol="item"><article class="kz-card"><span class="kz-card-symbol kz-one-color" style="--kz-one-color-shape: url\(&quot;\/media\/s\.svg&quot;\)"><img src="\/media\/s\.svg" alt><\/span><h3/);
  // A picture with versions: the mask reads the narrowest, which covers a symbol's box at any density.
  const versions = renderDirective('cards', { symbol: 'item' }, htmlToHast('<h3>A heading</h3><p><img src="/_astro/m_1600.webp" srcset="/_astro/m_720.webp 720w, /_astro/m_360.webp 360w, /_astro/m_1600.webp 1600w" alt="A mark" width="1600" height="1600"></p>', { fragment: true }), pageContext({ design: testDesign(), title: 'T' }));
  assert.match(versions, /<span class="kz-card-symbol kz-one-color" style="--kz-one-color-shape: url\(&quot;\/_astro\/m_360\.webp&quot;\)"><img src="\/_astro\/m_1600\.webp" srcset="[^"]+"[^>]* alt/);
  // A symbol beside a block the card takes through its slot: the symbol is drawn from the tree, in the accent, and only
  // the form's slot is asked for, so the core draws no lightbox for the symbol.
  const beside = htmlToHast('<h3>Signed up</h3><p><img src="/media/s.svg" alt="A symbol"></p><div data-directive="form" data-name="contact"></div>', { fragment: true });
  const ctx = pageContext({ design: testDesign(), title: 'T' });
  assert.deepEqual(blockSlots('cards', { symbol: 'item' }, beside, ctx), [{ name: 'block-2', place: { within: [{ series: 1 }] } }]);
  assert.match(renderDirective('cards', { symbol: 'item' }, beside, ctx, { slots: { 'block-2': '<form class="kz-form" data-name="contact" data-from-slot></form>' } }),
    /<article class="kz-card"><span class="kz-card-symbol kz-one-color" style="--kz-one-color-shape: url\(&quot;\/media\/s\.svg&quot;\)"><img src="\/media\/s\.svg" alt><\/span><h3 class="kz-card-heading"[^>]*>Signed up<\/h3><form class="kz-form" data-name="contact" data-from-slot><\/form><\/article>/);
});

test('people\'s cards: each a person, the portrait first, the name never a link, the role and the contacts as Card\'s person variant draws them, every mark kept', () => {
  const markdown = md`:::cards{type="people"}

Our team

![Anna in the greenhouse](/media/anna.webp)
### Anna Lind
Head gardener

[anna@example.com](mailto:anna@example.com)

[+44 20 7946 0000](tel:+442079460000)

[Call Anna](tel:+442079460000)

### Erik Berg
Designer
:::`;
  const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  assert.equal(tight(page(markdown)), [
    '<p>Our team</p><div class="kz-card-grid kz-cards">',
    '<article class="kz-card" data-konzilo-variant="person"><img class="kz-card-picture" src="/media/anna.webp" alt="Anna in the greenhouse">',
    '<h3 class="kz-card-heading" data-konzilo-type="heading-5" id="anna-lind">Anna Lind</h3><p class="kz-card-text" data-konzilo-type="small">Head gardener</p>',
    `<ul class="kz-card-contacts" data-konzilo-type="small"><li><a href="mailto:anna@example.com">${tight(iconHtml('mail'))}anna@<wbr>example<wbr>.com</a></li>`,
    `<li><a href="tel:+442079460000">${tight(iconHtml('phone'))}+44 20 7946 0000</a></li></ul>`,
    '<p class="kz-card-text" data-konzilo-type="small"><a href="tel:+442079460000">Call Anna</a></p></article>',
    '<article class="kz-card" data-konzilo-variant="person"><h3 class="kz-card-heading" data-konzilo-type="heading-5" id="erik-berg">Erik Berg</h3><p class="kz-card-text" data-konzilo-type="small">Designer</p></article>',
    '</div>',
  ].join(''));
  // In the live preview each contact's item keeps its paragraph's mark, and every other block its own.
  const preview = page(markdown, { preview: true });
  const given = [...bodyHtml(markdown, { preview: true }).matchAll(/data-konzilo-block="([^"]+)"/g)].map((match) => match[1]);
  const kept = new Set([...preview.matchAll(/data-konzilo-block="([^"]+)"/g)].map((match) => match[1]));
  for (const mark of given) assert.ok(kept.has(mark), `the mark ${mark} is kept`);
  assert.match(preview, new RegExp(`<ul class="kz-card-contacts" data-konzilo-type="small"><li data-konzilo-block="0\\.4"><a href="mailto:anna@example\\.com">${escape(iconHtml('mail'))}`));
  assert.equal(unmarked(preview), page(markdown));
  // What a person's card cannot hold is not drawn so: a link in the heading stays a link of its own, never one over the
  // card, and markers, a picture behind and a symbol leave a series of people as it is.
  const linked = page(md`:::cards{type="people" markers="1." picture="behind" symbol="item"}

### [Anna Lind](/anna/)

![Anna](/media/anna.webp)

Head gardener
:::`);
  assert.match(linked, /^<div class="kz-card-grid kz-cards"><article class="kz-card" data-konzilo-variant="person"><img class="kz-card-picture" src="\/media\/anna\.webp" alt="Anna"><h3 class="kz-card-heading" data-konzilo-type="heading-5" id="anna-lind"><a href="\/anna\/">Anna Lind<\/a><\/h3>/);
  // A person's card takes no Surface, but an action card among cards without takes its own, as in any series.
  assert.match(page(md`::::cards{type="people"}

### Anna Lind

:::list{type="actions"}

- **[Book Anna](/book/)**

:::

### Erik Berg

::::`), /^<div class="kz-card-grid kz-cards"><article class="kz-card" data-konzilo-variant="person" data-konzilo-surface="tint">.*<article class="kz-card" data-konzilo-variant="person"><h3/);
  // A portrait with versions takes the sizes of its square crop in an item of so many people, as wide as its
  // proportions make it.
  const ctx = pageContext({ design: testDesign(), title: 'T' });
  const content = htmlToHast('<h3>Anna Lind</h3><p><img src="/_astro/a.webp" srcset="/_astro/a.400.webp 400w, /_astro/a.800.webp 800w" sizes="100vw" width="800" height="600" alt="Anna"></p><h3>Erik Berg</h3>', { fragment: true });
  const sizes = seriesPicture(ctx.design, 2, { ratio: 4 / 3, person: true }).sizes;
  assert.notEqual(sizes, seriesPicture(ctx.design, 2, { ratio: 4 / 3 }).sizes);
  assert.match(renderDirective('cards', { type: 'people' }, content, ctx), new RegExp(`<img class="kz-card-picture" src="/_astro/a\\.webp" srcset="[^"]+" sizes="${escape(sizes)}"`));
});

test('a timeline marked by its headings: each heading, its element and level kept, stands as its step\'s mark, every mark of the preview kept', () => {
  const markdown = md`:::cards{markers="heading"}

From a bed to a business

### 2011

The first bed, behind *the shed*.

### 2019

The greenhouse.

:::`;
  assert.equal(tight(page(markdown)), [
    '<p>From a bed to a business</p>',
    '<ol class="kz-timeline" data-konzilo-marker="heading">',
    '<li class="kz-timeline-item"><h3 class="kz-timeline-heading" data-konzilo-type="heading-6" id="2011">2011</h3><p>The first bed, behind <em>the shed</em>.</p></li>',
    '<li class="kz-timeline-item"><h3 class="kz-timeline-heading" data-konzilo-type="heading-6" id="2019">2019</h3><p>The greenhouse.</p></li>',
    '</ol>',
  ].join(''));
  const preview = page(markdown, { preview: true });
  const given = [...bodyHtml(markdown, { preview: true }).matchAll(/data-konzilo-block="([^"]+)"/g)].map((match) => match[1]);
  const kept = new Set([...preview.matchAll(/data-konzilo-block="([^"]+)"/g)].map((match) => match[1]));
  for (const mark of given) assert.ok(kept.has(mark), `the mark ${mark} is kept`);
  assert.match(preview, /<h3 class="kz-timeline-heading" data-konzilo-type="heading-6" id="2011" data-konzilo-block="0\.1">2011<\/h3>/);
  assert.equal(unmarked(preview), page(markdown));
  // A heading that is not a number is a mark as it stands, and a numbering beside it is no other value of markers.
  assert.match(page(md`:::cards{markers="heading"}

### Spring 2019

:::`), /<ol class="kz-timeline" data-konzilo-marker="heading"><li class="kz-timeline-item"><h3 class="kz-timeline-heading" data-konzilo-type="heading-6" id="spring-2019">Spring 2019<\/h3><\/li><\/ol>/);
});

test('a card\'s picture and eyebrow are its own written before its heading or after it', () => {
  const card = (html) => [...html.matchAll(/<article class="kz-card"[^>]*>(.*?)<\/article>/g)].map((match) => [...match[1].matchAll(/src="([^"]+)"|kz-card-eyebrow"[^>]*>([^<]+)|<h3[^>]*>(?:<a[^>]*>)?([^<]+)/g)].map((one) => one[1] ?? one[2] ?? one[3]).join(' '));
  const after = page(md`::::cards

### One

![One](/media/1.webp)

::eyebrow[First]

Text.

### Two

![Two](/media/2.webp)

::::`);
  const before = page(md`::::cards

![One](/media/1.webp)

::eyebrow[First]

### One

Text.

![Two](/media/2.webp)

### Two

::::`);
  assert.deepEqual(card(after), ['/media/1.webp First One', '/media/2.webp Two']);
  assert.deepEqual(card(before), card(after));
  // Cards with pictures before and none of text: the second picture is the second card's.
  assert.deepEqual(card(page(md`::::cards

![One](/media/1.webp)

### One

![Two](/media/2.webp)

### Two

::::`)), ['/media/1.webp One', '/media/2.webp Two']);
  // Three cards, each with its picture before its heading and text after it: each picture is its own card's.
  assert.deepEqual(card(page(md`::::cards

![One](/media/1.webp)

### One

Text.

![Two](/media/2.webp)

### Two

Text.

![Three](/media/3.webp)

### Three

Text.

::::`)), ['/media/1.webp One', '/media/2.webp Two', '/media/3.webp Three']);
  // After, with a card whose picture is all it holds: the picture stays with its heading.
  assert.deepEqual(card(page(md`::::cards

### One

![One](/media/1.webp)

### Two

Text.

::::`)), ['/media/1.webp One', 'Two']);
});

// What the check refuses of a card that leads on is drawn all the same: a link in any block of the card, its eyebrow
// among them, keeps the card from being a link as a whole, so that every link in it can be followed.
test('a card that leads on is no link as a whole where a block of it holds a link, an eyebrow as a paragraph', () => {
  const card = (block) => tight(page(`:::cards{type="navigation"}\n\n${block}\n\n### [A page](/a/)\n\nIts text.\n\n:::`));
  assert.match(card('::eyebrow[New]'), /<p class="kz-card-eyebrow" data-konzilo-type="label">New<\/p><h3[^>]*><a class="kz-card-link" href="\/a\/">A page<\/a><\/h3>/);
  const linked = card('::eyebrow[By [us](/us/)]');
  assert.match(linked, /<p class="kz-card-eyebrow" data-konzilo-type="label">By <a href="\/us\/">us<\/a><\/p><h3[^>]*><a href="\/a\/">A page<\/a><\/h3>/);
  assert.doesNotMatch(linked, /kz-card-link|data-konzilo-surface/);
  assert.match(linked, /<article class="kz-card" data-konzilo-variant="link">/);
});

// A table of contents' label is one line of text: a paragraph, an eyebrow and small print are drawn alike, their marks
// kept, and any other block as its words alone.
test('a table of contents draws an eyebrow or small print before its first heading as its label, as a paragraph is drawn', () => {
  const label = (block) => /<p class="kz-toc-label"[^>]*>([\s\S]*?)<\/p>/.exec(page(`:::toc\n\n${block}\n\n### One\n\nWords.\n\n:::`))[1];
  assert.equal(label('In *depth* and [more](/more/)'), 'In <em>depth</em> and <a href="/more/">more</a>');
  assert.equal(label('::eyebrow[In *depth* and [more](/more/)]'), 'In <em>depth</em> and <a href="/more/">more</a>');
  assert.equal(label('::small[In **depth**]'), 'In <strong>depth</strong>');
  assert.equal(label('- In *depth*\n- and more').replace(/\s+/g, ' ').trim(), 'In depth and more');
});

// The main action is the link written in bold: bold round the link, or all the link's words in bold. Bold on a part of
// its words is a mark on a button's label, which a button does not draw.
test('a list of actions marks as main each link in bold as a whole, and none for bold on a part of its words', () => {
  const drawn = tight(page(md`:::list{type="actions"}

- **[Round](/a/)**
- [**Within**](/b/)
- *[**Deep**](/c/)*
- [Read **more**](/d/)
- [Plain](/e/)

:::`));
  assert.equal(drawn, '<ul class="kz-actions" role="list">'
    + '<li><a class="kz-action" href="/a/" data-konzilo-main-action>Round</a></li>'
    + '<li><a class="kz-action" href="/b/" data-konzilo-main-action>Within</a></li>'
    + '<li><a class="kz-action" href="/c/" data-konzilo-main-action>Deep</a></li>'
    + '<li><a class="kz-action" href="/d/">Read more</a></li>'
    + '<li><a class="kz-action" href="/e/">Plain</a></li></ul>');
});

test('an accordion, tabs, a choice and a table of contents, their ids unique on the page and headings raised under a tab and an answer', () => {
  const html = page(md`::::::section

:::::accordion{first="open" expand="one"}

### How long does it take?

A season.

### What does it cost?

Little.

:::::

:::::tabs

Our plans

### Small

A balcony.

#### What you get

::::accordion

#### A part

Inside.

::::

### Large

An acre.

:::::

:::::choice

Do you have a garden?

### Yes

#### Then plan it

Words.

### No

::form{name="contact"}

:::::

:::::toc

In depth

### The first part

Words.

### The second part

Words.

:::::

:::::accordion

### No question

Words.

:::::

::::::`);
  assert.match(html, /<div class="kz-accordion" data-konzilo-accordion-mode="single" data-konzilo-all-questions><details class="kz-accordion-item" name="accordion-1" open><summary class="kz-accordion-summary"><h3 class="kz-accordion-label" data-konzilo-type="heading-6" id="how-long-does-it-take">How long does it take\?<\/h3><svg class="kz-icon kz-accordion-chevron"[^>]*>.*?<\/svg><\/summary><div class="kz-body-text kz-accordion-content"><p>A season\.<\/p><\/div><\/details><details class="kz-accordion-item" name="accordion-1">/);
  assert.match(html, /<div class="kz-accordion" data-konzilo-accordion-mode="multiple"><details class="kz-accordion-item"><summary/);
  assert.match(html, /<div class="kz-tabs" role="group" aria-labelledby="tabs-1"><div class="kz-tabs-label" id="tabs-1"><p data-konzilo-type="label">Our plans<\/p><\/div><details class="kz-tabs-item" name="tabs-1" open><summary class="kz-tabs-tab">Small<\/summary><div class="kz-tabs-panel"><div class="kz-tabs-text"><p>A balcony\.<\/p><h3 id="what-you-get">What you get<\/h3><\/div><div class="kz-tabs-parts"><div class="kz-accordion" data-konzilo-accordion-mode="multiple"><details class="kz-accordion-item"><summary class="kz-accordion-summary"><h3 class="kz-accordion-label"/);
  assert.match(html, /<details class="kz-tabs-item" name="tabs-1"><summary class="kz-tabs-tab">Large<\/summary><div class="kz-tabs-panel"><p>An acre\.<\/p><\/div><\/details>/);
  assert.match(html, /<div class="kz-choice" role="group" aria-labelledby="choice-1"><div class="kz-choice-label" id="choice-1"><p>Do you have a garden\?<\/p><\/div><details class="kz-choice-item" name="choice-1"><summary class="kz-choice-answer" data-konzilo-surface="raised">Yes<\/summary><div class="kz-choice-panel" data-konzilo-surface="raised"><h3 id="then-plan-it">Then plan it<\/h3><p>Words\.<\/p><\/div><\/details><details class="kz-choice-item" name="choice-1"><summary class="kz-choice-answer" data-konzilo-surface="raised">No<\/summary><div class="kz-choice-panel"><form class="kz-form" data-name="contact"><\/form><\/div><\/details><\/div>/);
  assert.match(html, /<div class="kz-reading-area" data-konzilo-side="start" data-konzilo-stack="before"><div class="kz-reading-area-aside"><aside class="kz-aside-block" data-konzilo-sticky="true"><nav class="kz-toc" aria-labelledby="toc-1" data-konzilo-type="small" data-konzilo-follow><p class="kz-toc-label" id="toc-1" data-konzilo-type="heading-6">In depth<\/p><ol role="list"><li><a href="#the-first-part">The first part<\/a><\/li><li><a href="#the-second-part">The second part<\/a><\/li><\/ol><\/nav><\/aside><\/div><div class="kz-reading-area-flow"><h3 id="the-first-part">The first part<\/h3><p>Words\.<\/p><h3 id="the-second-part">The second part<\/h3><p>Words\.<\/p><\/div><\/div>/);
  const found = ids(html);
  assert.deepEqual(found, [...new Set(found)], 'every id once on the page');
  // A table of contents without a label is named in the site's words.
  assert.match(page(md`::::toc

### One

::::`, { language: 'sv-SE' }), /<nav class="kz-toc" aria-label="Innehåll"/);
});

test('an item draws a form, a post list, a site\'s own component and a picture with its lightbox through the core\'s slots, at any depth', () => {
  const markdown = md`::::::section

:::::choice

Shall we write to you?

### Yes

::form{name="contact"}

### No

Then we will not.

:::::

:::::cards

### Latest

::post-list{type="article" presentation="cards"}

### Older

In the archive.

:::::

:::::tabs

### Notes

::site-note[A note of the site's own]

### More

Words.

:::::

:::::accordion

### A picture

![A bed](/media/bed.webp)

### A form in a fact box

::::aside

::form{name="contact"}

::::

:::::

::::::`;
  const warnings = [];
  const html = page(markdown, { warn: (message) => warnings.push(message) });
  assert.deepEqual(warnings, []);
  assert.doesNotMatch(html, /data-directive=/);
  // A panel of only a form takes no Surface.
  assert.match(html, /<summary class="kz-choice-answer" data-konzilo-surface="raised">Yes<\/summary><div class="kz-choice-panel"><form class="kz-form" data-name="contact"><\/form><\/div>/);
  assert.match(html, /<h3 class="kz-card-heading" data-konzilo-type="heading-5" id="latest">Latest<\/h3><div class="test-post-list" data-presentation="cards"><\/div><\/article>/);
  assert.match(html, /<summary class="kz-tabs-tab">Notes<\/summary><div class="kz-tabs-panel"><p class="test-own" data-component="site-note">A note of the site's own<\/p><\/div>/);
  assert.match(html, /<div class="kz-body-text kz-accordion-content"><figure><button class="kz-lightbox-open"[^>]*><img src="\/media\/bed\.webp" alt="A bed"><\/button><\/figure><dialog class="kz-modal kz-lightbox"/);
  assert.match(html, /<div class="kz-body-text kz-accordion-content"><aside class="kz-fact-box" data-konzilo-surface="tint"><form class="kz-form" data-name="contact"><\/form><\/aside><\/div>/);
  // In the live preview every block keeps its mark, and no element carries two.
  const preview = page(markdown, { preview: true });
  assert.equal(unmarked(preview), html);
  for (const [element, mark] of [['form', '0.0.2'], ['div class="test-post-list"', '0.1.1'], ['p class="test-own"', '0.2.1'], ['figure', '0.3.1'], ['aside', '0.3.3'], ['form', '0.3.3.0']]) {
    assert.match(preview, new RegExp(`<${element}[^>]* data-konzilo-block="${mark.replaceAll('.', '\\.')}"`), `${element} ${mark}`);
  }
  assert.doesNotMatch(preview, /data-konzilo-block="[^"]*"[^>]*data-konzilo-block=/);
});

test('every block given a mark keeps it, and each part\'s own mark stands on its root where no block\'s does', () => {
  const markdown = md`::::::section{surface="raised"}

::eyebrow[A label]

## A heading

:::::cards

Cards

### [One](/one/)

![One](/media/1.webp)

Text.

:::::

::::tabs

### Tab

:::list{type="values"}

- Label
  - Value

:::

::::

:::::choice

### Yes

Words.

### No

Words.

:::::

::::::`;
  const html = page(markdown, { preview: true });
  const source = bodyHtml(markdown, { preview: true });
  const given = [...source.matchAll(/data-konzilo-block="([^"]+)"/g)].map((match) => match[1]);
  const kept = new Set([...html.matchAll(/data-konzilo-block="([^"]+)"/g)].map((match) => match[1]));
  // A list directive's own level has no element of its own but its list's, and its list's mark stands there.
  const levels = new Set(['0.3.1']);
  for (const mark of given) if (!levels.has(mark)) assert.ok(kept.has(mark), `the mark ${mark} is kept`);
  assert.match(html, /^<section data-konzilo-block="0" class="kz-band kz-section"/);
  assert.match(html, /<div data-konzilo-block="0\.2" class="kz-card-grid kz-cards">/);
  assert.match(html, /<summary class="kz-tabs-tab" data-konzilo-block="0\.3\.0">Tab<\/summary>/);
  assert.match(html, /<dl class="kz-value-list" data-konzilo-block="0\.3\.1\.0"><div class="kz-value-list-item" data-konzilo-block="0\.3\.1\.0\.0">/);
  assert.equal(unmarked(html), page(markdown));
  assert.equal(withMark('<script></script><p data-konzilo-block="1.0">A</p><ul></ul>', '1'), '<script></script><p data-konzilo-block="1.0">A</p><ul data-konzilo-block="1"></ul>');
  assert.equal(withMark('<p>A</p>', undefined), '<p>A</p>');
});

test('a part keeps what the core wrote of an image and an embed\'s player in its template, the sizes of where it draws the picture in place of the body\'s', () => {
  const ctx = pageContext({ design: testDesign(), title: 'T' });
  const content = htmlToHast('<h3 id="one">One</h3><figure data-konzilo-block="2.1"><img src="/_astro/a.hash.webp" srcset="/_astro/a.400.webp 400w, /_astro/a.800.webp 800w" sizes="100vw" width="800" height="600" loading="lazy" decoding="async" alt="A bed"></figure><figure class="kz-embed" data-embed="youtube"><a href="https://www.youtube.com/watch?v=x">Watch</a><template><iframe src="https://www.youtube-nocookie.com/embed/x" title="A film" allowfullscreen></iframe></template></figure>', { fragment: true });
  const html = renderDirective('cards', {}, content, ctx);
  // The picture's proportions from its width and height, 4:3.
  const sizes = seriesPicture(ctx.design, 1, { ratio: 4 / 3 }).sizes.replace(/[().]/g, '\\$&');
  assert.match(html, new RegExp(`<img class="kz-card-picture" src="/_astro/a\\.hash\\.webp" srcset="/_astro/a\\.400\\.webp 400w, /_astro/a\\.800\\.webp 800w" sizes="${sizes}" width="800" height="600" loading="lazy" decoding="async" alt="A bed" data-konzilo-block="2\\.1">`));
  assert.match(html, /<figure class="kz-embed" data-embed="youtube"><a href="https:\/\/www\.youtube\.com\/watch\?v=x">Watch<\/a><template><iframe src="https:\/\/www\.youtube-nocookie\.com\/embed\/x" title="A film" allowfullscreen><\/iframe><\/template><\/figure>/);
});

test('the text roles and the breadcrumbs: an eyebrow alone, small print, and no breadcrumbs where only the start page is left to show', () => {
  assert.match(page(md`::eyebrow[A label]

::small[A note.]`), /<p data-konzilo-type="label">A label<\/p>\n?<p class="kz-fine-print" data-konzilo-type="small">A note\.<\/p>/);
  assert.match(page('::breadcrumbs'), /<nav class="kz-breadcrumbs"/);
  // The design's `current` says whether the page's own level is the last of the breadcrumbs, whatever the core marks hidden by its
  // setting for the page's type. Left out, a page right under the start page has no breadcrumbs.
  const underStart = [{ name: 'Home', href: '/' }, { name: 'Guides', href: '/guides/', hidden: true }];
  assert.doesNotMatch(page('::breadcrumbs', { breadcrumbs: underStart, design: testDesign({ breadcrumbs: { current: false } }) }), /kz-breadcrumbs/);
  assert.doesNotMatch(page('::breadcrumbs', { breadcrumbs: underStart.map(({ hidden, ...level }) => level), design: testDesign({ breadcrumbs: { current: false } }) }), /kz-breadcrumbs/);
  // Shown, the page's own level counts: two levels, the core's hidden mark or not.
  assert.match(page('::breadcrumbs', { breadcrumbs: underStart, design: testDesign({ breadcrumbs: { current: true } }) }), /data-konzilo-current="true".*<span aria-current="page">Guides<\/span>/s);
  // The site's name as the first step, by the design, and the site's word for the breadcrumbs.
  assert.match(page('::breadcrumbs', { design: testDesign({ breadcrumbs: { home: 'name' } }), language: 'sv-SE' }), /aria-label="Brödsmulor".*<span class="kz-breadcrumbs-label">Example Gardens<\/span>/s);
  assert.equal(page('::breadcrumbs', { breadcrumbs: [], design: testDesign() }).includes('kz-breadcrumbs'), false, 'the start page has no breadcrumbs');
  assert.equal(page('::breadcrumbs', { design: testDesign({ breadcrumbs: { show: false } }) }).includes('kz-breadcrumbs'), false, 'a design with its breadcrumbs off');
});

test('the page\'s context: designPage keeps it on Astro.locals, a component without it throws naming the call, and the site\'s own words go before the core\'s', () => {
  const Astro = { locals: {} };
  const ctx = designPage(Astro, { design: testDesign(), title: 'T', texts: { search: { submit: 'Sök' }, components: { topics: 'Ämne' } }, taxonomies: { solutions: 'Solution' } });
  assert.equal(contextOf(Astro), ctx);
  assert.equal(ctx.words.search, 'Sök');
  assert.equal(ctx.words.taxonomies.topics, 'Ämne');
  assert.equal(ctx.words.taxonomies.category, 'Category');
  assert.equal(ctx.words.taxonomies.solutions, 'Solution');
  assert.deepEqual([ctx.id('tabs'), ctx.id('tabs'), ctx.id('toc')], ['tabs-1', 'tabs-2', 'toc-1']);
  assert.throws(() => contextOf({ locals: {} }), /did not call designPage\(Astro, /);
  assert.throws(() => designPage(Astro, { title: 'T' }), /needs the site's design as `design`/);
});

test('the components draw what the renderer draws, with the page\'s context from Astro.locals and the mark on their root', async () => {
  const locals = {};
  designPage({ locals }, { design: testDesign({ hero: { picture: 'end' } }), title: 'Planning a garden', breadcrumbs: LEVELS });
  const { content } = treeOf(md`:::cards

### One

:::`);
  const html = await render('directives/Cards', { content, 'data-konzilo-block': '3' }, undefined, { locals });
  assert.equal(html.trim(), '<div data-konzilo-block="3" class="kz-card-grid kz-cards"><article class="kz-card"><h3 class="kz-card-heading" data-konzilo-type="heading-5" id="one">One</h3></article></div>');
  assert.doesNotMatch(html, /content=/);
  const section = treeOf(md`:::section

## Head

Body text.

:::`);
  // A section asks the core for the slot of each block of its body, here the paragraph after the heading, and draws it as
  // the slot holds it.
  const drawn = await render('directives/Section', { content: section.content, surface: 'raised' }, { default: '<h2 id="head">Head</h2>\n<p>Body text.</p>', 'block-0': '<h2 id="head">Not asked for</h2>', 'block-1': '<p>Body text, as the core drew it.</p>' }, { locals });
  assert.equal(drawn.trim(), '<section class="kz-band kz-section" data-konzilo-surface="raised"><div class="kz-band-content"><header class="kz-section-head"><hgroup class="kz-heading-group"><h2 class="kz-heading-group-heading" data-konzilo-type="heading-2" id="head">Head</h2></hgroup></header><div class="kz-section-body kz-body-text"><p>Body text, as the core drew it.</p></div></div></section>');
  // The place the core hands a component where the part around it says one is no attribute of its own, and changes
  // nothing it draws itself.
  const told = await render('directives/Section', { content: section.content, surface: 'raised', place: { within: ['tabs'] } }, { 'block-1': '<p>Body text, as the core drew it.</p>' }, { locals });
  assert.equal(told, drawn);
  assert.equal((await render('directives/Eyebrow', { content: treeOf('::eyebrow[A label]').content, place: 'across' }, undefined, { locals })).trim(), '<p data-konzilo-type="label">A label</p>');
  // An item's form through its slot, as the core drew it.
  const tabs = treeOf(md`::::tabs

### One

::form{name="contact"}

### Two

::::`);
  assert.match(await render('directives/Tabs', { content: tabs.content }, { 'block-1': '<form class="kz-form"></form>' }, { locals }), /<summary class="kz-tabs-tab">One<\/summary><div class="kz-tabs-panel"><form class="kz-form"><\/form><\/div>/);
  assert.match(await render('directives/Breadcrumbs', {}, undefined, { locals }), /<nav class="kz-breadcrumbs"/);
  const eyebrow = treeOf('::eyebrow[A *label*]');
  assert.equal((await render('directives/Eyebrow', { content: eyebrow.content }, undefined, { locals })).trim(), '<p data-konzilo-type="label">A <em>label</em></p>');
  await assert.rejects(render('directives/Small', { content: treeOf('::small[x]').content }, undefined, { locals: {} }), /designPage/);
});

test('a page\'s bodies keep their ids unique across the parts, however many there are', () => {
  const markdown = md`:::tabs

Label

### A

:::

:::tabs

Label

### B

:::

:::list{type="logos"}

Label

- ![L](/l.svg)

:::

:::list{type="logos"}

Label

- ![L](/l.svg)

:::`;
  const ctx = pageContext({ design: testDesign(), title: 'T' });
  const html = renderBody(bodyHtml(markdown), ctx);
  assert.deepEqual(ids(html).filter((id) => /^(tabs|logos)-/.test(id)), ['tabs-1', 'tabs-2', 'logos-1', 'logos-2']);
});

test('a band in a further colour stands on its own plate, whether the design has that colour or not', () => {
  const warnings = [];
  const warn = (message) => warnings.push(message);
  // The default design has no third brand colour, whose values are then the primary's.
  for (const rank of ['secondary', 'tertiary']) {
    assert.match(page(`:::section{surface="brand-${rank}"}\n\n## Plans\n\nWords.\n\n:::`, { warn }), new RegExp(`^<section class="kz-band kz-section" data-konzilo-surface="brand-${rank}">`));
    assert.match(page(`::::hero{surface="accent-${rank}"}\n\nWords.\n\n::::`, { warn }), new RegExp(`^<section class="kz-band kz-hero" data-konzilo-surface="accent-${rank}"`));
  }
  assert.deepEqual(warnings, []);
  for (const name of ['hero', 'section']) for (const kind of ['tint', 'brand', 'accent']) for (const rank of ['secondary', 'tertiary'])
    assert.ok(components[name].attributes.surface.values.includes(`${kind}-${rank}`), `${name} ${kind}-${rank}`);
});
