// What an Admin's *Privacy texts* page asks of the service in its role for editors (ADR 0052): the
// suggested texts for the privacy policy, one section per feature the site uses, made from the
// registry of the release in use, each form's retention in the service's data and the core's
// constants, in the content's language, each with its explanation in the interface language, and
// each marked, for every Admin alike, when its text has changed since an Admin last copied it.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';

import { buildControl } from '../src/build/record.js';
import { editorsService } from '../src/service/editors.js';
import { localMailbox } from '../src/service/local-mailbox.js';
import { MAIL_SETTING } from '../src/service/mail.js';
import { PRIVACY_COPIES_BY_LANGUAGE_STEP } from '../src/service/privacy-texts.js';
import { SEARCHES_KEPT } from '../src/service/searches-without-results.js';
import { openStore, STEPS } from '../src/service/store.js';
import { siteDescription } from '../src/site-description.js';

const PEOPLE = {
  'token anna': { login: 'anna', is_admin: false, push: true },
  'token erik': { login: 'erik', is_admin: false, push: true },
  'token instance': { login: 'konzilo', is_admin: true, push: true },
  'token rita': { login: 'rita', is_admin: false, push: false },
};
const ROLES = 'token roles';

const answerOf = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
// The site settings an Admin saved, as Forgejo gives settings.json, or null for none.
let settingsSaved = null;
const forgejo = async (url, { headers }) => {
  const { pathname } = new URL(url);
  const person = PEOPLE[headers.authorization];
  if (pathname === '/api/v1/repos/org/source/contents/settings.json') {
    return settingsSaved === null ? answerOf({}, 404) : answerOf({ type: 'file', content: Buffer.from(JSON.stringify(settingsSaved)).toString('base64') });
  }
  if (pathname === '/api/v1/user') return person ? answerOf(person) : answerOf({}, 401);
  if (pathname === '/api/v1/repos/org/source') return person ? answerOf({ permissions: { push: person.push, pull: true } }) : answerOf({}, 401);
  if (headers.authorization === ROLES) {
    if (pathname === '/api/v1/orgs/org/teams') return answerOf([{ id: 7, name: 'admins' }]);
    if (pathname === '/api/v1/teams/7/members') return answerOf([{ login: 'anna' }]);
  }
  throw new Error(`nothing to say of ${pathname}`);
};

const site = (language, more = {}) => siteDescription({
  ...(Array.isArray(language) ? { languages: language } : { language }),
  images: { smallestWidth: 400, displayWidth: 1280 },
  types: { article: { collection: 'articles', address: '/{slug}/', elements: ['paragraph'] } },
  ...more,
});

const FORMS = {
  contact: { name: 'contact', label: 'Contact us' },
  newsletter: { name: 'newsletter', label: 'Newsletter' },
};

const CONSENT = { id: 'consent', name: 'Consent', category: 'necessary', provider: null, purpose: 'Remembers your choice.', storage: [{ name: 'konzilo-consent', kind: 'localStorage', lifetime: 'P12M', party: 'first' }], necessity: 'Needed.' };
const YOUTUBE = {
  id: 'youtube',
  name: 'YouTube',
  category: 'marketing',
  provider: { name: 'Google Ireland Limited', country: 'IE', privacyPolicy: 'https://policies.google.com/privacy' },
  purpose: 'Plays videos from YouTube in the page.',
  storage: [],
  hosts: { frames: ['www.youtube-nocookie.com'] },
  transfers: [{ country: 'US', safeguards: ['adequacy', 'scc'] }],
};
const MATOMO = {
  id: 'matomo',
  name: 'Matomo',
  category: 'statistics',
  provider: null,
  purpose: 'Counts visits.',
  storage: [{ name: '_pk_id.*', kind: 'cookie', lifetime: 'P13M', party: 'first' }],
  hosts: { scripts: ['stats.example.com'], connections: ['stats.example.com'] },
  transfers: [],
};
const CHAT = {
  id: 'chat',
  name: 'Chat',
  category: 'functional',
  provider: { name: 'Chatty Inc.', country: 'US', privacyPolicy: 'https://chatty.example/privacy' },
  purpose: 'Lets you ask us questions.',
  storage: [{ name: 'chat-session', kind: 'sessionStorage', lifetime: 'session', party: 'third' }],
  hosts: { scripts: ['chatty.example'] },
  transfers: [{ country: 'US', safeguards: [] }],
};

