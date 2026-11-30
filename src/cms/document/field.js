// The document library entry's own fields (ADR 0063): its file, a PDF, and its cover.
//
// *File* takes a PDF of up to 100 MB, by its first bytes, and refuses anything else before anything
// is sent. PDF.js (pdf.js) counts its pages and draws its first page, which is converted as an
// uploaded image is (ADR 0022). The PDF is added under the name an uploaded original has, the same
// file twice being one original, saved with the entry in one commit, and the page count and the
// picture are told to the entry's other fields (choices.js). A saved entry takes a corrected file the
// same way: the entry, its slug and its address stay, and its cover is drawn again.
//
// *Cover* shows the entry's cover, `{ src, alt, own }`. It adds the picture of a PDF's first page as
// the cover, unless the editor has chosen an image of their own, `own`, which it keeps, saying so.
// An editor chooses one by its own upload, converted as any image is, and writes the alt text, empty
// by default, since the document's title always stands beside it.

import '../body/field.css';
import '../image/field.css';
import { uploadProblem } from '../body/chooser-check.js';
import { button, made } from '../body/dialog.js';
import { pictureAddress } from '../body/library.js';
import { say } from '../interface-language.js';
import { MEDIA_FOLDER, stemOf } from '../../format/masters.js';
import { kindOf } from '../../format/originals.js';
import { wordsShown } from '../refusals.js';
import { isConverted, kindOfFile, losslessByDefault, preparedUpload } from '../image/upload.js';
import { documentProblem, originalAddress, originalName, originalPath } from './upload.js';
import './field.css';

const EXTENSIONS = { jpeg: 'jpg', png: 'png', webp: 'webp', svg: 'svg' };

let hints = 0;

