// PROTOTYPE, throwaway. What the site refuses, placed: each failing block once, with its lines in
// the Markdown, the setting a reason is about where it is about one, what would put it right, and
// where it stands on the page the preview last drew. The site names the component a fault was
// found in; where the fault is about one block within it, a heading on the wrong level or a
// paragraph out of place, that block is the failing one here.

import { nodeAt, parseBody, summaryOf, writeBody } from '../../src/cms/structure/model.js';
import { faultOf } from './faults.js';
import { ATTRIBUTE_LABELS, KIND_LABELS, say } from './swedish.js';

const OPENING = /^(:{2,})([a-z][a-z0-9-]*)(?:\[.*\])?(\{.*\})?\s*$/;
const ATTRIBUTE = /([a-zA-Z][a-zA-Z0-9]*)="([^"]*)"/g;

export const treeOf = (value) => {
  try {
    return parseBody(value);
  } catch {
    return null;
  }
};

export const labelOf = (node, components) => (node?.kind === 'container' || node?.kind === 'leaf' ? components[node.name]?.label ?? node.name : KIND_LABELS[node?.kind] ?? '');

// The settings written on a directive's line, each with its columns and what is wrong with it by
// what its component declares: `unknown`, a setting it has none of, or `value`, a value it takes
// no such.
function settingsOn(line, component) {
  const found = [];
  for (const match of (line ?? '').matchAll(ATTRIBUTE)) {
    const declared = component?.attributes?.[match[1]];
    let fault = null;
    if (component && !declared) fault = 'unknown';
    else if (declared?.values && !declared.values.map(String).includes(match[2])) fault = 'value';
    else if (declared?.pattern && !new RegExp(declared.pattern).test(match[2])) fault = 'value';
    found.push({ name: match[1], value: match[2], from: match.index, to: match.index + match[0].length, fault, declared: declared ?? null });
  }
  return found;
}

// The setting a reason is about: the one the core's reason names, or the one whose own refusal,
// as its component words it, the reason is.
function settingOf({ reason, words }, settings) {
  if (reason?.values?.attribute) return settings.find((setting) => setting.name === reason.values.attribute) ?? null;
  return settings.find((setting) => setting.declared?.refusal && setting.declared.refusal.replace('{value}', setting.value) === words) ?? null;
}

// The last line of the block that opens on a line: a container's closing fence, else the line.
function lastLineOf(lines, line) {
  const opening = OPENING.exec(lines[line] ?? '');
  if (!opening || opening[1].length < 3) return line;
  let end = line + 1;
  while (end < lines.length && lines[end].trim() !== opening[1]) end += 1;
  return end === lines.length ? line : end;
}

const plain = (text) => text.replace(/\s+/g, ' ').trim();

// The block within a component a fault is about, with its path from the component: the nearest
// that is of the kind and begins with the words, and that no fault of the same name has taken.
function blockAbout(component, about, taken) {
  const fits = (node) => about.kinds.includes(node.kind) && (!about.name || node.name === about.name) && (!about.text || plain(summaryOf(node)).startsWith(plain(about.text))) && !taken.has(node.id);
  let level = (component.children ?? []).map((node, at) => ({ node, path: [at] }));
  for (let depth = 0; depth < 3 && level.length > 0; depth += 1) {
    const found = level.find(({ node }) => fits(node));
    if (found) return found;
    level = level.flatMap(({ node, path }) => (node.children ?? []).map((child, at) => ({ node: child, path: [...path, at] })));
  }
  return null;
}

// The line a block within a component is written on, by the words it begins with.
function lineOf(lines, node, from, to) {
  const words = node.kind === 'container' || node.kind === 'leaf' ? `:${node.name}` : (node.text ?? node.alt ?? '').split('\n')[0].slice(0, 40);
  if (words === '') return from;
  for (let line = from + 1; line <= to; line += 1) if (lines[line].includes(words)) return line;
  return from;
}

const DEFINITE = { heading: 'rubriken', paragraph: 'stycket', item: 'punkten', image: 'bilden', gallery: 'galleriet', list: 'listan' };

