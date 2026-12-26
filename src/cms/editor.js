// The editor on the admin host: Sveltia, with the configuration this copy of the
// site was given (ADR 0029), in the editor's interface language (ADR 0066). Importing it
// comes after the flag that stops it starting by itself, and after the preferences it
// reads as it loads, the interface language among them, which is why each has a module
// of its own. The page loads it through main.js (sign-in-window.js).

import './manual-start.js';
import './set-preferences.js';
import './start-language.js';
import CMS from '@sveltia/cms';

import { notedAlike, registerAlike } from './alike.js';
import { useBodyStyles } from './body/body-styles.js';
import { useComponents } from './body/components.js';
import { registerBodyField } from './body/register.js';
import { registerPreview } from './preview/template.js';
import { registerLiveLink } from './preview/live-link-register.js';
import { registerImageField } from './image/register.js';
import { registerTermImage } from './term-image.js';
import { registerDocumentLibrary } from './document/register.js';
import { registerCopy } from './copy/register.js';
import { registerGroups } from './groups/register.js';
import { registerOtherAddresses } from './other-addresses.js';
import { registerAuthorsField } from './authors/register.js';
import { registerPostsField } from './posts/register.js';
import { registerParts } from './parts/register.js';
import { registerSchedule } from './schedule/register.js';
import { registerComingVersion } from './coming-version/register.js';
import { registerPostStatus } from './post-status/register.js';
import { registerPublishingSets } from './publishing-sets/register.js';
import { registerStructureField } from './structure/register.js';
import { registerPublishing } from './publishing/register.js';
import { registerUpdating } from './updating/notice.js';
import { registerSubmissions } from './submissions/register.js';
import { registerMail } from './mail/register.js';
import { registerPersonalData } from './personal-data/register.js';
import { registerConsentRecords } from './consent-records/register.js';
import { registerViolations } from './violations/register.js';
import { registerPrivacyTexts } from './privacy-texts/register.js';
import { registerCoreSteps, registerSettings } from './settings/register.js';
import { registerGivenOnce } from './given-once.js';
import { registerStartPage } from './start-page/register.js';
import { registerLock } from './lock/register.js';
import { registerHistory } from './history/register.js';
import { registerDeleted } from './deleted/register.js';
import { registerDatasets } from './datasets/register.js';
import { registerPassage } from './passage/register.js';
import { registerNotFound } from './not-found/register.js';
import { registerSearchesWithoutResults } from './searches-without-results/register.js';
import { registerRedirects } from './redirects/register.js';
import { registerFeeds } from './feeds/register.js';
import { registerSources } from './sources/register.js';
import { registerUsers } from './users/register.js';
import { onceAdmin } from './admin-menu.js';
import { registerDesign } from './design/register.js';
import { registerServices } from './services/register.js';
import { registerShares, registerSharesPage } from './shares/register.js';
import { registerSteps } from './steps/register.js';
import { listedIn, menuPages, shownInGroups, switcherKeys, switcherPages } from './list-groups.js';
import './list-groups.css';
import { giveGoOnWords } from './second-factor-set-up.js';
import { notedMoments, zoneNote } from './time-zone.js';
import { chosenLanguage, followSite, languageChanged, languageTag, loadedWith, say, useInterfaceLanguage } from './interface-language.js';
import './form.css';
// The look of every icon of the core's own.
import './icons.css';
// The preview's window hides its pane by these; template.js, which shows it, is read by tests too.
import './preview-window/window.css';

// The configuration in the language the editor has chosen, else in the site's
// (interface-language.js).
const chosen = chosenLanguage();
const answer = await fetch(chosen === null ? './config.json' : `./config.${chosen}.json`, { cache: 'no-store' });
if (!answer.ok) throw new Error(`no configuration: ${answer.status}`);
// What is Konzilo's own stays out of what Sveltia is given.
const { konzilo, ...given } = await answer.json();

// Sveltia has loaded in the site's language as the last load found it. Where this load
// finds it new to the browser, or changed, Sveltia starts again in it, before it shows anything.
if (chosen === null && followSite(konzilo.language)) window.location.reload();
else start();

