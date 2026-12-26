#!/usr/bin/env node
// The service (ADR 0044), one program in two roles, each a container of its own, named as its
// first argument:
//
// - `editors`: it takes Forgejo's webhook, keeps time, says how publishing stands, shows small
//   pictures of images, shows Admins and Editors the forms' submissions from the service's data,
//   mails each to its form's recipients through the adapter an Admin chooses (ADR 0003), in a local
//   copy with a mailbox to it until then, forgets each once its form's retention has passed, and lets
//   an Admin find, export and erase a person's, and lists a form's revisions and the deleted
//   posts, terms and image library entries from the source history, and keeps an Admin's purge of
//   one, or of a passage, until the purge's own program has made it. It shows an Admin the
//   consent records, and forgets each 13 months after it was made (ADR 0049). It folds the web
//   server's log of addresses not found into the counts it keeps every five minutes, and shows
//   Admins the addresses visitors asked for in vain (ADR 0040). It folds the web server's log of
//   searches without results into the counts it keeps in the same way, asking the site's index
//   whether a search's words find anything, and shows Admins and Editors the words visitors
//   searched for in vain (ADR 0053). It shows an Admin the counts of
//   what the site's policy blocked, and forgets each 30 days after it was last seen (ADR 0051).
//   It reads the incoming feeds an Admin adds, making a post of each new item (ADR 0079), and runs
//   the data sources the site description declares through `sources`, writing what each gives. It
//   lists the titles of the posts and terms an internal link may lead to (ADR 0035). It keeps the
//   share links, made, listed and revoked in a post's form, and answers a share link's own address
//   on the preview's host from the share's build, which the builder writes, read-only, and it alone
//   sets a cookie, the share's (ADR 0032). It shows an Admin who has a role on the site, and asks
//   the accounts' own program to add a colleague or send them a new link (ADR 0008). It gives an
//   Admin the suggested privacy texts, made from what the site runs with (ADR 0052), and takes in,
//   gives back and brings back the site's design for an Admin, by their own credential (ADR 0100). It answers
//   anyone at the site's status address whether all is well with the site, naming what fails and
//   nothing of the content, for which it asks each program now and then whether it answers
//   (ADR 0003). It has
//   a credential that can only read the source repository, one that can only read who is an
//   Admin, a read-only token of the instance's account, by which it reads who pushed what, and
//   the feed reader's, which writes the posts made from a feed, and each data source's, which
//   writes what its source gives.
// - `visitors`: it takes what visitors' browsers send below /_konzilo/, which the web server
//   passes on, such as a site's forms (ADR 0045), the records of their consent choices
//   (ADR 0049) and the policy's violation reports (ADR 0051), and keeps it in the service's data.
//   It reads the consent revision of the release in use from the releases the web server serves,
//   read-only. It reaches nothing.
//
// Each finds Forgejo and its credentials where the arrangement says, and listens on the address it
// gives, every address where it gives none (src/arrangement.js).

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { arrangement } from '../src/arrangement.js';
import { accountsControl } from '../src/accounts/control.js';
import { savesHeldIn } from '../src/backup/marks.js';
import { buildControl } from '../src/build/record.js';
import { SHARE_REQUESTS } from '../src/build/shares.js';
import { isLocalCopy } from '../src/local-names.js';
import { proxiedServer } from '../src/proxied-server.js';
import { hostsNamed } from '../src/public-addresses.js';
import { purgeControl } from '../src/purge/control.js';
import { sourceTokenFile } from '../src/people.js';
import { sourcesControl } from '../src/sources/control.js';
import { backupStateIn } from '../src/service/backup-shown.js';
import { consentRetention } from '../src/service/consent-records.js';
import { deletableIn } from '../src/service/deleted.js';
import { editorsService, nextMinute } from '../src/service/editors.js';
import { feedReader } from '../src/service/feeds.js';
import { sourceDuty } from '../src/service/sources.js';
import { liveDescription } from '../src/service/live-description.js';
import { localMailbox } from '../src/service/local-mailbox.js';
import { mailDuty } from '../src/service/mail.js';
import { mailDelivery } from '../src/service/mail-delivery.js';
import { notFoundLog } from '../src/service/not-found.js';
import { retentionDuty } from '../src/service/retention.js';
import { searchesWithoutResults } from '../src/service/searches-without-results.js';
import { programWatch } from '../src/service/status-address.js';
import { siteSteps } from '../src/service/steps.js';
import { openStore, STORE_FILE } from '../src/service/store.js';
import { thumbnails } from '../src/service/thumbnails.js';
import { violationsDuty } from '../src/service/violations.js';
import { visitorsService } from '../src/service/visitors.js';
import { shareServerSettings } from '../src/share-settings.js';
import { siteDescriptionFileOf } from '../src/built-in-templates.js';
import { readSiteDescriptionWithoutTakenComponents } from '../src/site-description.js';
import { SEARCH_FILE } from '../src/typesense.js';

