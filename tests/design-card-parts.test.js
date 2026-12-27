// The cards a site's templates draw of its own fields (src/astro/page-parts/CardGrid.astro and Card.astro): the core's
// own cards, in the core's own grid, so that whatever a design says of cards holds for them too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown, testDesign } from './lib/design.js';
import { render } from './lib/astro-component.js';
import { iconHtml } from '../src/design/directives/icons.js';
import { designPage } from '../src/design/render/context.js';
import { masterWidths, seriesPicture } from '../src/design/images.js';
import { actionsList } from '../src/design/render/parts.js';
import { teaserCard } from '../src/design/render/teasers.js';

const page = (options = {}) => {
  const locals = {};
  designPage({ locals }, { design: testDesign(), title: 'Contact', warn: () => {}, ...options });
  return { locals };
};
const draw = async (name, props, slots, options) => (await render(`page-parts/${name}`, props, slots, page(options))).trim();

test('a card that leads somewhere is the core\'s own card of a post, its heading with an id only where the template gives one', async () => {
  const core = teaserCard({ href: '/offices/leeds/', headline: 'Leeds & around', text: 'By the canal.', label: 'Head office', picture: null, terms: {} });
  assert.equal(await draw('Card', { eyebrow: 'Head office', heading: 'Leeds & around', href: '/offices/leeds/', text: 'By the canal.' }), core);
  assert.equal(await draw('Card', { eyebrow: 'Head office', heading: 'Leeds & around', href: '/offices/leeds/', text: 'By the canal.', headingId: 'leeds' }), core.replace('"heading-5">', '"heading-5" id="leeds">'));
});

// What a part warns of as it draws.
const warnedBy = async (name, props, slots) => {
  const warned = [];
  return { html: await draw(name, props, slots, { warn: (message) => warned.push(message) }), warned };
};

const contactsOf = async (contacts) => /<ul class="kz-card-contacts" data-konzilo-type="small">(.*?)<\/ul>/s.exec(await draw('Card', { heading: 'Leeds', contacts }))?.[1].replace(/>\n\s*</g, '><');
const icon = (name) => iconHtml(name).replace(/>\n\s*</g, '><');

test('a card\'s contacts are the list a person\'s card has: a number, an address for mail and a postal address, each a link where it is one', async () => {
  // As a :::cards of people draws the same two.
  const people = renderMarkdown(':::cards{type="people"}\n\n### Ada\n\n[+44 113 496 0000](tel:+441134960000)\n\n[leeds@gardens.example](mailto:leeds@gardens.example)\n\n:::').replace(/>\n\s*</g, '><');
  const own = await contactsOf([{ telephone: '+44 113 496 0000' }, { email: 'leeds@gardens.example' }]);
  assert.ok(people.includes(own), own);
  assert.equal(await contactsOf([{ address: ['12 Canal Street', 'Leeds LS1 4AP'] }]), `<li><span class="kz-card-contact">${icon('map-pin')}<span>12 Canal Street<br>Leeds LS1 4AP</span></span></li>`);
  assert.equal(await contactsOf([{ address: '12 Canal Street\nLeeds LS1 4AP', href: 'https://maps.example/leeds' }]), `<li><a class="kz-card-contact" href="https://maps.example/leeds">${icon('map-pin')}<span>12 Canal Street<br>Leeds LS1 4AP</span></a></li>`);
  assert.equal(await contactsOf([{ telephone: '+44 113 496 0000', href: 'https://chat.example/leeds' }]), `<li><a class="kz-card-contact" href="https://chat.example/leeds">${icon('phone')}<span>+44 113 496 0000</span></a></li>`);
});

