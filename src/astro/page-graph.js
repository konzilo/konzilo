// The offices a page shows by its lists, which its structured data holds (ADR 0089). A page's head
// is written before its body's post lists are evaluated, and a template may call listedPosts()
// anywhere, so what a page's lists show is known once the page is drawn. A list in a body is
// evaluated before anything is drawn, and its offices count once Body draws it, so that a list in
// a component that draws nothing of its body, and one with `firstPage` on a later page, add none.
// The integration's middleware (middleware.js) draws every page of every site within a record of
// its own, which every list on the page adds its offices to, though only a site with an office's
// type has offices to add; the head leaves in the record how it writes an office's node, and which
// offices its graph holds; and once the page is drawn, the middleware adds each office the lists
// showed that the graph does not yet hold. What the page shows is learnt from its source alone,
// its lists and its template's calls, never from its HTML.
//
// The build's log names a published office that no page's graph holds, from what every page's
// graph held (placedOffices()), so that a template that lists offices in a way of its own does not
// lose their markup without a word. A build that draws its pages in workers of their own (ADR 0005)
// names a folder for them in PLACED_OFFICES, where each worker writes what its pages' graphs held,
// which the build's own thread reads beside what it drew itself.

import { AsyncLocalStorage } from 'node:async_hooks';
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMainThread, threadId } from 'node:worker_threads';
import { SOURCE_LANGUAGE, text } from '../catalogues.js';
import { headGraph } from './structured-data.js';

// One store for the whole process, whichever copy of this module the build's bundle loads, so that
// the integration reads what the pages wrote.
const shared = (globalThis[Symbol.for('konzilo.page-graph')] ??= { pages: new AsyncLocalStorage(), placed: new Set() });

// The variable that names the folder the workers a build draws its pages in write what their pages'
// graphs held into, a file for each worker, a content file a line.
export const PLACED_OFFICES = 'KONZILO_PLACED_OFFICES';

// The content file `file` of an office a page's graph holds, kept, and written once for the build's
// own thread where this is a worker of a build that names a folder for it.
function placed(file) {
  if (shared.placed.has(file)) return;
  shared.placed.add(file);
  const folder = process.env[PLACED_OFFICES];
  if (folder && !isMainThread) appendFileSync(join(folder, `${process.pid}-${threadId}`), `${file}\n`);
}

// Draws a page, `draw()`, within a record of its own: { listed, written, nodeOf }, the offices its
// lists showed, each list's { posts, drawn }, its posts' entries, each with its type, and whether
// the list is drawn; the `@id`s its graph holds; and how its head writes an office's node, or null
// where no head of Konzilo's is on the page.
export function withPageRecord(draw) {
  return shared.pages.run({ listed: [], written: new Set(), nodeOf: null }, () => draw(shared.pages.getStore()));
}

// The record of the page being drawn, or null outside one.
export const pageRecord = () => shared.pages.getStore() ?? null;

// The offices among the posts a list shows, each { entry } with its `type`, which the page's
// record keeps, where there is one, in the order the lists are evaluated. They count where the
// list is `drawn`; where it is not yet, they count once the function given is called, as Body
// calls it when it draws the list.
export function listedOffices(posts, { drawn = true } = {}) {
  const list = { posts, drawn };
  pageRecord()?.listed.push(list);
  return () => {
    list.drawn = true;
  };
}

// The head's part: how it writes an office's node, `nodeOf(entry, type)`, which gives { node, file },
// and the `@id`s and content files of the nodes its graph holds.
export function headWrote(nodeOf, ids, files) {
  const record = pageRecord();
  if (record !== null) {
    record.nodeOf = nodeOf;
    for (const id of ids) record.written.add(id);
  }
  for (const file of files) placed(file);
}

// The page's HTML `html` with the nodes of the offices its drawn lists showed that its graph does
// not hold yet added to its graph, after the nodes it had, in the order the lists showed them.
export async function withListedOffices(html, record) {
  if (record.nodeOf === null || record.listed.length === 0) return html;
  const nodes = [];
  for (const { entry, type } of record.listed.filter(({ drawn }) => drawn).flatMap(({ posts }) => posts)) {
    const { node, file } = await record.nodeOf(entry, type);
    if (record.written.has(node['@id'])) continue;
    record.written.add(node['@id']);
    placed(file);
    nodes.push(node);
  }
  const head = headGraph(html);
  if (nodes.length === 0 || head === null) return html;
  return head.replacedBy({ ...head.graph, '@graph': [...head.graph['@graph'], ...nodes] });
}

// The content files of the offices some page's graph holds, by every page drawn in this thread, and
// by every page drawn in a worker that wrote them into the folder PLACED_OFFICES names.
export function placedOffices() {
  const all = new Set(shared.placed);
  const folder = process.env[PLACED_OFFICES];
  if (folder && existsSync(folder)) {
    for (const name of readdirSync(folder)) for (const line of readFileSync(join(folder, name), 'utf8').split('\n')) if (line) all.add(line);
  }
  return all;
}

// The build log's line for each published office, a post of one of `types` in the content folder
// `folder`, that no page's graph held, `placed` the content files of those some graph held: each
// naming the office by its title and its content file, in British English, as the log is written.
export function officesOnNoPage(folder, types, placed) {
  const lines = [];
  for (const type of types) {
    const at = join(folder, type.collection);
    if (!existsSync(at)) continue;
    for (const name of readdirSync(at, { recursive: true }).map(String).filter((one) => one.endsWith('.md')).sort()) {
      const file = `${type.collection}/${name.split('\\').join('/')}`;
      if (placed.has(file)) continue;
      const title = /^title: (.*)$/m.exec(readFileSync(join(at, name), 'utf8'))?.[1];
      lines.push(text(SOURCE_LANGUAGE, 'build.officeOnNoPage', { title: title === undefined ? file : JSON.parse(title), file }));
    }
  }
  return lines;
}
