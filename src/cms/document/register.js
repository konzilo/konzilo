// The document library in Sveltia (ADR 0063): the entry's own fields, which load when an entry
// opens (field.js); what its list says of each entry beside its title and cover, its file's size and
// the published and scheduled posts that name it, which the patched list reads as `konziloAbout`
// and draws (list.css); and the refusal of a deletion while such a post names the document, or a
// post that cannot be read may, before its lock is asked for. A draft does not stop it: the draft
// is refused, naming its field, when it is published.

import { signedInCredential } from '../credential.js';
import { imageLibrary } from '../body/library.js';
import { uploadSettingsOf } from '../image/upload-settings.js';
import { say } from '../interface-language.js';
import { plain } from '../plain.js';
import { sourceOf, sourceReader } from '../source.js';
import { DOCUMENT_LIBRARY_FOLDER } from '../../format/documents.js';
import { coverDrawn, pagesRead } from './channels.js';
import { aboutMarks, deletionRefusal, documentsFrom } from './library.js';
import { DOCUMENT_COVER_WIDGET, DOCUMENT_FILE_WIDGET, DOCUMENT_PAGES_WIDGET } from './widget.js';
import './list.css';

export { DOCUMENT_COVER_WIDGET, DOCUMENT_FILE_WIDGET, DOCUMENT_PAGES_WIDGET };

// Where the list of the document library is shown.
const LISTED = new RegExp(`^#/collections/${DOCUMENT_LIBRARY_FOLDER}/?(?:[?#].*)?$`);

export function registerDocumentLibrary(CMS, config, { lock }) {
  const { api, repository, branch } = sourceOf(config);
  // What reads the site's upload settings and shows a saved image, which the image library does;
  // where there is no Forgejo to ask, as with a test repository, the settings' defaults.
  const library = api ? imageLibrary({ api, repository, branch, credential: signedInCredential }) : { uploadSettings: async () => uploadSettingsOf({}), picture: async () => null };
  const source = sourceReader({ api, repository, branch, credential: signedInCredential });
  const exists = (path) => (api ? source.exists(path).catch(() => false) : Promise.resolve(false));
  // A saved file as the source holds it, through Git LFS, which the entry's file downloads; where the
  // source cannot be read, none is offered.
  const fromSource = api ? (path) => source.file(path) : null;
  const documents = documentsFrom({ credential: signedInCredential });

  // Where nothing can be asked whether a post names a document, it is not deleted.
  lock.checkBeforeDeleting(async ({ collection, forms }) => {
    if (collection !== DOCUMENT_LIBRARY_FOLDER) return null;
    if (!api) return say('document.deleteNowhere');
    try {
      return deletionRefusal(await documents.list(), forms);
    } catch (error) {
      console.warn(`Whether a post names the document could not be told: ${error.message}`);
      return say('document.deleteUnchecked');
    }
  });

  // The list's marks, read again each time the list is shown, a save or a deletion having come back
  // to it.
  const follow = async () => {
    if (!api || !LISTED.test(globalThis.location.hash)) return;
    try {
      const marks = aboutMarks((await documents.list()).documents);
      if (globalThis.konziloAbout) globalThis.konziloAbout.current = marks;
    } catch (error) {
      console.warn(`The document library could not be read: ${error.message}`);
    }
  };
  globalThis.addEventListener('hashchange', () => void follow());
  void follow();

  // The fields mount once loaded; a value that changes meanwhile is the one they take.
  const mounted = (React, mount, forID) => {
    const host = React.useRef(null);
    const live = React.useRef(null);
    React.useEffect(() => {
      let gone = false;
      void import('./field.js').then((loaded) => {
        if (gone) return;
        live.current = mount(loaded, host.current);
        live.current.input.id = forID;
      });
      return () => {
        gone = true;
        live.current?.destroy();
      };
    }, []);
    return { host, live };
  };

  CMS.registerFieldType(DOCUMENT_FILE_WIDGET, function KonziloDocumentFile({ value, onChange, addFile, entry, forID }) {
    const React = window.__SVELTIA_CMS_REACT__;
    const pages = plain(entry?.getIn?.(['data', 'pages'])) ?? null;
    const latest = React.useRef({ value, onChange, addFile, pages });
    latest.current = { value, onChange, addFile, pages };
    const { host, live } = mounted(React, ({ mountDocumentFile }, element) => mountDocumentFile(element, {
      value: plain(latest.current.value),
      pages: latest.current.pages,
      changed: (next) => latest.current.onChange(next),
      addFile: (...given) => latest.current.addFile(...given),
      exists,
      fromSource,
      library,
      tellPages: (count) => pagesRead.tell(count),
      tellCover: (drawn) => coverDrawn.tell(drawn),
    }), forID);
    React.useEffect(() => {
      live.current?.setValue(plain(value));
    }, [value]);
    React.useEffect(() => {
      live.current?.setPages(pages);
    }, [pages]);
    return React.createElement('div', { ref: host, className: 'konzilo-pick-host' });
  });

  // The page count, as the file's field read it, null for an image. It draws nothing, and its
  // section is hidden (form.css).
  CMS.registerFieldType(DOCUMENT_PAGES_WIDGET, function KonziloDocumentPages({ onChange }) {
    const React = window.__SVELTIA_CMS_REACT__;
    const latest = React.useRef(onChange);
    latest.current = onChange;
    React.useEffect(() => pagesRead.watch((count) => latest.current(count)), []);
    return null;
  });

  CMS.registerFieldType(DOCUMENT_COVER_WIDGET, function KonziloDocumentCover({ value, onChange, addFile, field, entry, forID }) {
    const React = window.__SVELTIA_CMS_REACT__;
    const file = plain(entry?.getIn?.(['data', 'file'])) ?? null;
    const latest = React.useRef({ value, onChange, addFile, file });
    latest.current = { value, onChange, addFile, file };
    const { host, live } = mounted(React, ({ mountDocumentCover }, element) => mountDocumentCover(element, {
      value: plain(latest.current.value),
      file: latest.current.file,
      changed: (next) => latest.current.onChange(next),
      addFile: (...given) => latest.current.addFile(...given),
      exists,
      library,
      smallestWidth: plain(field.get('smallestWidth')) ?? null,
      watchDrawn: (listener) => coverDrawn.watch(listener),
    }), forID);
    React.useEffect(() => {
      live.current?.setValue(plain(value));
    }, [value]);
    React.useEffect(() => {
      live.current?.setFile(file);
    }, [file]);
    return React.createElement('div', { ref: host, className: 'konzilo-pick-host' });
  });
}
