// The IDs a post names (ADR 0063): those its fields of kind `document` give, and those the internal
// links in its body lead to, read as the body check reads a body, so that a line in a code block
// names nothing. Whatever asks which posts name a document reads it here.

import { internalAddress } from '../format/internal-link.js';
import { reader as siteReader } from './reader.js';

// The IDs the internal links in `body` lead to, in their order, a link in a container among them.
// A body the reader cannot read names none.
export function linkedIds(body, reader = siteReader) {
  const found = [];
  const walk = (node) => {
    if (node.type === 'link') {
      const id = internalAddress(node.url)?.id;
      if (id) found.push(id);
    }
    for (const child of node.children ?? []) walk(child);
  };
  try {
    walk(reader.tree(body));
  } catch {
    // Nothing to add.
  }
  return found;
}

// The IDs a post with the frontmatter `fields` and the body `body` names, once each: those its
// fields named `documentFields`, its type's of kind `document`, give, one or a list, an ID of
// digits alone being a number to YAML, and those its body's links lead to.
export function idsNamed(fields, body, documentFields, reader = siteReader) {
  const given = documentFields.flatMap((name) => [fields[name]].flat().filter((one) => typeof one === 'string' || typeof one === 'number').map(String));
  return [...new Set([...given.filter((id) => id !== ''), ...linkedIds(body, reader)])];
}
