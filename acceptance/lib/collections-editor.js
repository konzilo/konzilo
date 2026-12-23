// Every collection of a site saved in the editor, as a person saves it, for
// acceptance/collections.test.js and for a site's own checks: each entry as it stands, each with its
// optional fields cleared, and a new entry of each collection, by the site's own description and the
// source as it is (collections.js), so that no collection is named here. Each of the three gives
// what went wrong, a line for each fault that names the collection, the entry and, where one is
// about a field, the field; none where all went well. A fault stops nothing, so that one run tells
// of every entry.
//
// They work in a session of the editor in English, { page, description, source, together, get }:
// `page`, signed in as an Admin; `description`, the site's, as siteDescription() gives it;
// `source()`, the text of each source file as it stands, by its path; `together(work)`, which runs
// `work` with the site's builds held back and gives { result, record }, what `work` gave and the
// builder's record of the one build of all that it saved, so that one build proves every save; and
// `get(address)`, a public page, { status, text }.
//
// A form's values are read and set in Sveltia's draft of it, by the seam the core's patch gives
// (`konziloForms`), since how each field takes what is typed is another test's; what is pressed is
// what a person presses, the menus of the form, *New coming version* and *Save*.

import { TEXT_WIDGET } from '../../src/cms/parts/widgets.js';
import { VERSION_OF } from '../../src/format/coming-version.js';
import { IMAGE_LIBRARY_FOLDER } from '../../src/format/masters.js';
import { PUBLISHED } from '../../src/format/post-status.js';
import { entriesIn, faultsOf, fieldsIn, formsOf, keptOf, readOtherwise, refusalsBy, refusedFor, requiredOf, statusOf } from './collections.js';

// Longer than any form takes to open, or a save to be committed, on a busy machine.
const WITHIN = 30_000;

// The form shown, once it is the one asked for and its lock is answered: a handle of where Sveltia
// keeps its draft. `entry`: the entry's ID, or a file's name; null for a new one.
async function formShown(page, { collection, entry }) {
  const store = await page.waitForFunction(([name, id]) => {
    const found = globalThis.konziloForms?.storeAt([...document.querySelectorAll('section.field')].at(-1)) ?? null;
    const draft = found?.current;
    if (draft?.collectionName !== name) return null;
    return (id === null ? draft.isNew : draft.fileName === id || draft.originalEntry?.slug === id) ? found : null;
  }, [collection, entry], { timeout: WITHIN });
  await page.evaluate(() => globalThis.konziloLockSettled?.());
  return store;
}

const goTo = (page, hash) => page.evaluate((to) => {
  window.location.hash = to;
}, hash);

async function openEntry(page, { form, id }) {
  await goTo(page, `#/collections/${form.collection}/entries/${id}`);
  return formShown(page, { collection: form.collection, entry: id });
}

// A new entry's form: by the collection's own address for one, or, for a coming version, by the
// button in the form of its post, `post`, begun from nothing.
async function beginEntry(page, form, post) {
  if (form.begun === 'file') return openEntry(page, { form, id: form.file });
  if (form.begun === 'from-post') {
    await openEntry(page, post);
    return beginVersion(page, form, { from: 'Nothing, an empty form' });
  }
  await goTo(page, `#/collections/${form.collection}/new`);
  return formShown(page, { collection: form.collection, entry: null });
}

// The form `form` of a new coming version of the post whose form is open, by the button there: from
// what the question names `from`, else from what it offers first, the post as its form holds it.
async function beginVersion(page, form, { from = null } = {}) {
  await page.locator('[data-act="new-version"]:enabled').click({ timeout: WITHIN });
  const question = page.locator('dialog.konzilo-question[open]');
  if (from) await question.getByRole('radio', { name: from }).check();
  await question.getByRole('button', { name: 'Begin', exact: true }).click();
  const store = await formShown(page, { collection: form.collection, entry: null });
  // The form is filled once it is shown, with the post it is a coming version of first of all.
  await page.waitForFunction(([one, path]) => Object.values(one.current.currentValues).every((values) => values[path]), [store, VERSION_OF], { timeout: WITHIN });
  return store;
}

// What the form holds, flat, by the language as Sveltia names it, `_default` on a site in one.
const valuesIn = (store) => store.evaluate(({ current }) => JSON.parse(JSON.stringify(current.currentValues)));

