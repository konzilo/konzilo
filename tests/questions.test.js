// Questions and answers in a body (ADR 0090): a component whose declaration says that it
// holds them, as Konzilo's accordion does, `questions: true`, gives the page's structured data a Question for each of its items
// where every item's heading ends in a question mark, the rule Konzilo Design draws them by. Its
// items are each heading at the level of its first, with the blocks after it up to the next; what
// stands before the first heading belongs to no item. The page node then is an FAQPage beside
// its own type, and the questions follow whatever else it is about.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { headTags } from '../src/astro/search-and-sharing.js';
import { questionsMark, withDrawnQuestions } from '../src/astro/drawn-questions.js';
import { graphScript, structuredData } from '../src/astro/structured-data.js';
import { isQuestion } from '../src/format/questions.js';
import { siteDescription } from '../src/site-description.js';

const ORIGIN = 'https://www.example.com';
const PAGE = `${ORIGIN}/questions/`;

const answers = { label: 'Answers', form: 'container', body: 'blocks', questions: true };
const panel = { label: 'Panel', form: 'container', body: 'blocks' };
const declared = (components) => ({
  language: 'en_GB',
  images: { smallestWidth: 1, displayWidth: 1 },
  types: { page: { collection: 'pages', address: '/{slug}/', elements: ['paragraph', 'heading', 'list'] } },
  components,
});
const site = siteDescription(declared({ 'site-answers': answers, 'site-panel': panel }));

// The page node of a page whose body is `body`, on the site `of`, its structured data type `schema`.
async function pageNode(body, { of = site, schema = 'WebPage' } = {}) {
  const entry = { id: 'questions', collection: 'pages', body, data: { title: 'Questions' } };
  const tags = await headTags(
    { entry, path: '/questions/', settings: { title: 'The Quiet Lantern', search: { separator: '–', types: { page: { schema } } } }, site: of, origin: ORIGIN, locale: 'en_GB', languageTag: 'en-GB' },
    { getImage: () => assert.fail('no image to make'), getEntries: async () => [] },
  );
  return JSON.parse(tags.at(-1).text)['@graph'].find((node) => node['@id'] === `${PAGE}#webpage`);
}

const question = (name, text) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } });

const twoQuestions = [
  ':::accordion',
  'What stands before the first heading is no answer.',
  '',
  '## <a id="why"></a>Why are the *lanterns* lit?',
  '',
  'They light the [harbour](https://example.org/harbour) at `dusk`.',
  '',
  '- For the boats',
  '- For the keepers',
  '',
  '### A heading of its own',
  '',
  'Still the first answer.',
  '',
  '## Who lights them？',
  '',
  'The keeper does.',
  ':::',
].join('\n');

describe('a body\'s questions and answers', () => {
  test('give the page node FAQPage beside its own type and one Question per item, the blocks before its first heading in no answer', async () => {
    const node = await pageNode(`Some words first.\n\n${twoQuestions}\n\nSome words after.\n`, { schema: 'AboutPage' });
    assert.deepEqual(node['@type'], ['AboutPage', 'FAQPage']);
    assert.deepEqual(node.mainEntity, [
      question('Why are the lanterns lit?', 'They light the harbour at dusk.\n\nFor the boats\nFor the keepers\n\nA heading of its own\n\nStill the first answer.'),
      question('Who lights them？', 'The keeper does.'),
    ]);
  });

  test('give none where one item\'s heading is no question, nor for a component not declared to hold them', async () => {
    const statement = twoQuestions.replace('## Who lights them？', '## The keeper');
    assert.equal((await pageNode(statement))['@type'], 'WebPage');
    assert.equal((await pageNode(statement)).mainEntity, undefined);
    assert.equal((await pageNode(twoQuestions.replaceAll(':::accordion', ':::site-panel')))['@type'], 'WebPage');
    assert.equal((await pageNode('## Why?\n\nNo component holds this.\n'))['@type'], 'WebPage');
  });

  test('count a declared component inside another, and two on a page give one list', async () => {
    const nested = ['::::site-panel', twoQuestions, '::::', '',':::accordion', '## Where?', '', 'On the quay.', ':::'].join('\n');
    const node = await pageNode(nested);
    assert.deepEqual(node['@type'], ['WebPage', 'FAQPage']);
    assert.deepEqual(node.mainEntity.map(({ name }) => name), ['Why are the lanterns lit?', 'Who lights them？', 'Where?']);
  });

  test('count a declared component inside another\'s answer once, as part of that answer', async () => {
    const inner = [':::accordion', '## How long do they burn?', '', 'Till dawn.', ':::'].join('\n');
    const outer = ['::::accordion', '## What do the keepers do?', '', 'They tend the lamps.', '', inner, '::::'].join('\n');
    const node = await pageNode(outer);
    assert.deepEqual(node.mainEntity, [question('What do the keepers do?', 'They tend the lamps.\n\nHow long do they burn?\n\nTill dawn.')]);
    // An outer one that holds no questions leaves the inner one its own.
    const statement = outer.replace('## What do the keepers do?', '## The keepers');
    assert.deepEqual((await pageNode(statement)).mainEntity, [question('How long do they burn?', 'Till dawn.')]);
  });

  test('take a question mark of each script the design knows, and nothing else, as a question', () => {
    for (const text of ['Why?', 'Why？', 'لماذا؟', ' Why? ']) assert.equal(isQuestion(text), true, text);
    for (const text of ['Why', 'Why?!', '¿Por qué', '']) assert.equal(isQuestion(text), false, text);
  });

  test('a page whose body holds none of them is the page it was', async () => {
    const node = await pageNode('Plain words.\n');
    assert.deepEqual(node, { '@type': 'WebPage', '@id': `${PAGE}#webpage`, url: PAGE, name: 'Questions – The Quiet Lantern', isPartOf: { '@id': `${ORIGIN}/#website` }, inLanguage: 'en-GB' });
  });
});

