// A site as a raise fills it (ADR 0014), with one of each thing a raise has to keep, by the addresses the
// site's own people and visitors use, over HTTP (raise/lib/answers.js), with the credentials of the
// people it makes, so that one filling serves a computer and a server, and none of the release's own
// modules is asked. What the site then holds raise/lib/held.js reads.

import { createHash, randomUUID } from 'node:crypto';

import sharp from 'sharp';

import { mailsTo } from '../../acceptance/lib/mailbox.js';
import { sourcePost } from '../../tests/lib/intake.js';
import { pdfOf } from '../../tests/lib/pdf.js';
import { forgejo, json, service, shownAt, until } from './answers.js';
import { opens } from './held.js';
import { comeIn, signIn, unescaped } from './person.js';

const wait = (ms) => new Promise((go) => setTimeout(go, ms));
const written = (value) => `${JSON.stringify(value, null, 2)}\n`;

// The text of the source file `path`, or null where `main` holds none, and the ID of what it holds.
async function fileAt(site, credential, path) {
  const there = await site.get(`${site.origin.git}/api/v1/repos/${site.repository}/contents/${path}?ref=main`, { headers: { authorization: credential } });
  if (!there.ok) return { text: null, sha: null };
  const { content, sha } = await there.json();
  return { text: Buffer.from(content ?? '', 'base64').toString('utf8'), sha };
}

// Saves `files`, { path: its text or its bytes }, new or changed, in one commit to the source, as the
// editor does.
async function save(site, credential, message, files) {
  const changes = await Promise.all(Object.entries(files).map(async ([path, held]) => {
    const { sha } = await fileAt(site, credential, path);
    return { operation: sha ? 'update' : 'create', path, content: Buffer.from(held).toString('base64'), ...(sha ? { sha } : {}) };
  }));
  return forgejo(site, '/contents', { credential, method: 'POST', body: { branch: 'main', message, files: changes } });
}

// Waits until the site shows the post of the source file `file` with `words`, and until the editor
// tells each of `standing`, { file: status }, to stand so, for `within` ms at most, or as long as any
// wait of the raise's. A post that is refused is an error.
const shows = (site, credential, { file, words, standing = {}, within }) => until(`page with the post ${file}`, async () => {
  const { posts, coming } = await service(site, '/status', { credential });
  const failed = [...posts, ...coming].find(({ status }) => status === 'failed');
  if (failed) throw new Error(JSON.stringify(failed));
  const statusOf = (path) => [...posts, ...coming].find((one) => one.file === path)?.status;
  const off = Object.entries({ [file]: 'live', ...standing }).filter(([path, status]) => statusOf(path) !== status);
  if (off.length > 0) throw new Error(off.map(([path, status]) => `${path} is ${statusOf(path)}, not ${status}`).join(', '));
  return (await shownAt(site, posts.find((one) => one.file === file).address))?.includes(words);
}, within);

// Saves a post by `credential`, with words no other has, and waits until visitors meet it:
// { file, words }, or an error, by which a site whose save does not reach the public page is told.
// `within`: how many ms it may take, where the build is a large site's first.
export async function publishes(site, credential, title, { within } = {}) {
  const words = `Words of the post ${randomUUID()}.`;
  const id = randomUUID().replaceAll('-', '').slice(0, 12);
  const slug = title.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-');
  const file = `articles/${id}.md`;
  await save(site, credential, `Add ${title}`, { [file]: sourcePost({ title, slug, status: 'published', date: '2026-01-01T10:00:00Z', headline: title }, words) });
  await shows(site, credential, { file, words, within });
  return { file, words };
}

