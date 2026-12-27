// A design's zip, read and written with Node alone (ADR 0100): what other programs pack is read, what
// Konzilo packs other programs read, and a zip that would reach outside its folder, or fill the
// machine, is refused before anything of it is taken.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';

import { Refused } from '../src/design/refused.js';
import { MOST_FILES, MOST_UNPACKED, unzip, zipFiles } from '../src/design/zip.js';
import { wordsIn } from '../src/refusals.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/design/zips/${name}.zip`, import.meta.url));

const DESIGN = '{\n  "konzilo": "0.45",\n  "values": { "--kz-page-background-light": "#fdfcf7" },\n  "assets": { "logo": "logos/mark.svg" }\n}\n';
const MARK = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8v8H0z"/></svg>\n';

const texts = (files) => Object.fromEntries([...files].map(([name, bytes]) => [name, bytes.toString('utf8')]));

// A zip written by hand, so that it can say what no honest program writes: each entry { name, content },
// and what its headers say in place of the truth.
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function crafted(entries, end = {}) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, content = '', method = 8, flags = 0x800, mode = 0, host = 3, crc, size, localName = name, at } of entries) {
    const bytes = Buffer.from(content);
    const packed = method === 8 ? deflateRawSync(bytes) : bytes;
    const [called, calledHere] = [name, localName].map((one) => Buffer.from(one, 'latin1'));
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0);
    head.writeUInt16LE(flags, 2);
    head.writeUInt16LE(method, 4);
    head.writeUInt32LE(crc ?? crc32(bytes), 10);
    head.writeUInt32LE(packed.length, 14);
    head.writeUInt32LE(size ?? bytes.length, 18);
    const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), head, calledHere, packed]);
    local.writeUInt16LE(calledHere.length, 26);
    const central = Buffer.alloc(46);
    central.write('PK\x01\x02', 0, 'latin1');
    central.writeUInt16LE((host << 8) | 20, 4);
    head.copy(central, 6);
    central.writeUInt16LE(called.length, 28);
    central.writeUInt32LE((mode << 16) >>> 0, 38);
    central.writeUInt32LE(at ?? offset, 42);
    locals.push(local);
    centrals.push(central, called);
    offset += local.length;
  }
  const directory = Buffer.concat(centrals);
  const last = Buffer.alloc(22);
  last.write('PK\x05\x06', 0, 'latin1');
  last.writeUInt16LE(end.count ?? entries.length, 8);
  last.writeUInt16LE(end.count ?? entries.length, 10);
  last.writeUInt32LE(directory.length, 12);
  last.writeUInt32LE(end.at ?? offset, 16);
  return Buffer.concat([...locals, directory, last]);
}

// What a zip is refused for, in British English.
const refused = (bytes) => {
  try {
    unzip(bytes);
  } catch (error) {
    assert.ok(error instanceof Refused, error.stack);
    return error.refusals.map((refusal) => wordsIn('en', refusal)).join('\n');
  }
  return 'taken';
};

test('reads a zip of each of three other programs, one written as a stream among them', () => {
  assert.deepEqual(texts(unzip(fixture('info-zip'))), { 'design.json': DESIGN, 'logos/mark.svg': MARK });
  assert.deepEqual(texts(unzip(fixture('streamed'))), { 'design.json': DESIGN, 'logos/mark.svg': MARK });
});

test('leaves out what macOS adds to a zip for itself', () => {
  assert.deepEqual(texts(unzip(fixture('macos-folder'))), { 'harbour/design.json': DESIGN, 'harbour/logos/mark.svg': MARK });
  assert.deepEqual(texts(unzip(crafted([{ name: 'design.json', content: DESIGN }, { name: '.DS_Store' }, { name: 'logos/.DS_Store' }]))), { 'design.json': DESIGN });
});

test('writes a zip that gives back each file, byte for byte, by its name', () => {
  const font = Buffer.from(Array.from({ length: 5000 }, (_, index) => (index * 7919) % 256));
  const files = [{ name: 'design.json', content: DESIGN }, { name: 'typefaces/Å.woff2', content: font }, { name: 'empty.txt', content: '' }];
  const read = unzip(zipFiles(files));
  assert.deepEqual([...read.keys()], ['design.json', 'typefaces/Å.woff2', 'empty.txt']);
  assert.ok(read.get('typefaces/Å.woff2').equals(font));
  assert.equal(read.get('design.json').toString('utf8'), DESIGN);
  assert.equal(read.get('empty.txt').length, 0);
});

test('writes the same bytes for the same files at the same moment', () => {
  const files = [{ name: 'design.json', content: DESIGN }];
  const date = new Date('2026-12-26T12:00:00Z');
  assert.ok(zipFiles(files, { date }).equals(zipFiles(files, { date })));
});

test('refuses a zip a file of which would be written outside its folder', () => {
  for (const name of ['../design.json', 'logos/../../mark.svg', '/etc/passwd', 'C:/mark.svg', 'c:mark.svg', '..\\mark.svg', 'logos\\mark.svg', 'logos//mark.svg', './mark.svg', 'logos/..', 'a\0b']) {
    assert.equal(refused(crafted([{ name: 'design.json', content: DESIGN }, { name }])), `the zip holds ‘${name}’, whose name leads out of it or is no path; pack the folder of the design again, with an ordinary program`, JSON.stringify(name));
  }
});