// In the site's folder, which Compose mounts whole, so that a description replaced is seen, or the
// built-in templates' while the site has no templates of its own (ADR 0011).
const DESCRIPTION = () => siteDescriptionFileOf('/site');
// The service's data, which both roles open: the role for visitors keeps the forms' submissions
// the consent records and the policy's violations there, and the role for editors shows them.
const SERVICE_DATA = '/service-data';
// The releases the web server serves, which the role for visitors reads the consent revision of
// the release in use from, read-only, and the role for editors the registry the *Privacy texts*
// page is made from.
const RELEASES = '/public';

// How often the duty looks for a submission to mail, in milliseconds.
const MAIL_EVERY = 5000;
// How often the role for visitors looks whether the release in use has moved, in milliseconds,
// beside the look it takes before it decides on each consent record.
const RELEASE_LOOK_EVERY = 10_000;

// The log of addresses not found (ADR 0040): the web server's log, which it writes in a volume of
// its own that this role reads; the counts, in a volume of this role's own that no archive holds;
// and the release visitors get, which the builder writes. It is folded every five minutes.
const NOT_FOUND_LOG = '/not-found-log';
const NOT_FOUND_COUNTS = '/not-found/counts.json';
const RELEASE = '/public/current';
const FOLD_EVERY = 5 * 60_000;

// The log of searches without results (ADR 0053): the web server's log, which it writes in a
// volume of its own that this role reads; the counts, in a volume of this role's own that no
// archive holds; and the search the route runs, which the builder writes beside the route, by
// which the fold asks the site's index whether a search's words find anything. It is folded
// every five minutes, as the log of addresses not found is.
const SEARCHES_LOG = '/searches-log';
const SEARCHES_COUNTS = '/searches/counts.json';
const SEARCH = join('/search-route', SEARCH_FILE);

// Share links (ADR 0032): the builds the builder writes, read-only, and the file in the folder they
// share that names the open links for it.
const SHARE_RELEASES = '/share-releases';
const SHARE_REQUESTS_FILE = join('/control', SHARE_REQUESTS);
// What the backup shares with the service: how each destination stands, and the mark by which it
// holds the saves, while which the feed reader and the data sources write nothing (ADR 0099).
const BACKUP_CONTROL = '/backup-control';

// How often the service asks each program whether it answers, in milliseconds, for the status address.
const PROGRAMS_LOOK_EVERY = 10_000;

const { forgejo: FORGEJO, typesense: TYPESENSE, web: WEB, secrets, listen } = arrangement();

