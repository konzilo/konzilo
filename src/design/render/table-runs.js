// A run of tables: tables that stand one after another in the same part of a page, the same parent, with only headings
// and text between them, and whose head rows hold the same headings in the same order, compared by their text, trimmed
// and in any case, line up their columns. CSS cannot size one table by another, and a hidden copy of the other tables'
// cells is markup written twice, so a small script measures each table of a run, its columns'
// least and greatest widths, and gives every table of the run the run's: a box in each head cell, empty, hidden from
// assistive technology and of no height, whose least and greatest widths are the column's across the run
// (`[data-konzilo-table-ghost]`, table.css). Auto layout then shares each table's width alike, at every window width,
// with no script on a resize. The widths are in em of the table's type, so a text size changes them as it changes the
// cells, and are measured again when a font arrives. A table alone, or with no head row, or whose head row has a cell
// that spans, is left as it is; without the script each table has its own widths, and on paper too (table.css).
//
// The box in a head cell is an element with no box of its own, `display: contents`, whose shadow root holds a flex box
// that wraps, of no height, with its pieces: a flex box straight in the cell would be a block, which Chromium and WebKit
// copy as a line break, so a copied head row would lose the tabs between its cells; what stands in a shadow root is
// copied by no engine. The flex box's least width is its widest piece, the first, and its greatest the sum of them all.
// The first piece is the run's least width for the column, less the cell's padding, and `SLACK`, a twentieth of a
// pixel, more, so that rounding the width to em never leaves a cell's longest word too little room. The rest, the run's
// greatest width less its least, is shared among as few pieces as each no wider than the first can be, at most
// `MOST_PIECES`, so a column's least and greatest widths become the run's in every table; `ROUNDING` keeps a rest of
// exactly so many first widths from taking one piece more by a rounding error. The cap keeps a cell to a few dozen
// elements: where a column's widest content is more than 64 times its least width, as a column of a long sentence
// beside a column of one short word may be, the pieces grow wider than the first, and the run's least width for that
// column rises to a 64th of the difference, so the column gives way a little less on a phone than it could.
//
// A classic script, written inline after the run, so that it lines the tables up before the browser first paints them,
// while the rest of the page may still be unparsed: at the next frame, just before it is painted, or at the end of the
// parsing where that comes first. The page parts write it right after a body's last table, after the core's box or its
// figure, which hold what the core writes and nothing else (withTableRuns()); a part's rule for its last child and a
// section body's space between blocks pass over a script, so it changes no space. Its text is the same wherever it
// stands, so the core's content security policy, which takes the SHA-256 of every inline script, needs one hash for it;
// it writes no style attribute, only properties through the CSSOM, which the policy does not govern.
//
// Each time it runs, it lines up only the runs that are new or have grown since it last ran, and measures only the
// tables it has not measured at this window width, all of them at once, those of every part parsed since the last frame
// together. So the browser lays the page out twice to measure them, however many runs there are: a layout for each run,
// each of the whole page, would take time by the square of the tables. A run whose tables lay out nothing while the page
// is parsed, as in a question's answer or a tab that is closed, waits: a resize observer watches its tables, and once
// they lay out, as when the answer or the tab opens, it lines them up before the page paints them. A font that arrives
// measures every run anew, once the browser says it has loaded, which may be a frame after the page painted the new
// type; and a table a script adds after the page has loaded is not lined up. Called from outside, as
// `document[Symbol.for('konzilo-table-runs')]()`, it measures every run anew.
import { allElements, childElements, hasClass } from './scan.js';