test('refuses a zip with a name longer than any path, at once', { timeout: 20_000 }, () => {
  const long = `${'a/'.repeat(30_000)}mark.svg`;
  const start = performance.now();
  assert.match(refused(crafted([{ name: 'design.json', content: DESIGN }, ...Array.from({ length: 400 }, (_, at) => ({ name: `${at}/${long}` }))])), /^the zip holds ‘0\/(?:a\/){99}…’, whose name leads out of it or is no path;/);
  assert.ok(performance.now() - start < 1_000);
  const most = `${'a/'.repeat(495)}mark.svg`;
  assert.deepEqual([...unzip(crafted([{ name: 'design.json', content: DESIGN }, { name: most }])).keys()], ['design.json', most]);
});

test('refuses a link, whatever it leads to, and anything else that is neither a file nor a folder', () => {
  for (const mode of [0o120777, 0o020666, 0o010644]) {
    assert.equal(refused(crafted([{ name: 'design.json', content: DESIGN }, { name: 'mark.svg', content: 'logos/mark.svg', mode }])), 'the zip holds ‘mark.svg’, which is a link or no file; put the file itself in its place');
  }
  assert.deepEqual(texts(unzip(crafted([{ name: 'logos/', mode: 0o040755 }, { name: 'design.json', content: DESIGN, mode: 0o100644 }]))), { 'design.json': DESIGN });
});

test('refuses a zip that holds one name twice, or a file where it has a folder', () => {
  assert.equal(refused(crafted([{ name: 'design.json', content: DESIGN }, { name: 'design.json', content: '{}' }])), 'the zip holds ‘design.json’ twice; pack the folder of the design again');
  assert.equal(refused(crafted([{ name: 'logos', content: 'x' }, { name: 'logos/mark.svg', content: MARK }])), 'the zip holds ‘logos’ twice; pack the folder of the design again');
});

test('refuses more files, or more bytes unpacked, than a design has', () => {
  assert.equal(refused(crafted(Array.from({ length: MOST_FILES + 1 }, (_, index) => ({ name: `${index}.txt` })))), 'the zip holds more than 500 files; pack only the design and the files it names');
  assert.equal(refused(crafted([{ name: 'design.json', content: DESIGN }], { count: 0xffff })), 'the zip holds more than 500 files; pack only the design and the files it names');
  const half = Buffer.alloc(MOST_UNPACKED / 2 + 1);
  const large = 'the zip comes to more than 50 MB unpacked; pack only the design and the files it names';
  assert.equal(refused(crafted([{ name: 'a.woff2', content: half, crc: 0 }, { name: 'b.woff2', content: half, crc: 0 }])), large);
  // Its headers say that it is small.
  assert.equal(refused(crafted([{ name: 'a.woff2', content: Buffer.alloc(MOST_UNPACKED + 1), size: 10, crc: 0 }])), large);
});

test('refuses a zip locked by a password, and one packed in a way of its own', () => {
  assert.equal(refused(crafted([{ name: 'design.json', content: DESIGN, flags: 0x801 }])), 'the zip is locked by a password; pack the design without one');
  assert.equal(refused(crafted([{ name: 'design.json', content: DESIGN, method: 14 }])), 'the zip holds ‘design.json’ packed in a way Konzilo does not read; pack the design as an ordinary zip');
});

test('refuses a damaged zip, wherever it is damaged', () => {
  const damaged = 'the zip is damaged, or is only a part of one; export it, or download it, again';
  const whole = zipFiles([{ name: 'design.json', content: DESIGN }]);
  assert.equal(refused(whole.subarray(0, whole.length - 30)), damaged);
  assert.equal(refused(Buffer.from('PK\x03\x04', 'latin1')), damaged);
  assert.equal(refused(crafted([{ name: 'design.json', content: DESIGN, crc: 1 }])), damaged);
  assert.equal(refused(crafted([{ name: 'design.json', content: DESIGN, size: 3 }])), damaged);
  assert.equal(refused(crafted([{ name: 'design.json', content: DESIGN, localName: 'other.json1' }])), damaged);
  assert.equal(refused(crafted([{ name: 'design.json', content: DESIGN, at: 0xfffffff0 }])), damaged);
  assert.equal(refused(crafted([{ name: 'design.json', content: DESIGN }], { at: 0xffffffff })), damaged);
  assert.equal(refused(crafted([{ name: 'design.json', content: DESIGN }], { count: 2 })), damaged);
  // Each byte of it changed, one at a time, gives a refusal or the same file, and never a fault.
  for (let at = 0; at < whole.length; at += 1) {
    const changed = Buffer.from(whole);
    changed[at] ^= 0x5a;
    if (refused(changed) === 'taken') for (const [, bytes] of unzip(changed)) assert.equal(bytes.toString('utf8'), DESIGN, `byte ${at}`);
  }
});
