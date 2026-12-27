// The styles of what Konzilo writes on every site (src/design/css/core.css), against the names a site is told of and
// against the fixture the drawn tests measure them on (tests/design/core-markup.test.js): fragments of a built site,
// with made-up content.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generate, parse, walk } from 'css-tree';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../src/design/css/core.css');
const modal = read('../src/astro/modal.css');
const fixture = read('design/fixtures/built-page.html');

// Every class of the core's docs/site-design.md, with a name in angle brackets filled in.
const CLASSES = `
  kz-gallery kz-math
  kz-lightbox-open kz-modal kz-modal-close kz-lightbox kz-lightbox-strip kz-lightbox-step kz-lightbox-previous kz-lightbox-next kz-lightbox-place
  kz-embed kz-embed-no-script kz-embed-question kz-embed-storage kz-embed-allow
  kz-form kz-form-preview kz-form-fields kz-form-field kz-form-required kz-form-choice kz-form-help kz-form-problem kz-form-outcome kz-form-send kz-form-trap
  kz-form-checkbox kz-form-acceptance
  kz-form-sent kz-form-invalid kz-form-too-many kz-form-refused kz-form-unavailable
  kz-consent kz-consent-banner kz-consent-text kz-consent-title kz-consent-buttons kz-consent-choice kz-consent-secondary kz-consent-close kz-consent-dialog kz-consent-head kz-consent-introduction kz-consent-category kz-consent-category-name kz-consent-description kz-consent-count kz-consent-always kz-consent-row kz-consent-switch kz-consent-services kz-consent-service kz-consent-service-name kz-consent-facts kz-consent-policies kz-consent-controls
  kz-declaration kz-declaration-consent kz-declaration-no-script kz-declaration-none kz-declaration-services kz-declaration-revised kz-declaration-category kz-declaration-service kz-declaration-departures
  kz-search-box kz-search kz-search-preview kz-search-status kz-search-message kz-search-results kz-search-result kz-search-about kz-search-type kz-search-snippet kz-search-pages
  kz-declaration-choice kz-pager kz-pager-gap kz-pager-previous kz-pager-next
`.trim().split(/\s+/);
// A kind of field that takes the look of every field.
const PLAIN = ['kz-form-text', 'kz-form-email', 'kz-form-tel', 'kz-form-select', 'kz-form-textarea', 'kz-form-radio', 'kz-form-checkboxes'];
// Written by the core's script, or by a component that no page of the fixture has.
const ELSEWHERE = ['kz-consent-controls'];

test('every class a site is told of has a rule, and the drawn tests\' fixture holds it', () => {
  const styled = css + modal;
  for (const name of CLASSES) assert.ok(new RegExp(`\\.${name}(?![\\w-])`).test(styled), `no rule for ${name}`);
  const inFixture = new Set([...fixture.matchAll(/class="([^"]+)"/g)].flatMap((match) => match[1].split(/\s+/)));
  for (const name of [...CLASSES, ...PLAIN].filter((one) => !ELSEWHERE.includes(one))) assert.ok(inFixture.has(name), `the fixture lacks ${name}`);
});

test('the fixture holds nothing but made-up content', () => {
  assert.doesNotMatch(fixture, /youtube|vimeo|google|\/_astro\/|northern valley/i);
  assert.match(fixture, /data-konzilo-form="\{\}"/);
});

test('the fixture marks a link to the site\'s policies as the core\'s consent does, and no link in body text', () => {
  // The core (src/consent/markup.js, policyLink()) marks each such link in the banner, the dialog, a placeholder and the
  // declaration with the link type, so that its script can give a page it does not build the right address.
  const consent = fixture.split('\n').filter((line) => /kz-(consent|embed-storage|declaration)/.test(line)).join('\n');
  const links = [...consent.matchAll(/<a href="\/pages\/(privacy|cookie)-policy\/"([^>]*)>/g)];
  assert.ok(links.length >= 6, `only ${links.length} links to a policy in the consent's markup`);
  for (const [link, kind, rest] of links) assert.equal(rest, ` data-konzilo-consent-policy="${kind}-policy"`, link);
  assert.match(fixture, /<a href="\/pages\/privacy-policy\/">a page of the site<\/a>/);
});

// Its lengths are in rem and em, a formula's too: Temml's lengths in ex are written in em, at STIX Two Math's x-height
// (tests/design/formulas.test.js measures it in each engine).
test('core.css writes no length in ex', () => {
  const found = [];
  walk(parse(css, { positions: true }), { visit: 'Declaration', enter(declaration) {
    walk(declaration.value, (node) => { if (node.type === 'Dimension' && node.unit.toLowerCase() === 'ex') found.push(`line ${declaration.loc.start.line}: ${declaration.property}: ${generate(declaration.value)}`); });
  } });
  assert.deepEqual(found, []);
});