// A request answered, or 500 where the service broke, which it says in its own log, with nothing
// of the request, by a server that keeps an idle connection longer than the web server does.
const serve = (service, port, options = {}) => {
  const server = proxiedServer(options, (incoming, outgoing) => {
    service.request(incoming, outgoing).catch((error) => {
      console.error(`The service broke: ${error.stack ?? error.message}`);
      if (!outgoing.headersSent) outgoing.writeHead(500, { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      outgoing.end();
    });
  });
  server.listen(port, listen ?? undefined);
  return server;
};

function editors(store) {
  const PORT = 4100;
  const { KONZILO_REPOSITORY: repository } = process.env;

  const site = readSiteDescriptionWithoutTakenComponents(DESCRIPTION());
  const collections = Object.values(site.types).map(({ collection }) => collection);
  const described = liveDescription(DESCRIPTION);

  const token = readFileSync(join(secrets, 'read-token'), 'utf8').trim();
  // The seed makes it at each start where it is missing; without it, no one is an Admin here, and
  // only the instance administrator uses the Admin's pages.
  const ROLES_TOKEN = join(secrets, 'roles-token');
  const rolesToken = existsSync(ROLES_TOKEN) ? readFileSync(ROLES_TOKEN, 'utf8').trim() : null;
  if (rolesToken === null) console.error(`The service has no ${ROLES_TOKEN}, so it cannot tell who is an Admin`);
  // The seed makes it at each start where it is missing; without it, a form's revisions name only
  // the accounts whose pushes the service's own credential is shown.
  const PUSHES_TOKEN = join(secrets, 'pushes-token');
  const pushesToken = existsSync(PUSHES_TOKEN) ? readFileSync(PUSHES_TOKEN, 'utf8').trim() : null;
  if (pushesToken === null) console.error(`The service has no ${PUSHES_TOKEN}, so it cannot tell who pushed what a private account pushed`);
  // A local copy's mailbox, by the address of its page, where Compose says the copy has one: the
  // forms' mail and a personal share link go there until an Admin keeps settings of their own, and
  // the Mail and Users pages link to it while mail goes there (ADR 0003). It takes mail where the
  // arrangement says, which only such a copy reads; one that is no host and port stops the service.
  let mailbox;
  try {
    mailbox = localMailbox();
  } catch (error) {
    console.error(`konzilo-service: ${error.message}`);
    process.exit(2);
  }
  // The kinds of share link the server allows and its ceilings, which no Admin can change; one it
  // sets wrong stops the service, rather than share more than the server meant (ADR 0032).
  let sharing;
  try {
    sharing = shareServerSettings(process.env);
  } catch (error) {
    console.error(`konzilo-service: ${error.message}`);
    process.exit(2);
  }
  // The seed makes it at each start where it is missing; without it, the feed reader reads, and
  // saves nothing, which each feed's failure says.
  const FEED_TOKEN = join(secrets, 'feed-token');
  const feedToken = existsSync(FEED_TOKEN) ? readFileSync(FEED_TOKEN, 'utf8').trim() : null;
  if (feedToken === null) console.error(`The service has no ${FEED_TOKEN}, so the feed reader cannot save the posts it makes`);
  // The incoming feeds, each read at its interval; with none, nothing is read or reached. No feed
  // is read from a private address, the site's own network among them, but from a host the
  // setting names, apart by spaces, such as a stand-in on the same network (ADR 0079). Nothing is
  // read while an Admin's purge waits or runs, as a save would start it again, and what came
  // meanwhile is read once it has ended (ADR 0078).
  const privateHosts = hostsNamed(process.env.KONZILO_FEED_PRIVATE_HOSTS);
  const feeds = feedReader({ store, site: described, forgejo: FORGEJO, repository, token: feedToken, privateHosts, paused: () => service.purging() || savesHeldIn(BACKUP_CONTROL) });

  // The data sources the site description declares, each run at its interval through `sources`, and
  // what it gives written under its own account, whose token the seed makes at each start for each
  // source declared then, beside the feed reader's; without it, a source runs, and saves nothing,
  // which its failure says. With no source, nothing is run or reached. Nothing is run while an
  // Admin's purge waits or runs (ADR 0078).
  const sourceToken = (name) => {
    const file = join(secrets, sourceTokenFile(name));
    return existsSync(file) ? readFileSync(file, 'utf8').trim() : null;
  };
  const builds = buildControl('/control');
  const sources = sourceDuty({ store, site: described, forgejo: FORGEJO, repository, tokenOf: sourceToken, control: sourcesControl('/sources-control'), build: builds, paused: () => service.purging() || savesHeldIn(BACKUP_CONTROL) });

  // The names of the people the seed puts back in their role's team at every start, which it
  // writes at each start, and nothing else of the setting that lists them (ADR 0008).
  const PEOPLE = join(secrets, 'people.json');
  const people = () => {
    try {
      const names = JSON.parse(readFileSync(PEOPLE, 'utf8'));
      return Array.isArray(names) ? names.filter((name) => typeof name === 'string') : [];
    } catch {
      return [];
    }
  };

  const notFound = notFoundLog({ log: NOT_FOUND_LOG, counts: NOT_FOUND_COUNTS, release: RELEASE });
  const fold = () => {
    try {
      notFound.fold();
    } catch (error) {
      console.error(`The log of addresses not found could not be folded: ${error.stack ?? error.message}`);
    }
  };
  fold();
  setInterval(fold, FOLD_EVERY).unref();
  const searches = searchesWithoutResults({ log: SEARCHES_LOG, counts: SEARCHES_COUNTS, search: SEARCH, typesense: TYPESENSE, language: () => described()?.language ?? null, languages: () => (described()?.languages ?? []).map(({ locale }) => locale) });
  const foldSearches = () => searches.fold().catch((error) => console.error(`The log of searches without results could not be folded: ${error.message}`));
  foldSearches();
  setInterval(foldSearches, FOLD_EVERY).unref();

  // What hands each mail to the adapter an Admin chose, the forms' submissions and a personal share
  // link alike.
  const deliver = mailDelivery();
  // The programs the status address tells of, each by its own health check, the two whose networks
  // this role is not in through the web server, so that one is told too when the web server is gone
  // from the site's network.
  const programs = programWatch({ addresses: { forgejo: `${FORGEJO}/api/healthz`, typesense: `${TYPESENSE}/health`, visitors: `${WEB}/visitors`, preview: `${WEB}/preview` } });
  const lookAtPrograms = () => void programs.look();
  lookAtPrograms();
  setInterval(lookAtPrograms, PROGRAMS_LOOK_EVERY).unref();

  const service = editorsService({
    forgejo: FORGEJO,
    repository,
    token,
    rolesToken,
    pushesToken,
    control: builds,
    purgeControl: purgeControl('/purge-control'),
    // Forgejo's SMTP server, by which the Users page tells whether its mail lands in the mailbox.
    accounts: { control: accountsControl('/accounts-control'), people, forgejoSmtp: { host: process.env.KONZILO_FORGEJO_SMTP_ADDR ?? '', port: process.env.KONZILO_FORGEJO_SMTP_PORT ?? '' } },
    pictures: thumbnails({ forgejo: FORGEJO, repository, token, folder: '/thumbnails' }),
    store,
    forms: () => described().forms,
    mailbox,
    // A server of its own, told from a local copy by its origins alone (ADR 0002), whose *Mail* page
    // says that Forgejo's mail is set in the server's settings.
    ownServer: !isLocalCopy([process.env.KONZILO_SITE_ORIGIN, process.env.KONZILO_PREVIEW_ORIGIN]),
    deliver,
    isPost: (file) => file.endsWith('.md') && collections.includes(file.split('/')[0]),
    deletable: () => deletableIn(described()),
    notFound,
    searches,
    site: described,
    // The site's migration steps, read from its folder as it stands, as the description is (ADR 0091).
    steps: siteSteps({ siteFolder: '/site', site: described }),
    // How the site's backup stands, which it shows Admins (ADR 0099).
    backup: () => backupStateIn(BACKUP_CONTROL),
    programs: programs.since,
    feeds,
    sources,
    // An Admin's import of a design waits for the seconds a backup holds the saves (ADR 0099).
    designs: { held: () => savesHeldIn(BACKUP_CONTROL) },
    releases: RELEASES,
    // Where share links open, the preview's host, and the public site a link ended by publishing
    // leads to, and the kinds and ceilings the server sets (ADR 0032).
    shares: process.env.KONZILO_PREVIEW_ORIGIN ? { previewOrigin: process.env.KONZILO_PREVIEW_ORIGIN, siteOrigin: process.env.KONZILO_SITE_ORIGIN ?? null, releases: SHARE_RELEASES, requests: SHARE_REQUESTS_FILE, ...sharing } : null,
  });
  serve(service, PORT);
  // The locks of tabs that have stopped answering let go, well within the two minutes ADR 0073
  // gives them.
  setInterval(() => service.sweepLocks(), 10_000).unref();
  // An Admin's purge taken on as soon as it can go, and told as soon as it has ended (ADR 0078);
  // what breaks in a step is said, and the next step tries again, as the purge lives in memory.
  setInterval(() => {
    try {
      service.purgeStep();
    } catch (error) {
      console.error(`An Admin's purge could not be taken on: ${error.stack ?? error.message}`);
    }
  }, 1000).unref();

  // Each submission whose mail is due, a moment after it is kept, one look after another.
  const mail = mailDuty({ store, forms: () => described().forms, deliver, start: mailbox?.start });
  const mailInAMoment = () => {
    setTimeout(async () => {
      await mail.run().catch((error) => console.error(`The service's mail broke: ${error.stack ?? error.message}`));
      mailInAMoment();
    }, MAIL_EVERY);
  };
  mailInAMoment();

  // Each submission older than its form's retention, spam older than seven days, each consent
  // record older than 13 months, each of the policy's violations last seen more than 30 days ago,
  // and each share link that ended more than 30 days ago, a personal one the days an Admin set,
  // forgotten at the start, so that what grew too old while the service was stopped is gone, and
  // each minute; and with them each share link whose post was published, of a kind the server
  // does not allow, or past its ceiling ended, and the builder told which are open (ADR 0032).
  const retention = retentionDuty({ store });
  const consent = consentRetention({ store, timeZone: () => described().timeZone });
  const violations = violationsDuty({ store });
  const shareDuty = { run: () => void service.shareDuty()?.catch((error) => console.error(`The service's retention of share links broke: ${error.stack ?? error.message}`)) };
  const forgetWhatIsOld = () => {
    for (const [what, duty] of [['submissions', retention], ['consent records', consent], ['policy violations', violations], ['share links', shareDuty]]) {
      try {
        duty.run();
      } catch (error) {
        console.error(`The service's retention of ${what} broke: ${error.stack ?? error.message}`);
      }
    }
  };
  forgetWhatIsOld();

  const atEachMinute = () => {
    setTimeout(async () => {
      forgetWhatIsOld();
      void feeds.run().catch((error) => console.error(`The feed reader broke: ${error.stack ?? error.message}`));
      void sources.run().catch((error) => console.error(`The data sources' duty broke: ${error.stack ?? error.message}`));
      await service.tick().catch((error) => console.error(`The service's clock broke: ${error.stack ?? error.message}`));
      atEachMinute();
    }, nextMinute(Date.now()));
  };
  atEachMinute();
}

function visitors(store) {
  const PORT = 4200;
  // The public site's origin, whose host a form's page is on.
  const hosts = process.env.KONZILO_SITE_ORIGIN ? [new URL(process.env.KONZILO_SITE_ORIGIN).host] : [];
  const service = visitorsService({ site: liveDescription(DESCRIPTION), store, hosts, releases: RELEASES });
  // Each request within ten seconds (ADR 0044).
  serve(service, PORT, { requestTimeout: 10_000, headersTimeout: 10_000 });
  // The consent revision of each release that goes live, with what its pages show, kept from the
  // moment it went live, also where no record comes while it is in use (ADR 0049).
  setInterval(() => {
    try {
      service.look();
    } catch (error) {
      console.error(`The service could not keep the consent revision of the release in use: ${error.stack ?? error.message}`);
    }
  }, RELEASE_LOOK_EVERY).unref();
}

const roles = { editors, visitors };
const role = process.argv[2];
if (!Object.hasOwn(roles, role)) {
  console.error(`konzilo-service: name its role, ${Object.keys(roles).join(' or ')}`);
  process.exit(2);
}
// Either role opens the service's data once, and stops one way, its data closed first.
const store = openStore(join(SERVICE_DATA, STORE_FILE));
process.on('SIGTERM', () => {
  store.close();
  process.exit(0);
});
roles[role](store);
