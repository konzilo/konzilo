// A purge of a deleted post, coming version, term, image library entry or document library entry
// (ADR 0078): every revision of its source file goes from the source repository's history, and
// every content file the builds made from it from the content repository's, with the rules that
// led to it or from or to an address it had (ADR 0036); for a post, every revision of each coming
// version of it whose file is gone, deleted or brought into the post's own file once it had gone
// out (ADR 0098); for a coming version, which has no content file and no address of its own, what
// the content's ledger remembered of it; for an image library entry, its original, and for a document library
// entry, every original any revision of it named and its covers, each unless another entry or a
// file in the current source names the same one (ADR 0055, ADR 0063), with the masters made of
// them and the LFS objects no commit names any longer. A document's addresses go on answering that
// it is gone, as its posts may still name it. Each save after the
// oldest one rewritten gets a new identity: the content repository's commits name the source
// commit they publish by its new one, and the record of purges (record.js) names the push that
// brought each save as it was.
//
// It works on two clones it is handed, each a bare repository whose `origin` is Forgejo's, and
// pushes what it made with a lease on what it read, so that a save that came meanwhile turns the
// push away and the purge starts again from what is there now, and nothing of that save is lost.

import { createHash } from 'node:crypto';

import { parse as parseYaml } from 'yaml';

import { termSlug } from '../format/addresses.js';
import { comingFolder, VERSION_OF, versionKeyOf } from '../format/coming-version.js';
import { documentAddress, documentEntryFiles, documentFile, DOCUMENT_LIBRARY_FOLDER, DOCUMENT_TYPES, DOCUMENTS_FOLDER, documentOfAddress, entrySlug, factsFile, ORIGINAL_FOLDERS } from '../format/documents.js';
import { lfsObject } from '../format/lfs.js';
import { hashDigits, IMAGE_LIBRARY_FOLDER, MEDIA_FOLDER, mediaOriginal } from '../format/masters.js';
import { keyOf, REDIRECTS_FILE } from '../format/redirects.js';
import { POST_IDS_FILE } from '../format/write.js';
import { blobsOf, BRANCH, gitText, purgeHistories, PurgeRefusal } from './histories.js';

export { PurgeRefusal };

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const readJson = (bytes) => {
  try {
    return JSON.parse(Buffer.from(bytes).toString('utf8'));
  } catch {
    return null;
  }
};

// The slug a term's file gives it, as the intake and the form make it, or '' where it gives none.
const slugOfTerm = (bytes) => {
  const slug = termSlug(readJson(bytes));
  return typeof slug === 'string' ? slug : '';
};

// The ID of the entry a source file is, and the language its folder names, or null.
const idOf = (path) => path.split('/').at(-1).replace(/\.[^.]*$/, '');
const tagOf = (path) => (path.split('/').length === 3 ? path.split('/')[1] : null);

// Each version a file has had on the branch, by its blob, oldest last.
async function versionsOf(git, path) {
  const raw = await gitText(git, ['log', '--format=', '--raw', '--no-abbrev', '--no-renames', BRANCH, '--', path]);
  return [...new Set(raw.split('\n').filter((line) => line.startsWith(':')).map((line) => line.split(/\s+/)[3]).filter((sha) => !/^0+$/.test(sha)))];
}

// Each version of every file below a folder on the branch, but `except`: [path, blob].
async function versionsBelow(git, folder, except) {
  const raw = await gitText(git, ['log', '--format=', '--raw', '--no-abbrev', '--no-renames', BRANCH, '--', `${folder}/`]);
  const found = new Map();
  for (const line of raw.split('\n').filter((one) => one.startsWith(':'))) {
    const [about, path] = line.split('\t');
    const blob = about.split(/\s+/)[3];
    if (path !== except && !/^0+$/.test(blob)) found.set(blob, path);
  }
  return [...found].map(([blob, path]) => [path, blob]);
}

const exists = async (git, object) => {
  try {
    await git(['cat-file', '-e', object]);
    return true;
  } catch {
    return false;
  }
};

