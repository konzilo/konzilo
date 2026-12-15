// The document library in the editor (ADR 0063), what can be told without a browser: what a file
// chosen is refused for before anything is sent, a PDF, a JPEG, a PNG or a WebP by its first bytes,
// at most 100 MB, and a correction of the type the document has; the name its original gets, which the same file always gets; the size its cover is drawn at; what the
// list says of an entry beside its title; and the refusal of a deletion while a published or
// scheduled post names the document, which a draft never stops.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, test } from 'node:test';

import { aboutMarks, aboutWords, deletionRefusal, documentsFrom } from '../src/cms/document/library.js';
import { coverScale, documentChoice, MOST_COVER_PIXELS } from '../src/cms/document/upload.js';
import { documentOriginalName } from '../src/format/documents.js';
import { useInterfaceLanguage } from '../src/cms/interface-language.js';

const PDF = new File([Buffer.from('%PDF-1.7\n%%EOF\n')], 'Annual report 2026.PDF');

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const PNG = Buffer.from('\x89PNG\r\n\x1a\n\x00\x00', 'latin1');
const WEBP = Buffer.from('RIFF\x10\x00\x00\x00WEBPVP8 ', 'latin1');

describe('a file chosen as a document', () => {
  test('is taken as a PDF, a JPEG, a PNG or a WebP by its first bytes, whatever its name says', async () => {
    useInterfaceLanguage('en');
    assert.deepEqual(await documentChoice(PDF), { type: 'pdf' });
    assert.deepEqual(await documentChoice(new File([Buffer.from('%PDF-1.4')], 'named.txt')), { type: 'pdf' });
    assert.deepEqual(await documentChoice(new File([JPEG], 'photo.png')), { type: 'jpeg' });
    assert.deepEqual(await documentChoice(new File([PNG], 'chart')), { type: 'png' });
    assert.deepEqual(await documentChoice(new File([WEBP], 'scan.webp')), { type: 'webp' });
    const none = 'The file is of none of the types the site takes as a document: PDF, JPEG, PNG and WebP.';
    assert.deepEqual(await documentChoice(new File([Buffer.from('<html>')], 'report.pdf')), { problem: none });
    assert.deepEqual(await documentChoice(new File([Buffer.from('GIF89a')], 'moving.gif')), { problem: none });
    assert.deepEqual(await documentChoice(new File([], 'empty.pdf')), { problem: none });
    useInterfaceLanguage('sv');
    assert.deepEqual(await documentChoice(new File([Buffer.from('<html>')], 'report.pdf')), { problem: 'Filen är av ingen av de typer som webbplatsen tar som dokument: PDF, JPEG, PNG och WebP.' });
  });

  test('as a corrected file is refused where it is of another type than the document\'s, since its address ends in it', async () => {
    useInterfaceLanguage('en');
    assert.deepEqual(await documentChoice(new File([PNG], 'chart.png'), 'png'), { type: 'png' });
    assert.deepEqual(await documentChoice(new File([PNG], 'chart.png'), 'pdf'), { problem: 'A corrected file keeps the document’s type, since its address ends in it, and this file is a PNG, not a PDF. Add it to the document library as a document of its own.' });
    useInterfaceLanguage('sv');
    assert.deepEqual(await documentChoice(PDF, 'webp'), { problem: 'En rättad fil behåller dokumentets typ, eftersom adressen slutar med den, och den här filen är PDF, inte WebP. Lägg till den i dokumentbiblioteket som ett eget dokument.' });
  });

  test('is refused over 100 MB, 100,000,000 bytes, as every size the site writes is counted, before its bytes are read', async () => {
    useInterfaceLanguage('en');
    const large = { size: 100_000_001, slice: () => assert.fail('nothing is read') };
    assert.deepEqual(await documentChoice(large), { problem: 'The file is larger than the 100\u00a0MB the site takes.' });
    const most = new File([Buffer.from('%PDF-1.7')], 'most.pdf');
    Object.defineProperty(most, 'size', { value: 100_000_000 });
    assert.deepEqual(await documentChoice(most), { type: 'pdf' });
    useInterfaceLanguage('sv');
    assert.deepEqual(await documentChoice(large), { problem: 'Filen är större än de 100\u00a0MB som webbplatsen tar emot.' });
  });

  test('gets its original\'s name as an uploaded image\'s, ending in its type, so that the same file twice is one original', async () => {
    const bytes = new Uint8Array(await PDF.arrayBuffer());
    const hash = createHash('sha256').update(bytes).digest('hex');
    assert.equal(await documentOriginalName(PDF.name, bytes), `annual-report-2026-${hash.slice(0, 10)}.pdf`);
    assert.equal(await documentOriginalName('Ångström – Översikt.pdf', bytes), `angstrom-oversikt-${hash.slice(0, 10)}.pdf`);
    const sha = (given) => createHash('sha256').update(given).digest('hex').slice(0, 10);
    assert.equal(await documentOriginalName('Photo.JPG', JPEG), `photo-${sha(JPEG)}.jpeg`);
    assert.equal(await documentOriginalName('chart.png', PNG), `chart-${sha(PNG)}.png`);
    assert.equal(await documentOriginalName('Scan', WEBP), `scan-${sha(WEBP)}.webp`);
    assert.equal(await documentOriginalName('moving.gif', Buffer.from('GIF89a')), null);
  });

  test('has its first page drawn at the upload\'s longest side, within what any canvas takes', () => {
    const a4 = { width: 595, height: 842 };
    assert.equal(Math.round(842 * coverScale(a4, 1600)), 1600);
    assert.equal(Math.round(842 * coverScale(a4, 3840)), 3840, 'the default longest side, within it');
    const scale = coverScale(a4, 16383);
    assert.ok(595 * scale * 842 * scale <= MOST_COVER_PIXELS + 1, 'an A4 page at the largest longest side would be more than a canvas takes');
    assert.ok(842 * scale < 16383);
    assert.equal(Math.round(595 * coverScale({ width: 842, height: 595 }, 1000)), Math.round(595 * 1000 / 842), 'by its longest side, landscape too');
  });
});

