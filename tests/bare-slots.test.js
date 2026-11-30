// A block's slot as Body.astro hands it to a container's component (ADR 0068): Astro's compiler
// gives a list of named slots written on elements as objects, each of a function of a template that
// holds the element's tags around the slot's content, and bareSlots() gives them as one object, each
// slot a template of its content alone, as the compiler gives the default slot, so that Astro hands the content the arguments a
// component renders the slot with, and renders it with nothing around it where it is given none.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderTemplate } from 'astro/runtime/server/index.js';
import { bareSlots } from '../src/astro/bare-slots.js';

const content = (place) => `in ${place}`;
const result = {};

test('gives each slot a template of the slot\'s content alone, the element\'s tags left out, in one object', () => {
  let given;
  const slots = bareSlots([{ 'block-0': (called) => {
    given = called;
    return renderTemplate`<konzilo>${content}</konzilo>`;
  } }, { 'block-2': () => renderTemplate`<konzilo>${content}</konzilo>` }]);
  assert.deepEqual(Object.keys(slots), ['block-0', 'block-2']);
  const template = slots['block-0'](result);
  assert.equal(given, result);
  assert.deepEqual([...template.htmlParts], ['', '']);
  assert.deepEqual(template.expressions, [content]);
});

test('keeps every expression of a slot\'s template, in order, and gives an empty list no slots', () => {
  const head = { type: 'maybe-head' };
  const template = bareSlots([{ x: () => renderTemplate`${head}<konzilo>${content}</konzilo>` }]).x(result);
  assert.deepEqual([...template.htmlParts], ['', '', '']);
  assert.deepEqual(template.expressions, [head, content]);
  assert.deepEqual(bareSlots([]), {});
});
