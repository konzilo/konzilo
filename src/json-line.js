// The line a key of a JSON object stands on in its file, for a diagnostic of a file's line, as GNU
// writes one, `file:line: message`.

// The line in `text`, JSON that parses, of the key at `path`, the keys that lead to it from the top,
// or 1 where no object has it. Strings are read whole, so that a brace or a name within one counts for
// nothing.
export function lineOf(text, ...path) {
  const keys = [];
  let depth = 0;
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at];
    if (char === '"') {
      const from = at;
      for (at += 1; at < text.length && text[at] !== '"'; at += 1) if (text[at] === '\\') at += 1;
      // A string followed by a colon is a key.
      if (!/^\s*:/.test(text.slice(at + 1, at + 40))) continue;
      keys[depth - 1] = JSON.parse(text.slice(from, at + 1));
      if (depth === path.length && path.every((key, index) => keys[index] === key)) return text.slice(0, from).split('\n').length;
    } else if (char === '{' || char === '[') {
      depth += 1;
      keys.length = depth;
      keys[depth - 1] = undefined;
    } else if (char === '}' || char === ']') depth -= 1;
  }
  return 1;
}
