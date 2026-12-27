// How a value of a design is read, as a browser's own tokenizer reads it (CSS Syntax 3), before
// Konzilo writes it into the site's stylesheet: what could end the declaration or the rule it
// stands in, or would leave them open, is found, and so is every address and every other value it
// leads to, however it is written.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readValue, withAddresses } from '../src/design/css-value.js';

const faultOf = (text) => readValue(text).fault;

test('takes a value as it is written: colours, lengths, formulas, families and features', () => {
  for (const text of [
    '#0F5C4D', 'rgb(from var(--kz-page-text-light) r g b / 0.5)', '1.55', '-0.01em', '90%',
    'clamp(1rem, 0.4286rem + 2.8571vw, 3rem)',
    'max(0.75rem, calc(var(--kz-type-body-size) * pow(var(--kz-type-base), -2)))',
    '0 1px 2px rgb(34 34 34 / 0.06), 0 4px 12px -2px rgb(34 34 34 / 0.1)',
    'Mona Sans, "Liberation Mono", monospace', '"ss05", "ss07"', '"wdth" 90, "opsz" 0',
    'cubic-bezier(0.2, 0, 0, 1)', 'linear-gradient(to right, #fff, #eee 50%)', '[full-start] 1fr [full-end]',
    'red /* as the brand has it */', '"a; b } c \\" d"', '\n  1rem\n', 'U+26', '1e3px', '\\66 oo',
  ]) assert.equal(faultOf(text), null, text);
});

test('finds what could end the declaration or the rule', () => {
  for (const [text, mark] of [
    ['red; } body { display: none', ';'], ['red}', '}'], ['{}', '{'], ['red !important', '!'], ['@import "x"', '@'],
    ['1px <!-- 2px', '<'], ['"</style>"', '<'], ['1px /* </style> */', '<'], ['url(</style>)', '<'],
    // One within brackets ends no declaration in a browser, but is none a value needs.
    ['if(style(--a: b): red; else: blue)', ';'], ['a)', ')'], ['(a]', ']'], ['calc(1px + 2px))', ')'],
  ]) assert.deepEqual(faultOf(text), { kind: 'mark', mark }, text);
});

test('finds what is left open, and would take in what follows it', () => {
  assert.deepEqual(faultOf('calc(1px + 2px'), { kind: 'open', what: 'bracket' });
  assert.deepEqual(faultOf('[a'), { kind: 'open', what: 'bracket' });
  assert.deepEqual(faultOf('"Mona Sans'), { kind: 'open', what: 'string' });
  assert.deepEqual(faultOf('\'Mona Sans'), { kind: 'open', what: 'string' });
  assert.deepEqual(faultOf('"Mona Sans\\'), { kind: 'open', what: 'string' });
  assert.deepEqual(faultOf('red /* the brand'), { kind: 'open', what: 'comment' });
  assert.deepEqual(faultOf('url(a.svg'), { kind: 'open', what: 'bracket' });
  // A backslash last would take the semicolon Konzilo writes after it.
  assert.deepEqual(faultOf('red\\'), { kind: 'open', what: 'escape' });
});

test('finds what no browser reads as one value', () => {
  for (const text of ['"Mona\nSans"', 'a \\\n b', 'url(a b.svg)', 'url(a"b.svg)', 'url(var(--kz-a))', 'a\0b', 'a\ud800b']) assert.deepEqual(faultOf(text), { kind: 'unreadable' }, JSON.stringify(text));
  for (const text of ['', '  ', '/* nothing */']) assert.deepEqual(faultOf(text), { kind: 'empty' }, JSON.stringify(text));
  // A function of a stylesheet's own, which a design cannot bring.
  for (const text of ['--own()', 'calc(1px + --own(2))', '\\2d-own()']) assert.deepEqual(faultOf(text), { kind: 'unreadable' }, text);
  // A custom property that is one of these has no value.
  for (const text of ['initial', ' INHERIT ', 'unset', 'revert', 'revert-layer', '\\69nitial']) assert.deepEqual(faultOf(text), { kind: 'empty' }, text);
  assert.equal(faultOf('"initial"'), null);
});

test('gives each other property a value refers to, a fallback\'s among them', () => {
  assert.deepEqual(readValue('min(calc(100% - 2 * var(--kz-a)), VAR( --kz-b , var(--kz-c)))').properties, ['--kz-a', '--kz-b', '--kz-c']);
  assert.deepEqual(readValue('v\\61r(--kz-a) var(/* here */ --kz-\\62)').properties, ['--kz-a', '--kz-b']);
  assert.deepEqual(readValue('"var(--kz-a)" /* var(--kz-b) */').properties, []);
  for (const text of ['var()', 'var(red)', 'var("--kz-a")', 'var(1px)']) assert.deepEqual(faultOf(text), { kind: 'unreadable' }, text);
});