// Gives the form `values`, flat, by language, over what it holds: what Sveltia gave a group or an
// object as a value of its own, as it cleared it, goes, since it would stand over them.
const put = (store, values) => store.evaluate(({ current }, given) => {
  for (const [locale, all] of Object.entries(given)) {
    const held = current.currentValues[locale];
    for (const [path, value] of Object.entries(all)) {
      const parts = path.split('.');
      for (let at = 1; at < parts.length; at += 1) delete held[parts.slice(0, at).join('.')];
      held[path] = value;
    }
  }
}, values);

// Does what the form's own menu names `name` to every field of the form, *Clear All*, *Restore
// Default* or *Revert All Changes*, saying yes to it: false where the menu has nothing to do.
async function byMenu(page, name) {
  await page.getByRole('button', { name: 'Show Editor Options' }).click();
  const item = page.getByRole('menuitem', { name });
  await item.waitFor();
  if (await item.isDisabled()) {
    await page.keyboard.press('Escape');
    await item.waitFor({ state: 'detached' });
    return false;
  }
  await item.click();
  const question = page.getByRole('alertdialog');
  await question.getByRole('button', { name }).click();
  await question.waitFor({ state: 'detached' });
  return true;
}

// Whether the form holds each of `values`, { locale, path, value }, now or in a moment, as the core
// gives back what a menu took.
const holds = (page, store, values) => page.waitForFunction(([one, all]) => all.every(({ locale, path, value }) => one.current.currentValues[locale][path] === value), [store, values], { timeout: 5000 }).then(() => true, () => false);

// What stops the form's Save, in the editor's words: its dialog's, or each field's it marks.
const refusalShown = (store) => store.evaluate(({ current }) => {
  const dialog = [...document.querySelectorAll('[role=alertdialog]')].map((one) => one.innerText.trim()).find(Boolean);
  const fields = Object.values(current?.validities ?? {}).flatMap((all) => Object.entries(all).filter(([, one]) => one?.valid === false).map(([path, one]) => `the field ${path}${one.customErrorMessage ? `: ${one.customErrorMessage}` : ' is not valid'}`));
  return [dialog, ...fields].filter(Boolean).join('; ').replace(/\s+/g, ' ');
});