// What a post's or a coming version's file holds in its front matter, or nothing where it cannot
// be read.
function frontMatterOf(bytes) {
  const [, head] = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---/.exec(Buffer.from(bytes).toString('utf8')) ?? [];
  try {
    const read = parseYaml(head ?? '');
    return read !== null && typeof read === 'object' ? read : {};
  } catch {
    return {};
  }
}

// The addresses a post's own file gives it beside its own, `otherAddresses`.
function otherAddressesOf(bytes) {
  const given = frontMatterOf(bytes).otherAddresses;
  return Array.isArray(given) ? given.map((one) => one?.address).filter((one) => typeof one === 'string') : [];
}

// The coming versions of the post at `path`, of the type whose collection is `collection`, whose
// files are gone from the branch, deleted or brought into the post's file once they had gone out:
// each file in the folder of the type's coming versions, in the post's language's folder, that
// named the post in any revision.
async function comingVersionsOf(git, { path, collection }) {
  const id = idOf(path);
  const folder = path.split('/').slice(0, -1).join('/').replace(collection, comingFolder(collection));
  const versions = (await versionsBelow(git, comingFolder(collection), null)).filter(([one]) => one.split('/').slice(0, -1).join('/') === folder && one.endsWith('.md'));
  const read = await blobsOf(git, versions.map(([, blob]) => blob));
  const naming = new Set(versions.filter(([, blob]) => read.has(blob) && String(frontMatterOf(read.get(blob))[VERSION_OF] ?? '') === id).map(([one]) => one));
  const gone = [];
  for (const one of naming) if (!await exists(git, `${BRANCH}:${one}`)) gone.push(one);
  return gone;
}

// An address as rules are matched by, or null for one that is no address on the site.
const addressKey = (address) => {
  if (typeof address !== 'string' || !address.startsWith('/') || address.startsWith('//')) return null;
  try {
    return keyOf(address);
  } catch {
    return null;
  }
};

// The files a library entry's version names: an image library entry's original, a document
// library entry's originals and its cover's.
const filesNamedBy = (path, bytes) => (path.startsWith(`${DOCUMENT_LIBRARY_FOLDER}/`) ? documentEntryFiles(readJson(bytes)) : [mediaOriginal(readJson(bytes)?.src)].filter(Boolean));

// Whether an original, `media/<name>` or `documents/<name>`, is named by another library entry, in
// any revision, deleted or not, or by a file of the source as it stands, but the entry purged.
async function namedElsewhere(git, original, entry) {
  const folder = original.slice(0, original.indexOf('/'));
  const name = original.slice(folder.length + 1);
  const forms = [...new Set([`${folder}/${name}`, `${folder}/${encodeURI(name)}`])];
  let current = '';
  try {
    current = await gitText(git, ['grep', '-F', '-l', ...forms.flatMap((form) => ['-e', form]), BRANCH, '--']);
  } catch {
    current = '';
  }
  // The entry's own file stands only where its purge is made again after a restore (ADR 0099).
  const naming = (line) => line.slice(BRANCH.length + 1);
  if (current.split('\n').some((line) => line !== '' && naming(line) !== entry && !ORIGINAL_FOLDERS.some((one) => naming(line).startsWith(`${one}/`)))) return true;
  const others = [...await versionsBelow(git, IMAGE_LIBRARY_FOLDER, entry), ...await versionsBelow(git, DOCUMENT_LIBRARY_FOLDER, entry)];
  const paths = new Map(others.map(([path, blob]) => [blob, path]));
  const read = await blobsOf(git, others.map(([, blob]) => blob));
  return [...read].some(([blob, bytes]) => filesNamedBy(paths.get(blob), bytes).includes(original));
}

// The LFS objects each pointer of the branch's history below `folders` names, by their oids.
async function objectsNamed(git, folders) {
  const raw = await gitText(git, ['log', '--format=', '--raw', '--no-abbrev', '--no-renames', BRANCH, '--', ...folders.map((folder) => `${folder}/`)]);
  const blobs = [...new Set(raw.split('\n').filter((line) => line.startsWith(':')).map((line) => line.split(/\s+/)[3]).filter((sha) => !/^0+$/.test(sha)))];
  return new Set([...(await blobsOf(git, blobs)).values()].map((bytes) => lfsObject(Buffer.from(bytes))?.oid).filter(Boolean));
}

