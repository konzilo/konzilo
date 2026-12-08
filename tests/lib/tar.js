// A tar made by hand, member by member, as no archive Konzilo writes would be: with a link, a
// device, an absolute path or a path outside its root, a member left out or changed, so that a
// suite sees what a reading of each refuses. ustar alone, written here on its own terms rather
// than by the core's writer.

import { createHash } from 'node:crypto';

const field = (block, text, at, length) => block.write(text, at, length, 'latin1');
const octal = (block, value, at, length) => field(block, `${value.toString(8).padStart(length - 1, '0')}\0`, at, length);

// One member's header and content: `type` '0' a file, '1' a hard link, '2' a symbolic one, '3' a
// character device, '5' a folder; `link` where it is a link.
export function member({ name, body = '', type = '0', link = '' }) {
  const content = Buffer.from(body);
  const header = Buffer.alloc(512);
  field(header, name, 0, 100);
  octal(header, 0o644, 100, 8);
  octal(header, 0, 108, 8);
  octal(header, 0, 116, 8);
  octal(header, type === '0' ? content.length : 0, 124, 12);
  octal(header, 0, 136, 12);
  header.fill(0x20, 148, 156);
  field(header, type, 156, 1);
  field(header, link, 157, 100);
  field(header, 'ustar\0', 257, 6);
  field(header, '00', 263, 2);
  const sum = header.reduce((total, byte) => total + byte, 0);
  field(header, `${sum.toString(8).padStart(6, '0')}\0 `, 148, 8);
  if (type !== '0') return header;
  return Buffer.concat([header, content, Buffer.alloc((512 - (content.length % 512)) % 512)]);
}

// The tar of `members`, each made by member() or given as bytes, with its two empty blocks.
export const tar = (members) => Buffer.concat([...members.map((one) => (Buffer.isBuffer(one) ? one : member(one))), Buffer.alloc(1024)]);

export const sha256 = (body) => createHash('sha256').update(Buffer.from(body)).digest('hex');

// A manifest of format 1, of a scrubbed archive of the site `acme` made by core 0.32.0 and Forgejo
// 17.0.2, naming `files`, { name: body }, the instruction among them, by their sizes and digests;
// `changes` set any of its values.
export function manifest(files, changes = {}) {
  return {
    format: 1, kind: 'scrubbed', holds: ['site'], visitorsLeftOnServer: false, site: 'acme', made: '2026-12-08T09:38:05Z',
    core: '0.32.0', forgejo: '17.0.2', hosts: ['localhost'],
    parts: Object.entries(files).map(([name, body]) => ({ path: name, size: Buffer.byteLength(body), sha256: sha256(body) })),
    ...changes,
  };
}

export const manifestMember = (value) => member({ name: 'konzilo-archive.json', body: JSON.stringify(value) });