const hex = (buffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

const fileNameOf = (address) => {
  const last = address.split(/[?#]/)[0].split('/').pop() ?? '';
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
};

// An image's bytes added under the name an uploaded original has, `<stem>-<ten hex digits>.<ext>`,
// or named where the source holds the same file already: its address, a blob: one until the entry is
// saved.
async function addedImage(bytes, stem, type, { addFile, exists }) {
  const name = `${stem}-${hex(await globalThis.crypto.subtle.digest('SHA-256', bytes)).slice(0, 10)}.${EXTENSIONS[kindOf(bytes)]}`;
  const address = (await exists(`${MEDIA_FOLDER}/${name}`)) ? `/${MEDIA_FOLDER}/${name}` : await addFile(new File([bytes], name, { type }));
  return { address, name };
}

/**
 * The entry's file. `value`: its address, `/documents/<name>`, or a blob: one until it is saved.
 * `pages`: the page count the entry holds. `readPdf(file, { longestSide })`: what PDF.js reads of a PDF,
 * { pages, picture }, pdf.js's readPdf by default. `library`: what reads the site's upload settings.
 * `tellPages(pages)` and `tellCover({ file, stem })`: what the entry's other fields are told.
 */
export function mountDocumentFile(host, { value, pages = null, changed, addFile, exists, library, readPdf = async (...given) => (await import('./pdf.js')).readPdf(...given), tellPages = () => {}, tellCover = () => {} }) {
  let src = typeof value === 'string' ? value : '';
  let count = Number.isSafeInteger(pages) ? pages : null;
  let working = false;
  // A file added has a blob: address until the entry is saved; the name it was given is kept here.
  const addedNames = new Map();

  const root = made('div', 'konzilo-pick konzilo-document', host);
  const frame = made('div', 'konzilo-pick-picture konzilo-document-kind', root);
  const kind = made('span', 'konzilo-document-type', frame);
  const side = made('div', 'konzilo-pick-side', root);
  const name = made('p', 'konzilo-pick-name', side);
  const about = made('p', 'konzilo-document-about', side);
  const buttons = made('div', 'konzilo-pick-buttons', side);
  const pick = button('konzilo-pick-choose', '', buttons);
  const input = made('input', '', side);
  input.type = 'file';
  input.accept = 'application/pdf,.pdf';
  input.hidden = true;
  const status = made('p', 'konzilo-pick-status', side);
  status.setAttribute('role', 'status');
  const note = made('p', 'konzilo-pick-note', side);
  note.setAttribute('role', 'alert');

  const render = () => {
    const shown = src !== '';
    const unsaved = src.startsWith('blob:');
    kind.textContent = shown ? 'PDF' : '';
    name.textContent = shown ? addedNames.get(src) ?? fileNameOf(src) : say('image.noFile');
    about.textContent = shown && count !== null ? say(count === 1 ? 'document.page' : 'document.pages', { count }) : '';
    about.hidden = about.textContent === '';
    pick.textContent = say(!shown ? 'document.pick' : unsaved ? 'image.pickOther' : 'document.pickCorrected');
    pick.disabled = working;
  };

  const chosen = async (file) => {
    note.textContent = '';
    const problem = await documentProblem(file).catch(() => say('document.notRead'));
    if (problem !== null) {
      note.textContent = problem;
      return;
    }
    working = true;
    render();
    status.textContent = say('document.reading');
    try {
      const { longestSide } = await library.uploadSettings();
      let pdf;
      try {
        pdf = await readPdf(file, { longestSide });
      } catch (error) {
        console.warn(`The PDF could not be read: ${error.message}`);
        note.textContent = say('document.notRead');
        return;
      }
      status.textContent = say('document.drawing');
      const prepared = await preparedUpload(pdf.picture, { library, lossless: false });
      if (prepared.problem) {
        note.textContent = wordsShown(prepared.problem);
        return;
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const named = await originalName(file.name, bytes);
      src = (await exists(originalPath(named))) ? originalAddress(named) : await addFile(new File([bytes], named, { type: 'application/pdf' }));
      addedNames.set(src, named);
      count = pdf.pages;
      changed(src);
      tellPages(pdf.pages);
      tellCover({ file: prepared.file, stem: stemOf(file.name) });
    } catch (error) {
      console.warn(`The file was not added: ${error.message}`);
      note.textContent = say(error.converting ? 'body.convertFailed' : 'image.notAdded');
    } finally {
      working = false;
      status.textContent = '';
      render();
    }
  };

  pick.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    const [file] = input.files;
    input.value = '';
    if (file) void chosen(file);
  });

  render();

  return {
    root,
    input,
    setValue(next) {
      const given = typeof next === 'string' ? next : '';
      if (given === src) return;
      src = given;
      render();
    },
    setPages(next) {
      const given = Number.isSafeInteger(next) ? next : null;
      if (given === count) return;
      count = given;
      render();
    },
    destroy() {
      root.remove();
    },
  };
}

/**
 * The entry's cover. `value`: { src, alt, own }, or nothing. `library`: what shows a saved image
 * and reads the upload settings. `watchDrawn(listener)`: what tells the picture of a PDF's first
 * page, { file, stem }, and returns what stops it.
 */
export function mountDocumentCover(host, { value, changed, addFile, exists, library, smallestWidth = null, watchDrawn = () => () => {} }) {
  let src = '';
  let alt = '';
  let own = false;
  const read = (given) => ({ src: typeof given?.src === 'string' ? given.src : '', alt: typeof given?.alt === 'string' ? given.alt : '', own: given?.own === true });
  ({ src, alt, own } = read(value));

  const root = made('div', 'konzilo-pick konzilo-document-cover', host);
  const frame = made('div', 'konzilo-pick-picture', root);
  const picture = made('img', '', frame);
  picture.alt = '';
  const empty = made('span', 'konzilo-pick-empty', frame);
  const side = made('div', 'konzilo-pick-side', root);
  const whose = made('p', 'konzilo-pick-name', side);
  const buttons = made('div', 'konzilo-pick-buttons', side);
  const pick = button('konzilo-pick-choose', say('document.ownCover'), buttons);
  const input = made('input', '', side);
  input.type = 'file';
  input.accept = 'image/jpeg,image/png,image/webp,image/svg+xml';
  input.hidden = true;
  const status = made('p', 'konzilo-pick-status', side);
  status.setAttribute('role', 'status');
  const note = made('p', 'konzilo-pick-note', side);
  note.setAttribute('role', 'alert');
  const altRow = made('label', 'konzilo-pick-alt', root);
  altRow.prepend(Object.assign(document.createElement('span'), { textContent: say('image.alt') }));
  const altInput = made('input', '', altRow);
  altInput.type = 'text';
  // What the alt text is for, under it and not in its label, so that a screen reader names the box by
  // its label alone and reads this after.
  const altHint = made('p', 'konzilo-dialog-hint konzilo-document-hint', root);
  altHint.id = `konzilo-cover-alt-${(hints += 1)}`;
  altHint.textContent = say('document.coverAltHint');
  altInput.setAttribute('aria-describedby', altHint.id);

  const emit = () => {
    if (src === '') changed(null);
    else changed({ src, ...(alt === '' ? {} : { alt }), ...(own ? { own: true } : {}) });
  };

  let shownFor = 0;
  const render = () => {
    const shown = src !== '';
    whose.textContent = shown ? say(own ? 'document.coverOwn' : 'document.coverFirstPage') : '';
    whose.hidden = !shown;
    altRow.hidden = !shown;
    altHint.hidden = !shown;
    if (altInput.value !== alt) altInput.value = alt;
    const now = ++shownFor;
    picture.hidden = true;
    empty.hidden = false;
    empty.textContent = say(shown ? 'image.loading' : 'document.noCover');
    if (!shown) return;
    void pictureAddress(library, src).then((address) => {
      if (now !== shownFor) return;
      if (address) {
        picture.src = address;
        picture.hidden = false;
        empty.hidden = true;
      } else {
        empty.textContent = say('image.cannotShow');
      }
    });
  };

  const working = (busy, words = '') => {
    pick.disabled = busy;
    status.textContent = words;
  };

  // The picture of a new PDF's first page, which becomes the cover unless the editor chose one.
  const stop = watchDrawn(async ({ file, stem }) => {
    note.textContent = '';
    if (own) {
      status.textContent = say('document.ownCoverKept');
      return;
    }
    try {
      working(true);
      const bytes = new Uint8Array(await file.arrayBuffer());
      ({ address: src } = await addedImage(bytes, stem, file.type, { addFile, exists }));
      emit();
    } catch (error) {
      console.warn(`The cover was not added: ${error.message}`);
      note.textContent = say('document.coverNotAdded');
    } finally {
      working(false);
      render();
    }
  });

  pick.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const [file] = input.files;
    input.value = '';
    if (!file) return;
    note.textContent = '';
    const problem = await uploadProblem(file, { smallestWidth }).catch(() => null);
    if (problem !== null) {
      note.textContent = wordsShown(problem);
      return;
    }
    const kind = await kindOfFile(file);
    if (!isConverted(kind) && kind !== 'svg') {
      note.textContent = say('image.notImage');
      return;
    }
    working(true, say('body.converting'));
    try {
      const prepared = isConverted(kind) ? await preparedUpload(file, { library, lossless: losslessByDefault(kind), smallestWidth }) : { file };
      if (prepared.problem) {
        note.textContent = wordsShown(prepared.problem);
        return;
      }
      const bytes = new Uint8Array(await prepared.file.arrayBuffer());
      ({ address: src } = await addedImage(bytes, stemOf(file.name), prepared.file.type, { addFile, exists }));
      own = true;
      emit();
    } catch (error) {
      console.warn(`The cover was not added: ${error.message}`);
      note.textContent = say(error.converting ? 'body.convertFailed' : 'document.coverNotAdded');
    } finally {
      working(false);
      render();
    }
  });

  altInput.addEventListener('input', () => {
    alt = altInput.value;
    emit();
  });

  render();

  return {
    root,
    input,
    setValue(next) {
      const given = read(next);
      if (given.src === src && given.alt === alt && given.own === own) return;
      ({ src, alt, own } = given);
      render();
    },
    destroy() {
      shownFor += 1;
      stop();
      root.remove();
    },
  };
}
