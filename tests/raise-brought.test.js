// What a release's own steps make of a site's source as it was (raise/lib/brought.js), which a raise
// tells from a loss: by the steps the release's builder runs, and by the ID Git gives what they make.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { describe, test } from 'node:test';

import { broughtForward } from '../raise/lib/brought.js';

const settings = (country) => `${JSON.stringify({ title: 'The Gentle Garden', search: { publisher: { name: 'The Gentle Garden', country } } }, null, 2)}\n`;
const idOf = (text) => execFileSync('git', ['hash-object', '--stdin'], { input: text, encoding: 'utf8' }).trim();

// A source whose files are `files`, { path: text }: what it holds, { path: ID }, and a site that gives
// what an ID holds, saying in `asked` which it was asked for.
function sourceOf(files) {
  const source = Object.fromEntries(Object.entries(files).map(([path, text]) => [path, idOf(text)]));
  const texts = Object.fromEntries(Object.entries(files).map(([path, text]) => [source[path], text]));
  const asked = [];
  const get = async (address) => {
    const shas = new URL(address).searchParams.get('shas').split(',');
    asked.push(...shas);
    return new Response(JSON.stringify(shas.map((sha) => ({ sha, content: Buffer.from(texts[sha]).toString('base64') }))));
  };
  return { source, asked, site: { origin: { git: 'http://git' }, get, repository: 'site/source' } };
}

describe('what a release brings forward of a site\'s source', () => {
  test('is a file in a shape its steps change, by the ID of what they make of it', async () => {
    const { site, source } = sourceOf({ 'settings.json': settings('Sweden'), 'articles/a.md': '---\ntitle: "A"\n---\n' });
    assert.deepEqual(await broughtForward(site, 'Bearer x', source), { 'settings.json': idOf(settings('SE')) });
  });

  test('is nothing of a source already in the shape the release reads', async () => {
    const { site, source } = sourceOf({ 'settings.json': settings('SE') });
    assert.deepEqual(await broughtForward(site, 'Bearer x', source), {});
  });

  test('is read of no original, which no step is given', async () => {
    const { site, source, asked } = sourceOf({ 'settings.json': settings('SE'), 'media/hill.webp': 'a pointer', 'documents/prices.pdf': 'another' });
    await broughtForward(site, 'Bearer x', source);
    assert.deepEqual(asked, [source['settings.json']]);
  });
});
