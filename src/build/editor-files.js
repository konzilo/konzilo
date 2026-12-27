// What the editor on the admin host loads of the site's design, its configuration, with the ratios
// images are cropped to, and the stylesheet of the body field's text (bin/konzilo-cms.js), kept in the
// design visitors see (ADR 0100). The builder writes them as it starts, and again after a build whose
// design is another than the one they were last written from: an imported one, the one before it brought
// back, or the one a site has with it as its first build brings its content to a new server.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DESIGN_FOLDER } from '../design/files.js';

// Which design the content folder at `content` holds, told by every byte of its files; null for none,
// where the site has the default one.
function designIn(content) {
  const folder = join(content, DESIGN_FOLDER);
  if (!existsSync(folder)) return null;
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).sort();
  const hash = createHash('sha256');
  for (const file of files) {
    const bytes = readFileSync(file);
    hash.update(`${file.slice(folder.length)}\0${bytes.length}\0`).update(bytes);
  }
  return hash.digest('hex');
}

/**
 * The editor's files of one builder.
 * @param {{ content: string, write: () => Promise<unknown>, warn?: (message: string) => void }} site
 *   The content folder, which the build leaves as the release has it, and what writes the files anew
 *   from the site's code and that folder.
 * @returns {{ write(): Promise<void>, follow(record: { reason: object | null }): Promise<void> }}
 *   `write()` writes them, and rejects where they cannot be written. `follow(record)`, after a build and
 *   given its record, writes them again where the design is another; after a build that gave visitors
 *   nothing new it leaves them, and ones that cannot be written are told to `warn` and tried again after
 *   the next.
 */
export function editorFiles({ content, write, warn = (message) => console.warn(message) }) {
  let written;
  const from = async (design) => {
    await write();
    written = design;
  };
  return {
    write: () => from(designIn(content)),
    async follow({ reason }) {
      if (reason !== null) return;
      try {
        const design = designIn(content);
        if (design !== written) await from(design);
      } catch (error) {
        warn(`The editor could not be given the site's design, and the next build tries again: ${error.message}`);
      }
    },
  };
}