// Presses Save, and settles once the save is committed and the form is that save: { id }, the
// entry's, or { refused }, why nothing was saved.
async function save(page, store) {
  const from = Date.now();
  let answer;
  const committed = page.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/contents'), { timeout: WITHIN }).then((response) => {
    answer = response;
  }, () => {
    answer = null;
  });
  await page.getByRole('button', { name: 'Save', exact: true }).click({ timeout: WITHIN });
  while (answer === undefined) {
    await Promise.race([committed, new Promise((go) => setTimeout(go, 1000))]);
    // A form's marks from before the press go as the press checks it anew, well within two seconds.
    const refused = answer === undefined && Date.now() - from > 2000 ? await refusalShown(store) : '';
    if (refused) return { refused };
  }
  if (answer === null) return { refused: `no commit within ${WITHIN / 1000} seconds of the press` };
  if (!answer.ok()) return { refused: `Forgejo answered ${answer.status()}: ${await answer.text()}` };
  const saved = await page.waitForFunction((one) => {
    if (one.current?.isNew || one.modified) return null;
    return /\/entries\/([^/?#]+)/.exec(window.location.hash)?.[1] ?? null;
  }, store, { timeout: WITHIN });
  return { id: await saved.jsonValue() };
}

const named = ({ form, id }) => (form.file ? form.name : `${form.name}/${id}`);

// The entry's own words, one of which its page shows: what its required texts hold.
const wordsOf = (form, kept) => {
  const texts = new Set(fieldsIn(form.fields).filter(({ field }) => ['string', 'text', TEXT_WIDGET].includes(field.widget ?? 'string')).map(({ path }) => path));
  return Object.values(kept).flatMap(({ again }) => Object.entries(again).filter(([path, value]) => texts.has(path) && value).map(([, value]) => String(value)));
};

// Runs `work(entry)` for each entry in turn, which gives { refused } where its save was stopped,
// { lost } what its form lost, and `words`, its own; then says what became of each on the site.
async function traced(session, entries, work) {
  const { result: saves, record } = await session.together(async () => {
    const all = [];
    for (const entry of entries) {
      try {
        all.push({ entry, ...await work(entry) });
      } catch (error) {
        all.push({ entry, refused: `the form failed: ${error.message}` });
        await session.page.keyboard.press('Escape');
      }
    }
    return all;
  });
  const source = await session.source();
  // A new entry's files are the ones its save made.
  for (const { entry, refused } of saves) if (!refused && entry.files.length === 0) entry.files = entriesIn([entry.form], Object.keys(source)).find(({ id }) => id === entry.id)?.files ?? [];
  const faults = record.outcome === 'live' ? [] : [`the build ${record.outcome}${record.reason ? `: ${record.reason}` : ''}`];
  for (const { entry, refused, lost, words } of saves) {
    if (lost) faults.push(`${named(entry)}: its form lost ${lost}, which it offers nobody to fill in again`);
    if (refused) faults.push(`${named(entry)}: the editor did not save it: ${refused}`);
    else if (entry.files.length === 0) faults.push(`${named(entry)}: its save left no file in the source`);
    else for (const fault of await faultsOf({ entry, source, record, get: session.get, texts: words })) faults.push(`${named(entry)}: ${fault}`);
  }
  return { faults, saves, source, record };
}

/**
 * Saves every entry of every collection as it stands: each is then on the site what its status says,
 * and its file says what it said, as the intake reads it.
 * @returns {Promise<{ faults: string[], saved: number, record: object }>}
 */
export async function savedAsTheyStand(session) {
  const { page, description } = session;
  const before = await session.source();
  const entries = entriesIn(formsOf(description), Object.keys(before));
  const { faults, source, record } = await traced(session, entries, async (entry) => {
    const store = await openEntry(page, entry);
    const kept = Object.fromEntries(Object.entries(await valuesIn(store)).map(([locale, values]) => [locale, keptOf(entry.form, values)]));
    // Sveltia saves no form that holds what its file held, so what it was opened with is taken
    // away; what is saved is what the form read.
    await store.evaluate(({ current }) => {
      for (const locale of Object.keys(current.originalValues)) current.originalValues[locale] = {};
    });
    return { ...await save(page, store), words: wordsOf(entry.form, kept) };
  });
  for (const { path, how } of readOtherwise(before, source, { site: description, now: new Date() })) faults.push(`${path}, saved as it stood: ${how}`);
  return { faults, saved: entries.length, record };
}

/**
 * Saves every entry of every collection with its optional fields cleared, all at once: the site
 * takes it, and shows it where its status says so. An entry with nothing to clear is not saved.
 * @returns {Promise<{ faults: string[], saved: number, record: object }>}
 */
export async function savedCleared(session) {
  const { page, description } = session;
  const before = await session.source();
  const entries = entriesIn(formsOf(description), Object.keys(before));
  let saved = 0;
  const { faults, source, record } = await traced(session, entries, async (entry) => {
    const store = await openEntry(page, entry);
    const kept = Object.fromEntries(Object.entries(await valuesIn(store)).map(([locale, values]) => [locale, keptOf(entry.form, values)]));
    const words = wordsOf(entry.form, kept);
    if (!await byMenu(page, 'Clear All')) return { words };
    const still = Object.entries(kept).flatMap(([locale, one]) => Object.entries(one.still).map(([path, value]) => ({ locale, path, value })));
    const lost = await holds(page, store, still) ? null : still.map(({ path }) => path).join(', ');
    await put(store, Object.fromEntries(Object.entries(kept).map(([locale, { again }]) => [locale, again])));
    if (!await store.evaluate((one) => one.modified)) return { lost, words };
    saved += 1;
    return { ...await save(page, store), lost, words };
  });
  const refusals = refusalsBy({ site: description, now: new Date() });
  for (const { form, id, files } of entries) {
    for (const path of files) {
      for (const field of refusedFor({ before, after: source, path, refusals })) faults.push(`${named({ form, id })}: the site refuses it with its optional field ${field} cleared`);
    }
  }
  return { faults, saved, record };
}

/**
 * Saves a new entry of every collection, with its required fields and no other: the site takes it,
 * and a post's page is public. A coming version is begun from the new post of its type, as the
 * draft its form begins it as; and a file is new where the source lacks it.
 * @param {object} session
 * @param {{ image: object, document: object }} uploads the files a library's new entry uploads, as
 *   Playwright's setInputFiles() takes them
 * @param {object} [given] the value of a required field no value is known for, such as one of a
 *   site's own field types, by `<form>.<key path>`
 * @returns {Promise<{ faults: string[], saved: number, record: object }>}
 */
export async function savedAnew(session, uploads, given = {}) {
  const { page, description } = session;
  const before = await session.source();
  const forms = formsOf(description);
  const there = entriesIn(forms, Object.keys(before));
  // A field that chooses an entry is given one that is not a post nobody can read yet.
  const entries = there.filter(({ files }) => files.every((path) => !path.endsWith('.md') || statusOf(before[path]) === PUBLISHED));
  const [picture] = there.filter(({ form }) => form.collection === IMAGE_LIBRARY_FOLDER).map(({ files }) => JSON.parse(before[files[0]]));
  const made = [];
  const fresh = forms.filter(({ begun, name }) => begun !== 'file' || !there.some(({ form }) => form.name === name));
  const { faults, record } = await traced(session, fresh.map((form) => ({ form, id: form.file ?? 'new', files: [] })), async (entry) => {
    const { form } = entry;
    const required = requiredOf(form, { words: `New in ${form.name}`, entries, image: picture ? { src: picture.src, alt: picture.alt } : null, given });
    const post = made.find((one) => one.form.name === form.posts);
    if (form.begun === 'from-post' && !post) return { refused: `no new post of ${form.posts} to begin it from` };
    const store = await beginEntry(page, form, post);
    for (const { path, kind } of required.uploads) await upload(page, store, { path, kind, file: uploads[kind] });
    const locales = await store.evaluate(({ current }) => Object.keys(current.currentValues).filter((locale) => current.currentLocales?.[locale] !== false));
    await put(store, Object.fromEntries(locales.map((locale) => [locale, required.values])));
    const { id, refused } = await save(page, store);
    if (refused) return { refused };
    entry.id = id;
    made.push(entry);
    return { words: Object.values(required.values).filter((value) => typeof value === 'string') };
  });
  return { faults, saved: made.length, record };
}

/**
 * Presses the form's other two menus where they could take what a form gives nobody a way to put
 * back: *Restore Default* in the form of a published post, which keeps its status, and *Revert All
 * Changes* in a coming version begun from that form with its changes unsaved, which keeps its post.
 * Nothing is saved.
 * @returns {Promise<string[]>} what went wrong
 */
export async function keptByTheMenus({ page, description, source }) {
  const files = await source();
  const forms = formsOf(description);
  const post = entriesIn(forms, Object.keys(files)).find(({ form, files: [path] }) => forms.some(({ posts }) => posts === form.name) && statusOf(files[path]) === PUBLISHED);
  const faults = [];
  const keeps = async (name, menu, store, kept) => {
    const before = await valuesIn(store);
    const all = Object.entries(before).flatMap(([locale, values]) => kept(values).map((path) => ({ locale, path, value: values[path] })));
    if (!await byMenu(page, menu)) faults.push(`${name}: ${menu} has nothing to do in its form`);
    await page.waitForFunction(([one, was]) => JSON.stringify(one.current.currentValues) !== was, [store, JSON.stringify(before)], { timeout: WITHIN });
    if (!await holds(page, store, all)) faults.push(`${name}: ${menu} took ${all.map(({ path }) => path).join(', ')} from its form`);
  };
  await keeps(named(post), 'Restore Default', await openEntry(page, post), (values) => Object.keys(keptOf(post.form, values).still));
  const form = forms.find(({ posts }) => posts === post.form.name);
  await keeps(`a new entry of ${form.name}`, 'Revert All Changes', await beginVersion(page, form), () => [VERSION_OF]);
  return faults;
}

// Uploads a file in the field at `path`, and settles once the form holds it, a document's with the
// picture of its first page that the form draws as its cover.
async function upload(page, store, { path, kind, file }) {
  await page.locator(`section.field[data-key-path="${path}"] input[type=file]`).first().setInputFiles(file);
  const held = kind === 'document' ? [path, 'cover.src'] : [path];
  await page.waitForFunction(([one, paths]) => Object.values(one.current.currentValues).some((values) => paths.every((name) => values[name])), [store, held], { timeout: WITHIN });
}
