// Questions and answers a template draws outside a page's body, such as a design's accordion with
// its own items (ADR 0090), which the page's one graph holds with the body's in one FAQPage. The
// head writes the graph before anything after it is drawn, so a template hands its questions over
// by a mark where it draws them, which Questions.astro writes: a JSON-LD script of an FAQPage of
// its own, `data-konzilo-questions` on it. Once the page is drawn, the integration's middleware
// (middleware.js) takes every mark out, in the order they stand, and adds their questions to the
// page node of the head's graph: those of a mark that says `before-body` before the body's, the
// rest after them. The head's graph is found by its page node (headGraph()), so that a template's
// own JSON-LD, wherever it stands, is left as it is. A page without the head's graph keeps one
// FAQPage, in place of its first mark.
// A design that cannot import the core writes the same mark itself, which is a plain FAQPage on a
// site without Konzilo.

import { graphScript, headGraph, isPageNode, questionNodes, withQuestions } from './structured-data.js';

// The attribute that marks a template's questions, and its value for those before the body.
const QUESTIONS_MARK = 'data-konzilo-questions';
const BEFORE_BODY = 'before-body';

// A mark, wherever its attribute stands among the script's.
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
  const asked = before.length + after.length > 0;
  const head = headGraph(html);
  // The head's graph gains the questions; where the page has none, its first mark keeps the page's
  // one FAQPage. The graph is no mark, so the marks stand in the same order once it is rewritten.
  const graphed = head === null || !asked ? html : head.replacedBy({ ...head.graph, '@graph': head.graph['@graph'].map((node) => (isPageNode(node) ? withBodyAmong(node, before, after) : node)) });
  const kept = head !== null || !asked ? '' : `<script type="application/ld+json">${faqPageScript([...before, ...after])}</script>`;
  let index = 0;
  let placed = false;
  return graphed.replace(MARK, (whole) => {
    if (marks[index++] === null) return whole;
    if (placed) return '';
    placed = true;
    return kept;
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