// The LFS objects every version of each of `paths` named, once each.
async function objectsOf(git, paths) {
  const found = [];
  for (const path of paths) found.push(...[...(await blobsOf(git, await versionsOf(git, path))).values()].map((bytes) => lfsObject(Buffer.from(bytes))).filter(Boolean));
  return [...new Map(found.map((one) => [one.oid, one])).values()];
}

// Whether another translation of an entry, of the same ID in another language's folder, stands
// at the head.
async function translatedAtHead(git, path) {
  const parts = path.split('/');
  if (parts.length !== 3) return false;
  const listed = (await gitText(git, ['ls-tree', '-r', '--name-only', BRANCH, '--', `${parts[0]}/`])).split('\n');
  return listed.some((one) => one !== path && one.split('/').length === 3 && one.split('/')[2] === parts[2]);
}

// The rules of a redirects file without those that lead to the entry, `post` or `term` by one of
// `names`, or come from or lead to one of `addresses`, and without the automatic old addresses an
// Admin removed of a post that goes, its own by one of `names`, or at one of `addresses`: the
// file's new text, or null where none goes.
function rulesWithout(bytes, { names, kind, addresses }) {
  const read = readJson(bytes);
  if (!Array.isArray(read?.rules)) return null;
  const leads = (rule) => (kind === 'post' && names.has(String(rule?.post ?? '')))
    || (kind === 'term' && names.has(String(rule?.term ?? '')))
    || addresses.has(addressKey(rule?.from))
    || addresses.has(addressKey(rule?.to));
  const kept = read.rules.filter((rule) => !leads(rule));
  const released = Array.isArray(read.released) ? read.released : null;
  const releasedKept = released?.filter((one) => !(kind === 'post' && names.has(String(one?.post ?? ''))) && !addresses.has(addressKey(one?.address)));
  if (kept.length === read.rules.length && releasedKept?.length === released?.length) return null;
  const made = { ...read, rules: kept };
  if (released !== null && releasedKept.length > 0) made.released = releasedKept;
  else if (released !== null) delete made.released;
  return json(made);
}

// The content's rules once a document is purged, whose `addresses` go on answering that it is
// gone: a rule from one of them that led to it answers so, one from elsewhere that led to it goes,
// and so does a rule of the site's from one of them, which goes from the source: the file's new
// text, or null where none changes.
function documentRulesWithout(bytes, addresses) {
  const read = readJson(bytes);
  if (!Array.isArray(read?.rules)) return null;
  let changed = false;
  const rules = read.rules.flatMap((rule) => {
    const from = addresses.has(addressKey(rule?.from));
    if (addresses.has(addressKey(rule?.to))) {
      changed = true;
      return from ? [{ from: rule.from, status: 410 }] : [];
    }
    if (from && rule?.status !== 410) {
      changed = true;
      return [];
    }
    return [rule];
  });
  return changed ? json({ ...read, rules }) : null;
}

// What goes from the source: the entry's file, a post's coming versions whose files are gone, the
// originals only it names, the addresses a post's own file gave it, and the slugs a term or a
// document had. A document's slugs are no addresses it
// was live at, which the content's ledger alone tells (ledgerPlan()). `originalObjects`: the LFS
// objects of the originals that go, `{ oid, size }`, of which those no commit names once the history
// is rewritten go from Forgejo too.
async function sourcePlan(git, entry, { again = false } = {}) {
  const { path, kind } = entry;
  if (!again && await exists(git, `${BRANCH}:${path}`)) throw new PurgeRefusal('not-deleted');
  const versions = await versionsOf(git, path);
  if (versions.length === 0) throw new PurgeRefusal('not-found');
  const read = [...(await blobsOf(git, versions)).values()];
  const drop = new Set([path]);
  const addresses = new Set();
  const slugs = new Set();
  const originalObjects = [];
  if (kind === 'post') for (const bytes of read) for (const address of otherAddressesOf(bytes)) addresses.add(addressKey(address));
  const coming = kind === 'post' ? await comingVersionsOf(git, entry) : kind === 'version' ? [path] : [];
  for (const one of coming) drop.add(one);
  if (kind === 'term') {
    for (const bytes of read) {
      const slug = slugOfTerm(bytes);
      if (slug !== '') slugs.add(slug);
    }
  }
  if (kind === 'document') {
    for (const bytes of read) {
      const slug = entrySlug(readJson(bytes));
      if (slug !== null) slugs.add(slug);
    }
  }
  if (kind === 'image' || kind === 'document') {
    for (const original of new Set(read.flatMap((bytes) => filesNamedBy(path, bytes)))) {
      if (await namedElsewhere(git, original, path)) continue;
      drop.add(original);
      originalObjects.push(...await objectsOf(git, [original]));
    }
  }
  addresses.delete(null);
  return { drop, addresses, slugs, versions: new Set(coming.map(versionKeyOf)), originalObjects: [...new Map(originalObjects.map((one) => [one.oid, one])).values()] };
}

