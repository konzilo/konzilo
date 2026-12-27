// Forgejo's settings, the text of its `app.ini`, read as Forgejo's own library for them does (go-ini
// 1.68, by the options its modules/setting/config_provider.go gives it), and given the key it seals by
// (key.js): a section given twice is one, of a setting given twice the last counts, `=` and `:` both
// stand between a name and its value, a value may be in quotes, which are no part of it, and over
// several lines in backticks or three quotation marks, and `#` and `;` begin words after a value that is
// in none. A key read otherwise than Forgejo reads it would lock everybody out.

const LONG = '"""';

// Where the words after the value `text` begin, or its end.
function wordsAt(text) {
  const quote = text[0] === "'" || text[0] === '"' ? text[0] : null;
  let within = quote !== null;
  for (let at = within ? 1 : 0; at < text.length; at += 1) {
    if (within && quote === '"' && text[at] === '\\') at += 1;
    else if (within) within = text[at] !== quote;
    else if (text[at] === '#' || text[at] === ';') return at;
  }
  return text.length;
}

// The value that begins in `rest`, what follows the name on its line, and may go on in the lines after
// it, which `next()` gives one by one, and null where there is none.
function valueFrom(rest, next) {
  const text = rest.trimStart();
  const quote = text.length > LONG.length && text.startsWith(LONG) ? LONG : text.startsWith('`') ? '`' : null;
  if (quote !== null) {
    let before = '';
    for (let line = text.slice(quote.length); line !== null; line = next()) {
      if (line.includes(quote)) return before + line.slice(0, line.lastIndexOf(quote));
      before += line;
    }
    return before;
  }
  const value = text.slice(0, wordsAt(text)).trim();
  const last = value.length - 1;
  return ["'", '"'].some((one) => last > 0 && value[0] === one && value.indexOf(one, 1) === last) ? value.slice(1, -1) : value;
}

// Each line of `text` with its end, and what it reads as: `headings`, { section, at }, and `values`,
// { section, name, value, from, to }, the lines from `from` to before `to` its own.
function read(text) {
  const lines = text.match(/[^\n]*\n|[^\n]+/g) ?? [];
  const [headings, values] = [[], []];
  let section = '';
  for (let at = 0; at < lines.length; at += 1) {
    const line = (at === 0 ? lines[at].replace(/^\ufeff/, '') : lines[at]).trimStart();
    if (line === '' || line.startsWith('#') || line.startsWith(';')) continue;
    if (line.startsWith('[')) {
      section = line.slice(1, line.lastIndexOf(']'));
      headings.push({ section, at });
      continue;
    }
    const pair = /^(?:"""(.+?)"""[^=:]*|"([^"]+)"[^=:]*|`([^`]+)`[^=:]*|([^=:"`][^=:]*))[=:]([^]*)$/.exec(line);
    if (pair === null) continue;
    const from = at;
    const value = valueFrom(pair[5], () => (at + 1 < lines.length ? lines[at += 1] : null));
    values.push({ section, name: (pair[1] ?? pair[2] ?? pair[3] ?? pair[4]).trim(), value, from, to: at + 1 });
  }
  return { lines, headings, values };
}

// The value of each setting of `text`, by its section and its name, a NUL between; '' the section of
// what is before the first.
export const settingsOf = (text) => Object.fromEntries(read(text).values.map(({ section, name, value }) => [`${section}\0${name}`, value]));

// `value` as it is written after `=`, so that it is read again as it is.
export function valueWritten(value) {
  const written = [value, `\`${value}\``, `${LONG}${value}${LONG}`].find((one) => settingsOf(`A = ${one}\nB = 1\n`)['\0A'] === value);
  if (written === undefined) throw new Error('Forgejo\'s settings cannot hold such a value');
  return written;
}

// Where settingsOf() has the key Forgejo seals by.
export const SECRET_KEY = 'security\0SECRET_KEY';

// Forgejo's settings `text` with the key `key` where Forgejo reads it, and nothing else changed. Throws
// where that cannot be.
export function withKey(text, key) {
  const { lines, headings, values } = read(text);
  const own = values.findLast(({ section, name }) => `${section}\0${name}` === SECRET_KEY);
  const heading = headings.find(({ section }) => section === 'security');
  const line = `SECRET_KEY = ${key}\n`;
  const ended = (one) => (one === undefined || one.endsWith('\n') ? one : `${one}\n`);
  if (own) lines.splice(own.from, own.to - own.from, line);
  else if (heading) lines.splice(heading.at, 1, ended(lines[heading.at]), line);
  else lines.splice(0, lines.length, ...lines.map(ended), ...(text.trim() === '' ? [] : ['\n']), '[security]\n', line);
  const written = lines.join('');
  const { [SECRET_KEY]: now, ...others } = settingsOf(written);
  const { [SECRET_KEY]: before, ...same } = settingsOf(text);
  if (now !== key || JSON.stringify(others) !== JSON.stringify(same)) throw new Error('Forgejo\'s settings cannot be given a key: they are not written as Forgejo writes them');
  return written;
}