// A release's consent revision, as the build writes it, with the registry's services and the
// publisher.
// On a site in several languages, `tags`, the categories' names in each language, and
// `serviceTexts`, the services' facts the registry names as texts of the catalogues.
const NAMES = {
  en: { necessary: 'Necessary', functional: 'Functional', statistics: 'Statistics', marketing: 'Marketing' },
  sv: { necessary: 'Nödvändiga', functional: 'Funktionella', statistics: 'Statistik', marketing: 'Marknadsföring' },
};
const revisionOf = (services, { tag = 'en-GB', tags = [tag], publisher = { name: 'Harbour Books AB' }, departures = [], serviceTexts } = {}) => {
  const categories = ['necessary', 'functional', 'statistics', 'marketing'].filter((id) => services.some((service) => service.category === id));
  const namesIn = (one) => NAMES[one.split('-')[0]] ?? NAMES.en;
  return {
    revision: 'r1',
    categories: Object.fromEntries(categories.map((id) => [id, services.filter((service) => service.category === id).map((service) => service.id)])),
    languages: Object.fromEntries(tags.map((one) => [one, { categories: categories.map((id) => ({ id, name: namesIn(one)[id], description: '', services: [] })) }])),
    registry: { services, departures, ...(serviceTexts ? { serviceTexts } : {}) },
    publisher,
  };
};

const MAIL_ON = { adapter: 'smtp', smtp: { host: 'smtp.example.com', port: 587, security: 'starttls', username: '', password: '', sender: 'site@example.com' } };