test('a contact\'s number is called as it is dialled from abroad where it says how, a template may say where it leads, and what is no number is no link', async () => {
  const hrefs = async (telephone, href) => /href="([^"]*)"/.exec(await contactsOf([{ telephone, href }]))?.[1];
  assert.equal(await hrefs('+46 (0)31-390 06 00'), 'tel:+46313900600');
  assert.equal(await hrefs('031-390 06 00'), 'tel:0313900600');
  assert.equal(await hrefs('031-390 06 00', 'tel:+46313900600'), 'tel:+46313900600');
  assert.equal(await hrefs('0046 (0)31 390 06 00'), 'tel:0046313900600');
  // A field with two numbers is no number: the most digits one has are fifteen.
  for (const two of ['0113 496 0000 / 0113 496 0001', '+44 113 496 0000 – 0005']) assert.equal(await contactsOf([{ telephone: two }]), `<li><span class="kz-card-contact">${icon('phone')}<span>${two}</span></span></li>`);
  assert.equal(await hrefs('+123 456 789 012 345'), 'tel:+123456789012345');
  assert.equal(await contactsOf([{ telephone: 'By appointment' }]), `<li><span class="kz-card-contact">${icon('phone')}<span>By appointment</span></span></li>`);
  assert.equal(await contactsOf([{ email: 'leeds at gardens' }]), `<li><span class="kz-card-contact">${icon('mail')}<span>leeds at gardens</span></span></li>`);
});

test('a contact has a note of its own after it, and one with no words is left out', async () => {
  assert.equal(await contactsOf([{ telephone: '+31 10 123 45 67', note: 'By way of our switchboard & Leeds' }]),
    `<li><a href="tel:+31101234567">${icon('phone')}+31 10 123 45 67</a> <span class="kz-card-contact-note">By way of our switchboard &amp; Leeds</span></li>`);
  assert.equal(await contactsOf([{ telephone: '' }, { email: undefined }, { address: ['', ' '] }]), undefined);
  assert.equal(await contactsOf([{ telephone: '', note: 'Nobody answers' }, { email: 'leeds@gardens.example' }]), `<li><a href="mailto:leeds@gardens.example">${icon('mail')}leeds@<wbr>gardens<wbr>.example</a></li>`);
});

test('no field an editor leaves empty or fills in stops a build: a contact, an action or a list of them left out is none, and a contact of several kinds is each of them', async () => {
  const mail = `<li><a href="mailto:leeds@gardens.example">${icon('mail')}leeds@<wbr>gardens<wbr>.example</a></li>`;
  assert.equal(await contactsOf([undefined, null, false, '', { email: 'leeds@gardens.example' }]), mail);
  for (const none of [undefined, null, []]) assert.equal(await draw('Card', { heading: 'Leeds', contacts: none, actions: none }), '<article class="kz-card"><h3 class="kz-card-heading" data-konzilo-type="heading-5">Leeds</h3></article>');
  assert.equal(await draw('Actions', { links: null }), '');
  assert.equal(await contactsOf([{ telephone: undefined, email: 'leeds@gardens.example' }]), mail);
  assert.equal(await contactsOf([{ telephone: '112', email: 'leeds@gardens.example' }]), `<li><a href="tel:112">${icon('phone')}112</a></li>${mail}`);
});

