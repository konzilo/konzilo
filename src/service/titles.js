// The list of titles an editor chooses an internal link from (ADR 0035): each post of a type
// with an address and each term of a taxonomy with one, drafts and scheduled posts among them,
// since a link may lead to a post before it is published. A post of a type without an address, a
// term of a taxonomy without one and an image library entry are left out, since a link to them is
// refused.
//
// What each one is called, and a post's status and headings, are read from the source repository
// as its branch stands, so that a save is in the list at the next request: the branch's latest
// commit is asked for each time, and where it has moved the tree is read again, and only the files
// whose version is new. What each file says is kept in memory alone, by its version, which never
// changes under it. Whether the site shows one now, and where, is what the last build wrote, by
// its record (build/record.js), so that a listed address is the one the build resolved
// (intake/resolve.js), never one worked out beside it.

import { POST_STATUSES, DRAFT } from '../format/post-status.js';
import { postParts } from '../intake/source.js';
import { reader as siteReader } from '../intake/reader.js';

// The branch the editor saves to.
const BRANCH = 'main';
// Forgejo gives this many files' contents in one answer at most.
const BLOBS_AT_ONCE = 30;

// A title of digits alone is a number to YAML, and still the title.
const textOf = (value) => (typeof value === 'number' ? String(value) : typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

// The text of a part of Markdown's tree, its marks left out.
const plain = (nodes) => nodes.map((node) => (typeof node.value === 'string' && node.type !== 'html' ? node.value : plain(node.children ?? []))).join('');

// The anchors of a body's headings, in their order, each { anchor, text }: those a heading gives
// itself as the format writes it, an empty raw <a> with its id before its text (content-format.md,
// *Headings*), which a link may lead to. A heading in a container is one too, and a line in a code
// block is none.
export function headingAnchors(body, reader = siteReader) {
  const found = [];
  const walk = (node) => {
    if (node.type === 'heading') {
      const [open, close] = node.children ?? [];
      const id = open?.type === 'html' ? /^<a\s+id\s*=\s*(?:"([^"]*)"|'([^']*)')\s*>$/.exec(open.value.trim()) : null;
      if (id && close?.type === 'html' && close.value.trim().toLowerCase() === '</a>' && (id[1] ?? id[2]) !== '') {
        found.push({ anchor: id[1] ?? id[2], text: plain(node.children.slice(2)).replace(/\s+/g, ' ').trim() });
      }
      return;
    }
    for (const child of node.children ?? []) walk(child);
  };
  try {
    walk(reader.tree(body));
  } catch {
    // A body the reader cannot read offers no heading.
  }
  return found;
}

// What a post's source file says of it: { title, status, anchors }.
function postIn(text) {
  const { fields = {}, body = '' } = postParts(text);
  return {
    title: textOf(fields.title),
    status: POST_STATUSES.includes(fields.status) ? fields.status : DRAFT,
    anchors: headingAnchors(body),
  };
}

// What a term's source file says of it: { title }, its name.
function termIn(text) {
  try {
    const { name } = JSON.parse(text);
    return { title: textOf(name) };
  } catch {
    return { title: null };
  }
}

// Where a source file stands among the posts and terms of `site` (as checked) that a link may
// lead to: { id, language, type } or { id, language, taxonomy }, `language` its tag on a site in
// several, else null; or null for any other file.
function placesIn(site) {
  const several = site.languages.length > 1;
  const tags = site.languages.map(({ tag }) => tag);
  const folders = new Map([
    ...Object.entries(site.types ?? {}).filter(([, type]) => type.address != null).map(([name, type]) => [type.collection, { type: name, extension: '.md' }]),
    ...Object.entries(site.taxonomies ?? {}).filter(([, taxonomy]) => taxonomy.address != null).map(([name, taxonomy]) => [taxonomy.collection, { taxonomy: name, extension: '.json' }]),
  ]);
  return (path) => {
    const parts = path.split('/');
    const folder = folders.get(parts[0]);
    if (!folder || parts.length !== (several ? 3 : 2) || (several && !tags.includes(parts[1]))) return null;
    const name = parts.at(-1);
    if (name.startsWith('.') || !name.endsWith(folder.extension) || name.length === folder.extension.length) return null;
    const { extension, ...kind } = folder;
    return { id: name.slice(0, -extension.length), language: several ? parts[1] : null, ...kind };
  };
}