describe('the Privacy texts page, for Admins', () => {
  let folder;
  let server;
  let origin;
  let store;
  let count = 0;

  // The service on `given`: the site description, the forms, the release in use's consent
  // revision, or none, whether there is a log of addresses not found, whether share links are on,
  // with the kinds and ceilings the server sets, and whether the site sends mail, by SMTP, which a
  // personal link needs, as where share links are on unless said.
  const start = async ({ description = site('en_GB', { search: { address: '/search/' } }), forms = FORMS, revision = revisionOf([CONSENT, YOUTUBE, MATOMO, CHAT]), notFound = true, shares = false, kinds, ceilings, mail = shares, mailbox = null } = {}) => {
    if (server) {
      server.closeAllConnections();
      await new Promise((go) => server.close(go));
      server = null;
    }
    count += 1;
    store.setSetting(MAIL_SETTING, mail === null ? null : mail ? MAIL_ON : { adapter: 'none' });
    const releases = join(folder, `public-${count}`);
    mkdirSync(join(releases, 'releases', 'one'), { recursive: true });
    if (revision !== null) {
      writeFileSync(join(releases, 'releases', 'one', 'consent.json'), JSON.stringify(revision));
      symlinkSync(join('releases', 'one'), join(releases, 'current'));
    }
    const service = editorsService({
      forgejo: 'http://forgejo',
      repository: 'org/source',
      token: 'read-token',
      rolesToken: 'roles',
      control: buildControl(join(folder, `control-${count}`)),
      store,
      forms: () => forms,
      site: () => description,
      releases,
      notFound: notFound ? { fold() {}, shown: () => ({}) } : null,
      deliver: async () => ({ refused: [] }),
      mailbox,
      shares: shares ? { previewOrigin: 'http://localhost:4004', releases: join(folder, `shares-${count}`), ...(kinds ? { kinds } : {}), ...(ceilings ? { ceilings } : {}) } : null,
      get: forgejo,
    });
    server = createServer((incoming, outgoing) => service.request(incoming, outgoing));
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    origin = `http://127.0.0.1:${server.address().port}`;
  };

  const read = async (authorization, { language = 'en', contentLanguage, method = 'GET', body } = {}) => {
    const answer = await fetch(`${origin}/_konzilo/privacy-texts?${new URLSearchParams({ language, ...(contentLanguage === undefined ? {} : { contentLanguage }) })}`, {
      method,
      headers: { ...(authorization ? { authorization } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
    const text = await answer.text();
    return { status: answer.status, body: text ? JSON.parse(text) : null, headers: answer.headers };
  };
  const sectionsOf = async (authorization = 'token anna', options = {}) => (await read(authorization, options)).body.sections;
  const section = (sections, id) => sections.find((one) => one.id === id);
  const copy = (authorization, { id, digest }, contentLanguage = undefined) => read(authorization, { method: 'POST', contentLanguage, body: { section: id, digest } });

  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-service-privacy-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));
  beforeEach(() => {
    settingsSaved = null;
    store = openStore(join(folder, `service-${count + 1}.sqlite`));
  });
  afterEach(async () => {
    if (server) {
      server.closeAllConnections();
      await new Promise((go) => server.close(go));
      server = null;
    }
    store.close();
  });

  test('gives a section per feature the site uses, in ADR 0052\'s order, each with its text and its explanation', async () => {
    await start();
    const { status, body, headers } = await read('token anna');
    assert.equal(status, 200);
    assert.equal(headers.get('cache-control'), 'no-store');
    assert.equal(body.language, 'en');
    assert.equal(body.untranslated, false);
    assert.deepEqual(body.sections.map(({ id }) => id), ['hosting', 'consent', 'embed:youtube', 'tag-manager:matomo', 'service:chat', 'forms', 'not-found', 'violations', 'search']);
    for (const one of body.sections) {
      assert.equal(typeof one.heading, 'string', one.id);
      assert.ok(one.paragraphs.length > 0, one.id);
      assert.match(one.explanation, /\S/, one.id);
      assert.match(one.digest, /^[0-9a-f]{64}$/, one.id);
      assert.equal(one.state, 'new', one.id);
      assert.equal(one.text.startsWith(`${one.heading}\n\n`), true, one.id);
      assert.equal(one.text.includes(one.explanation), false, `${one.id}: the copy leaves out the explanation`);
    }
  });

  test('names the publisher as the controller, and holds a marked gap for where backups go and how long they are kept', async () => {
    await start();
    const hosting = section(await sectionsOf(), 'hosting');
    assert.match(hosting.text, /Harbour Books AB is the controller/);
    const gaps = hosting.paragraphs.flat().filter((part) => typeof part !== 'string');
    assert.equal(gaps.length, 2);
    for (const { gap } of gaps) assert.ok(hosting.text.includes(`[${gap}]`), gap);
  });

  test('marks a gap for the publisher where the site names none', async () => {
    await start({ revision: revisionOf([CONSENT], { publisher: {} }) });
    const hosting = section(await sectionsOf(), 'hosting');
    assert.equal(hosting.paragraphs.flat().filter((part) => typeof part !== 'string').length, 3);
    assert.doesNotMatch(hosting.text, /undefined|null/);
  });

  test('gives the figures the site runs with: each form\'s retention from the service\'s data, and the core\'s constants', async () => {
    store.setFormSettings('contact', { recipients: [], retention: 90 });
    await start();
    const sections = await sectionsOf();
    const forms = section(sections, 'forms').text;
    assert.match(forms, /Contact us[^\n]*90 days/);
    assert.match(forms, /Newsletter[^\n]*30 days/);
    assert.match(forms, /spam[^\n]*7 days/);
    assert.match(section(sections, 'consent').text, /12 months/);
    assert.match(section(sections, 'consent').text, /13 months/);
    assert.match(section(sections, 'not-found').text, /30 days/);
    assert.match(section(sections, 'violations').text, /30 days/);
    // The log of searches without results (ADR 0053), by the core's constant.
    const search = section(sections, 'search');
    assert.equal(search.paragraphs.length, 2);
    assert.match(search.text, /search finds nothing, the site counts the words searched for, with nothing about who searched\. The words are forgotten 30 days after/);
    assert.equal(SEARCHES_KEPT, 30 * 86400);
  });

  test('says of each service what the registry says: its provider, what it stores and where its data may go', async () => {
    await start();
    const sections = await sectionsOf();
    const youtube = section(sections, 'embed:youtube');
    assert.equal(youtube.heading, 'YouTube');
    assert.match(youtube.text, /Google Ireland Limited \(Ireland\)/);
    assert.match(youtube.text, /Plays videos from YouTube in the page\./);
    assert.match(youtube.text, /lists nothing that it stores/);
    assert.match(youtube.text, /United States, on the basis of an adequacy decision and standard contractual clauses/);
    assert.match(youtube.text, /https:\/\/policies\.google\.com\/privacy/);
    assert.match(youtube.text, /the category Marketing/);
    const matomo = section(sections, 'tag-manager:matomo');
    assert.match(matomo.text, /_pk_id\.\* \(cookie, 13 months\)/);
    assert.match(matomo.text, /Harbour Books AB/);
    assert.doesNotMatch(matomo.text, /outside the EU/);
    const chat = section(sections, 'service:chat');
    assert.match(chat.text, /chat-session \(session storage, until you close the browser\)/);
    assert.match(chat.text, /United States, with no safeguard its provider documents/);
  });

  test('tells, where share links are on, what a personal link keeps of its recipient, and for how long', async () => {
    await start({ shares: true });
    const sections = await sectionsOf();
    assert.deepEqual(sections.map(({ id }) => id), ['hosting', 'consent', 'embed:youtube', 'tag-manager:matomo', 'service:chat', 'forms', 'personal-shares', 'not-found', 'violations', 'search']);
    const personal = section(sections, 'personal-shares');
    assert.match(personal.text, /e-mail address/);
    assert.match(personal.text, /each of your browsers first opened/);
    assert.match(personal.text, /30 days after the link has ended/);
    assert.match(personal.text, /lasts 3 days at most/);
    assert.match(personal.explanation, /personal share link/);
    const swedish = section(await sectionsOf('token anna', { language: 'sv' }), 'personal-shares');
    assert.equal(swedish.text, personal.text, 'the suggestion is in the content\'s language');
    assert.notEqual(swedish.explanation, personal.explanation, 'its explanation in the interface language');
  });

  test('states the figures an Admin set for share links, under the server\'s ceilings', async () => {
    settingsSaved = { shareLinks: { days: 7, recordDays: 10 } };
    await start({ shares: true });
    let personal = section(await sectionsOf(), 'personal-shares');
    assert.match(personal.text, /lasts 7 days at most/);
    assert.match(personal.text, /10 days after the link has ended/);
    assert.match(personal.explanation, /10 days/);
    settingsSaved = { shareLinks: { days: 1, recordDays: 0 } };
    personal = section(await sectionsOf(), 'personal-shares');
    assert.match(personal.text, /lasts 1 day at most/);
    assert.match(personal.text, /the site deletes both as it ends/);
    assert.doesNotMatch(personal.text, /after the link has ended/);
    assert.match(personal.explanation, /until the link ends, and removes both then/);
    settingsSaved = { shareLinks: { days: 7, recordDays: 10 } };
    await start({ shares: true, ceilings: { days: 2, recordDays: 4 } });
    personal = section(await sectionsOf(), 'personal-shares');
    assert.match(personal.text, /lasts 2 days at most/);
    assert.match(personal.text, /4 days after the link has ended/);
  });

  test('says nothing of personal links where the server allows none', async () => {
    for (const kinds of [[], ['open']]) {
      await start({ shares: true, kinds });
      assert.equal(section(await sectionsOf(), 'personal-shares'), undefined, JSON.stringify(kinds));
    }
  });

  // A personal link in the service's data, made `madeDaysAgo` days ago to last `days` days, as
  // shares.js keeps it.
  let links = 0;
  const personalKept = ({ madeDaysAgo, days }) => {
    links += 1;
    const day = 86_400_000;
    const made = Date.now() - madeDaysAgo * day;
    store.prepare("INSERT INTO share_link (id, kind, post, path, secret_hash, made_by, made_at, ends_at, address) VALUES (?, 'personal', 'a1b2c3d4e5f6', 'articles/a1b2c3d4e5f6.md', ?, 'erik', ?, ?, 'adviser@example.org')")
      .run(`link${String(links).padStart(18, '0')}`, Buffer.from([links]), new Date(made).toISOString(), new Date(made + days * day).toISOString());
  };

  test('tells of personal links while a record of one is kept, where the server now allows none or the site sends no mail', async () => {
    personalKept({ madeDaysAgo: 10, days: 3 });
    for (const options of [{ kinds: [] }, { kinds: ['open'] }, { mail: false }]) {
      await start({ shares: true, ...options });
      const personal = section(await sectionsOf(), 'personal-shares');
      assert.ok(personal, JSON.stringify(options));
      assert.match(personal.text, /30 days after the link has ended/);
    }
    store.prepare('DELETE FROM share_link').run();
    assert.equal(section(await sectionsOf(), 'personal-shares'), undefined, 'and nothing once none is kept');
  });

  test('says a link lasts as long as the longest personal link still open, where an Admin has since lowered the days', async () => {
    settingsSaved = { shareLinks: { days: 3 } };
    personalKept({ madeDaysAgo: 1, days: 14 });
    personalKept({ madeDaysAgo: 25, days: 21 });
    await start({ shares: true });
    assert.match(section(await sectionsOf(), 'personal-shares').text, /lasts 14 days at most/, 'not the 21 days of one that has ended');
    store.prepare('DELETE FROM share_link').run();
    assert.match(section(await sectionsOf(), 'personal-shares').text, /lasts 3 days at most/);
  });

  test('says nothing of personal links where the site sends no mail, and tells of them once it does', async () => {
    await start({ shares: true, mail: false });
    assert.equal(section(await sectionsOf(), 'personal-shares'), undefined);
    store.setSetting(MAIL_SETTING, MAIL_ON);
    assert.ok(section(await sectionsOf(), 'personal-shares'), 'as an Admin turns mail on, with no new start');
  });

  // A local copy's mailbox (ADR 0003) is the mail in use until an Admin keeps settings of their own.
  test('says a form\'s submissions are mailed on a local copy whose mailbox is the mail in use', async () => {
    await start({ shares: true, mail: null, mailbox: localMailbox({ KONZILO_LOCAL_MAILBOX: 'http://localhost:20005' }) });
    const sections = await sectionsOf();
    assert.match(section(sections, 'forms').text, /It is also sent by e-mail to those who handle it\./);
    assert.ok(section(sections, 'personal-shares'));
  });

  test('leaves out what the site does not use', async () => {
    await start({ description: site('en_GB'), forms: {}, revision: revisionOf([CONSENT]), notFound: false });
    assert.deepEqual((await sectionsOf()).map(({ id }) => id), ['hosting', 'violations']);
  });

  test('tells the statistics counted without storage before consent', async () => {
    await start({ revision: revisionOf([CONSENT, MATOMO], { departures: [{ departure: 'statisticsWithoutStorageBeforeConsent', reason: 'Counting.' }] }) });
    assert.match(section(await sectionsOf(), 'tag-manager:matomo').text, /without storing anything in your browser/);
  });

  test('says of a service the site counts as necessary that it is used without consent', async () => {
    await start({ revision: revisionOf([CONSENT, { ...CHAT, category: 'necessary', necessity: 'The shop needs it.' }]) });
    const chat = section(await sectionsOf(), 'service:chat');
    assert.match(chat.text, /without your consent/);
    assert.match(chat.text, /The shop needs it\./);
  });

  test('marks a section after a copy as copied, and as changed once its text changes, for every Admin alike', async () => {
    await start();
    const first = await sectionsOf();
    const forms = section(first, 'forms');
    const copied = await copy('token anna', forms);
    assert.equal(copied.status, 200);
    assert.equal(section(copied.body.sections, 'forms').state, 'copied');
    assert.match(section(copied.body.sections, 'forms').copiedAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(section(await sectionsOf('token instance'), 'forms').state, 'copied', 'the instance administrator sees the same');
    store.setFormSettings('contact', { recipients: [], retention: 60 });
    const after = await sectionsOf();
    assert.equal(section(after, 'forms').state, 'changed');
    assert.notEqual(section(after, 'forms').digest, forms.digest);
    assert.ok(after.filter(({ id }) => id !== 'forms').every(({ state }) => state === 'new'));
    await copy('token instance', section(after, 'forms'));
    assert.equal(section(await sectionsOf(), 'forms').state, 'copied');
  });

  test('keeps no copy of a text the Admin did not see: one changed meanwhile is refused, and the page given anew', async () => {
    await start();
    const forms = section(await sectionsOf(), 'forms');
    store.setFormSettings('contact', { recipients: [], retention: 60 });
    const refused = await copy('token anna', forms);
    assert.equal(refused.status, 409);
    assert.equal(section(refused.body.sections, 'forms').state, 'new');
    assert.equal((await copy('token anna', { id: 'service:gone', digest: forms.digest })).status, 404);
    for (const body of [{ section: 'forms' }, { section: 7, digest: forms.digest }, '[]']) assert.equal((await read('token anna', { method: 'POST', body })).status, 400, JSON.stringify(body));
    assert.equal((await read('token anna', { method: 'POST', body: 'not json' })).status, 400);
  });

  test('gives a Swedish site its suggestions in Swedish, and each explanation in the interface language', async () => {
    await start({ description: site('sv_SE'), revision: revisionOf([CONSENT], { tag: 'sv-SE' }) });
    const inEnglish = await read('token anna', { language: 'en' });
    assert.equal(inEnglish.body.language, 'sv');
    assert.equal(inEnglish.body.untranslated, false);
    const hosting = section(inEnglish.body.sections, 'hosting');
    assert.match(hosting.text, /Harbour Books AB är personuppgiftsansvarig/);
    assert.match(hosting.explanation, /controller/);
    const inSwedish = section((await read('token anna', { language: 'sv' })).body.sections, 'hosting');
    assert.equal(inSwedish.text, hosting.text);
    assert.equal(inSwedish.digest, hosting.digest);
    assert.match(inSwedish.explanation, /personuppgiftsansvarig/);
    assert.notEqual(inSwedish.explanation, hosting.explanation);
  });

  test('gives a site whose language has no catalogue its suggestions in British English, saying that they need translating', async () => {
    await start({ description: site('fi_FI'), revision: revisionOf([CONSENT], { tag: 'fi-FI' }) });
    const { body } = await read('token anna', { language: 'sv' });
    assert.equal(body.language, 'en');
    assert.equal(body.untranslated, true);
    assert.match(section(body.sections, 'hosting').text, /is the controller/);
    assert.match(section(body.sections, 'hosting').explanation, /personuppgiftsansvarig/);
  });

  // A site in British English and Swedish, British English its main language, which uses the
  // services `services`.
  const twoLanguages = (services = [CONSENT, YOUTUBE], tags = ['en_GB', 'sv_SE'], forms = FORMS) => start({
    description: site(tags, { search: { address: '/search/' } }),
    revision: revisionOf(services, { tags: tags.map((one) => one.replace('_', '-')) }),
    forms,
  });

  test('on a site in several languages, gives a choice of its languages, the main one first and chosen as the page opens', async () => {
    await twoLanguages();
    const { body } = await read('token anna');
    assert.deepEqual(body.languages, ['en-GB', 'sv-SE']);
    assert.equal(body.contentLanguage, 'en-GB');
    assert.equal(body.language, 'en');
    assert.equal(body.untranslated, false);
    assert.match(section(body.sections, 'hosting').text, /Harbour Books AB is the controller/);
  });

  test('gives each section in the language chosen, with the same sections and figures, and its explanation in the interface language', async () => {
    await twoLanguages();
    const english = (await read('token anna')).body;
    const swedish = (await read('token anna', { contentLanguage: 'sv-SE' })).body;
    assert.equal(swedish.contentLanguage, 'sv-SE');
    assert.equal(swedish.language, 'sv');
    assert.equal(swedish.untranslated, false);
    assert.deepEqual(swedish.sections.map(({ id }) => id), english.sections.map(({ id }) => id));
    assert.match(section(swedish.sections, 'hosting').text, /Harbour Books AB är personuppgiftsansvarig/);
    assert.match(section(swedish.sections, 'embed:youtube').text, /Marknadsföring/, 'the category by its name in that language');
    assert.match(section(swedish.sections, 'violations').text, /30 dygn/);
    assert.match(section(swedish.sections, 'search').text, /räknar webbplatsen orden som söktes, utan något om vem som sökte\. Orden glöms 30 dygn/, 'the sentence on searches without results in that language too');
    assert.equal(section(swedish.sections, 'hosting').explanation, section(english.sections, 'hosting').explanation);
    assert.match(section(swedish.sections, 'hosting').explanation, /controller/);
  });

  test('describes the core\'s services in the language chosen, and a service the site declares in its own words', async () => {
    const serviceTexts = { youtube: { purpose: { text: 'site.service.youtube.purpose' } } };
    await start({
      description: site(['en_GB', 'sv_SE'], { search: { address: '/search/' } }),
      revision: revisionOf([CONSENT, YOUTUBE, CHAT], { tags: ['en-GB', 'sv-SE'], serviceTexts }),
    });
    const english = (await read('token anna')).body.sections;
    const swedish = (await read('token anna', { contentLanguage: 'sv-SE' })).body.sections;
    assert.match(section(english, 'embed:youtube').text, /Plays videos from YouTube in the page\./);
    assert.match(section(swedish, 'embed:youtube').text, /Spelar upp videor från YouTube på sidan\./);
    assert.doesNotMatch(section(swedish, 'embed:youtube').text, /Plays videos/);
    assert.match(section(swedish, 'service:chat').text, /Lets you ask us questions\./);
  });

  test('names each form by its label in the language chosen', async () => {
    await twoLanguages(undefined, undefined, { contact: { name: 'contact', label: { en_GB: 'Contact us', sv_SE: 'Kontakta oss' } }, newsletter: FORMS.newsletter });
    assert.match(section((await read('token anna')).body.sections, 'forms').text, /Contact us[^\n]*30 days/);
    const swedish = section((await read('token anna', { contentLanguage: 'sv-SE' })).body.sections, 'forms').text;
    assert.match(swedish, /Kontakta oss[^\n]*30 dygn/);
    assert.match(swedish, /Newsletter[^\n]*30 dygn/);
  });

  test('gives a language the core has no catalogue for British English, saying that it needs translating', async () => {
    await twoLanguages([CONSENT], ['sv_SE', 'fi_FI']);
    const main = (await read('token anna')).body;
    assert.equal(main.contentLanguage, 'sv-SE');
    assert.equal(main.untranslated, false);
    const finnish = (await read('token anna', { contentLanguage: 'fi-FI' })).body;
    assert.equal(finnish.contentLanguage, 'fi-FI');
    assert.equal(finnish.language, 'en');
    assert.equal(finnish.untranslated, true);
    assert.match(section(finnish.sections, 'hosting').text, /is the controller/);
  });

  test('opens on the main language where the language asked for is none of the site\'s', async () => {
    await twoLanguages();
    assert.equal((await read('token anna', { contentLanguage: 'de-DE' })).body.contentLanguage, 'en-GB');
  });

  test('marks each section as copied, not copied yet or changed for the language chosen alone', async () => {
    await twoLanguages();
    const swedish = section((await read('token anna', { contentLanguage: 'sv-SE' })).body.sections, 'hosting');
    const copied = await copy('token anna', swedish, 'sv-SE');
    assert.equal(copied.status, 200);
    assert.equal(copied.body.contentLanguage, 'sv-SE', 'the page is given again in the language copied');
    assert.equal(section(copied.body.sections, 'hosting').state, 'copied');
    assert.equal(section(await sectionsOf(), 'hosting').state, 'new', 'the main language\'s is not copied yet');
    const english = section(await sectionsOf(), 'hosting');
    assert.equal((await copy('token anna', english, 'sv-SE')).status, 409, 'a copy of one language\'s text is not kept as another\'s');
    await copy('token anna', english);
    assert.equal(section(await sectionsOf(), 'hosting').state, 'copied');
    assert.equal(section((await read('token anna', { contentLanguage: 'sv-SE' })).body.sections, 'hosting').state, 'copied');
    store.setFormSettings('contact', { recipients: [], retention: 60 });
    const forms = section(await sectionsOf(), 'forms');
    await copy('token anna', forms);
    store.setFormSettings('contact', { recipients: [], retention: 90 });
    assert.equal(section(await sectionsOf(), 'forms').state, 'changed');
    assert.equal(section((await read('token anna', { contentLanguage: 'sv-SE' })).body.sections, 'forms').state, 'new', 'changed in its language alone');
    assert.equal((await copy('token anna', english, 'de-DE')).status, 404, 'nor kept for a language the site does not have');
  });

  test('counts a copy recorded before languages were kept as the main language\'s', async () => {
    // The service's data as it stood before, its steps up to the one that keeps copies by language,
    // with a copy of the hosting section's British English text.
    await twoLanguages();
    const hosting = section(await sectionsOf(), 'hosting');
    const file = join(folder, 'before-languages.sqlite');
    const before = new DatabaseSync(file);
    const taken = STEPS.indexOf(PRIVACY_COPIES_BY_LANGUAGE_STEP);
    for (const step of STEPS.slice(0, taken)) before.exec(step);
    before.exec(`PRAGMA user_version = ${taken}`);
    before.prepare('INSERT INTO privacy_copy (section, digest, copied_at) VALUES (?, ?, ?)').run('hosting', hosting.digest, '2026-11-30T10:00:00.000Z');
    before.close();
    store.close();
    store = openStore(file);
    await twoLanguages();
    const main = section(await sectionsOf(), 'hosting');
    assert.equal(main.state, 'copied');
    assert.equal(main.copiedAt, '2026-11-30T10:00:00.000Z');
    assert.equal(section((await read('token anna', { contentLanguage: 'sv-SE' })).body.sections, 'hosting').state, 'new');
    await twoLanguages(undefined, ['sv_SE', 'en_GB']);
    assert.equal(section(await sectionsOf(), 'hosting').state, 'changed', 'the main language\'s, Swedish now, whose text it is not');
    assert.equal(section((await read('token anna', { contentLanguage: 'en-GB' })).body.sections, 'hosting').state, 'new');
  });

  test('on a site in one language, gives no choice and the page in its one language', async () => {
    await start();
    const { body } = await read('token anna');
    assert.deepEqual(Object.keys(body).sort(), ['language', 'sections', 'untranslated']);
    const hosting = section(body.sections, 'hosting');
    assert.equal((await copy('token anna', hosting)).status, 200);
    assert.equal(section(await sectionsOf(), 'hosting').state, 'copied');
  });

  test('says so where the release in use holds no registry, as before the first public build', async () => {
    await start({ revision: null });
    const { status, body } = await read('token anna');
    assert.equal(status, 200);
    assert.deepEqual(body, { unpublished: true });
  });

  test('is an Admin\'s alone: an Editor is told only that, and whoever may not write nothing', async () => {
    await start();
    assert.equal((await read('token instance')).status, 200);
    assert.equal((await read('token erik')).status, 403);
    for (const who of ['token rita', 'token nobody', null]) assert.equal((await read(who)).status, 401, who);
    assert.equal((await read('token erik', { method: 'POST', body: { section: 'forms', digest: '0'.repeat(64) } })).status, 403);
    const put = await read('token anna', { method: 'PUT', body: {} });
    assert.equal(put.status, 405);
    assert.equal(put.headers.get('allow'), 'GET, POST');
  });
});
