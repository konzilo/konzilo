// A React of a few lines, which the tests of the editor's pages draw them on, and what a test looks
// for in what it drew.

// A React of a few lines: elements as plain objects, a component's own elements drawn in place,
// and the hooks `useState`, `useRef` and `useEffect`, each held by the order it is called in, as a
// page whose components are drawn in the same order each time calls them. A ref is never set,
// since nothing is drawn in a document: it holds what it was first given.
export function aReact() {
  const slots = [];
  const effects = [];
  let at = 0;
  let changed = false;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }),
    useState(first) {
      const slot = at;
      at += 1;
      if (!(slot in slots)) slots[slot] = first;
      return [slots[slot], (next) => {
        slots[slot] = typeof next === 'function' ? next(slots[slot]) : next;
        changed = true;
      }];
    },
    useRef(first) {
      const slot = at;
      at += 1;
      if (!(slot in slots)) slots[slot] = { current: first };
      return slots[slot];
    },
    useEffect(run, keys) {
      const slot = at;
      at += 1;
      const was = slots[slot];
      if (was && keys.every((key, index) => key === was.keys[index])) return;
      slots[slot] = { keys };
      effects.push(() => {
        was?.cleanup?.();
        slots[slot].cleanup = run();
      });
    },
  };
  const drawn = (node) => {
    if (node === null || node === undefined || node === false || typeof node !== 'object') return node;
    if (typeof node.type === 'function') return drawn(node.type({ ...node.props, children: node.children }));
    return { ...node, children: node.children.map(drawn) };
  };
  return {
    react,
    // The page drawn until it holds still, each answer of the service taken.
    async draw(Page) {
      let tree;
      do {
        changed = false;
        at = 0;
        tree = drawn(react.createElement(Page));
        for (const run of effects.splice(0)) run();
        for (let turn = 0; turn < 5 && !changed; turn += 1) await new Promise(setImmediate);
      } while (changed);
      return tree;
    },
  };
}

// Every element of a tree, each with the language it is in, its own `lang` or its nearest
// ancestor's.
export const elementsOf = (node, lang = undefined) => {
  if (node === null || typeof node !== 'object') return [];
  const own = node.props.lang ?? lang;
  return [{ ...node, inLanguage: own }, ...node.children.flatMap((child) => elementsOf(child, own))];
};
export const textOf = (node) => (node === null || node === undefined || node === false ? '' : typeof node === 'object' ? node.children.map(textOf).join('') : String(node));
export const find = (tree, test) => elementsOf(tree).filter(test);
