// The *Download* button of an image library entry's file and a document library entry's (ADR 0063):
// one click saves the entry's file on the editor's computer, under its own name. A saved entry's is
// the original as the source holds it, read through Forgejo with the editor's own sign-in, through
// Git LFS where it is kept there (source.js); an unsaved entry's is the file chosen, as it stands in
// the browser, a blob: address until the Save.

import { made, madeButton } from './elements.js';
import { say } from './interface-language.js';

// How long the address of a file read from the source stays, for the browser to save it from.
const KEPT_MS = 60_000;

// The path in the source of a saved file's address, `/media/<name>` or `/documents/<name>`, or null
// for one that names no file there.
export function sourcePathOf(address) {
  const match = /^(?:\/|(?:\.\.\/)+)([^?#]+)$/.exec(typeof address === 'string' ? address : '');
  if (match === null) return null;
  try {
    return decodeURI(match[1]);
  } catch {
    return null;
  }
}

// Saves what `address` holds under `name`, as a link to it marked for download does.
export function saveAs(address, name) {
  const link = made('a', '', document.body);
  link.href = address;
  link.download = name;
  link.hidden = true;
  link.click();
  link.remove();
}

/**
 * The button, in `parent`, with an icon and its words. `current()`: the file shown, { address, name },
 * or null for none. `fromSource(path)`: the file the source holds at `path`, as a Blob, or null where
 * it holds none; a field with none offers no download of a saved file. `status` and `note`: where the
 * field says what it is busy with, and what went wrong. Gives the button, which the field shows.
 */
export function downloadButton(parent, { current, fromSource = null, status, note }) {
  const button = madeButton('konzilo-pick-download', undefined, parent, async () => {
    const file = current();
    if (file === null) return;
    note.textContent = '';
    if (file.address.startsWith('blob:')) {
      saveAs(file.address, file.name);
      return;
    }
    button.disabled = true;
    status.textContent = say('library.downloading');
    try {
      const path = sourcePathOf(file.address);
      const read = path === null || fromSource === null ? null : await fromSource(path);
      if (read === null) throw new Error(`the source holds no ${file.address}`);
      const address = URL.createObjectURL(read);
      saveAs(address, file.name);
      setTimeout(() => URL.revokeObjectURL(address), KEPT_MS);
    } catch (error) {
      console.warn(`The file was not downloaded: ${error.message}`);
      note.textContent = say('library.downloadFailed');
    } finally {
      button.disabled = false;
      status.textContent = '';
    }
  });
  made('span', 'material-symbols-outlined', button, 'download').setAttribute('aria-hidden', 'true');
  made('span', '', button, say('library.download'));
  return button;
}

// Whether a field offers to download `address`: an unsaved file always, and a saved one where the
// source can be read.
export const offered = (address, fromSource) => address !== '' && (address.startsWith('blob:') || (fromSource !== null && sourcePathOf(address) !== null));