// The dataset a site of its own templates declares, and the page that shows its rows, as files of the
// site's own, { path: change(text) }, each given the file's text, or null for a new one: the built-in
// templates declare none. `name`: the core's package, as the release that makes the site names it,
// which the page imports.
export const datasetFiles = (name) => ({
  'site-description.json': (text) => written({
    ...JSON.parse(text),
    datasets: { results: { label: 'Results', key: 'quarter', columns: [{ name: 'quarter', type: 'string', required: true, label: 'Quarter' }, { name: 'revenue', type: 'number', label: 'Revenue' }] } },
  }),
  'src/pages/results.astro': () => [
    '---',
    `import { dataset } from '${name}/astro';`,
    '',
    'const { rows } = await dataset(\'results\', Astro.url);',
    '---',
    '',
    '<html lang="en-GB">',
    '  <head><title>Results</title></head>',
    '  <body>',
    '    <ul>{rows.map(({ quarter, revenue }) => <li>{`${quarter}: ${revenue}`}</li>)}</ul>',
    '  </body>',
    '</html>',
    '',
  ].join('\n'),
});

// What a text held once and holds no longer, which is then purged from every revision.
const PASSAGE = 'Ada Lovelace, 070-174 06 05';
const HILL = '5a0000000001';
const DRAFT = '5a0000000002';
const SCHEDULED = '5a0000000003';
const [FIRST, SECOND] = ['5a0000000004', '5a0000000005'];
const [NEXT, IDEA] = ['5a0000000006', '5a0000000007'];
const PRICES = '5a0000000008';
const PICTURE = '5a0000000009';
const WORDS = 'The hill stands above the harbour, and its lantern is lit at dusk.';
const DRAFTED = 'Nobody has read these words of the draft yet.';