// What the content repository's ledgers say of the entry: the paths of its files and the addresses
// it had, over every revision; for a document, the addresses it was live at, but one another
// document holds in the ledger at the head, as one it gave up to the document published there
// later, which stays that one's.
async function ledgerPlan(git, entry) {
  const id = idOf(entry.path);
  const tag = tagOf(entry.path);
  const key = entry.kind === 'post' && tag !== null ? `${tag}/${id}` : id;
  const paths = new Set();
  const addresses = new Set();
  const read = await blobsOf(git, await versionsOf(git, POST_IDS_FILE));
  for (const bytes of read.values()) {
    const ledger = readJson(bytes);
    const held = entry.kind === 'post' ? ledger?.posts?.[key] : entry.kind === 'term' ? ledger?.terms?.[id] : entry.kind === 'document' ? ledger?.documents?.[id] : null;
    if (!held) continue;
    for (const one of [held.path, ...(held.paths ?? [])]) if (typeof one === 'string') paths.add(one);
    for (const one of [held.address, ...(held.addresses ?? [])]) addresses.add(addressKey(one));
  }
  if (entry.kind === 'document') {
    const [head] = (await blobsOf(git, [`${BRANCH}:${POST_IDS_FILE}`])).values();
    const others = Object.entries(readJson(head ?? '')?.documents ?? {}).filter(([other]) => other !== id);
    for (const [, held] of others) for (const one of [held?.address, ...(Array.isArray(held?.addresses) ? held.addresses : [])]) addresses.delete(addressKey(one));
  }
  addresses.delete(null);
  return { key, paths, addresses };
}

// The ledger without the entry, and with an Admin's file named by its new version where the
// purge changed it: its new text, or null where nothing changes. A document stays in it, live
// nowhere, with the addresses it was live at, so that each answers that it is gone (ADR 0036).
// `versions`: the keys of the coming versions that go, the entry itself or a post's, of which the
// ledger then remembers nothing, nor of any that names the post that goes.
function ledgerWithout(bytes, { kind, key, id, files, versions }) {
  const ledger = readJson(bytes);
  if (ledger === null || typeof ledger !== 'object') return null;
  let changed = false;
  const without = (part, name) => {
    if (ledger[part] && Object.hasOwn(ledger[part], name)) {
      ledger[part] = Object.fromEntries(Object.entries(ledger[part]).filter(([one]) => one !== name));
      changed = true;
    }
  };
  if (kind === 'post') for (const part of ['posts', 'awaited', 'released', 'videos']) without(part, key);
  const named = kind === 'post' ? Object.entries(ledger.versions ?? {}).filter(([, held]) => held?.post === key).map(([one]) => one) : [];
  for (const one of new Set([...versions, ...named])) for (const part of ['versions', 'videos']) without(part, one);
  if (kind === 'term') without('terms', id);
  if (kind === 'document') without('entries', id);
  const document = kind === 'document' ? ledger.documents?.[id] : null;
  if (document && document.address !== null) {
    ledger.documents = { ...ledger.documents, [id]: { ...document, address: null } };
    changed = true;
  }
  for (const [path, hash] of Object.entries(ledger.files ?? {})) {
    if (files.has(hash)) {
      ledger.files[path] = files.get(hash);
      changed = true;
    }
  }
  for (const [one, entry] of Object.entries(ledger.entries ?? {})) {
    if (files.has(entry?.source)) {
      ledger.entries[one] = { ...entry, source: files.get(entry.source) };
      changed = true;
    }
  }
  return changed ? json(ledger) : null;
}

