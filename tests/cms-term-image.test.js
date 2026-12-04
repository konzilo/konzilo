// A term's image on a site in several languages, at Save (src/cms/term-image.js): one image for every
// language, chosen in the main language's form, with an alt text in each.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { imagesAtSave } from '../src/cms/term-image.js';

const portrait = { src: '/media/ada-portrait-aaaaaaaaaa.webp', alt: 'Ada on the quay', focalPoint: { x: 0.25, y: 0.5 } };
const forms = (english, swedish, german) => [
  { language: 'en-GB', data: { name: 'Ada', ...(english === undefined ? {} : { image: english }) } },
  { language: 'sv-SE', data: { name: 'Ada', ...(swedish === undefined ? {} : { image: swedish }) } },
  ...(german === undefined ? [] : [{ language: 'de-DE', data: { name: 'Ada', image: german } }]),
];
const at = (english, swedish, german) => imagesAtSave(forms(english, swedish, german), { main: 'en-GB', name: 'image' });

test('gives each other language the main language\'s image and focal point, with its own alt text', () => {
  const { lacking, images } = at(portrait, { src: '/media/old-bbbbbbbbbb.webp', alt: 'Ada på kajen' });
  assert.deepEqual(lacking, []);
  assert.deepEqual([...images], [['sv-SE', { ...portrait, alt: 'Ada på kajen' }]]);
});

test('changes nothing where each language holds the main language\'s image already', () => {
  const { lacking, images } = at(portrait, { ...portrait, alt: 'Ada på kajen' });
  assert.deepEqual(lacking, []);
  assert.deepEqual([...images], []);
});

test('names each language whose image has no alt text, the main language among them, in the order of the forms', () => {
  assert.deepEqual(at(portrait, { src: portrait.src }).lacking, ['sv-SE']);
  assert.deepEqual(at(portrait, undefined).lacking, ['sv-SE'], 'an image not yet given its alt text in that language');
  assert.deepEqual(at(portrait, { ...portrait, alt: '  ' }, { src: portrait.src }).lacking, ['sv-SE', 'de-DE']);
  assert.deepEqual(at({ src: portrait.src }, { ...portrait, alt: 'Ada på kajen' }).lacking, ['en-GB']);
});

test('takes the image out of every language where the main language has none, and asks for no alt text', () => {
  const { lacking, images } = at(undefined, { ...portrait, alt: 'Ada på kajen' });
  assert.deepEqual(lacking, []);
  assert.deepEqual([...images], [['sv-SE', null]]);
  assert.deepEqual([...at(null, undefined).images], [], 'and leaves a language with none as it is');
});

test('leaves out a focal point the main language\'s image has none of', () => {
  const { images } = at({ src: portrait.src, alt: 'Ada' }, { ...portrait, alt: 'Ada på kajen' });
  assert.deepEqual([...images], [['sv-SE', { src: portrait.src, alt: 'Ada på kajen' }]]);
});
