// The names a text gives a class, a custom property, a layer or an animation that do not begin with
// `kz-` though they are the core's (ADR 0100): those beginning `konzilo-` or `kn-`, which the core's
// names began with otherwise. What a name is, its place says: an attribute, an element, an ID, an
// event, a key in storage, a field type and a path may begin with `konzilo-`, which is the project's
// name, and are read past. Each reader gives the names it found, each once, sorted.

import { parse } from 'parse5';

const FOREIGN = /^(?:konzilo|kn)-/;
const sorted = (names) => [...new Set(names)].sort();
const foreign = (list) => list.split(/\s+/).filter((name) => FOREIGN.test(name));

// The names in the stylesheet `text`, its comments, its strings and its addresses read past, in which a
// name styles nothing.
export function foreignInCss(text) {
  const read = text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""').replace(/url\([^)]*\)/g, 'url()');
  return sorted([
    ...[...read.matchAll(/\.((?:konzilo|kn)-[\w-]*)/g)].map(([, name]) => name),
    ...[...read.matchAll(/(?<![\w-])(--(?:konzilo|kn)-[\w-]*)/g)].map(([, name]) => name),
    ...[...read.matchAll(/@(?:keyframes|layer)\s+([^{;]*)/g)].flatMap(([, names]) => names.split(',').map((name) => name.trim()).filter((name) => FOREIGN.test(name))),
  ]);
}

// The names in the page `html`: its elements' classes, those in a `template` among them, and its own
// styles', in `style` elements and attributes.
export function foreignInHtml(html) {
  const found = [];
  const visit = (node) => {
    for (const { name, value } of node.attrs ?? []) {
      if (name === 'class') found.push(...foreign(value));
      if (name === 'style') found.push(...foreignInCss(value));
    }
    if (node.nodeName === 'style') found.push(...foreignInCss(node.childNodes.map(({ value }) => value).join('')));
    for (const child of node.childNodes ?? []) visit(child);
    if (node.content) visit(node.content);
  };
  visit(parse(html));
  return sorted(found);
}

// The names in the source `text` of a script or a component, by the ways the core's code writes a class:
// as an attribute or a property, through `classList`, by the helpers that make an element, and as a
// selector or a custom property in a string.
export function foreignInCode(text) {
  const read = text.replace(/^\s*\/\/.*$/gm, '');
  const places = [
    /(?<![\w-])class(?:Name|:list)?\s*[*^~$|]?[:=]\s*[{[(]*\s*\\?["'`]([^"'`]*)/g,
    /classList\.\w+\(([^)]*)\)/g,
    /\b(?:made|madeButton|button|element|el|div)\(([^()]*)/g,
  ];
  return sorted([
    ...places.flatMap((place) => [...read.matchAll(place)].flatMap(([, list]) => foreign(list.replace(/["'`,\\]/g, ' ')))),
    ...[...read.matchAll(/(?<![\w/])\.((?:konzilo|kn)-[a-z][\w-]*)/g)].map(([, name]) => name),
    ...[...read.matchAll(/(?<![\w-])(--(?:konzilo|kn)-[\w-]*)/g)].map(([, name]) => name),
  ]);
}