// Saves one of each thing an editor and an Admin make in the source, by `admin`'s credential: a post
// with an uploaded picture and a document, a draft, a scheduled post, two posts of a publishing set, a
// coming version that is scheduled and one that is a draft, a menu, redirects, the site settings, and a
// dataset where the site declares one, `dataset`; and then the draft again, by `editor`'s, without
// the passage it held. Gives what raise/lib/held.js reads them by: { words, meets, originals }.
async function fillSource(site, { admin, editor, dataset }) {
  const named = (stem, bytes, extension) => `${stem}-${createHash('sha256').update(bytes).digest('hex').slice(0, 10)}.${extension}`;
  const picture = await sharp({ create: { width: 1600, height: 1000, channels: 3, background: '#2a6f4e' } }).webp().toBuffer();
  const pdf = pdfOf({ pages: 2 });
  const [media, document] = [`media/${named('hill', picture, 'webp')}`, `documents/${named('price-list', pdf, 'pdf')}`];
  const article = (title, slug, fields, body) => sourcePost({ title, slug, headline: title, ...fields }, body);
  const held = async (path, otherwise) => JSON.parse((await fileAt(site, admin, path)).text ?? otherwise);
  const drafted = (body) => article('A draft nobody has seen', 'a-draft-nobody-has-seen', { status: 'draft' }, body);
  const files = {
    [media]: picture,
    [`image-library/${PICTURE}.json`]: written({ src: `/${media}`, alt: 'The hill above the harbour' }),
    [document]: pdf,
    [`document-library/${PRICES}.json`]: written({ title: 'The price list', slug: 'price-list', file: `/${document}`, pages: 2 }),
    [`articles/${HILL}.md`]: article('The hill above the harbour', 'the-hill', { status: 'published', date: '2026-01-02T10:00:00Z' }, `${WORDS}\n\n![The hill above the harbour](/${media})\n\nThe lantern has [a price](konzilo:${PRICES}).`),
    [`articles/${DRAFT}.md`]: drafted(`${DRAFTED}\n\nAsk ${PASSAGE}.`),
    [`articles/${SCHEDULED}.md`]: article('A post of another century', 'another-century', { status: 'scheduled', date: '2099-01-01T10:00:00Z' }, 'It waits.'),
    [`articles/${FIRST}.md`]: article('The first of a set', 'first-of-a-set', { status: 'scheduled', date: '2099-02-01T10:00:00Z' }, 'It waits for the second.'),
    [`articles/${SECOND}.md`]: article('The second of a set', 'second-of-a-set', { status: 'scheduled', date: '2099-03-01T10:00:00Z' }, 'It goes out with the first.'),
    'publishing-sets.json': written({ sets: [{ members: [{ post: FIRST }, { post: SECOND }] }] }),
    [`articles-coming/${NEXT}.md`]: article('The hill, rewritten', 'the-hill', { status: 'scheduled', versionOf: HILL, moment: '2099-04-01T10:00:00Z' }, 'The hill has been rewritten.'),
    [`articles-coming/${IDEA}.md`]: article('The hill, an idea', 'the-hill', { status: 'draft', versionOf: HILL }, 'The hill could be a valley.'),
    'menus/main.json': written({ items: [{ title: 'Our hill', post: HILL }, { title: 'Elsewhere', url: 'https://example.com/' }] }),
    'redirects.json': written({ rules: [{ from: '/the-old-hill/', post: HILL, status: 301 }, { from: '/closed/', status: 410 }] }),
    'settings.json': written({ ...await held('settings.json', '{}'), title: 'The garden on the hill', footerText: 'The lantern is lit at dusk.' }),
    ...(dataset ? { 'datasets/results.csv': 'quarter,revenue,_status,_date\n2026-Q1,12.5,published,\n2026-Q2,13.75,published,\n2026-Q3,,draft,\n' } : {}),
  };
  await save(site, admin, 'Fill the site', files);
  await save(site, editor, 'Take a name out of the draft', { [`articles/${DRAFT}.md`]: drafted(DRAFTED) });
  await shows(site, admin, {
    file: `articles/${HILL}.md`,
    words: WORDS,
    standing: { [`articles/${DRAFT}.md`]: 'draft', [`articles/${SCHEDULED}.md`]: 'scheduled', [`articles-coming/${NEXT}.md`]: 'scheduled', [`articles-coming/${IDEA}.md`]: 'draft' },
  });
  return {
    words: { [`articles/${HILL}.md`]: WORDS },
    meets: [
      { what: 'the menu', address: '/', shows: ['Our hill', 'Elsewhere'] },
      { what: 'the site settings', address: '/', shows: ['The garden on the hill', 'The lantern is lit at dusk.'] },
      { what: 'the redirect', address: '/the-old-hill/' },
      { what: 'the closed address', address: '/closed/' },
      { what: 'the document', address: '/documents/price-list.pdf', whole: true },
      { what: 'the picture', address: '/the-hill/', picture: 'The hill above the harbour' },
      ...(dataset ? [{ what: 'the dataset', address: '/results/', shows: ['2026-Q1: 12.5', '2026-Q2: 13.75'] }] : []),
    ],
    originals: [media, document],
  };
}

// Has the passage a draft held purged from every revision, as an Admin does.
async function purges(site, credential) {
  const { purge: { id } } = await service(site, '/purge', { credential, method: 'POST', body: { passage: PASSAGE, course: 'anyway' } });
  await until('end of the purge', async () => {
    const { purge } = await service(site, '/purge', { credential });
    if (purge.id !== id) throw new Error(`the purge is ${JSON.stringify(purge)}`);
    if (purge.state === 'failed') throw new Error(`it failed: ${JSON.stringify(purge)}`);
    return purge.state === 'done';
  });
}

// Makes an open share link to the draft, and waits until whoever follows it reads the draft: { link,
// words }.
async function shares(site, credential) {
  const { link } = await service(site, '/shares', { credential, method: 'POST', body: { path: `articles/${DRAFT}.md` } });
  const share = { link, words: DRAFTED };
  await until('draft behind the share link', () => opens(site, share));
  return share;
}

// Asks the Admin's *Users* page for a colleague, who is mailed a link: `colleague` as { login, name,
// email, role }.
const invites = (site, credential, colleague) => service(site, '/users', { credential, method: 'POST', body: colleague });

// The consent registry a page of the site gives its script: { revision, categories }, each category's
// services by its ID.
async function consentOf(site) {
  const [, given] = /\sdata-konzilo-consent="([^"]*)"/.exec(await shownAt(site, '/') ?? '') ?? [];
  if (!given) throw new Error('the site\'s page gives its script no consent registry');
  return JSON.parse(unescaped(given));
}

