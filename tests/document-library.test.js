// The document library in the editor (ADR 0063), what can be told without a browser: what a file
// chosen is refused for before anything is sent, a PDF by its first bytes and at most 100 MB; the
// name its original gets, which the same file always gets; the size its cover is drawn at; what the
// list says of an entry beside its title; and the refusal of a deletion while a published or
// scheduled post names the document, which a draft never stops.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, test } from 'node:test';

import { aboutMarks, aboutWords, deletionRefusal, documentsFrom } from '../src/cms/document/library.js';
import { coverScale, documentProblem, MOST_COVER_PIXELS, sizeWords } from '../src/cms/document/upload.js';
import { uploadedName } from '../src/format/masters.js';
import { useInterfaceLanguage } from '../src/cms/interface-language.js';

const PDF = new File([Buffer.from('%PDF-1.7\n%%EOF\n')], 'Annual report 2026.PDF');

describe('a file chosen as a document', () => {
  test('is taken as a PDF by its first bytes, whatever its name says', async () => {
    useInterfaceLanguage('en');
    assert.equal(await documentProblem(PDF), null);
    assert.equal(await documentProblem(new File([Buffer.from('%PDF-1.4')], 'named.txt')), null);
    assert.equal(await documentProblem(new File([Buffer.from('<html>')], 'report.pdf')), 'The file is no PDF, the one kind of document the site takes.');
    assert.equal(await documentProblem(new File([], 'empty.pdf')), 'The file is no PDF, the one kind of document the site takes.');
  });

  test('is refused over 100 MB, before its bytes are read', async () => {
    useInterfaceLanguage('en');
    const large = { size: 100 * 1024 * 1024 + 1, slice: () => assert.fail('nothing is read') };
    assert.equal(await documentProblem(large), 'The file is larger than the 100 MB the site takes.');
    const most = new File([Buffer.from('%PDF-1.7')], 'most.pdf');
    Object.defineProperty(most, 'size', { value: 100 * 1024 * 1024 });
    assert.equal(await documentProblem(most), null);
    useInterfaceLanguage('sv');
    assert.equal(await documentProblem(large), 'Filen är större än de 100 MB som webbplatsen tar emot.');
  });

  test('gets its original\'s name as an uploaded image\'s, so that the same file twice is one original', async () => {
    const bytes = new Uint8Array(await PDF.arrayBuffer());
    const hash = createHash('sha256').update(bytes).digest('hex');
    assert.equal(await uploadedName(PDF.name, bytes), `annual-report-2026-${hash.slice(0, 10)}.pdf`);
    assert.equal(await uploadedName('Ångström – Översikt.pdf', bytes), `angstrom-oversikt-${hash.slice(0, 10)}.pdf`);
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

  test('has its size said in the interface language\'s decimal mark', () => {
    assert.equal(sizeWords(2_516_582, 'en-GB'), '2.4 MB');
    assert.equal(sizeWords(2_516_582, 'sv-SE'), '2,4 MB');
    assert.equal(sizeWords(31_000, 'en-GB'), '30 kB');
    assert.equal(sizeWords(52_428_800, 'en-GB'), '50 MB');
    assert.equal(sizeWords(900, 'en-GB'), '900 B');
  });
});

const ANNUAL = { id: 'd0c000000001', title: 'Annual report', size: 2_516_582, names: [{ id: 'aaaaaaaaaaaa', type: 'report', title: 'The annual report', status: 'published' }, { id: 'bbbbbbbbbbbb', type: 'report', title: 'Next year', status: 'scheduled' }] };
const ANNEX = { id: 'd0c000000002', title: 'Annex', size: null, names: [] };

describe('the document library\'s list', () => {
  test('says beside each entry its file\'s size and the published and scheduled posts that name it', () => {
    useInterfaceLanguage('en');
    assert.equal(aboutWords(ANNUAL), '2.4 MB · Named by “The annual report” and “Next year” (scheduled)');
    assert.equal(aboutWords(ANNEX), 'Named by no published or scheduled post');
    assert.deepEqual(aboutMarks([ANNUAL, ANNEX]), { 'document-library/d0c000000001': aboutWords(ANNUAL), 'document-library/d0c000000002': aboutWords(ANNEX) });
    useInterfaceLanguage('sv');
    assert.equal(aboutWords(ANNUAL), '2,4 MB · Nämns av ”The annual report” och ”Next year” (schemalagt)');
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
    assert.equal(deletionRefusal({ documents: [ANNUAL, ANNEX], unread: [] }, ['document-library/d0c000000001']), '“Annual report” was not deleted, since a published or scheduled post names it: “The annual report” and “Next year” (scheduled). Take the document out of them first.');
    assert.match(deletionRefusal({ documents: [ANNUAL, ANNEX], unread: [] }, ['document-library/d0c000000002', 'document-library/d0c000000001']), /^“Annual report” was not deleted/);
  });

  test('is refused while a post cannot be read, which may name it, naming that post', () => {
    useInterfaceLanguage('en');
    const unread = ['reports/ffffffffffff.md', 'articles/sv-SE/eeeeeeeeeeee.md'];
    assert.equal(deletionRefusal({ documents: [ANNUAL, ANNEX], unread }, ['document-library/d0c000000002']), '“Annex” was not deleted, since whether a post names it cannot be told while these files cannot be read: reports/ffffffffffff.md and articles/sv-SE/eeeeeeeeeeee.md. Correct them first.');
    useInterfaceLanguage('sv');
    assert.equal(deletionRefusal({ documents: [ANNEX], unread: unread.slice(0, 1) }, ['document-library/d0c000000002']), '”Annex” raderades inte, eftersom det inte går att se om ett inlägg nämner det så länge de här filerna inte kan läsas: reports/ffffffffffff.md. Rätta dem först.');
  });

  test('goes on where only a draft names it, or nothing does', () => {
    assert.equal(deletionRefusal({ documents: [ANNUAL, ANNEX], unread: [] }, ['document-library/d0c000000002']), null);
    assert.equal(deletionRefusal({ documents: [ANNUAL, ANNEX], unread: [] }, ['document-library/gone00000000']), null);
  });
});