test('gives each address a value leads to, however it is written', () => {
  for (const [text, addresses] of [
    ['url(grain.svg)', ['grain.svg']], ['url( "grain.svg" )', ['grain.svg']], ['URL(\'a/grain.svg\') repeat', ['a/grain.svg']],
    ['u\\72l(//elsewhere.example/a.png)', ['//elsewhere.example/a.png']], ['url("\\68ttps://elsewhere.example/a")', ['https://elsewhere.example/a']],
    ['src("a.svg")', ['a.svg']], ['image-set("a.png" 1x, "b.png" 2x type("image/png"))', ['a.png', 'b.png']],
    ['-webkit-image-set(url(a.png) 1x)', ['a.png']], ['image("a.png", red)', ['a.png']], ['url()', ['']],
    ['linear-gradient(red, blue)', []], ['"url(a.png)"', []],
  ]) assert.deepEqual(readValue(text), { fault: null, properties: [], addresses }, text);
  // An address nobody can read before the page is drawn.
  for (const text of ['src(var(--kz-a))', 'src(attr(href))', 'image-set(var(--kz-a) 1x)']) assert.deepEqual(faultOf(text), { kind: 'unreadable' }, text);
});

test('puts another address in the place of each a browser reads, and leaves every other character as it stands', () => {
  const led = (address) => (address === 'https://elsewhere.example/a' ? null : `/served/${address}`);
  for (const [text, expected] of [
    ['url(grain.svg)', 'url("/served/grain.svg")'], ['URL( "grain.svg" )  repeat', 'URL( "/served/grain.svg" )  repeat'], ['url( grain.svg )', 'url("/served/grain.svg")'],
    ['url("pict\\75 re.svg")', 'url("/served/picture.svg")'], ['u\\72l(gr\\61 in.svg)', 'u\\72l("/served/grain.svg")'],
    ['image-set("a.png" 1x, url(b.png) 2x type("image/png"))', 'image-set("/served/a.png" 1x, url("/served/b.png") 2x type("image/png"))'],
    ['url(https://elsewhere.example/a), url(\'it"s.svg\')', 'url(https://elsewhere.example/a), url("/served/it\\22 s.svg")'], ['url("a\\a b\\5c c.svg")', 'url("/served/a\\a b\\5c c.svg")'],
    ['"url(a.png)" /* url(b.png) */ 1px', '"url(a.png)" /* url(b.png) */ 1px'], ['clamp(1rem,  2vw, 3rem)', 'clamp(1rem,  2vw, 3rem)'],
    // A stylesheet of a site's own, which is held to none of a design's limits.
    [`url("data:image/svg+xml,<svg/>${'a'.repeat(20_000)}")`, `url("/served/data:image/svg+xml,<svg/>${'a'.repeat(20_000)}")`], ['--own(1px) image-set(var(--a) 1x)', '--own(1px) image-set(var(--a) 1x)'],
  ]) assert.equal(withAddresses(text, led), expected, text.slice(0, 80));
  for (const text of ['url(a b)', 'url("a']) assert.equal(withAddresses(text, led), null, text);
});

test('knows an address still open from one that is closed, at any depth', () => {
  for (const text of [
    'image-set("a.png" 1x) var(--kz-a)', 'image-set(image("a.png") 1x) var(--kz-a)', 'url("a.png") var(--kz-a, url("b.png")) var(--kz-b)',
    'linear-gradient(var(--kz-a), var(--kz-b)), image-set("a.png" 1x)',
  ]) assert.equal(faultOf(text), null, text);
  for (const text of ['image-set(image("a.png") 1x, var(--kz-a) 2x)', 'image-set(calc((1px + var(--kz-a))))', 'image-set("a.png" 1x) image(var(--kz-a))']) assert.deepEqual(faultOf(text), { kind: 'unreadable' }, text);
});

test('takes a value no longer and no deeper than a fixed measure, far above what one needs', () => {
  assert.equal(faultOf(`"${'a'.repeat(9_998)}"`), null);
  assert.deepEqual(faultOf(`"${'a'.repeat(9_999)}"`), { kind: 'long', most: 10_000 });
  const nested = (open, close, depth) => `${open.repeat(depth)}1px${close.repeat(depth)}`;
  for (const [open, close] of [['(', ')'], ['[', ']'], ['calc(', ')'], ['var(--kz-a,', ')']]) {
    assert.equal(faultOf(nested(open, close, 100)), null, open);
    assert.deepEqual(faultOf(nested(open, close, 101)), { kind: 'deep', most: 100 }, open);
  }
  // Many beside one another are no depth.
  assert.equal(faultOf('var(--kz-a) '.repeat(800)), null);
});