function start() {
  const loaded = loadedWith(chosen);
  // The editor's own texts in the language the configuration is in, before anything is drawn.
  useInterfaceLanguage(konzilo.language);
  // Each control of a date and time names the browser's zone it takes a moment in, and the site's
  // where it is another (time-zone.js); and each field held the same in every language that
  // Sveltia draws says in another language's pane where it is written (alike.js).
  const config = notedAlike(notedMoments(given, zoneNote(konzilo.timeZone)));
  // The words of the editor's choice of where the preview stands, which the patched menu reads.
  globalThis.__KONZILO_VIEW_WORDS__ = { beside: say('preview.viewBeside'), window: say('preview.viewWindow'), toggle: say('preview.viewToggle'), off: say('preview.viewOff') };
  // The list of collections in its list groups, each under its heading, with the collections shown
  // to the person in it, which the patched list reads as it draws (list-groups.js, ADR 0092).
  const collectionGroups = konzilo.collectionGroups.map(({ name, collections }) => ({ name, members: collections }));
  globalThis.konziloCollectionGroups = (shown) => shownInGroups(collectionGroups, shown);
  // Whether a collection stands in a list group, which the patched menu to create and the patched
  // search ask, so that neither shows a collection the list leaves out, a type's coming versions'
  // (ADR 0098).
  globalThis.konziloListed = listedIn(collectionGroups);
  // The editor's own pages in their list groups, in Sveltia's page switcher and, where it has no
  // room for them, in its menu, which the patched switcher and menu read as they draw them; and the
  // switcher's keyboard, one toolbar's across its groups, which the patched switcher is given to.
  globalThis.konziloPageGroups = { switcher: switcherPages, menu: menuPages, keys: switcherKeys };
  // Whether the site is in several languages, where the menu's *off* leaves the second pane to
  // another language's form instead of taking it away (ADR 0064).
  globalThis.__KONZILO_SEVERAL_LANGUAGES__ = Boolean(config.i18n);
  // What Sveltia's sign-in says to an account that may read the source and not write to it, a
  // Reviewer's, which it signs out: what the account is for, and where (patches.json, ADR 0008).
  globalThis.__KONZILO_READS_ONLY__ = konzilo.preview ? say('preview.readsOnlyAt', { address: konzilo.preview.origin }) : say('preview.readsOnly');
  // Forgejo's security settings, once a person whose sign-in they interrupted has set up a second
  // factor, ask for the words of the link beside the recovery key that goes on to the editor, and
  // their language, which may not be the page's (ADR 0007).
  giveGoOnWords({ forgejo: given.backend.base_url, words: say('signIn.goOnToEditor'), lang: languageTag() });
  useComponents(konzilo.components);
  useBodyStyles(konzilo.bodyStyles);
  // What an update that holds the saves says meanwhile (ADR 0013).
  registerUpdating();
  // First, so that its check of the lock comes before every other check at Save (ADR 0073).
  const lock = registerLock(CMS);
  const history = registerHistory(CMS, config);
  registerBodyField(CMS, config);
  registerPublishing(CMS, config, { timeZone: konzilo.timeZone });
  registerShares(CMS);
  registerDeleted(CMS, config, { history, lock });
  registerPassage(CMS, config);
  // The site's admin path, at which no rule may answer (ADR 0093).
  const adminPaths = konzilo.adminPaths ?? [];
  registerNotFound(CMS, config, { lock, adminPaths });
  // A site with search counts the searches that find nothing (ADR 0053).
  if (konzilo.search) registerSearchesWithoutResults(CMS, { timeZone: konzilo.timeZone });
  registerRedirects(CMS, config, { lock, adminPaths });
  // A site that declares a dataset has a page for its rows (ADR 0077).
  if (konzilo.datasets) registerDatasets(CMS, config, { datasets: konzilo.datasets, timeZone: konzilo.timeZone, lock, steps: konzilo.steps ?? 0 });
  registerFeeds(CMS);
  // In the menu of an Admin alone: a page for the data sources of a site that declares one
  // (ADR 0079), and on every site its design, which an Admin imports (ADR 0100).
  onceAdmin(() => {
    if (konzilo.sources) registerSources(CMS, { timeZone: konzilo.timeZone });
    registerDesign(CMS, { timeZone: konzilo.timeZone });
  });
  if (konzilo.forms) {
    registerSubmissions(CMS);
    registerMail(CMS);
    registerPersonalData(CMS);
  }
  // Every site keeps the records of its visitors' consent (ADR 0049).
  registerConsentRecords(CMS, { timeZone: konzilo.timeZone });
  // Every release has a policy, which reports what it blocks (ADR 0051).
  registerViolations(CMS);
  // Every site has its people, whom an Admin adds (ADR 0008).
  registerUsers(CMS);
  // Every site has a privacy policy's suggested texts (ADR 0052).
  registerPrivacyTexts(CMS);
  // Before the parts' check at Save, which reads what the groups hold.
  registerGroups(CMS, config, konzilo.groups);
  // Copying from another language's form, the core's fields and Sveltia's alike (ADR 0064).
  registerCopy();
  registerAlike(CMS, config, konzilo.alike);
  registerTermImage(CMS, config);
  registerOtherAddresses(CMS, config);
  registerParts(CMS, config, { timeZone: konzilo.timeZone });
  registerSchedule(CMS, config, { timeZone: konzilo.timeZone });
  // After the schedule's check at Save, which holds a coming version's moment ahead (ADR 0098).
  registerComingVersion(CMS, config);
  // How a post stands in its form, its coming versions under it, and what begins one (ADR 0098).
  registerPostStatus(CMS, config, { lock });
  registerPublishingSets(CMS, config);
  registerImageField(CMS, config);
  registerDocumentLibrary(CMS, config, { lock });
  registerAuthorsField(CMS, config);
  registerPostsField(CMS, config);
  registerStructureField(CMS, config);
  registerSettings(CMS);
  registerGivenOnce(CMS, config);
  // Before the site's steps, as at a build (ADR 0091).
  registerCoreSteps(CMS, konzilo.languages ?? []);
  registerStartPage(CMS, config);
  registerServices(CMS, config, konzilo.services);
  if (konzilo.preview) {
    registerPreview(CMS, config, konzilo.preview);
    // A link to the live preview on every view, in the same place (ADR 0032).
    registerLiveLink(konzilo.preview);
  }
  // Share links open on the preview's host, so a copy without one has none to list; one whose
  // server now allows none lists the personal links' records still kept (ADR 0032).
  if (konzilo.shares) registerSharesPage(CMS);
  // Last, so that every other check at Save reads what the form holds, and what it then saves is
  // brought to the shape of the code in use where the form, or the file it opened, is behind it
  // (ADR 0091).
  registerSteps(CMS, config, { own: konzilo.steps ?? 0 });
  CMS.init({ config });

  // A language chosen in Sveltia's preferences shows in Sveltia at once, which then names it
  // on the page; the editor loads again for its own texts to follow, once Sveltia has kept it.
  new MutationObserver(() => {
    setTimeout(() => {
      if (languageChanged(loaded)) window.location.reload();
    });
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
}