test('a contact a template writes wrong is refused by its names, whether its fields are filled in or not, and left out with a warning where it is no contact', async () => {
  for (const words of ['112', '', undefined]) await assert.rejects(contactsOf([{ phone: words }]), /A card's contact is a `telephone`, an `email` or an `address`, .*and this one has `phone`/);
  // A template that spreads a field it has filled in, or hands on the field itself, has these by what an editor writes.
  for (const [contact, said] of [['112', /the contact "112" of the card "Leeds".*left out/], [{ note: 'Nobody answers' }, /the contact with the note "Nobody answers" of the card "Leeds".*left out/]]) {
    const { html, warned } = await warnedBy('Card', { heading: 'Leeds', contacts: [contact, {}] });
    assert.equal(html, await draw('Card', { heading: 'Leeds' }));
    assert.equal(warned.length, 1);
    assert.match(warned[0], said);
  }
  // One place to lead to, or one note, says nothing of which of two it is for.
  for (const rest of [{ note: 'Weekdays' }, { href: '/leeds/' }]) await assert.rejects(contactsOf([{ telephone: '112', email: undefined, ...rest }]), /give each a contact of its own/);
});

test('a card\'s actions stand last in it, as a list of actions, and what its slot holds stands under its lines of text', async () => {
  const html = await draw('Card', { heading: 'Leeds', text: ['By the canal.', '', 'Open on weekdays'], contacts: [{ telephone: '112' }], actions: [{ label: 'Book a visit', href: '/visit/' }] }, { default: ' <p>See <a href="/map/">the map</a>.</p><ul><li>One</li></ul><p class="own">Mine</p> ' });
  assert.equal(html.replace(/<ul class="kz-card-contacts".*?<\/ul>/s, '[contacts]'), [
    '<article class="kz-card"><h3 class="kz-card-heading" data-konzilo-type="heading-5">Leeds</h3>',
    '<p class="kz-card-text" data-konzilo-type="small">By the canal.</p><p class="kz-card-text" data-konzilo-type="small">Open on weekdays</p>',
    '<p class="kz-card-text" data-konzilo-type="small">See <a href="/map/">the map</a>.</p><ul><li>One</li></ul><p class="own">Mine</p>',
    '[contacts]',
    `${actionsList([{ label: 'Book a visit', href: '/visit/' }])}</article>`,
  ].join(''));
});

test('a card with a link or a control besides its heading\'s link leads nowhere as a whole: its heading is an ordinary link, and it stands on no plate', async () => {
  const plain = '<h3 class="kz-card-heading" data-konzilo-type="heading-5"><a href="/leeds/">Leeds</a></h3>';
  for (const [props, slots] of [[{ contacts: [{ email: 'leeds@gardens.example' }] }], [{ actions: [{ label: 'Book', href: '/visit/' }] }], [{}, { default: '<p><a href="/map/">Map</a></p>' }],
    ...['<button type="button">Copy</button>', '<details><summary>Hours</summary>9 to 5</details>', '<input name="q">', '<select><option>1</option></select>', '<textarea></textarea>', '<iframe src="/map/"></iframe>', '<video controls></video>', '<audio controls></audio>'].map((control) => [{}, { default: control }])]) {
    const html = await draw('Card', { heading: 'Leeds', href: '/leeds/', ...props }, slots);
    assert.ok(html.startsWith(`<article class="kz-card">${plain}`), html);
  }
  // A postal address that is no link leaves the card one.
  assert.match(await draw('Card', { heading: 'Leeds', href: '/leeds/', contacts: [{ address: 'Leeds LS1 4AP' }], actions: [{ label: 'No address' }] }), /^<article class="kz-card" data-konzilo-surface="raised">.*<a class="kz-card-link" href="\/leeds\/">Leeds<\/a>/);
});

test('a card\'s heading is of the level it is given, its id its own, and any attribute besides goes on the card', async () => {
  assert.equal(await draw('Card', { heading: 'Leeds', level: 2, headingId: 'our-leeds', class: 'office', id: 'leeds-card', 'data-konzilo-block': '2.1' }),
    '<article class="kz-card office" id="leeds-card" data-konzilo-block="2.1"><h2 class="kz-card-heading" data-konzilo-type="heading-5" id="our-leeds">Leeds</h2></article>');
  assert.match(await draw('Card', { heading: 'Leeds', level: 9 }), /^<article class="kz-card"><h6 /);
  for (const none of [null, 'x', undefined]) assert.match(await draw('Card', { heading: 'Leeds', level: none }), /^<article class="kz-card"><h3 /);
  assert.equal(await draw('Card', { text: 'Words alone.' }), '<article class="kz-card"><p class="kz-card-text" data-konzilo-type="small">Words alone.</p></article>');
});

const HARBOUR = { src: { name: 'harbour', width: 1600, height: 900 }, alt: 'The harbour', focalPoint: { x: 0.5, y: 0.5 } };
const imageOf = (html) => /<img [^>]*>/.exec(html)?.[0];
const sizesOf = (picture) => `sizes="${picture.sizes}"`;

test('a card\'s picture is made in the widths of the widest a card is drawn, cropped as every card\'s, and never without a word of its alternative text', async () => {
  const drawn = seriesPicture(testDesign(), 2, { ratio: 16 / 9 });
  const image = imageOf(await draw('Card', { heading: 'Leeds', image: HARBOUR }));
  assert.match(image, /^<img class="kz-card-picture" src="\/_astro\/harbour\.webp" srcset="[^"]+" sizes="[^"]+" width="\d+" height="\d+" alt="The harbour" loading="lazy" decoding="async">$/);
  assert.ok(image.includes(sizesOf(drawn)), image);
  for (const width of masterWidths(drawn.widths, 1600)) assert.ok(image.includes(`harbour_${width}.webp ${width}w`), `${width}`);
  assert.equal(imageOf(await draw('Card', { heading: 'Leeds', image: { src: '/pictures/leeds.svg', alt: '' } })), '<img class="kz-card-picture" src="/pictures/leeds.svg" alt>');
  assert.equal(imageOf(await draw('Card', { heading: 'Leeds', image: undefined })), undefined);
  await assert.rejects(draw('Card', { heading: 'Leeds', image: { src: HARBOUR.src } }), /alternative text/);
});

test('a card of a post is the core\'s own of it, but for what the template says otherwise', async () => {
  const post = { url: '/articles/soil/', entry: { id: 'soil', collection: 'articles', data: { title: 'Know your soil', eyebrow: 'Guides', excerpt: 'Clay, sand or silt.', image: HARBOUR } } };
  const teaser = (rest) => ({ href: '/articles/soil/', headline: 'Know your soil', text: 'Clay, sand or silt.', label: 'Guides', picture: null, terms: {}, ...rest });
  assert.equal(await draw('Card', { post, image: null }), teaserCard(teaser()));
  assert.match(imageOf(await draw('Card', { post })), /harbour/);
  // A post's own image with no word for it only decorates, as in the core's lists.
  const { alt, ...silent } = HARBOUR;
  assert.match(imageOf(await draw('Card', { post: { ...post, entry: { ...post.entry, data: { ...post.entry.data, image: silent } } } })), / alt loading/);
  assert.equal(await draw('Card', { post, image: null, eyebrow: 'Read this first', heading: 'Soil', text: '', level: 4, headingId: 'soil' }),
    teaserCard(teaser({ label: 'Read this first', headline: 'Soil', text: '' })).replace(/h3/g, 'h4').replace('"heading-5"', '"heading-5" id="soil"'));
  assert.equal(await draw('Card', { post: { ...post, url: null }, image: null }), teaserCard(teaser({ href: null })));
});

test('a grid of cards is the core\'s own series, its columns by their number, and nothing where it holds nothing', async () => {
  const [own, core] = [await draw('Card', { heading: 'Leeds' }), teaserCard({ href: '/a/', headline: 'A', text: '', terms: {} })];
  assert.equal(await draw('CardGrid', {}, { default: `\n  ${own}\n  ${core}\n` }), `<div class="kz-card-grid kz-cards">${own}\n  ${core}</div>`);
  assert.equal(await draw('CardGrid', { class: 'offices', id: 'offices', 'data-konzilo-block': '3' }, { default: own }), `<div class="kz-card-grid kz-cards offices" id="offices" data-konzilo-block="3">${own}</div>`);
  assert.equal(await draw('CardGrid', { 'data-konzilo-block': '3' }, { default: '\n ' }), '');
});

test('a grid gives each card\'s picture the size its number of cards draws it at, in the place it is told it stands in', async () => {
  const card = await draw('Card', { heading: 'Leeds', image: HARBOUR });
  const plain = await draw('Card', { heading: 'York' });
  const ratio = Number(/width="(\d+)"/.exec(card)[1]) / Number(/height="(\d+)"/.exec(card)[1]);
  for (const [place, options] of [[undefined, {}], ['narrow', { place: 'narrow' }], [{ accordion: 'across' }, { place: { accordion: 'across' } }], [{ within: ['tabs'] }, { within: ['tabs'] }]]) {
    for (const count of [2, 3, 4]) {
      const html = await draw('CardGrid', { place }, { default: [card, ...Array(count - 1).fill(plain)].join('') });
      assert.ok(imageOf(html).includes(sizesOf(seriesPicture(testDesign(), count, { ratio, ...options }))), `${JSON.stringify(place)}, ${count}: ${imageOf(html)}`);
      assert.doesNotMatch(html, /place/);
    }
  }
  // Within a section of the template's, which knows its own layout, each takes the size it has there.
  const grid = await draw('CardGrid', {}, { default: card + plain + plain });
  assert.ok(imageOf(await draw('Section', { heading: 'Offices', align: 'center' }, { default: grid })).includes(sizesOf(seriesPicture(testDesign(), 3, { ratio, place: 'narrow' }))));
});

test('a grid told of a place that is none of Konzilo\'s says so and takes the widest', async () => {
  const warned = [];
  const card = await draw('Card', { heading: 'Leeds', image: HARBOUR });
  const html = await draw('CardGrid', { place: 'attic' }, { default: card }, { warn: (message) => warned.push(message) });
  assert.equal(html, await draw('CardGrid', {}, { default: card }));
  assert.equal(warned.length, 1);
  assert.match(warned[0], /"attic"/);
});

test('an address a browser would run as code is none, and the page says so: a card\'s, a contact\'s, an action\'s and a picture\'s', async () => {
  const code = ' java\tScript:alert(1)';
  const heading = '<article class="kz-card"><h3 class="kz-card-heading" data-konzilo-type="heading-5">Leeds</h3>';
  for (const [props, html] of [
    [{ href: code }, `${heading}</article>`],
    [{ actions: [{ label: 'Book a visit', href: code }] }, `${heading}</article>`],
    [{ image: { src: code, alt: '' } }, `${heading}</article>`],
    [{ contacts: [{ address: 'Leeds', href: code }] }, `${heading}<ul class="kz-card-contacts" data-konzilo-type="small"><li><span class="kz-card-contact">${icon('map-pin')}<span>Leeds</span></span></li></ul></article>`],
    // A number leads to itself then, as it does with no address.
    [{ contacts: [{ telephone: '112', href: code }] }, `${heading}<ul class="kz-card-contacts" data-konzilo-type="small"><li><a href="tel:112">${icon('phone')}112</a></li></ul></article>`],
  ]) {
    const drawn = await warnedBy('Card', { heading: 'Leeds', ...props });
    assert.equal(drawn.html.replace(/>\n\s*</g, '><'), html);
    assert.equal(drawn.warned.length, 1, JSON.stringify(props));
    assert.match(drawn.warned[0], /java\\tScript:alert\(1\).*code/);
  }
  for (const [name, props] of [['Actions', { links: [{ label: 'Book a visit', href: code }] }], ['Section', { heading: 'Leeds', actions: [{ label: 'Book a visit', href: code }] }]]) {
    const { html, warned } = await warnedBy(name, props);
    assert.doesNotMatch(html, /href/);
    assert.match(warned.join(), /the action "Book a visit"/);
  }
});

test('a card with nothing in it is not drawn, and a grid of such cards neither', async () => {
  for (const props of [{}, { post: undefined }, { heading: '', eyebrow: '', text: ['', undefined], contacts: [{ telephone: '' }], actions: [{ label: 'Book' }], image: null, class: 'office' }, { heading: ' ' }]) {
    assert.equal(await draw('Card', props), '', JSON.stringify(props));
  }
  assert.equal(await draw('CardGrid', {}, { default: `${await draw('Card', {})}\n` }), '');
});

test('a card that leads somewhere and has no heading to hold the link says so', async () => {
  for (const heading of [undefined, ' ']) {
    const { html, warned } = await warnedBy('Card', { heading, text: 'By the canal.', href: '/leeds/' });
    assert.equal(html, '<article class="kz-card"><p class="kz-card-text" data-konzilo-type="small">By the canal.</p></article>');
    assert.equal(warned.length, 1);
    assert.match(warned[0], /"\/leeds\/".*no heading/);
  }
});

test('a card\'s ground and its kind are the design\'s, not the template\'s', async () => {
  const plain = await draw('Card', { heading: 'Leeds', href: '/leeds/' });
  assert.match(plain, /data-konzilo-surface="raised"/);
  assert.equal(await draw('Card', { heading: 'Leeds', href: '/leeds/', surface: undefined, variant: undefined }), plain);
  for (const props of [{ surface: 'tint' }, { variant: 'person' }]) {
    const { html, warned } = await warnedBy('Card', { heading: 'Leeds', href: '/leeds/', ...props });
    assert.equal(html, plain);
    assert.match(warned.join(), new RegExp(`no ${Object.keys(props)[0]}`));
  }
});