// Runs in the browser, written into the page as its text: it holds no comment and reads nothing from this module.
export function alignTableRuns() {
  const RUNS = Symbol.for('konzilo-table-runs');
  if (!document[RUNS]) {
    const FIGURES = '.kz-table-figure';
    const BETWEEN = 'h1, h2, h3, h4, h5, h6, p, ul, ol, script';
    const SLACK = 0.05;
    const MOST_PIECES = 64;
    const ROUNDING = 1e-6;
    let measured = new WeakMap();
    const lastLined = new WeakMap();
    const written = new WeakMap();
    const ghosted = new Set();
    const waiting = new WeakSet();
    const headOf = (table) => {
      const rows = [...(table.tHead?.rows ?? [])];
      if (rows.length === 0 || rows.some((row) => [...row.cells].some((cell) => cell.colSpan > 1 || cell.rowSpan > 1))) return null;
      return rows.map((row) => [...row.cells].map((cell) => cell.textContent.replace(/\s+/g, ' ').trim().toLowerCase()).join('\t')).join('\n');
    };
    const measure = (tables) => {
      const boxes = tables.map((table) => table.parentElement);
      const scrolled = boxes.map((box) => box.scrollLeft);
      const read = (mode) => {
        for (const table of tables) table.dataset.konziloTableMeasure = mode;
        return tables.map((table) => [...table.tHead.rows[0].cells].map((cell) => {
          const style = getComputedStyle(cell);
          return { width: cell.getBoundingClientRect().width, padding: parseFloat(style.paddingInlineStart) + parseFloat(style.paddingInlineEnd), size: parseFloat(style.fontSize) };
        }));
      };
      const least = read('least');
      const most = read('most');
      tables.forEach((table, index) => {
        delete table.dataset.konziloTableMeasure;
        measured.set(table, { windowWidth: innerWidth, least: least[index], most: most[index] });
      });
      boxes.forEach((box, index) => { box.scrollLeft = scrolled[index]; });
    };
    const ghostOf = (cell) => {
      const found = cell.querySelector(':scope > [data-konzilo-table-ghost]');
      if (found) return found.shadowRoot.firstElementChild;
      const host = document.createElement('span');
      host.setAttribute('data-konzilo-table-ghost', '');
      host.setAttribute('aria-hidden', 'true');
      const flex = document.createElement('span');
      Object.assign(flex.style, { display: 'flex', flexWrap: 'wrap', blockSize: '0' });
      host.attachShadow({ mode: 'open' }).append(flex);
      cell.append(host);
      return flex;
    };
    const write = (cell, widths) => {
      const key = widths.join(' ');
      if (written.get(cell) === key) return;
      written.set(cell, key);
      ghostOf(cell).replaceChildren(...widths.map((width) => {
        const piece = document.createElement('span');
        Object.assign(piece.style, { flex: 'none', blockSize: '0', inlineSize: `${width}em` });
        return piece;
      }));
    };
    const unline = (table) => {
      table.querySelectorAll('[data-konzilo-table-ghost]').forEach((ghost) => { written.delete(ghost.parentElement); ghost.remove(); });
      ghosted.delete(table);
    };
    const line = (tables) => {
      const sizes = tables.map((table) => measured.get(table));
      sizes[0].least.forEach((_, column) => {
        const low = Math.max(...sizes.map((size) => size.least[column].width));
        const high = Math.max(low, ...sizes.map((size) => size.most[column].width));
        tables.forEach((table, index) => {
          const { padding, size } = sizes[index].most[column];
          const first = (low - padding + SLACK) / size;
          const spread = Math.max(0, (high - low) / size);
          const count = first > 0 ? Math.min(MOST_PIECES, Math.ceil(spread / first - ROUNDING)) : 0;
          write(table.tHead.rows[0].cells[column], [first, ...Array(count).fill(spread / count)].filter((width) => width > 0));
        });
      });
      for (const table of tables) ghosted.add(table);
    };
    const laidOut = (table) => (table.checkVisibility ? table.checkVisibility() : table.getClientRects().length > 0);
    const shown = typeof ResizeObserver === 'function' ? new ResizeObserver(() => align(false)) : null;
    const align = (fresh) => {
      if (fresh) measured = new WeakMap();
      const placed = [...document.querySelectorAll('.kz-table > table')].map((table) => {
        const box = table.parentElement;
        return { table, holder: box.parentElement?.matches(FIGURES) ? box.parentElement : box, head: headOf(table) };
      });
      const byHolder = new Map(placed.map((entry) => [entry.holder, entry]));
      const runs = [];
      for (const entry of placed) {
        let before = entry.holder.previousElementSibling;
        while (before?.matches(BETWEEN)) before = before.previousElementSibling;
        const previous = before ? byHolder.get(before) : undefined;
        const joins = entry.head !== null && previous?.head === entry.head;
        entry.run = joins ? previous.run : [];
        if (!joins) runs.push(entry.run);
        entry.run.push(entry.table);
      }
      const inRuns = new Set(runs.filter((run) => run.length > 1).flat());
      for (const table of [...ghosted]) if (!inRuns.has(table)) unline(table);
      const ready = runs.filter((run) => {
        if (run.length < 2) return false;
        const before = lastLined.get(run[0]);
        if (!fresh && before?.length === run.length && before.every((table, index) => table === run[index])) return false;
        if (run.every(laidOut)) return true;
        for (const table of run) if (!waiting.has(table)) { waiting.add(table); shown?.observe(table); }
        return false;
      });
      const unmeasured = ready.flat().filter((table) => measured.get(table)?.windowWidth !== innerWidth);
      if (unmeasured.length > 0) measure(unmeasured);
      for (const run of ready) {
        line(run);
        lastLined.set(run[0], run);
        for (const table of run) if (waiting.delete(table)) shown?.unobserve(table);
      }
    };
    let queued = false;
    const flush = () => {
      if (!queued) return;
      queued = false;
      align(false);
    };
    document[RUNS] = (fresh = true) => {
      if (fresh || document.readyState !== 'loading') { align(fresh); return; }
      if (queued) return;
      queued = true;
      requestAnimationFrame(flush);
      document.addEventListener('DOMContentLoaded', flush, { once: true });
    };
    document.fonts?.addEventListener('loadingdone', () => align(true));
  }
  document[RUNS](false);
}

// The script's text, as every page writes it, its lines unindented.
export const tableRunsScript = `(${String(alignTableRuns).replace(/\n\s+/g, '\n')})();`;

const TAG = `<script data-konzilo-table-runs>${tableRunsScript}</script>`;

// A box that scrolls a table, whose table has a head row.
const headedBox = (html, element) => element.name === 'div' && hasClass(element, 'kz-table')
  && childElements(html, element).some((table) => table.name === 'table' && childElements(html, table).some((part) => part.name === 'thead'));

/**
 * A body with the script that lines up its runs of tables (alignTableRuns()), written right after the last of its
 * tables where it holds two or more with a head row: after its box, `.kz-table`, or after the figure that holds the box
 * and a note, `.kz-table-figure`, since the core's box and figure hold what the core writes and nothing else
 * (docs/site-design.md, Tables in a body). Else the body as it is. A body that has the script there already, as a part
 * inside another part writes it, is left as it is, so it stands once after each body's last table.
 * @param {string} html A body, as the core's `<Body>` drew it, or a part of one.
 */
export function withTableRuns(html) {
  const source = String(html ?? '');
  const elements = allElements(source);
  const boxes = elements.filter((element) => headedBox(source, element));
  const last = boxes.at(-1);
  if (boxes.length < 2) return source;
  const figure = elements.find((element) => element.name === 'figure' && hasClass(element, 'kz-table-figure') && childElements(source, element).some((child) => child.start === last.start));
  const { end } = figure ?? last;
  if (source.startsWith(TAG, end)) return source;
  return `${source.slice(0, end)}${TAG}${source.slice(end)}`;
}