describe('the graph writer', () => {
  const base = { page: { title: 'Lighthouse keeper', schema: 'WebPage' }, url: PAGE, origin: ORIGIN, languageTag: 'en-GB', siteTitle: 'The Quiet Lantern' };
  const asked = [{ name: 'Why apply?', answer: 'For the light.' }];

  // A page about something else already, as a job posting's, keeps it first.
  test('makes the page\'s main entity a list where it has one already, that entity first, then the questions', () => {
    const job = { '@type': 'JobPosting', '@id': `${PAGE}#jobposting`, title: 'Lighthouse keeper' };
    const graph = structuredData({ ...base, mainEntity: job, questions: asked });
    const node = graph['@graph'].find((one) => one['@id'] === `${PAGE}#webpage`);
    assert.deepEqual(node['@type'], ['WebPage', 'FAQPage']);
    assert.deepEqual(node.mainEntity, [{ '@id': `${PAGE}#jobposting` }, question('Why apply?', 'For the light.')]);
    assert.ok(graph['@graph'].some((one) => one['@id'] === `${PAGE}#jobposting`));
    const alone = structuredData({ ...base, mainEntity: job })['@graph'].find((one) => one['@id'] === `${PAGE}#webpage`);
    assert.deepEqual(alone.mainEntity, { '@id': `${PAGE}#jobposting` });
    assert.equal(alone['@type'], 'WebPage');
  });
});

describe('a component\'s declaration', () => {
  test('says that it holds questions and answers by questions: true, a container\'s alone', () => {
    assert.equal(site.components.accordion.questions, true, 'Konzilo\'s own');
    assert.equal(site.components['site-answers'].questions, true);
    assert.equal(site.components['site-panel'].questions, undefined);
    assert.throws(() => siteDescription(declared({ 'site-answers': { ...answers, questions: 'yes' } })), /components\.site-answers\.questions: must be true or false/);
    assert.throws(() => siteDescription(declared({ 'site-label': { label: 'Label', form: 'leaf', body: 'text', questions: true } })), /components\.site-label\.questions: only a container holds questions and answers/);
  });
});

