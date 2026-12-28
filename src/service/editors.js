// The service's part for editors (ADR 0044): what starts a build, what a post's status is, a
// small picture of an image in the library (ADR 0055), the forms' submissions (ADR 0045), how the
// site mails them and how long it keeps them, which an Admin sets on the *Mail* page (ADR 0003),
// a person's submissions, which an Admin finds, downloads and erases on the *Personal data*
// page, the consent records (ADR 0049), which an Admin reads on the *Consent records* page, the
// addresses visitors asked for in vain, which an Admin reads and hides on the *Addresses not
// found* page (ADR 0040), the words visitors searched for in vain, which Admins and Editors read,
// export and delete on the *Searches without results* page (ADR 0053), what the *Redirects* page lists beside the site's rules (ADR 0036), the
// counts of what the site's policy blocked, which an Admin reads on *Policy violations*
// (ADR 0051), the incoming feeds an Admin adds, changes and removes on the *Feeds* page
// (ADR 0079), whose posts no form saves, the site's design, which an Admin imports, exports and
// brings back on the *Design* page (ADR 0100), the people with a role, whom an Admin adds on the *Users*
// page through the accounts' own program (ADR 0008), the suggested privacy texts an Admin
// copies from the *Privacy texts* page (ADR 0052), and the list of titles an internal link is
// chosen from (ADR 0035), which a Reviewer reads too, what the document library shows of each
// entry and refuses a deletion by (ADR 0063), and the coming versions, each with its publish
// status, apart from the posts', and a post's own, which its form lists (ADR 0098). Forgejo's webhook only says that something
// may have happened: the build looks for itself, so a request here decides nothing, and needs no
// secret. Everything an editor asks goes by what Forgejo says of the one asking, each time. Each
// of the Admin's pages but *Personal data* is a module of its own, which owns its paths and answers
// them as answers.js does; this routes each request to it. And the site's status address, which
// anyone may read, says whether all is well with the site, and nothing of its content (ADR 0003).

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';

import { ADMINS_TEAM } from '../build/roles.js';
import { movedBackLately, publishStatus, wentOutAs } from '../build/status.js';
import { accountsControl } from '../accounts/control.js';
import { coreVersion } from '../archive/version.js';
import { localeTextIn } from '../catalogues.js';
import { accessTo, accountName, CREDENTIAL, mayWrite, organisationTeams } from '../forgejo.js';
import { VERSION_OF } from '../format/coming-version.js';
import { placesIn } from '../format/places.js';
import { sourceOfPost } from '../format/source-post.js';
import { UTC } from '../format/time-zone.js';
import { givenId } from '../intake/chosen-posts.js';
import { chosenIn } from '../intake/settings.js';
import { postParts } from '../intake/source.js';
import { FORM_NAME } from '../site-description.js';
import { answerCsv, answerJson, answerMethods, asAdmin, jsonOf } from './answers.js';
import { comingVersions } from './coming-versions.js';
import { consentRecordsPage } from './consent-records-admin.js';
import { refusedPosts } from './feed-settings.js';
import { postOf } from '../share-builds.js';
import { shareLinks } from './shares.js';
import { feedsPage } from './feeds-admin.js';
import { sourcesPage } from './sources-admin.js';
import { sourceRecords } from './source-records.js';
import { sourcesFailing } from './sources-shown.js';
import { failingChecks, STATUS_ADDRESS, statusAnswer } from './status-address.js';
import { backupShown } from './backup-shown.js';
import { isAdminsForm, isForm, isTab, lockTable } from './locks.js';
import { mailPage } from './mail-admin.js';
import { notFoundPage } from './not-found-admin.js';
import { findSubmissions, idsOf, soughtOf } from './personal-data.js';
import { passageOf } from '../purge/passage.js';
import { purgeControl } from '../purge/control.js';
import { heldUpBy } from '../purge/waits.js';
import { purgeKeeper } from './purge.js';
import { privacyTextsPage } from './privacy-texts.js';
import { searchesPage } from './searches-without-results-admin.js';
import { redirectsPage } from './redirects-admin.js';
import { designPage } from './design-admin.js';
import { isSourcePath, sourceHistory } from './revisions.js';
import { forwardContents, isForwardAsked } from './steps.js';
import { SEPARATORS, submissionsCsv, timeZoneOf } from './submissions-csv.js';
import { documentLibrary } from './documents.js';
import { titleList } from './titles.js';
import { usersPage } from './users-admin.js';
import { violationsPage } from './violations-admin.js';

const SUBMISSIONS = '/_konzilo/submissions';
const PERSONAL_DATA = '/_konzilo/personal-data';
const LOCKS = '/_konzilo/locks';
const REVISIONS = '/_konzilo/revisions';
const DELETED = '/_konzilo/deleted';
const IS_ADMIN = '/_konzilo/is-admin';
const STEPS = '/_konzilo/steps';
const TITLES = '/_konzilo/titles';
const DOCUMENTS = '/_konzilo/documents';
const COMING_VERSIONS = '/_konzilo/coming-versions';
const PURGE = '/_konzilo/purge';
const PURGE_SEARCH = '/_konzilo/purge/search';
// The most an Admin's purge takes, as JSON.
const PURGE_LIMIT = 4096;
// A form's save brought through the migration steps, its translations and their bodies (ADR 0091).
const STEPS_LIMIT = 4_000_000;
// A commit by its name, as Forgejo gives one.
const COMMIT = /^[0-9a-f]{40,64}$/;
// A form's submissions are shown this many at a time, newest first.
const SUBMISSIONS_AT_ONCE = 50;

export const nextMinute = (at) => 60_000 - (at % 60_000);

// How many builds the clock asks for, for one commit of the source, to have a coming version that
// went out brought into its post's own file where the save of it was not made.
const BRING_IN_TRIES = 5;

// Whether a build's record holds a coming version its post is written from, which the builder's
// save brings into the post's own file and removes (ADR 0098).
const tookVersionOut = (record) => Object.values(record.posts ?? {}).some((post) => post.versionOf !== undefined && post.state === 'live');

// The builds asked for to have a save made that was not: `again(source)` whether one more may be
// asked for while the source stands at the commit `source`, counted anew for each commit.
function bringInTries() {
  let counted = { source: null, times: 0 };
  return {
    again(source) {
      if (counted.source !== source) counted = { source, times: 0 };
      counted.times += 1;
      return counted.times <= BRING_IN_TRIES;
    },
  };
}

// A page of pictures would ask Forgejo once for each, about the same person, so an answer holds a
// moment: long enough for that page, and short enough that a person taken off the site is told no.
const ANSWER_HOLDS = 30_000;
const ANSWERS_AT_MOST = 256;
// A picture changes only with its file, which is seldom, and is looked at again within the hour.
const PICTURE_HOLDS = 3600;