const ANNUAL = { id: 'd0c000000001', title: 'Annual report', size: 2_516_582, names: [{ id: 'aaaaaaaaaaaa', type: 'report', title: 'The annual report', status: 'published' }, { id: 'bbbbbbbbbbbb', type: 'report', title: 'Next year', status: 'scheduled' }] };
const ANNEX = { id: 'd0c000000002', title: 'Annex', size: null, names: [] };

describe('the document library\'s list', () => {
  test('says beside each entry its file\'s size, in thousands as the site says it, and the published and scheduled posts that name it', () => {
    useInterfaceLanguage('en');
    assert.equal(aboutWords(ANNUAL), '2.5\u00a0MB · Named by ‘The annual report’ and ‘Next year’ (scheduled)');
    assert.equal(aboutWords(ANNEX), 'Named by no published or scheduled post');
    assert.deepEqual(aboutMarks([ANNUAL, ANNEX]), { 'document-library/d0c000000001': aboutWords(ANNUAL), 'document-library/d0c000000002': aboutWords(ANNEX) });
    useInterfaceLanguage('sv');
    assert.equal(aboutWords(ANNUAL), '2,5\u00a0MB · Nämns av ”The annual report” och ”Next year” (schemalagt)');
  });

  test('asks the service with what the editor signed in with, never kept by the browser', async () => {
    const asked = [];
    const ask = async (address, init) => {
      asked.push([address, init.headers.authorization, init.cache]);
      return { ok: true, status: 200, json: async () => ({ documents: [ANNUAL], unread: [] }) };
    };
    assert.deepEqual(await documentsFrom({ credential: () => 'token mine', ask }).list(), { documents: [ANNUAL], unread: [] });
    assert.deepEqual(asked, [['/_konzilo/documents', 'token mine', 'no-store']]);
    await assert.rejects(documentsFrom({ credential: () => null, ask }).list(), /nobody is signed in/);
    await assert.rejects(documentsFrom({ credential: () => 'token mine', ask: async () => ({ ok: false, status: 502 }) }).list(), /502/);
    await assert.rejects(documentsFrom({ credential: () => 'token mine', ask: async () => ({ ok: true, status: 200, json: async () => ({ documents: [] }) }) }).list(), /no list/);
  });
});

describe('deleting a document library entry', () => {
  test('is refused while a published or scheduled post names the document, naming those posts', () => {
    useInterfaceLanguage('en');
    assert.equal(deletionRefusal({ documents: [ANNUAL, ANNEX], unread: [] }, ['document-library/d0c000000001']), '‘Annual report’ was not deleted, since a published or scheduled post names it: ‘The annual report’ and ‘Next year’ (scheduled). Take the document out of them first.');
    assert.match(deletionRefusal({ documents: [ANNUAL, ANNEX], unread: [] }, ['document-library/d0c000000002', 'document-library/d0c000000001']), /^‘Annual report’ was not deleted/);
  });

  test('is refused while a post cannot be read, which may name it, naming that post', () => {
    useInterfaceLanguage('en');
    const unread = ['reports/ffffffffffff.md', 'articles/sv-SE/eeeeeeeeeeee.md'];
    assert.equal(deletionRefusal({ documents: [ANNUAL, ANNEX], unread }, ['document-library/d0c000000002']), '‘Annex’ was not deleted, since whether a post names it cannot be told while these files cannot be read: reports/ffffffffffff.md and articles/sv-SE/eeeeeeeeeeee.md. Correct them first.');
    useInterfaceLanguage('sv');
    assert.equal(deletionRefusal({ documents: [ANNEX], unread: unread.slice(0, 1) }, ['document-library/d0c000000002']), '”Annex” raderades inte, eftersom det inte går att se om ett inlägg nämner det så länge de här filerna inte kan läsas: reports/ffffffffffff.md. Rätta dem först.');
  });

  test('is refused while a scheduled coming version names the document, naming its post as a coming version', () => {
    const named = { id: 'd0c000000004', title: 'Prospectus', size: null, names: [{ id: 'cccccccccccc', type: 'report', title: 'The offer', status: 'scheduled', versionOf: 'aaaaaaaaaaaa' }, { id: 'dddddddddddd', type: 'report', title: 'Terms', status: 'published', versionOf: 'bbbbbbbbbbbb' }] };
    useInterfaceLanguage('en');
    assert.equal(deletionRefusal({ documents: [named], unread: [] }, ['document-library/d0c000000004']), '‘Prospectus’ was not deleted, since a published or scheduled post names it: a coming version of ‘The offer’ (scheduled) and a coming version of ‘Terms’. Take the document out of them first.');
    assert.equal(aboutWords(named), 'Named by a coming version of ‘The offer’ (scheduled) and a coming version of ‘Terms’');
    useInterfaceLanguage('sv');
    assert.equal(aboutWords(named), 'Nämns av en kommande version av ”The offer” (schemalagd) och en kommande version av ”Terms”');
    useInterfaceLanguage('en');
  });

  test('goes on where only a draft names it, or nothing does', () => {
    assert.equal(deletionRefusal({ documents: [ANNUAL, ANNEX], unread: [] }, ['document-library/d0c000000002']), null);
    assert.equal(deletionRefusal({ documents: [ANNUAL, ANNEX], unread: [] }, ['document-library/gone00000000']), null);
  });
});
