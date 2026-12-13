// A mark of one kind taken out of a block's text, which keeps its words: what the act `unmark`
// does (format/acts.js). The text is Markdown as the content format writes it (content-format.md,
// Inline elements): bold as `**`, italic as `_` or `*`, strikethrough as `~~`, a link as
// `[text](address)`, inline code between backticks, and each of them, with superscript and
// subscript, as its raw tag. It is read here by those forms alone, with no reader: what stands
// in inline code, in a link's address or behind a backslash is no mark.

// The raw tags each mark is written as.
const TAGS = { strong: ['strong'], em: ['em'], s: ['del', 's'], sup: ['sup'], sub: ['sub'], a: ['a'], code: ['code'] };
// The marker bold and italic are written with, how many of it each takes, and strikethrough's.
const RUNS = { strong: { kinds: ['star', 'under'], takes: 2, fits: (length) => length >= 2 }, em: { kinds: ['star', 'under'], takes: 1, fits: (length) => length % 2 === 1 }, s: { kinds: ['tilde'], takes: 2, fits: (length) => length === 2 } };
const RUN_KINDS = { '*': 'star', _: 'under', '~': 'tilde' };

const TAG = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)(?:\s[^>]*)?>/;
const COMMENT = /^<!--[\s\S]*?-->/;
const isWord = (char) => char !== undefined && /[\p{L}\p{N}]/u.test(char);
const isSpace = (char) => char === undefined || /\s/.test(char);

// The text as its pieces: inline code, a character behind a backslash, a raw tag, a run of one
// marker, and every other character by itself.
function piecesOf(text) {
  const pieces = [];
  let at = 0;
  while (at < text.length) {
    const char = text[at];
    const rest = text.slice(at);
    if (char === '\\' && at + 1 < text.length && /[!-/:-@[-`{-~]/.test(text[at + 1])) {
      pieces.push({ kind: 'kept', raw: text.slice(at, at + 2) });
      at += 2;
    } else if (char === '`') {
      const fence = /^`+/.exec(rest)[0];
      const close = new RegExp(`(?<!\`)${fence}(?!\`)`).exec(rest.slice(fence.length));
      if (close) {
        const raw = rest.slice(0, fence.length + close.index + fence.length);
        pieces.push({ kind: 'code', raw, code: raw.slice(fence.length, -fence.length) });
        at += raw.length;
      } else {
        pieces.push({ kind: 'kept', raw: fence });
        at += fence.length;
      }
    } else if (char === '<' && COMMENT.test(rest)) {
      const [raw] = COMMENT.exec(rest);
      pieces.push({ kind: 'kept', raw });
      at += raw.length;
    } else if (char === '<' && TAG.test(rest)) {
      const [raw, , name] = TAG.exec(rest);
      pieces.push({ kind: 'tag', raw, name: name.toLowerCase() });
      at += raw.length;
    } else if (Object.hasOwn(RUN_KINDS, char)) {
      let end = at;
      while (text[end] === char) end += 1;
      pieces.push({ kind: RUN_KINDS[char], raw: text.slice(at, end), before: text[at - 1], after: text[end] });
      at = end;
    } else {
      pieces.push({ kind: 'char', raw: char });
      at += 1;
    }
  }
  return pieces;
}

// The piece that closes what the piece at `from` opens, `open` and `close` characters of their
// own, one within another counted; -1 where none does.
function closing(pieces, from, open, close) {
  let depth = 0;
  for (let at = from; at < pieces.length; at += 1) {
    if (pieces[at].kind !== 'char') continue;
    if (pieces[at].raw === open) depth += 1;
    else if (pieces[at].raw === close) {
      depth -= 1;
      if (depth === 0) return at;
    }
  }
  return -1;
}

// Makes the address of each link and image written as Markdown in `pieces` no text, its pieces
// kept as they are, and gives the links and images: each { open, close, end, image }, the pieces
// of its `[`, its `]` and the `)` that ends its address.
function keepAddresses(pieces) {
  const links = [];
  for (let open = 0; open < pieces.length; open += 1) {
    if (pieces[open].kind !== 'char' || pieces[open].raw !== '[') continue;
    const close = closing(pieces, open, '[', ']');
    if (close === -1 || pieces[close + 1]?.kind !== 'char' || pieces[close + 1].raw !== '(') continue;
    const end = closing(pieces, close + 1, '(', ')');
    if (end === -1) continue;
    links.push({ open, close, end, image: pieces[open - 1]?.kind === 'char' && pieces[open - 1].raw === '!' });
  }
  for (const { close, end } of links) for (let at = close + 1; at <= end; at += 1) pieces[at] = { kind: 'kept', raw: pieces[at].raw };
  return links;
}

// Inline code's words as text that is read as typed: a backslash before what Markdown would read
// as more.
const typed = (code) => {
  const words = code.length > 2 && code.startsWith(' ') && code.endsWith(' ') && code.trim() !== '' ? code.slice(1, -1) : code;
  return words
    .replace(/[\\`*[\]]/g, '\\$&')
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_')
    .replace(/<(?=[a-zA-Z/!])/g, '\\<')
    .replace(/&(?=#?[a-zA-Z0-9]+;)/g, '\\&');
};

// `text` without every mark of the kind `mark`, one of the marks an act takes out (MARKS,
// format/acts.js), its words kept. A text that holds none, and a kind that is none of them, gives
// the text as it is.
export function unmarked(text, mark) {
  if (!Object.hasOwn(TAGS, mark)) return text;
  const pieces = piecesOf(text ?? '');
  const links = keepAddresses(pieces);
  const gone = new Set();

  for (const [at, piece] of pieces.entries()) if (piece.kind === 'tag' && TAGS[mark].includes(piece.name)) gone.add(at);

  if (mark === 'a') {
    for (const { open, close, end, image } of links) {
      if (image) continue;
      gone.add(open);
      for (let at = close; at <= end; at += 1) gone.add(at);
    }
  }

  if (mark === 'code') {
    for (const piece of pieces) if (piece.kind === 'code') Object.assign(piece, { kind: 'char', raw: typed(piece.code) });
  }

  if (Object.hasOwn(RUNS, mark)) {
    const { kinds, takes, fits } = RUNS[mark];
    for (const kind of kinds) {
      let opener = null;
      for (const piece of pieces) {
        if (piece.kind !== kind || !fits(piece.raw.length)) continue;
        // An underscore within a word is a letter of it.
        const within = kind === 'under' && isWord(piece.before) && isWord(piece.after);
        const opens = !isSpace(piece.after) && !within;
        const closes = !isSpace(piece.before) && !within;
        if (opener !== null && closes) {
          opener.raw = opener.raw.slice(takes);
          piece.raw = piece.raw.slice(takes);
          opener = null;
        } else if (opener === null && opens) opener = piece;
      }
    }
  }

  return pieces.filter((_, at) => !gone.has(at)).map(({ raw }) => raw).join('');
}