// What goes of the entry from both repositories, as purgeHistories() takes it: the rules each
// history is rewritten by, and what the purge gives once both are rewritten (purgeEntry()). A rule
// goes by the addresses the entry had: a post's or a term's by its own file or the content's
// ledger, a document's by the ledger alone, where it was live, so that a slug it had and never
// published at, which another document may hold, keeps its rules and its counts.
async function entryPlan({ source, content, entry, before, again = false }) {
  const id = idOf(entry.path);
  const tag = tagOf(entry.path);
  const plan = await sourcePlan(source.git, entry, { again });
  const ledger = before.content === null ? { key: id, paths: new Set(), addresses: new Set() } : await ledgerPlan(content.git, entry);
  const addresses = new Set([...plan.addresses, ...ledger.addresses]);
  // A rule leads to the entry by its key, `<language>/<ID>` on a site in several languages, or by
  // its bare ID, which leads to whichever translation there is, so only once none stands.
  const names = new Set([tag === null ? id : `${tag}/${id}`, ...(tag !== null && await translatedAtHead(source.git, entry.path) ? [] : [id])]);

  // An Admin's file's new hash by its old, which the content's ledger names.
  const files = new Map();
  const sourceRules = {
    drop: (path) => plan.drop.has(path),
    change: async (path, bytes) => {
      if (path !== REDIRECTS_FILE) return null;
      const made = rulesWithout(bytes, { names, kind: entry.kind, addresses });
      if (made !== null) files.set(sha256(bytes), sha256(Buffer.from(made)));
      return made;
    },
  };

  // The content repository: the entry's files where its ledger says they are its, a term's by
  // its slug where no other term of the source the commit publishes has it, and the masters made
  // of an original that goes; its ledgers and its rules without it.
  const ledgers = new Map();
  const ledgerAt = async (at) => {
    if (!ledgers.has(at.commit)) ledgers.set(at.commit, at.read(POST_IDS_FILE).then((bytes) => (bytes === null ? null : readJson(bytes))));
    return ledgers.get(at.commit);
  };
  // The LFS objects the source names once its history is rewritten, which is before the content
  // repository's is: an original's object that one of them holds stays, as do the masters made of
  // it, as another original holds the same bytes.
  let sourceNames = null;
  const namedInSource = () => {
    sourceNames ??= objectsNamed(source.git, ORIGINAL_FOLDERS);
    return sourceNames;
  };
  const goneOriginals = async () => {
    const named = await namedInSource();
    return plan.originalObjects.filter(({ oid }) => !named.has(oid));
  };
  let masters = null;
  const isMaster = async (path) => {
    masters ??= goneOriginals().then((gone) => (gone.length === 0 ? null : new RegExp(`^${MEDIA_FOLDER}/.+-(?:${gone.map(({ oid }) => hashDigits(oid)).join('|')})\\.(?:webp|svg)$`)));
    return (await masters)?.test(path) ?? false;
  };
  // A document's published files, by each slug it had, of each type, which are its where the
  // content's ledger says it was live at that address in the commit that wrote them, its facts at
  // an address of their slug, and not another's that took the slug later; and the LFS objects any
  // version of them named, those of the content repository.
  const documentSlugs = entry.kind === 'document' ? new Set([...plan.slugs, ...[...ledger.addresses].map((address) => documentOfAddress(address)?.slug).filter(Boolean)]) : new Set();
  const documentPaths = new Map([...documentSlugs].flatMap((slug) => {
    const addresses = DOCUMENT_TYPES.map((type) => documentAddress(slug, type));
    return [...DOCUMENT_TYPES.map((type) => [documentFile(slug, type), [documentAddress(slug, type)]]), [factsFile(slug), addresses]];
  }));
  const publishedFiles = [...documentSlugs].flatMap((slug) => DOCUMENT_TYPES.map((type) => documentFile(slug, type)));
  const publishedObjects = before.content === null ? [] : await objectsOf(content.git, publishedFiles);
  const termFolder = `${entry.collection}/${tag === null ? '' : `${tag}/`}`;
  const termPaths = new Set([...plan.slugs].map((slug) => `${termFolder}${slug}.json`));
  const slugsAt = new Map();
  const otherTermsHave = async (commit, slug) => {
    if (!slugsAt.has(commit)) {
      slugsAt.set(commit, (async () => {
        const listed = (await gitText(source.git, ['ls-tree', '--name-only', commit, '--', termFolder]).catch(() => '')).split('\n').filter((one) => one.endsWith('.json') && one !== entry.path);
        const read = await blobsOf(source.git, listed.map((one) => `${commit}:${one}`));
        return new Set([...read.values()].map(slugOfTerm));
      })());
    }
    return (await slugsAt.get(commit)).has(slug);
  };
  // `publishes(message)`: the source commit a content commit publishes, by its message.
  const contentRules = ({ published: publishes }) => ({
    drop: async (path, at) => {
      if (path.startsWith(`${MEDIA_FOLDER}/`) && await isMaster(path)) return true;
      if (documentPaths.has(path)) return documentPaths.get(path).includes((await ledgerAt(at))?.documents?.[id]?.address);
      if (entry.kind === 'post' && ledger.paths.has(path)) return (await ledgerAt(at))?.posts?.[ledger.key]?.path === path;
      if (entry.kind === 'term' && termPaths.has(path)) {
        const commit = publishes(at.message);
        return commit === null || !await otherTermsHave(commit, path.slice(termFolder.length, -'.json'.length));
      }
      return false;
    },
    change: (path, bytes) => {
      if (path === POST_IDS_FILE) return ledgerWithout(bytes, { kind: entry.kind, key: ledger.key, id, files, versions: plan.versions });
      if (path === REDIRECTS_FILE) return entry.kind === 'document' ? documentRulesWithout(bytes, addresses) : rulesWithout(bytes, { names, kind: entry.kind, addresses });
      return null;
    },
  });
  // Once both histories are rewritten: what went, with the LFS objects no commit of either names any
  // longer.
  const outcome = async () => {
    const named = before.content === null ? new Set() : await objectsNamed(content.git, [DOCUMENTS_FOLDER]);
    return {
      paths: [...plan.drop, ...ledger.paths, ...documentPaths.keys()],
      sourceObjects: await goneOriginals(),
      contentObjects: publishedObjects.filter(({ oid }) => !named.has(oid)),
      addresses: [...addresses],
    };
  };
  return { source: sourceRules, content: contentRules, outcome };
}