// What would put a fault right, each a change to the body's tree: { label, apply(root) }. `at`:
// the component's path and node, and the path and node of the block the fault is shown on.
function fixesOf(fault, { componentPath, component, path, node }) {
  const own = (root) => nodeAt(root, componentPath);
  const parent = (root) => nodeAt(root, path.slice(0, -1)) ?? root;
  const blocks = (source) => parseBody(source).children;
  const made = {
    unset: ({ attribute }) => component?.attrs?.[attribute] !== undefined && {
      label: say('fix.unset', { label: ATTRIBUTE_LABELS[attribute] ?? attribute }),
      apply: (root) => {
        delete own(root).attrs[attribute];
      },
    },
    set: ({ attribute, value }) => ({
      label: say('fix.set', { label: ATTRIBUTE_LABELS[attribute] ?? attribute, value }),
      apply: (root) => {
        own(root).attrs[attribute] = value;
      },
    }),
    level2: () => ({
      label: say('fix.level2'),
      apply: (root) => {
        nodeAt(root, path).level = 2;
      },
    }),
    toParagraph: () => ({
      label: say('fix.toParagraph'),
      apply: (root) => {
        parent(root).children.splice(path.at(-1), 1, ...blocks(nodeAt(root, path).text));
      },
    }),
    removeBlock: () => path.length > componentPath.length && {
      label: say('fix.remove', { block: DEFINITE[node.kind] ?? 'blocket' }),
      apply: (root) => {
        parent(root).children.splice(path.at(-1), 1);
      },
    },
    // A block out of place in a component at the top of the body, into a section of its own after it.
    ownSection: () => componentPath.length === 1 && path.length === 2 && {
      label: say('fix.ownSection'),
      apply: (root) => {
        const [moved] = own(root).children.splice(path.at(-1), 1);
        const [section] = blocks('::::section\n\nx\n\n::::');
        section.children = [moved];
        root.children.splice(componentPath[0] + 1, 0, section);
      },
    },
    addHeading: () => ({
      label: say('fix.heading'),
      apply: (root) => {
        const { children } = own(root);
        const at = children.findIndex((child) => !(child.kind === 'leaf' && child.name === 'eyebrow'));
        children.splice(at === -1 ? children.length : at, 0, ...blocks(`## ${say('fix.newHeading')}`));
      },
    }),
    addCardHeading: ({ last }) => ({
      label: say('fix.heading'),
      apply: (root) => {
        const { children } = own(root);
        children.splice(last ? children.length : 0, 0, ...blocks(`### ${say('fix.newHeading')}`));
      },
    }),
    addActions: () => ({
      label: say('fix.actions'),
      apply: (root) => {
        own(root).children.push(...blocks(`:::list{type="actions"}\n\n- **[${say('fix.newAction')}](/sv/kontakt/)**\n\n:::`));
      },
    }),
    addList: () => ({
      label: say('fix.list'),
      apply: (root) => {
        own(root).children.push(...blocks(component?.attrs?.type === 'actions' ? `- [${say('fix.newAction')}](/sv/kontakt/)` : `- ${say('fix.newItem')}`));
      },
    }),
    // Every link in bold but the first written as a plain link.
    oneMain: () => ({
      label: say('fix.oneMain'),
      apply: (root) => {
        let main = false;
        for (const item of own(root).children.find((child) => child.kind === 'list')?.children ?? []) {
          const bold = /^\*\*(\[.*\]\(.*\))\*\*/.exec(item.text);
          if (bold && main) item.text = item.text.replace(bold[0], bold[1]);
          main ||= Boolean(bold);
        }
      },
    }),
  };
  return (fault.fixes ?? []).map((fix) => made[fix.do]?.(fix)).filter(Boolean);
}

// What to do about a setting where the body is written by hand, in the words written there.
function inMarkdown(setting) {
  const written = `${setting.name}="${setting.value}"`;
  if (setting.fault === 'value' && setting.declared.values) return say('fault.inMarkdown', { written, values: setting.declared.values.map((value) => `${setting.name}="${value}"`).join(', ') });
  return say('fault.removeInMarkdown', { written });
}

