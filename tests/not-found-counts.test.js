// What the log of addresses not found counts (ADR 0040), as whoever keeps the counts asks it: the
// service online, whose web server writes each path without its query, and Astro's dev server on a
// local site, which hands over the address as the browser sent it.
//
// - The address a request counts under.
// - The addresses taken out of a file of counts.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { PATH_LIMIT, countedPath, forgetAddresses, readCounts } from '../src/not-found-counts.js';

describe('the address a request counts under', () => {
  test('is its path without its query, so that nothing a visitor sent in a query is kept', () => {
    assert.equal(countedPath('/nowhere/'), '/nowhere/');
    assert.equal(countedPath('/nowhere/?email=someone@example.com'), '/nowhere/');
    assert.equal(countedPath('/nowhere/?'), '/nowhere/');
    assert.equal(countedPath('/nowhere?one=1?two=2'), '/nowhere');
  });

  test('is of at most 300 characters, whatever the length of its query', () => {
    const longest = `/${'a'.repeat(PATH_LIMIT - 1)}`;
    assert.equal(longest.length, 300);
    assert.equal(countedPath(longest), longest);
    assert.equal(countedPath(`${longest}?${'b'.repeat(PATH_LIMIT)}`), longest);
    assert.equal(countedPath(`${longest}a`), null);
  });

  test('is none at or below /_konzilo, with a query or without, but is one for a path that only begins as it does', () => {
    for (const target of ['/_konzilo', '/_konzilo/', '/_konzilo/forms/x', '/_konzilo?a=1', '/_konzilo/?a=1']) assert.equal(countedPath(target), null, target);
    assert.equal(countedPath('/_konzilos/'), '/_konzilos/');
  });

  test('is none for what is no path', () => {
    for (const target of ['', '*', 'http://elsewhere.example/x', '?a=1', undefined, null, 1]) assert.equal(countedPath(target), null, String(target));
  });
});

describe('a file of counts', () => {
  let folder;
  let file;

  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-not-found-counts-${process.pid}-`));
    file = join(folder, 'counts.json');
  });

  after(() => rmSync(folder, { recursive: true, force: true }));

  test('gives no entry of an address with a query, and keeps the mark of one an Admin hid', () => {
    writeFileSync(file, JSON.stringify({ addresses: { '/kept/': { count: 2, last: 10 }, '/hidden/': { count: 1, last: 11, hidden: true }, '/asked/?email=someone@example.com': { count: 1, last: 12 } } }));
    assert.deepEqual(readCounts(file), { '/kept/': { count: 2, last: 10 }, '/hidden/': { count: 1, last: 11, hidden: true } });
  });

  test('lets the addresses it is asked to forget go, with their last slash or without, encoded or not, and keeps what else it holds', () => {
    const entry = { count: 1, last: 10 };
    writeFileSync(file, JSON.stringify({ log: { at: 7 }, addresses: { '/gone': entry, '/gone/': entry, '/caf%C3%A9/': entry, '/left/': entry } }));
    assert.equal(forgetAddresses(file, ['/gone/', '/café']), 3);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { log: { at: 7 }, addresses: { '/left/': entry } });
    assert.equal(forgetAddresses(file, ['/gone/']), 0);
  });
});