// Purges `entry`, { path, kind, collection }, `kind` one of `post`, `version`, `term`, `image` and
// `document`, as `by`, { login, name }, at `at`, as purgeHistories() does, which takes `tries`,
// `sleep`, `noted` and `rule`. Gives { source, content, record, outcome, paths, sourceObjects,
// contentObjects, addresses }, the first four as purgeHistories() gives them, and in `outcome` and
// beside it `paths`, the files that went, of both repositories, `sourceObjects`, the LFS objects, {
// oid, size }, of the originals that went that no commit of the source names now,
// `contentObjects`, those of the published documents that went that no commit of the content
// repository names now, and `addresses`, those the entry had, as rules match them, which the
// counts of addresses not found then forget (ADR 0040). Throws a PurgeRefusal where the entry is not to be purged.
// `again`: whether the purge is made again in a site restored from a backup made before it
// (ADR 0099), where the entry may stand still, as it was deleted after the backup: it goes then from
// the current version too, every revision of it.
export async function purgeEntry({ source, content, entry, by, at, pushedBy, tries, sleep, noted, rule, again = false }) {
  const result = await purgeHistories({
    source,
    content,
    by,
    at,
    pushedBy,
    tries,
    sleep,
    noted,
    rule,
    plan: ({ before }) => entryPlan({ source, content, entry, before, again }),
  });
  return { ...result, ...result.outcome };
}