// `forgejo`: where to ask. `repository`: the source repository. `token`: a credential that can read
// it. `rolesToken`: one that can read the organisation's teams, and so who is an Admin.
// `pushesToken`: one that can read who pushed each commit, which the feed shows of a private
// account only to the instance's account, else `token`. `control`: as record.js gives it.
// `purgeControl`: what the service shares with the purge's program alone, as purge/control.js gives
// it, else nothing. `isPost(file)`: whether a file in the source is a post, which a coming
// version's file is not. `pictures`: as
// thumbnails.js gives them. `store`: the service's data, as store.js opens it, which holds the
// forms' submissions and how the site mails them, and `forms()`: the forms the site description in
// use declares. `mailbox`: a local copy's mailbox, as local-mailbox.js gives it, which the forms'
// mail and a personal share link go to until an Admin keeps settings of their own, or null.
// `ownServer`: whether the site runs on a server of its own, as its origins tell (ADR 0002), where
// the *Mail* page says that Forgejo's mail is set in the server's settings. `deliver(settings, mail)`: hands a mail to the adapter an Admin chose, as mail-delivery.js gives
// it, which a personal share link is mailed by, or null where the service sends none. `locks`: how
// the locks of the editor's forms wait, { waitAtMost }, the longest a tab's call for them is held
// open until they change, and { alive }, as locks.js has it. `revisions`: how a form's revisions
// are given, { perPage }, as revisions.js has it. `deletable()`: whether a file in the source is a
// post, a term or a library entry, by the site description in use, as deleted.js's deletableIn()
// tells it. `notFound`: the log of addresses not found, as not-found.js gives it, or null where
// there is none. `searches`: the log of searches without results, as searches-without-results.js
// gives it, or null where there is none. `site()`: the site description in use, as checked, which
// the *Feeds* page chooses a feed's type and language from. `feeds`: the feed reader, as feeds.js
// gives it, or null. `sources`: the data sources' duty, as sources.js gives it, or null. `purge`:
// how an Admin's purge waits, as purge.js has it. `shares`: where share links open and are built
// (ADR 0032), { previewOrigin, siteOrigin, releases, requests }, and the server's
// { kinds, ceilings }, as shares.js takes them, or null for none. `accounts`: what the *Users* page
// asks of the accounts' program, { control }, as accounts/control.js gives it, else nothing,
// { people() }, the names of the people the seed puts back in their role's team at every start,
// Forgejo's SMTP server, { forgejoSmtp }, and how long and how often it is waited for,
// { answeredWithin, lookEvery }, as users-admin.js has them. `releases`: the folder of the releases
// the web server serves, read-only, whose release in use the *Privacy texts* page reads the
// registry from, or null.
// `steps`: the site's migration steps, as steps.js's siteSteps() gives them, which bring a form's
// revisions, a deleted entry's last revision and what a form opened before the code changed saves
// to the shape of the code in use (ADR 0091), or null where the service runs none. `backup()`: how
// the site's backup stands, as backup-shown.js's backupStateIn() reads it, or null (ADR 0099).
// `programs()`: since when each program of the site has not answered, as status-address.js's
// programWatch() gives it.
export function editorsService({ forgejo, repository, token, rolesToken = null, pushesToken = null, control, purgeControl: shared = purgeControl(null), pictures = null, store = null, forms = () => ({}), mailbox = null, ownServer = false, deliver = null, isPost = () => true, deletable = () => () => null, notFound = null, searches = null, site = () => null, feeds = null, sources = null, releases = null, shares: sharing = null, steps = null, backup = () => null, programs = () => ({}), now = () => new Date(), warn = console.error, get = fetch, locks: { waitAtMost = 25_000, alive } = {}, revisions = {}, designs = {}, purge: purgeOptions = {}, accounts: { control: accounts = accountsControl(null), ...accountsOptions } = {} }) {
  // When the service started, from which a data source that has never succeeded is counted stale.
  const started = now();
  const bringing = bringInTries();
  // What Forgejo answers `ask(credential)` for the one holding a credential, which an answer holds
  // a moment, by its credential.
  const heldLately = (ask) => {
    const answers = new Map();
    return async (credential) => {
      const held = answers.get(credential);
      const moment = now().getTime();
      if (held && moment - held.at < ANSWER_HOLDS) return held.may;
      const may = await ask(credential);
      if (answers.size >= ANSWERS_AT_MOST) answers.clear();
      answers.set(credential, { may, at: moment });
      return may;
    };
  };
  // Whether Forgejo says that the one holding this credential may write to the source, and may
  // read it, a Reviewer too (ADR 0008).
  const mayWriteLately = heldLately((credential) => mayWrite({ forgejo, repository, credential, get }));
  const mayReadLately = heldLately(async (credential) => (await accessTo({ forgejo, repository, credential, get })).reads);

  // Who is asking, as Forgejo says: `admin`, one in the organisation's team of Admins;
  // `instanceAdministrator`, the operator's account on the instance, which is no Admin and may use
  // the Admin's pages all the same (ADR 0044); `writer`, anyone else who may write; or null. Who is in
  // a team Forgejo tells only those in it and the instance administrator, so the service asks by a
  // credential of its own that can read the teams and nothing else.
  const organisation = repository.split('/')[0];
  const asked = (path, credential) => get(`${forgejo}/api/v1${path}`, { headers: { authorization: credential } });
  const inAdmins = async (login) => rolesToken !== null && (await organisationTeams({ forgejo, organisation, token: rolesToken, get }).members(ADMINS_TEAM)).includes(login);
  const roleOf = async (credential) => {
    if (!CREDENTIAL.test(credential ?? '')) return null;
    const me = await asked('/user', credential);
    if (!me.ok) return null;
    const { login, is_admin: isInstanceAdministrator } = await me.json();
    if (isInstanceAdministrator === true) return 'instanceAdministrator';
    if (typeof login === 'string' && await inAdmins(login)) return 'admin';
    return await mayWrite({ forgejo, repository, credential, get }) ? 'writer' : null;
  };
  // Whether a role may use the Admin's pages, *Mail*, *Personal data*, *Consent records*,
  // *Addresses not found*, *Redirects*, *Policy violations*, *Feeds*, *Privacy texts* and *Purge a
  // passage*, and an Admin's purge from the *Deleted* page: an Admin's, and the instance
  // administrator's; and whether the one asking may, by their credential, or null for whoever may
  // not write.
  const usesAdminPages = (role) => role === 'admin' || role === 'instanceAdministrator';
  const adminOf = async (credential) => {
    const role = await roleOf(credential);
    return role === null ? null : usesAdminPages(role);
  };
  // The same, as Forgejo said it lately, for what every tab asks again and again, such as how
  // publishing stands.
  const adminLately = heldLately(adminOf);
  // The list of titles an internal link is chosen from (ADR 0035), to whoever may read the source,
  // a Reviewer too, who writes nothing anyway (ADR 0008): each post and term a link may lead to,
  // drafts among them, as titles.js lists them. Whoever may not read is told nothing.
  const titles = titleList({
    ask: async (path) => {
      const answer = await get(`${forgejo}/api/v1/repos/${repository}${path}`, { headers: { authorization: `token ${token}` } });
      if (!answer.ok) throw new Error(`Forgejo answered ${answer.status} to ${path.split('?')[0]}`);
      return answer;
    },
    site,
    record: () => control.record(),
  });
  // What the document library shows of each entry, and what refuses its deletion (ADR 0063): its
  // title, its file's size and the published and scheduled posts that name it, as documents.js
  // reads them, to whoever may write, who may delete one.
  const documents = documentLibrary({
    ask: async (path) => {
      const answer = await get(`${forgejo}/api/v1/repos/${repository}${path}`, { headers: { authorization: `token ${token}` } });
      if (!answer.ok) throw new Error(`Forgejo answered ${answer.status} to ${path.split('?')[0]}`);
      return answer;
    },
    site,
  });
  // The coming versions (ADR 0098), each with its publish status, the post it names and who saved it
  // last, as coming-versions.js reads them, to whoever may write: every one, with how publishing
  // stands, and a post's, which the post's form lists.
  const coming = comingVersions({
    ask: async (path) => {
      const answer = await get(`${forgejo}/api/v1/repos/${repository}${path}`, { headers: { authorization: `token ${token}` } });
      if (!answer.ok) throw new Error(`Forgejo answered ${answer.status} to ${path.split('?')[0]}`);
      return answer;
    },
    tree: () => versions(),
    site,
    record: () => control.record(),
    lastSaves: (paths) => history.lastSaves(paths),
    warn,
  });
  // The Admin's pages that are modules of their own, each owning its paths: *Mail* (ADR 0003),
  // *Consent records* (ADR 0049), *Addresses not found* (ADR 0040), *Searches without results*
  // (ADR 0053), which an Editor uses too, *Redirects* (ADR 0036),
  // *Policy violations* (ADR 0051), *Feeds* (ADR 0079), *Users* (ADR 0008), *Design* (ADR 0100) and *Privacy
  // texts* (ADR 0052).
  const adminPages = [
    usersPage({ forgejo, organisation, rolesToken, control: accounts, adminOf, learnPushes: () => history.learn(), mailbox, get, warn, ...accountsOptions }),
    mailPage({ store, forms, mailbox, ownServer, adminOf, now }),
    consentRecordsPage({ store, adminOf, warn, timeZone: () => site()?.timeZone ?? UTC }),
    notFoundPage({ notFound, adminOf, forgejo, repository, token, get, warn }),
    // Admins' and Editors', who may write, as the forms' submissions are.
    searchesPage({ searches, mayWrite: mayWriteLately, warn }),
    redirectsPage({ titles, site, adminOf, warn }),
    violationsPage({ store, adminOf }),
    feedsPage({ store, feeds, site, record: () => control.record(), adminOf, now, warn }),
    sourcesPage({ store, sources, site, record: () => control.record(), adminOf, personOf: (credential) => personOf(credential), now, since: started }),
    designPage({ forgejo, repository, token, rolesToken, site, record: () => control.record(), accountsOf: (commits, options) => history.accountsOf(commits, options), adminOf, personOf: (credential) => personOf(credential), purging: () => purge.holds(), get, warn, ...designs }),
    privacyTextsPage({ store, site, forms, releases, notFound: notFound !== null, personalShares: async () => (shareLinksOf ? shareLinksOf.privacyFigures() : null), mailStart: mailbox?.start, adminOf, now, warn }),
  ];

  // Who is asking, for the locks, which a tab asks about again and again: { login, name, admin },
  // `name` the account's full name, else its login, and `admin` whether its role saves an
  // Admin's forms, asked of Forgejo where a call needs it; or null for whoever may not write.
  // An answer holds a moment, as a small picture's does.
  const people = new Map();
  const personOf = async (credential) => {
    if (!CREDENTIAL.test(credential ?? '')) return null;
    const moment = now().getTime();
    const held = people.get(credential);
    if (held && moment - held.at < ANSWER_HOLDS) return held.person;
    let person = null;
    const me = await asked('/user', credential);
    if (me.ok && await mayWrite({ forgejo, repository, credential, get })) {
      const user = await me.json();
      const { login, is_admin: isInstanceAdministrator } = user;
      if (typeof login === 'string' && login !== '') {
        let admin;
        person = {
          login,
          name: accountName(user),
          admin: async () => (admin ??= isInstanceAdministrator === true || inAdmins(login)),
        };
      }
    }
    if (people.size >= ANSWERS_AT_MOST) people.clear();
    people.set(credential, { person, at: moment });
    return person;
  };

  // A file of the source as it stands, its text, or null where there is none; the request given up
  // as `signal` aborts.
  const readSource = async (path, { signal } = {}) => {
    const address = `${forgejo}/api/v1/repos/${repository}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=main`;
    const answer = await get(address, { headers: { authorization: `token ${token}` }, ...(signal ? { signal } : {}) });
    if (answer.status === 404) return null;
    if (!answer.ok) throw new Error(`Forgejo answered ${answer.status} about the source`);
    const { content, type } = await answer.json();
    return type === 'file' || typeof content === 'string' ? Buffer.from(content ?? '', 'base64').toString('utf8') : null;
  };

  // Share links (ADR 0032): made, listed and revoked by whoever may edit the post, and opened on
  // the preview's host by whoever holds one. The *Share links* page names each link's post by its
  // title, as the list of titles has it, a coming version's link by its post's.
  // A coming version of a declared type's post is shared as a post is, by its own file (ADR 0098).
  const isVersionFile = (file) => site() !== null && placesIn(site())(file)?.version !== undefined;
  const shareLinksOf = store && sharing ? shareLinks({ store, record: () => control.record(), ...sharing, language: () => site()?.language ?? null, timeZone: () => site()?.timeZone ?? UTC, personOf, isPost: (file) => isPost(file) || isVersionFile(file), versionPosts: (id) => coming.postsOf(id), readSource, deliver, mailStart: mailbox?.start, postTitles: () => titles.postTitles(), now, warn }) : null;

  // The forms of the posts made from a feed's item, which only the feed reader changes (ADR 0079):
  // `<collection>/<ID>`, as the lock names a form, a translation's its entry's.
  const feedForms = () => new Set((store?.feedPosts() ?? []).map(({ path }) => `${path.split('/')[0]}/${postOf(path).post}`));

  // The source a form's post is made from, which alone changes it (ADR 0079), as the last build
  // held it to one the site description declares: { label }, or null. A source taken out of the site
  // description holds its posts no more, and their forms open for editing.
  const sourceOfForm = (form) => {
    const sources = site()?.sources ?? {};
    for (const [path, post] of Object.entries(control.record()?.posts ?? {})) {
      if (typeof post?.source !== 'string' || !Object.hasOwn(sources, post.source)) continue;
      if (`${path.split('/')[0]}/${postOf(path).post}` === form) return { label: sources[post.source].label };
    }
    return null;
  };

  // The source files of a coming version's form, one in each language of a site in several, or none
  // where the form is in the folder of no type's coming versions.
  const versionFilesOf = (form) => {
    const described = site();
    if (described === null) return [];
    const placed = placesIn(described);
    const [folder, ...rest] = form.split('/');
    const tags = described.languages?.length > 1 ? described.languages.map(({ tag }) => tag) : [null];
    return tags.map((tag) => [folder, ...(tag ? [tag] : []), `${rest.join('/')}.md`].join('/')).filter((path) => placed(path)?.version !== undefined);
  };

  // The form of the post a coming version's form is, once the version has gone out, as the last
  // build's record says (ADR 0098), or null: from the build that takes it out it is its post and no
  // thing of its own, so its form is no one's to save or to delete, also while its file still
  // stands, and after, for a form opened before the file went. A form one of whose languages has
  // gone out is its post's whole, since a save or a deletion of it would write that language too.
  const wentOutForm = (form, record = control.record()) => {
    if (!record) return null;
    for (const file of versionFilesOf(form)) {
      const post = wentOutAs(record, file);
      if (post !== null) return `${post.split('/')[0]}/${postOf(post).post}`;
    }
    return null;
  };

  // A legal page is an Admin's to publish, and so is each of its coming versions, as a change to
  // the page is an Admin's (ADR 0098, ADR 0052). Each rule below reads which posts are legal pages
  // by legalPages(): the IDs the site settings choose, from their text as `settings()` gives it,
  // else as the source stands. Where the source cannot be read, a rule gives what it guards to
  // whoever may write, since the build refuses what anyone but an Admin pushed of a legal page, and
  // the page stays as it is.
  const legalPages = async (settings = () => readSource('settings.json')) => {
    const text = await settings();
    return chosenIn(text === null ? null : JSON.parse(text)).legalPages;
  };

  // Whether a form is a legal page's own: a form in a type's collection whose ID is a legal page's.
  // Anyone who may write opens it, while the acts that take its publishing in hand, beginning a
  // coming version of it and unpublishing it, are an Admin's alone.
  const isLegalPage = async (form) => {
    const [folder, ...rest] = form.split('/');
    if (!Object.values(site()?.types ?? {}).some(({ collection }) => collection === folder)) return false;
    try {
      return (await legalPages()).includes(rest.join('/'));
    } catch (error) {
      warn(`Whether the form ${form} is a legal page's could not be read: ${error.message}`);
      return false;
    }
  };

  // Whether a form is a coming version's of a legal page, which an Admin alone saves: a form in the
  // folder of a type's coming versions whose source file, in any language of the site, names a
  // legal page, as the source stands.
  const isLegalVersion = async (form) => {
    const paths = versionFilesOf(form);
    if (paths.length === 0) return false;
    try {
      const legal = await legalPages();
      if (legal.length === 0) return false;
      const files = await Promise.all(paths.map((path) => readSource(path)));
      return files.some((text) => text !== null && legal.includes(givenId(postParts(text).fields?.[VERSION_OF])));
    } catch (error) {
      warn(`Whether the form ${form} is a legal page's coming version could not be read: ${error.message}`);
      return false;
    }
  };

  // Each of `listed` whose post, the ID `postOfOne(one)` gives, is a legal page, marked `adminOnly`
  // for one who is no Admin, as the lock of its form answers such a one, wherever a coming version
  // is listed. `settings()`: the text of the site settings, read only where one of `listed` names
  // a post.
  const adminsAlone = async (listed, credential, postOfOne, settings) => {
    if (!listed.some((one) => postOfOne(one) !== null)) return listed;
    try {
      const legal = await legalPages(settings);
      if (!listed.some((one) => legal.includes(postOfOne(one)))) return listed;
      const person = await personOf(credential);
      if (person === null || await person.admin()) return listed;
      return listed.map((one) => (legal.includes(postOfOne(one)) ? { ...one, adminOnly: true } : one));
    } catch (error) {
      warn(`Which coming versions are a legal page's could not be read: ${error.message}`);
      return listed;
    }
  };
  // The site settings' text, read once for each version of their file.
  let settingsRead = { version: null, text: null };
  const settingsAt = async (version) => {
    if (version === undefined) return null;
    if (settingsRead.version !== version) settingsRead = { version, text: await readSource('settings.json') };
    return settingsRead.text;
  };

  // The locks of the editor's forms (ADR 0073). A tab asks for them all, and the call is held open
  // until they change or the wait is up, so that a tab whose form is taken over is told at once,
  // and each call says the tab answers. A form is held, or taken over, by PUT, and let go by
  // DELETE, each with the tab's name; a DELETE of them all ends the tab, as its page is closed.
  const table = lockTable({ now, ...(alive ? { alive } : {}) });
  // An Admin's purge (ADR 0078), which shuts the forms while it waits and runs, and is told to
  // every tab with the locks, and which an update that has a claim on the builds keeps waiting (ADR
  // 0013). Once it is done, the entry's addresses go from the counts of
  // addresses not found, and answer as any unknown address does (ADR 0040), each save it gave a new
  // identity keeps who pushed it (ADR 0074) and an Admin's yes to the data source's run it is (ADR
  // 0028), and a purged post's share links go, and a purged coming version's, and their builds with
  // them (ADR 0032).
  const purge = purgeKeeper({ table, control: shared, heldUpBy: () => heldUpBy(control, now().valueOf()), keepsWaits: () => control.builtBy?.(coreVersion()) ?? true, now, warn, ...purgeOptions, onDone: (addresses, renamed, entry) => {
    history.purgesChanged(renamed);
    control.grantsRenamed(renamed);
    if (entry?.path && (isPost(entry.path) || isVersionFile(entry.path))) shareLinksOf?.forgetPost(postOf(entry.path).post);
    pictures?.forget?.();
    if (addresses.length > 0) notFound?.forget(addresses);
  } });
  const locksShown = (person, tab) => ({
    version: table.version,
    locks: table.list().map((lock) => ({ form: lock.form, name: lock.name, since: lock.since.toISOString(), mine: lock.tab === tab, yours: lock.login === person.login })),
    purge: purge.forTab(tab),
  });
  const answerLocks = async (incoming, outgoing, below, searchParams) => {
    incoming.resume();
    const methods = below === '' ? ['GET', 'DELETE'] : ['PUT', 'DELETE'];
    if (!methods.includes(incoming.method)) return answerMethods(incoming, outgoing, methods);
    const person = await personOf(incoming.headers.authorization);
    if (person === null) return answerJson(outgoing, 401, {});
    const tab = searchParams.get('tab');
    if (!isTab(tab)) return answerJson(outgoing, 400, {});
    if (below === '' && incoming.method === 'DELETE') {
      table.end(tab);
      outgoing.writeHead(204, { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      return outgoing.end();
    }
    table.touch(tab);
    if (below === '') {
      const after = searchParams.get('after');
      if (after !== String(table.version)) return answerJson(outgoing, 200, locksShown(person, tab));
      let done = false;
      let stop;
      const answer = () => {
        if (done) return;
        done = true;
        stop();
        clearTimeout(timer);
        table.touch(tab);
        if (!outgoing.destroyed) answerJson(outgoing, 200, locksShown(person, tab));
      };
      stop = table.onChange(answer);
      const timer = setTimeout(answer, waitAtMost);
      outgoing.on('close', answer);
      return undefined;
    }
    let form;
    try {
      form = decodeURIComponent(below.slice(1));
    } catch {
      return answerJson(outgoing, 400, {});
    }
    if (!isForm(form)) return answerJson(outgoing, 400, {});
    if (incoming.method === 'DELETE') {
      table.release(form, tab);
      outgoing.writeHead(204, { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      return outgoing.end();
    }
    const post = wentOutForm(form);
    if (post !== null) return answerJson(outgoing, 403, { wentOut: { post } });
    if (isAdminsForm(form) && !await person.admin()) return answerJson(outgoing, 403, { adminOnly: true });
    if (await isLegalVersion(form) && !await person.admin()) return answerJson(outgoing, 403, { adminOnly: true });
    if (feedForms().has(form)) return answerJson(outgoing, 403, { fromFeed: true });
    const fromSource = sourceOfForm(form);
    if (fromSource) return answerJson(outgoing, 403, { fromSource });
    // A legal page's own form, to anyone but an Admin: the page is an Admin's to publish, which
    // the form is told with its lock, held or another tab's.
    const adminsPage = !await person.admin() && await isLegalPage(form) ? { adminsPage: true } : {};
    const result = table.hold(form, person, tab, searchParams.get('takeOver') === 'true');
    if (result.ended) return answerJson(outgoing, 410, {});
    if (result.shut) return answerJson(outgoing, 423, { purge: purge.forTab(tab) });
    if (result.held) return answerJson(outgoing, 200, { held: true, since: result.held.since.toISOString(), ...adminsPage });
    const { name, login, since } = result.holder;
    return answerJson(outgoing, 409, { holder: { name, since: since.toISOString(), yours: login === person.login }, ...adminsPage });
  };

  // A form's revisions (ADR 0074), to whoever may write, who may open the form: each commit that
  // changed its file, a page at a time, newest first, with the file as the commit left it.
  const history = sourceHistory({ forgejo, repository, token, pushesToken: pushesToken ?? token, store, get, steps, warn, ...revisions });
  const answerRevisions = async (incoming, outgoing, searchParams) => {
    incoming.resume();
    if (incoming.method !== 'GET') return answerMethods(incoming, outgoing, ['GET']);
    if (await personOf(incoming.headers.authorization) === null) return answerJson(outgoing, 401, {});
    const path = searchParams.get('path');
    const page = Number(searchParams.get('page') ?? '1');
    if (!isSourcePath(path) || !Number.isInteger(page) || page < 1) return answerJson(outgoing, 400, {});
    try {
      return answerJson(outgoing, 200, await history.revisions(path, { page }));
    } catch (error) {
      warn(`The revisions of ${path} could not be read: ${error.message}`);
      return answerJson(outgoing, 502, {});
    }
  };

  // The site's migration steps (ADR 0091), to whoever may write. GET: { step, reached }, the last
  // step of the code in use, and the step the source had been brought through at the commit `at`
  // names, or as it stands now, which a form and the *Datasets* page hold their own code's against
  // before they save. POST: what a form or the page saves, brought through every step after the one
  // it names, so that it reaches the source in the shape of the code in use; 422 with the step that
  // fails, which *Publishing* lists, and the service's log says, for a developer to read.
  const stepFailures = new Map();
  const answerSteps = async (incoming, outgoing, searchParams) => {
    if (!['GET', 'POST'].includes(incoming.method)) {
      incoming.resume();
      return answerMethods(incoming, outgoing, ['GET', 'POST']);
    }
    if (await personOf(incoming.headers.authorization) === null) {
      incoming.resume();
      return answerJson(outgoing, 401, {});
    }
    if (incoming.method === 'GET') {
      incoming.resume();
      const at = searchParams.get('at');
      if (at !== null && !COMMIT.test(at)) return answerJson(outgoing, 400, {});
      try {
        const step = steps === null ? 0 : steps.highest();
        const reached = step === 0 ? 0 : await history.reached(at);
        return answerJson(outgoing, 200, { step, reached: Number.isFinite(reached) ? reached : step });
      } catch (error) {
        warn(`The migration steps could not be read: ${error.message}`);
        return answerJson(outgoing, 502, {});
      }
    }
    const given = await jsonOf(incoming, outgoing, STEPS_LIMIT);
    if (given === undefined) return undefined;
    if (!isForwardAsked(given, isSourcePath)) return answerJson(outgoing, 400, {});
    if (steps === null) return answerJson(outgoing, 200, { files: given.files });
    try {
      const brought = await forwardContents(steps, given);
      if (brought.failed) {
        const { step, file, message } = brought.failed;
        warn(`The migration step ${step} could not bring a save of ${file} forward, so the save was refused: ${message}`);
        stepFailures.set(file, { step, file, message, at: now().toISOString() });
        return answerJson(outgoing, 422, {});
      }
      for (const { path } of given.files) stepFailures.delete(path);
      return answerJson(outgoing, 200, brought);
    } catch (error) {
      warn(`The migration steps could not bring a save forward: ${error.message}`);
      return answerJson(outgoing, 502, {});
    }
  };

  // The source a deleted post was made from, which alone brings it back (ADR 0079), by its last
  // revision's mark, where the site description declares that source: { label }, or null. A post of
  // a source taken out of the site description is a post like any other, which an Editor restores,
  // and what marks a post as a source's is read in no coming version (ADR 0098).
  const deletedFromSource = (row) => {
    if (row.kind !== 'post' || typeof row.last?.text !== 'string') return null;
    let name;
    try {
      name = sourceOfPost(postParts(row.last.text).fields ?? null);
    } catch {
      return null;
    }
    const sources = site()?.sources ?? {};
    return name !== null && Object.hasOwn(sources, name) ? { label: sources[name].label } : null;
  };

  // The deleted posts, coming versions, terms and library entries (ADR 0077), to whoever may
  // write, who may open their forms: a page at a time, newest deletion first, of one collection
  // where it is named. A coming version of a legal page is marked `adminOnly` for one who is no
  // Admin (ADR 0098).
  const answerDeleted = async (incoming, outgoing, searchParams) => {
    incoming.resume();
    if (incoming.method !== 'GET') return answerMethods(incoming, outgoing, ['GET']);
    if (await personOf(incoming.headers.authorization) === null) return answerJson(outgoing, 401, {});
    const page = Number(searchParams.get('page') ?? '1');
    const collection = searchParams.get('collection');
    if (!Number.isInteger(page) || page < 1 || (collection !== null && !/^[\w-]{1,64}$/.test(collection))) return answerJson(outgoing, 400, {});
    try {
      const found = await history.deleted({ page, collection, deletable: deletable() });
      // A deleted coming version of a legal page is an Admin's alone to restore.
      const rows = await adminsAlone(found.deleted, incoming.headers.authorization, (row) => (row.kind === 'version' ? row.versionOf?.id ?? null : null));
      return answerJson(outgoing, 200, { ...found, deleted: rows.map((row) => {
        const fromSource = deletedFromSource(row);
        return fromSource ? { ...row, fromSource } : row;
      }) });
    } catch (error) {
      warn(`The deleted entries could not be read: ${error.message}`);
      return answerJson(outgoing, 502, {});
    }
  };

  // With `?posts=every`, the posts of a type without an address too, which a field of the type
  // `post` chooses among (ADR 0088).
  const answerTitles = async (incoming, outgoing, searchParams) => {
    incoming.resume();
    if (incoming.method !== 'GET') return answerMethods(incoming, outgoing, ['GET']);
    if (!await mayReadLately(incoming.headers.authorization)) return answerJson(outgoing, 401, {});
    if (site() === null) return answerJson(outgoing, 404, {});
    try {
      return answerJson(outgoing, 200, { titles: await titles.list({ every: searchParams?.get('posts') === 'every' }) });
    } catch (error) {
      warn(`The list of titles could not be read: ${error.message}`);
      return answerJson(outgoing, 502, {});
    }
  };

  const answerDocuments = async (incoming, outgoing) => {
    incoming.resume();
    if (incoming.method !== 'GET') return answerMethods(incoming, outgoing, ['GET']);
    if (!await mayWriteLately(incoming.headers.authorization)) return answerJson(outgoing, 401, {});
    if (site() === null) return answerJson(outgoing, 404, {});
    try {
      return answerJson(outgoing, 200, await documents.list());
    } catch (error) {
      warn(`The document library could not be read: ${error.message}`);
      return answerJson(outgoing, 502, {});
    }
  };

  // Whether the one asking is an Admin, which the editor asks as it loads, for the pages an Admin alone
  // has in the menu (src/cms/admin-menu.js). It is answered to everyone, and tells anyone else no more
  // than that they are none.
  const answerIsAdmin = async (incoming, outgoing) => {
    incoming.resume();
    if (incoming.method !== 'GET') return answerMethods(incoming, outgoing, ['GET']);
    return answerJson(outgoing, 200, { admin: await adminOf(incoming.headers.authorization) === true });
  };

  // A post's coming versions (ADR 0098), to whoever may write, who may open their forms: those
  // that name the post `post` of the type whose collection is `collection`, in the order of their
  // moments, drafts last.
  const answerComingVersions = async (incoming, outgoing, searchParams) => {
    incoming.resume();
    if (incoming.method !== 'GET') return answerMethods(incoming, outgoing, ['GET']);
    if (!await mayWriteLately(incoming.headers.authorization)) return answerJson(outgoing, 401, {});
    const collection = searchParams.get('collection');
    const post = searchParams.get('post');
    if (!/^[\w-]{1,64}$/.test(collection ?? '') || givenId(post) === null) return answerJson(outgoing, 400, {});
    try {
      const versions = await coming.of({ collection, post });
      return versions === null ? answerJson(outgoing, 404, {}) : answerJson(outgoing, 200, { versions });
    } catch (error) {
      warn(`The coming versions of ${collection}/${post} could not be read: ${error.message}`);
      return answerJson(outgoing, 502, {});
    }
  };

  // An Admin's purge (ADR 0078), to an Admin alone: how it stands, how the last ones ended, who has
  // which form open, and the purges made before, who and when; asked for by a deleted entry's path, or by a passage,
  // and the course to take with the forms open, `anyway` or `wait`; one that is unfinished
  // finished, by `finish`; and one its program has not taken up stopped.
  const answerPurge = async (incoming, outgoing) => {
    if (!['GET', 'POST', 'DELETE'].includes(incoming.method)) return answerMethods(incoming, outgoing, ['GET', 'POST', 'DELETE']);
    if (!await asAdmin(incoming, outgoing, adminOf)) return undefined;
    if (incoming.method === 'GET') {
      incoming.resume();
      let purges = [];
      try {
        ({ purges } = await history.purges());
      } catch (error) {
        warn(`The record of purges could not be read: ${error.message}`);
      }
      return answerJson(outgoing, 200, { purge: purge.forAdmin(), purges, open: purge.formsOpen(), ended: purge.ended() });
    }
    if (incoming.method === 'DELETE') {
      incoming.resume();
      return purge.cancel() ? answerJson(outgoing, 200, { purge: purge.forAdmin() }) : answerJson(outgoing, 409, { purge: purge.forAdmin() });
    }
    const given = await jsonOf(incoming, outgoing, PURGE_LIMIT);
    if (given === undefined) return undefined;
    if (given?.finish === true) {
      const finishing = purge.finish();
      return finishing ? answerJson(outgoing, 202, finishing) : answerJson(outgoing, 409, { purge: purge.forAdmin() });
    }
    if (!['anyway', 'wait'].includes(given?.course)) return answerJson(outgoing, 400, {});
    const ofPassage = given.passage !== undefined;
    const passage = ofPassage ? passageOf(given.passage) : null;
    if (ofPassage ? passage === null || given.path !== undefined : !isSourcePath(given.path)) return answerJson(outgoing, 400, {});
    const person = await personOf(incoming.headers.authorization);
    if (person === null) return answerJson(outgoing, 401, {});
    let entry = null;
    if (!ofPassage) {
      try {
        entry = await history.deletedOne(given.path, deletable());
      } catch (error) {
        warn(`The deleted entries could not be read: ${error.message}`);
        return answerJson(outgoing, 502, {});
      }
      if (entry === null) return answerJson(outgoing, 404, {});
    }
    const started = purge.start({ entry, passage, by: { login: person.login, name: person.name }, course: given.course });
    if (started.busy) return answerJson(outgoing, 409, { purge: purge.forAdmin() });
    return answerJson(outgoing, 202, started);
  };

  // An Admin's search for a passage before its purge (ADR 0078), to an Admin alone: every file and
  // revision of the source that holds it, as the purge's program finds them. The passage comes in
  // the request's body, never its address, which logs may keep.
  const answerSearch = async (incoming, outgoing) => {
    if (incoming.method !== 'POST') return answerMethods(incoming, outgoing, ['POST']);
    if (!await asAdmin(incoming, outgoing, adminOf)) return undefined;
    const given = await jsonOf(incoming, outgoing, PURGE_LIMIT);
    if (given === undefined) return undefined;
    const passage = passageOf(given?.passage);
    if (passage === null) return answerJson(outgoing, 400, {});
    const answer = await purge.search(passage);
    if (answer.failed) return answerJson(outgoing, 502, {});
    if (answer.busy) return answerJson(outgoing, 503, {});
    return answerJson(outgoing, 200, { found: answer.found });
  };

  // A person's submissions (ADR 0045), to an Admin alone, as privacy law asks: those that hold what
  // the Admin searches by, in every form, spam among them, each with its form's label; those the
  // Admin chooses as CSV, by the separator, in the time zone and in the interface language the
  // reader names; and those the Admin chooses erased. An Editor is told only that it is an
  // Admin's, and whoever may not write nothing.
  const answerPersonalData = async (incoming, outgoing, asCsv, searchParams) => {
    incoming.resume();
    const methods = asCsv ? ['GET'] : ['GET', 'DELETE'];
    if (!methods.includes(incoming.method)) return answerMethods(incoming, outgoing, methods);
    if (!store) return answerJson(outgoing, 404, {});
    if (!await asAdmin(incoming, outgoing, adminOf)) return undefined;
    const declared = forms();
    const labelOf = (form) => declared[form]?.label ?? form;
    const severalLanguages = (site()?.languages.length ?? 0) > 1;
    if (incoming.method === 'GET' && !asCsv) {
      const text = soughtOf(searchParams.get('text'));
      if (text === null) return answerJson(outgoing, 400, {});
      const { submissions, more } = findSubmissions(store, text);
      return answerJson(outgoing, 200, {
        submissions: submissions.map(({ id, form, sentAt, language, spam, fields }) => ({ id, form, label: labelOf(form), sentAt, language, spam: spam !== null, fields })),
        more,
        severalLanguages,
      });
    }
    const ids = idsOf(searchParams.get('ids'));
    if (ids === null) return answerJson(outgoing, 400, {});
    if (incoming.method === 'DELETE') return answerJson(outgoing, 200, { erased: store.erase(ids) });
    const separator = searchParams.get('separator');
    if (!Object.hasOwn(SEPARATORS, separator ?? '')) return answerJson(outgoing, 400, {});
    const chosen = store.chosen(ids);
    const language = searchParams.get('language');
    return answerCsv(outgoing, 'personal-data', submissionsCsv({
      labelOf: (form) => localeTextIn(labelOf(form), language),
      fieldsOf: (form) => declared[form]?.fields,
      several: severalLanguages,
      each: () => chosen,
      separator,
      timeZone: timeZoneOf(searchParams.get('timeZone')),
      language,
    }), warn);
  };

  const answerPicture = async (incoming, outgoing, of) => {
    if (incoming.method !== 'GET') return answerJson(outgoing, 405, {});
    if (!pictures) return answerJson(outgoing, 404, {});
    if (!await mayWriteLately(incoming.headers.authorization)) return answerJson(outgoing, 401, {});
    const picture = await pictures.of(of);
    if (picture.status !== 200) return answerJson(outgoing, picture.status, {});
    const version = `"${picture.version}"`;
    const about = {
      etag: version,
      vary: 'authorization',
      'cache-control': `private, max-age=${PICTURE_HOLDS}`,
      'content-security-policy': "default-src 'none'; sandbox",
      'x-content-type-options': 'nosniff',
    };
    if (incoming.headers['if-none-match'] === version) {
      outgoing.writeHead(304, about);
      return outgoing.end();
    }
    outgoing.writeHead(200, { ...about, 'content-type': picture.type, 'content-length': picture.size });
    // A browser that goes away takes no more, and a picture forgotten since is asked for again.
    return pipeline(picture.read(), outgoing).catch(() => {});
  };

  // A form's submissions (ADR 0045), to Admins and Editors alone: each form with how many it holds,
  // a form's newest first, and a form's as CSV, by the separator, in the time zone and in the
  // interface language the reader names, spam left out. Whoever may not write is told nothing,
  // not even which forms there are.
  const answerSubmissions = async (incoming, outgoing, below, searchParams) => {
    if (incoming.method !== 'GET') return answerJson(outgoing, 405, {});
    if (!store) return answerJson(outgoing, 404, {});
    if (!await mayWrite({ forgejo, repository, credential: incoming.headers.authorization, get })) return answerJson(outgoing, 401, {});
    const declared = forms();
    const counts = store.counts();
    const severalLanguages = (site()?.languages.length ?? 0) > 1;
    if (below === '') {
      const named = [...Object.keys(declared), ...Object.keys(counts).filter((name) => !Object.hasOwn(declared, name))];
      return answerJson(outgoing, 200, { forms: named.map((name) => ({ name, label: declared[name]?.label ?? name, count: counts[name] ?? 0 })), severalLanguages });
    }
    const [, name, asCsv] = /^\/([^/]+?)(\.csv)?$/.exec(below) ?? [];
    if (name === undefined || !FORM_NAME.test(name) || !(Object.hasOwn(declared, name) || Object.hasOwn(counts, name))) return answerJson(outgoing, 404, {});
    if (asCsv) {
      const separator = searchParams.get('separator');
      if (!Object.hasOwn(SEPARATORS, separator ?? '')) return answerJson(outgoing, 400, {});
      // The columns and the rows from one moment's data, which a submission kept between them
      // would otherwise leave without its label's column.
      const reading = store.snapshot(name);
      try {
        const language = searchParams.get('language');
        return await answerCsv(outgoing, name, submissionsCsv({
          labelOf: () => localeTextIn(declared[name]?.label, language) ?? name,
          fieldsOf: () => declared[name]?.fields,
          several: severalLanguages,
          each: () => reading.each(),
          separator,
          timeZone: timeZoneOf(searchParams.get('timeZone')),
          language,
        }), warn);
      } finally {
        reading.close();
      }
    }
    const before = searchParams.get('before');
    if (before !== null && !/^[1-9][0-9]{0,15}$/.test(before)) return answerJson(outgoing, 400, {});
    const shown = store.submissions(name, { spam: false, before: before === null ? null : Number(before), limit: SUBMISSIONS_AT_ONCE + 1 });
    return answerJson(outgoing, 200, {
      submissions: shown.slice(0, SUBMISSIONS_AT_ONCE).map(({ id, sentAt, language, fields }) => ({ id, sentAt, language, fields })),
      more: shown.length > SUBMISSIONS_AT_ONCE,
    });
  };

  // Each file in the source as it stands, with its version.
  const versions = async () => {
    const found = {};
    for (let page = 1; ; page += 1) {
      const answer = await get(`${forgejo}/api/v1/repos/${repository}/git/trees/main?recursive=true&per_page=1000&page=${page}`, { headers: { authorization: `token ${token}` } });
      if (!answer.ok) throw new Error(`Forgejo answered ${answer.status} about the source`);
      const { tree, truncated } = await answer.json();
      for (const { path, type, sha } of tree ?? []) if (type === 'blob') found[path] = sha;
      if (!truncated) return found;
    }
  };

  // What the site's status address says (ADR 0003), from what is recorded alone: nobody is asked
  // anything, Forgejo neither, for a request anyone may make.
  const answerStatus = statusAnswer({
    failing: () => failingChecks({
      now: now().getTime(),
      builds: { ...control.since(), last: control.last(), released: releases === null || existsSync(join(releases, 'current')) },
      programs: programs(),
      backup: backup(),
    }),
    now: () => now().getTime(),
  });

  return {
    async request(incoming, outgoing) {
      const { pathname, searchParams } = new URL(incoming.url, 'http://service');
      if (pathname === '/health') return answerJson(outgoing, 200, { ok: true });
      if (pathname === STATUS_ADDRESS) return answerStatus(incoming, outgoing);
      if (pathname === '/webhook') {
        if (incoming.method !== 'POST') return answerJson(outgoing, 405, {});
        incoming.resume();
        control.request();
        return answerJson(outgoing, 202, {});
      }
      if (pathname === '/_konzilo/status') {
        if (incoming.method !== 'GET') return answerJson(outgoing, 405, {});
        if (!await mayWrite({ forgejo, repository, credential: incoming.headers.authorization, get })) return answerJson(outgoing, 401, {});
        const record = control.record();
        const standing = await versions();
        const posts = Object.entries(standing).filter(([file]) => isPost(file)).map(([file, version]) => publishStatus(record, file, version));
        // Each incoming feed that could not be read, until a read succeeds, and each with a post
        // the build refused as the feed reader wrote it (ADR 0079).
        const refused = store ? refusedPosts({ store, record }) : new Map();
        const failing = (store?.feeds() ?? []).filter(({ id, failure }) => failure !== null || refused.has(id)).map(({ id, address, failure }) => ({ address, failure, refused: refused.get(id) ?? [] }));
        // Each data source that fails or is stale, until it succeeds, and each with a post or a
        // dataset the build refused as the source wrote it, but none an Admin turned off.
        const failingSources = store && site() ? sourcesFailing({ records: sourceRecords(store), site: site(), record, now: now(), since: started }) : [];
        // Each save a migration step could not bring forward, by its file, until one is (ADR 0091).
        // `coming`: each coming version's publish status, apart from the posts', which hold none,
        // a legal page's marked as an Admin's alone for anyone else, and `wentOut`: each coming
        // version's file that still stands though the version has gone out and is its post
        // (ADR 0098).
        const listed = await adminsAlone(await coming.every(standing), incoming.headers.authorization, (one) => one.versionOf ?? null, () => settingsAt(standing['settings.json']));
        // How the site's backup stands, to an Admin alone, as the page shows a failure, and only where
        // it has anything to tell (ADR 0099).
        const backupStands = backupShown(backup(), now());
        const told = backupStands !== null && (backupStands.none || [backupStands.failing, backupStands.mended, backupStands.refused].some((one) => one.length > 0));
        const backedUp = told && await adminLately(incoming.headers.authorization) === true ? backupStands : null;
        // `others.unconfirmed`: each unconfirmed change (intake/unconfirmed.js) no post in the list
        // tells of: a file's that is no post's, a dataset's with `dataset`, and a post's deletion,
        // with the post it took, `gone`; with `from` where it is to be another's than an Admin's.
        const unconfirmed = (record?.unconfirmed ?? []).filter(({ post, gone }) => !post || gone).map(({ file, gone, dataset, from }) => ({ file, ...(gone ? { gone } : {}), ...(dataset ? { dataset } : {}), ...(from ? { from } : {}) }));
        return answerJson(outgoing, 200, { posts, coming: listed, wentOut: coming.out(standing), others: { refusals: record?.refusals ?? [], warnings: record?.warnings ?? [], unconfirmed }, feeds: failing, sources: failingSources, steps: [...stepFailures.values()], backup: backedUp, movedBack: movedBackLately(record, now()), reason: record?.reason ?? null, at: record?.at ?? null });
      }
      if (pathname === '/_konzilo/thumbnail') return answerPicture(incoming, outgoing, searchParams.get('of'));
      if (pathname === SUBMISSIONS || pathname.startsWith(`${SUBMISSIONS}/`)) return answerSubmissions(incoming, outgoing, pathname.slice(SUBMISSIONS.length), searchParams);
      if (pathname === PERSONAL_DATA || pathname === `${PERSONAL_DATA}.csv`) return answerPersonalData(incoming, outgoing, pathname.endsWith('.csv'), searchParams);
      if (pathname === LOCKS || pathname.startsWith(`${LOCKS}/`)) return answerLocks(incoming, outgoing, pathname.slice(LOCKS.length), searchParams);
      if (pathname === REVISIONS) return answerRevisions(incoming, outgoing, searchParams);
      if (pathname === DELETED) return answerDeleted(incoming, outgoing, searchParams);
      if (pathname === IS_ADMIN) return answerIsAdmin(incoming, outgoing);
      if (pathname === STEPS) return answerSteps(incoming, outgoing, searchParams);
      if (pathname === TITLES) return answerTitles(incoming, outgoing, searchParams);
      if (pathname === DOCUMENTS) return answerDocuments(incoming, outgoing);
      if (pathname === COMING_VERSIONS) return answerComingVersions(incoming, outgoing, searchParams);
      if (pathname === PURGE) return answerPurge(incoming, outgoing);
      if (pathname === PURGE_SEARCH) return answerSearch(incoming, outgoing);
      if (shareLinksOf?.owns(pathname)) return shareLinksOf.answer(incoming, outgoing, pathname, searchParams);
      const page = adminPages.find((one) => one.owns(pathname));
      if (page) return page.answer(incoming, outgoing, pathname, searchParams);
      return answerJson(outgoing, 404, {});
    },

    // Lets go every lock whose tab has stopped answering, and the form of each coming version that
    // has gone out, whose tab is then told at once (ADR 0098), which the program asks for often.
    sweepLocks() {
      table.sweep();
      const held = table.list().filter(({ form }) => versionFilesOf(form).length > 0);
      if (held.length === 0) return;
      const record = control.record();
      for (const { form } of held) if (wentOutForm(form, record) !== null) table.drop(form);
    },

    // The share links' timed duty (ADR 0032), which the program runs at its start and each minute.
    shareDuty: () => shareLinksOf?.run(),

    // Takes an Admin's purge on where it can go, which the program asks for each second.
    purgeStep: () => purge.step(),
    // Whether an Admin's purge waits, runs or is unfinished, while which the feed reader saves
    // nothing (ADR 0078).
    purging: () => purge.holds(),

    // What the clock asks for, at the start of each minute: a build when a scheduled moment has
    // passed, and when the source stands at a commit no build has read, as after a webhook that
    // never came, since Forgejo does not send one again. And a build while the last one took a
    // coming version out and the source stands where it read it: the save that brings the version
    // into its post's own file was not made, and the build asked for makes it (ADR 0098), a few
    // times at most for one commit of the source, so that a save that never comes about makes no
    // builds on end.
    async tick() {
      const record = control.record();
      if (!record) return;
      if (record.next && new Date(record.next) <= now()) {
        control.request();
        return;
      }
      try {
        const answer = await get(`${forgejo}/api/v1/repos/${repository}/branches/main`, { headers: { authorization: `token ${token}` } });
        if (!answer.ok) throw new Error(`Forgejo answered ${answer.status}`);
        const { commit } = await answer.json();
        if (commit?.id && commit.id !== record.source) control.request();
        else if (commit?.id && tookVersionOut(record) && bringing.again(record.source)) control.request();
      } catch (error) {
        warn(`The service could not see where the source stands: ${error.message}`);
      }
    },
  };
}
