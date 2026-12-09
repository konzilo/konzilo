// Questions and answers a template draws outside a page's body, such as a design's accordion with
// its own items (ADR 0090), which the page's one graph holds with the body's in one FAQPage. The
// head writes the graph before anything after it is drawn, so a template hands its questions over
// by a mark where it draws them, which Questions.astro writes: a JSON-LD script of an FAQPage of
// its own, `data-konzilo-questions` on it. Once the page is drawn, the integration's middleware
// (middleware.js) takes every mark out, in the order they stand, and adds their questions to the
// page node of the head's graph: those of a mark that says `before-body` before the body's, the
// rest after them. A page without the head's graph keeps one FAQPage, in place of its first mark.
// A design that cannot import the core writes the same mark itself, which is a plain FAQPage on a
// site without Konzilo.

import { graphScript, questionNodes, withQuestions } from './structured-data.js';

// The attribute that marks a template's questions, and its value for those before the body.
const QUESTIONS_MARK = 'data-konzilo-questions';
const BEFORE_BODY = 'before-body';

// The head's graph, a JSON-LD script with no other attribute, and a mark, wherever its attribute
// stands among the script's.
const GRAPH = /(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/;
const MARK = /<script\b(?=[^>]*\sdata-konzilo-questions\b)([^>]*)>([\s\S]*?)<\/script>/g;
const PLACE = /\sdata-konzilo-questions(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/;

// The mark of a template's questions, `items`, each { question, answer }, its question's plain
// text and its answer's text or HTML, in the order drawn, `beforeBody` where they stand before the
// page's body: '' where none has a question.
export function questionsMark(items = [], { beforeBody = false } = {}) {
  const asked = items.filter(({ question }) => String(question ?? '').trim() !== '').map(({ question, answer }) => ({ name: String(question).trim(), answer: String(answer ?? '') }));
  if (asked.length === 0) return '';
  const place = beforeBody ? `="${BEFORE_BODY}"` : '';
  return `<script type="application/ld+json" ${QUESTIONS_MARK}${place}>${faqPageScript(asked)}</script>`;
}

// The page's HTML `html` with its marks taken out and their questions in its graph's page node,
// after what it is about and around the body's questions; a mark that is no JSON is left as it is.
export function withDrawnQuestions(html) {
  if (!html.includes(QUESTIONS_MARK)) return html;
  const marks = [...html.matchAll(MARK)].map(([, attributes, json]) => readMark(attributes, json));
  const before = marks.filter((mark) => mark?.before).flatMap(({ questions }) => questions);
  const after = marks.filter((mark) => mark && !mark.before).flatMap(({ questions }) => questions);
  const graphed = GRAPH.test(html);
  // Where the page has no graph of the head's, its first mark keeps the page's one FAQPage.
  const kept = graphed || before.length + after.length === 0 ? '' : `<script type="application/ld+json">${faqPageScript([...before, ...after])}</script>`;
  let index = 0;
  let placed = false;
  const unmarked = html.replace(MARK, (whole) => {
    if (marks[index++] === null) return whole;
    if (placed) return '';
    placed = true;
    return kept;
  });
  if (!graphed || before.length + after.length === 0) return unmarked;
  return unmarked.replace(GRAPH, (whole, open, json, close) => {
    const graph = JSON.parse(json);
    graph['@graph'] = graph['@graph'].map((node) => (String(node['@id']).endsWith('#webpage') ? withBodyAmong(node, before, after) : node));
    return `${open}${graphScript(graph)}${close}`;
  });
}

// A mark's script, its `attributes` and its `json`: { questions, before }, its questions, each
// { name, answer }, and whether they stand before the body; null where it is no JSON.
function readMark(attributes, json) {
  let script;
  try {
    script = JSON.parse(json);
  } catch {
    return null;
  }
  const [, quoted, single, bare] = PLACE.exec(attributes);
  const questions = [script?.mainEntity].flat().filter((node) => node?.['@type'] === 'Question' && typeof node.name === 'string').map(asPair);
  return { questions, before: (quoted ?? single ?? bare) === BEFORE_BODY };
}

// A Question node as { name, answer }, as withQuestions() takes it.
const asPair = (node) => ({ name: node.name, answer: String(node.acceptedAnswer?.text ?? '') });

// An FAQPage of its own, of `questions`, each { name, answer }, as a script's text.
const faqPageScript = (questions) => graphScript({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: questionNodes(questions) });

// The page node `node` with the template's questions `before` and `after` the body's, which it
// holds already as the last of what it is about.
function withBodyAmong(node, before, after) {
  const isAsked = (one) => one?.['@type'] === 'Question';
  const { mainEntity, ...rest } = node;
  const about = mainEntity === undefined ? [] : [mainEntity].flat();
  const others = about.filter((one) => !isAsked(one));
  const bare = others.length === 0 ? rest : { ...rest, mainEntity: others.length === 1 ? others[0] : others };
  return withQuestions(bare, [...before, ...about.filter(isAsked).map(asPair), ...after]);
}