const fromThePage = ({ origin }) => ({ origin: origin.site, 'sec-fetch-site': 'same-origin' });

// Makes `count` consent records, as visitors who accept everything on the site's own pages: their IDs.
export async function consents(site, count) {
  const { revision, categories } = await consentOf(site);
  const accepted = (names) => Object.fromEntries(names.map((name) => [name, true]));
  const ids = Array.from({ length: count }, () => randomUUID());
  for (const id of ids) {
    await json(site, `${site.origin.site}/_konzilo/consent`, {
      method: 'POST',
      headers: fromThePage(site),
      body: { id, chosen: new Date().toISOString(), revision, categories: accepted(Object.keys(categories)), services: accepted([...new Set(Object.values(categories).flat())]), how: 'banner', control: 'accept', path: '/', language: 'en-GB' },
    });
  }
  return ids;
}

const FORM = 'contact';

// Sets who the contact form's submissions are mailed to and how long they are kept, as an Admin does on
// the *Mail* page.
async function setsForm(site, credential) {
  const { adapter, smtp } = await service(site, '/mail', { credential });
  const { password, ...rest } = smtp;
  await service(site, '/mail', { credential, method: 'PUT', body: { adapter, smtp: rest, forms: { [FORM]: { recipients: ['desk@example.org'], retention: 45 } } } });
}

// Sends the site's contact form `count` times, as a visitor who takes the time a person takes.
export async function sendsForm(site, count) {
  const address = `${site.origin.site}/_konzilo/forms/${FORM}`;
  const { token } = await json(site, `${address}/token`, { headers: fromThePage(site) });
  await wait(4000);
  for (let at = 1; at <= count; at += 1) {
    await json(site, address, { method: 'POST', headers: fromThePage(site), body: { _page: '/', _website: '', _token: token, name: 'Ada Lovelace', email: 'ada@example.com', message: `Message ${at} of ${count}.`, privacy: true } });
  }
}

// The people a raise asks in beside the first Admin, one with each other role.
const COLLEAGUES = [
  { login: 'erik', name: 'Erik Editor', email: 'erik@example.org', role: 'editor' },
  { login: 'rut', name: 'Rut Reviewer', email: 'rut@example.org', role: 'reviewer' },
];

// The link by which whoever has the address `email` chooses a password, from the mail the site sent
// them, in the mailbox whose page is at `mailbox`.
export const linkTo = (mailbox, email) => until(`mail to ${email}`, async () => {
  const mail = (await mailsTo(mailbox, email)).find(({ text }) => text.includes('/user/recover_account?code='));
  return mail && /https?:\S+\/user\/recover_account\?code=\S+/.exec(mail.text)[0];
});

// Fills the site by its first Admin `admin`, { login, password, key }: colleagues who come in by the
// mails in `mailbox`, each with a second factor of their own; one of each thing the source holds, with
// a dataset where the site declares one, `dataset`; a purge of a passage; a share link; the contact
// form's settings and submissions; and consent records. Gives what raise/lib/held.js reads the site
// by, the Admin first among its people.
export async function fill(site, { admin, mailbox, dataset = false }) {
  const credential = await signIn(site, admin);
  const colleagues = await Promise.all(COLLEAGUES.map(async (colleague) => {
    await invites(site, credential, colleague);
    return comeIn(site, { login: colleague.login, password: `The-password-${colleague.login}-chose-1` }, await linkTo(mailbox, colleague.email));
  }));
  const source = await fillSource(site, { admin: credential, editor: await signIn(site, colleagues[0]), dataset });
  await purges(site, credential);
  const share = await shares(site, credential);
  await setsForm(site, credential);
  await sendsForm(site, 3);
  return { people: [admin, ...colleagues], ...source, share, form: FORM, consentIds: await consents(site, 3) };
}