// `ask(path)`: Forgejo's answer for the source repository, by a credential that reads it, which
// throws where Forgejo answers otherwise. `site()`: the site description in use, as checked.
// `record()`: the last build's record, or null while no build has finished.
export function titleList({ ask, site, record }) {
  // What each file says, by its version.
  let known = new Map();
  // The files of the branch at the head last read, each { path, version }.
  let standing = { head: null, files: [] };

  const filesAt = async (head) => {
    const files = [];
    for (let page = 1; ; page += 1) {
      const { tree, truncated } = await (await ask(`/git/trees/${encodeURIComponent(head)}?recursive=true&per_page=1000&page=${page}`)).json();
      for (const { path, type, sha } of tree ?? []) if (type === 'blob') files.push({ path, version: sha });
      if (!truncated) return files;
    }
  };

  // One look at the branch at a time, each reading only what is new.
  let reading = Promise.resolve();
  const read = (placed) => {
    reading = reading.catch(() => {}).then(async () => {
      const head = (await (await ask(`/branches/${BRANCH}`)).json())?.commit?.id;
      if (typeof head !== 'string') throw new Error('Forgejo named no latest commit of the source');
      const files = head === standing.head ? standing.files : await filesAt(head);
      const wanted = files.map((file) => ({ ...file, place: placed(file.path) })).filter(({ place }) => place !== null);
      const next = new Map(wanted.filter(({ version }) => known.has(version)).map(({ version }) => [version, known.get(version)]));
      const unknown = [...new Map(wanted.filter(({ version }) => !next.has(version)).map((file) => [file.version, file])).values()];
      for (let at = 0; at < unknown.length; at += BLOBS_AT_ONCE) {
        const some = unknown.slice(at, at + BLOBS_AT_ONCE);
        const blobs = await (await ask(`/git/blobs?shas=${some.map(({ version }) => version).join(',')}`)).json();
        const texts = new Map((blobs ?? []).filter(Boolean).map(({ sha, content }) => [sha, Buffer.from(content ?? '', 'base64').toString('utf8')]));
        for (const { version, place } of some) {
          const text = texts.get(version) ?? '';
          next.set(version, place.type ? postIn(text) : termIn(text));
        }
      }
      known = next;
      standing = { head, files };
      return wanted;
    });
    return reading;
  };

  return {
    // The list: each post { id, language?, type, title, status, published, address, anchors } and
    // each term { id, language?, taxonomy, title, published, address }, in the order of their
    // files. `language` is there on a site in several languages alone; `title` is a post's
    // working name and a term's name, else its ID; `status` the post's own; `published` whether
    // the site shows it now, and `address` its public address while it does, else null.
    async list() {
      const described = site();
      const several = described.languages.length > 1;
      const wanted = await read(placesIn(described));
      const built = record();
      return wanted.sort((a, b) => (a.path < b.path ? -1 : 1)).map(({ path, version, place }) => {
        const said = known.get(version);
        const language = several ? { language: place.language } : {};
        if (place.type) {
          const about = built?.posts?.[path];
          const published = about?.shown === true;
          return { id: place.id, ...language, type: place.type, title: said.title ?? place.id, status: said.status, published, address: published ? about.address ?? null : null, anchors: said.anchors };
        }
        const address = built?.terms?.[path] ?? null;
        return { id: place.id, ...language, taxonomy: place.taxonomy, title: said.title ?? place.id, published: address !== null, address };
      });
    },
  };
}
