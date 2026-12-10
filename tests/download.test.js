// What a library entry's file field downloads (ADR 0063): the file it shows, by the name it was
// added under or its address's last part, and whether it offers a download at all, an unsaved file
// always and a saved one where the source can be read.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { offered, shownFile } from '../src/cms/download.js';

const source = { file: async () => new Blob(['x']) };

describe('the file a field downloads', () => {
  test('is none while the field shows none', () => {
    assert.equal(shownFile('', new Map()), null);
  });

  test('is a saved file by its address\'s last part, decoded', () => {
    assert.deepEqual(shownFile('/media/harbour%20view-0123456789.webp', new Map()), { address: '/media/harbour%20view-0123456789.webp', name: 'harbour view-0123456789.webp' });
    assert.deepEqual(shownFile('../documents/report-0123456789.pdf?v=2', new Map()), { address: '../documents/report-0123456789.pdf?v=2', name: 'report-0123456789.pdf' });
  });

  test('is a file added in this form by the name it was added under', () => {
    assert.deepEqual(shownFile('blob:http://localhost/4f2a', new Map([['blob:http://localhost/4f2a', 'Harbour.webp']])), { address: 'blob:http://localhost/4f2a', name: 'Harbour.webp' });
  });
});

describe('a download, offered', () => {
  test('for an unsaved file, whether or not the source can be read', () => {
    assert.equal(offered('blob:http://localhost/4f2a', null), true);
    assert.equal(offered('blob:http://localhost/4f2a', source), true);
  });

  test('for a saved file only where the source can be read', () => {
    assert.equal(offered('/media/harbour-0123456789.webp', source), true);
    assert.equal(offered('/media/harbour-0123456789.webp', null), false);
  });

  test('never for no file, or an address that names no file in the source', () => {
    assert.equal(offered('', source), false);
    assert.equal(offered('https://example.org/harbour.webp', source), false);
  });
});