// Questions a template draws outside the body, handed over by their mark (drawn-questions.js): a
// page's HTML, once drawn, keeps one FAQPage.
describe('the questions a template draws', () => {
  const base = { page: { title: 'Lighthouse keeper', schema: 'WebPage' }, url: PAGE, origin: ORIGIN, languageTag: 'en-GB', siteTitle: 'The Quiet Lantern' };
  const page = (graph, drawn) => `<html><head><script type="application/ld+json">${graphScript(graph)}</script></head><body>${drawn}</body></html>`;
  const graphOf = (html) => [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(([, json]) => JSON.parse(json));
  const pageNodeOf = (html) => graphOf(html)[0]['@graph'].find((one) => one['@id'] === `${PAGE}#webpage`);

  test('follow what the page is about, around the body\'s questions, in the order they stand', () => {
    const job = { '@type': 'JobPosting', '@id': `${PAGE}#jobposting`, title: 'Lighthouse keeper' };
    const graph = structuredData({ ...base, mainEntity: job, questions: [{ name: 'Why apply?', answer: 'For the light.' }] });
    const drawn = [questionsMark([{ question: 'Who may apply?', answer: 'Anyone.' }], { beforeBody: true }), questionsMark([{ question: 'When does it start?', answer: '<p>In May.</p>' }]), questionsMark([{ question: 'Is there a house?', answer: 'Yes.' }])].join('<p>Between.</p>');
    const html = withDrawnQuestions(page(graph, drawn));
    assert.deepEqual(pageNodeOf(html).mainEntity, [{ '@id': `${PAGE}#jobposting` }, question('Who may apply?', 'Anyone.'), question('Why apply?', 'For the light.'), question('When does it start?', '<p>In May.</p>'), question('Is there a house?', 'Yes.')]);
    assert.deepEqual(pageNodeOf(html)['@type'], ['WebPage', 'FAQPage']);
    assert.equal(graphOf(html).length, 1);
    assert.match(html, /<body><p>Between\.<\/p><p>Between\.<\/p><\/body>/);
  });

  test('are taken from a mark a design writes itself, its attribute anywhere among the script\'s', () => {
    const html = withDrawnQuestions(page(structuredData(base), `<script data-konzilo-questions='before-body' type="application/ld+json">{"@context":"https://schema.org","@type":"FAQPage","mainEntity":{"@type":"Question","name":"Open?","acceptedAnswer":{"@type":"Answer","text":"Yes."}}}</script>`));
    assert.deepEqual(pageNodeOf(html).mainEntity, [question('Open?', 'Yes.')]);
    assert.equal(graphOf(html).length, 1);
  });

  test('keep one FAQPage, in place of the first mark, on a page without the head\'s graph', () => {
    const html = withDrawnQuestions(`<body>${questionsMark([{ question: 'Open?', answer: 'Yes.' }])}<hr>${questionsMark([{ question: 'Closed?', answer: 'No.' }])}</body>`);
    assert.equal(html, `<body><script type="application/ld+json">{"@context":"https://schema.org","@type":"FAQPage","mainEntity":[{"@type":"Question","name":"Open?","acceptedAnswer":{"@type":"Answer","text":"Yes."}},{"@type":"Question","name":"Closed?","acceptedAnswer":{"@type":"Answer","text":"No."}}]}</script><hr></body>`);
  });

  test('go into the head\'s graph, found by its page node, past a site\'s own JSON-LD before it, which stays as it was', () => {
    const own = '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"The Quiet Lantern"}</script>';
    const broken = '<script type="application/ld+json">{</script>';
    const html = withDrawnQuestions(`${own}${broken}${page(structuredData(base), questionsMark([{ question: 'Open?', answer: 'Yes.' }]))}`);
    assert.ok(html.startsWith(`${own}${broken}<html>`));
    const graph = JSON.parse(/<head><script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)[1]);
    assert.deepEqual(graph['@graph'].find((one) => one['@id'] === `${PAGE}#webpage`).mainEntity, [question('Open?', 'Yes.')]);
    assert.doesNotMatch(html, /data-konzilo-questions/);
  });

  test('keep one FAQPage on a page whose only plain JSON-LD is not the head\'s graph, which stays as it was', () => {
    const own = '<script type="application/ld+json">{"@context":"https://schema.org","@type":"FAQPage","mainEntity":{"@type":"Question","name":"Closed?","acceptedAnswer":{"@type":"Answer","text":"No."}}}</script>';
    const html = withDrawnQuestions(`<body>${own}<hr>${questionsMark([{ question: 'Open?', answer: 'Yes.' }])}</body>`);
    assert.equal(html, `<body>${own}<hr><script type="application/ld+json">{"@context":"https://schema.org","@type":"FAQPage","mainEntity":[{"@type":"Question","name":"Open?","acceptedAnswer":{"@type":"Answer","text":"Yes."}}]}</script></body>`);
  });

  test('write no mark without a question, and leave a mark that is no JSON as it is', () => {
    assert.equal(questionsMark([]), '');
    assert.equal(questionsMark([{ question: ' ', answer: 'Nothing.' }]), '');
    const broken = '<script type="application/ld+json" data-konzilo-questions>{</script>';
    const graph = structuredData(base);
    assert.equal(withDrawnQuestions(page(graph, broken)), page(graph, broken));
  });

  test('keep a question\'s answer that could end its script within its script', () => {
    const html = withDrawnQuestions(page(structuredData(base), questionsMark([{ question: 'Script?', answer: '</script><p>No.</p>' }])));
    assert.deepEqual(pageNodeOf(html).mainEntity, [question('Script?', '</script><p>No.</p>')]);
  });
});