// The failing blocks of a body, each once: { key, path, pagePath, name, line, endLine, node, label,
// place, crumbs, settings, messages: [{ short, what, how, inMarkdown, setting, fixes }] }.
// A path counts from nought, as the tree and the preview's marks do, where the site's refusals
// count from one. `pagePath` is the component's, which is what the page draws; `place` names the
// block for a list, with its component where it is within one.
export function problemsIn(raw, value, components) {
  const lines = value.split('\n');
  const root = treeOf(value);
  const blocks = new Map();
  const taken = new Map();
  for (const one of raw) {
    const componentPath = one.path.split('.').map((step) => Number(step) - 1);
    const component = root ? nodeAt(root, componentPath) : null;
    const name = component?.name ?? one.name;
    const from = one.line - 1;
    const to = lastLineOf(lines, from);
    const settings = OPENING.test(lines[from] ?? '') ? settingsOn(lines[from], components[name]) : [];
    const componentLabel = component ? labelOf(component, components) : components[name]?.label ?? name;
    let setting = settingOf(one, settings);
    const fault = faultOf(one, { label: componentLabel, node: component, name, setting });
    if (!setting && fault.attribute) setting = settings.find((written) => written.name === fault.attribute) ?? null;

    // The block the fault is shown on: the one within the component it is about, else the component.
    if (!taken.has(fault.short)) taken.set(fault.short, new Set());
    const about = fault.about && component ? blockAbout(component, fault.about, taken.get(fault.short)) : null;
    if (about) taken.get(fault.short).add(about.node.id);
    const path = about ? [...componentPath, ...about.path] : componentPath;
    const node = about ? about.node : component;
    const key = path.join('.');
    if (!blocks.has(key)) {
      const line = about ? lineOf(lines, node, from, to) : from;
      const chain = root ? path.map((step, depth) => nodeAt(root, path.slice(0, depth + 1))) : [];
      const label = node ? labelOf(node, components) : componentLabel;
      blocks.set(key, {
        key,
        path,
        pagePath: componentPath,
        name,
        line,
        endLine: about ? lastLineOf(lines, line) : to,
        node,
        label,
        componentLabel,
        place: about ? `${componentLabel} › ${label}` : label,
        crumbs: [say('place.page'), ...chain.map((step) => labelOf(step, components))].join(' › '),
        settings: about ? [] : settings,
        messages: [],
      });
    }
    blocks.get(key).messages.push({
      short: fault.short,
      what: fault.what,
      how: fault.how,
      inMarkdown: about || !setting ? fault.how : setting.fault ? inMarkdown(setting) : `${fault.how} ${say('fault.writtenAs', { written: `${setting.name}="${setting.value}"` })}`,
      setting: about ? null : setting,
      fixes: fixesOf(fault, { componentPath, component, path, node }),
    });
  }
  return [...blocks.values()].sort((a, b) => a.line - b.line || a.path.length - b.path.length);
}

// A body with a fix made to its tree, written as the tree writes it.
export function fixed(value, apply) {
  const root = treeOf(value);
  if (!root) return value;
  apply(root);
  return writeBody(root);
}

// Which of the blocks now there were there when the page was drawn: for each index now, its
// index then. Blocks alike in kind and text are the same, in order, and between two such, those
// alike in kind alone, so that a block whose text changed is still itself and one put in is new.
export function sameBlocks(then, now) {
  const exact = (node) => `${node.kind}:${node.name ?? ''}:${summaryOf(node)}`;
  const kind = (node) => `${node.kind}:${node.name ?? ''}`;
  const [a, b] = [then.map(exact), now.map(exact)];
  const longest = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) longest[i][j] = a[i] === b[j] ? longest[i + 1][j + 1] + 1 : Math.max(longest[i + 1][j], longest[i][j + 1]);
  }
  const same = new Map();
  let [gone, come] = [[], []];
  const settle = () => {
    let at = 0;
    for (const j of come) {
      while (at < gone.length && kind(then[gone[at]]) !== kind(now[j])) at += 1;
      if (at < gone.length) {
        same.set(j, gone[at]);
        at += 1;
      }
    }
    [gone, come] = [[], []];
  };
  let [i, j] = [0, 0];
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      settle();
      same.set(j, i);
      i += 1;
      j += 1;
    } else if (longest[i + 1][j] >= longest[i][j + 1]) {
      gone.push(i);
      i += 1;
    } else {
      come.push(j);
      j += 1;
    }
  }
  for (; i < a.length; i += 1) gone.push(i);
  for (; j < b.length; j += 1) come.push(j);
  settle();
  return same;
}

// Where a failing block stands on the page as it was drawn, from `drawn`, the body it was drawn
// from: a block that was there, `{ state: 'existing', top, child?, of?, name? }`, by its place
// then, or one that was not, `{ state: 'new', top?, before }`, by what it stands before. A block
// deeper than two levels is found by the block it is in.
export function placeOnPage(problem, drawn, now) {
  if (!drawn || !now) return null;
  const tops = sameBlocks(drawn.children, now.children);
  const [i, j] = problem.path;
  const top = tops.get(i);
  if (top === undefined) {
    let before = null;
    for (let next = i + 1; next < now.children.length && before === null; next += 1) before = tops.get(next) ?? null;
    return { state: 'new', before };
  }
  if (j === undefined) return { state: 'existing', top };
  const then = drawn.children[top].children ?? [];
  const inner = sameBlocks(then, now.children[i].children ?? []);
  const child = inner.get(j);
  const node = now.children[i].children[j];
  if (child === undefined) return { state: 'new', top, of: then.length, name: node?.name ?? node?.kind };
  return { state: 'existing', top, child, of: then.length, name: node?.name ?? node?.kind };
}
