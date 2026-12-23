// What the update timer does at a tick on a server (ADR 0013), as `konzilo auto-update run`, which
// systemd runs every five minutes (compose/konzilo-install.sh): it asks the release address what is
// out, takes what timer-choice.js chooses by updateSite(), the site's files left as they are, so
// through the trial beside the site, and tells the site's Admins what came of it. It holds the site
// only once there is something to take or to tell (site-hold.js), and goes away where a person's
// command holds it; it leaves a site that is stopped alone, but for one its own update left half way.
//
// What it must remember between two ticks is in a file beside the site's folder: whom it has told of
// what, how an update has been refused and how many times running, and the mails not sent yet, each
// written out whole, since the release that wrote it may not be the one that sends it. A mail that an
// update passed is sent at the next tick, by the release then in use: this one's Compose files are no
// longer the site's.

import { chmodSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { siteDescriptionFileOf } from '../built-in-templates.js';
import { SOURCE_LANGUAGE } from '../catalogues.js';
import { writeWhole } from '../launcher/files.js';
import { asOwner, ownerOf } from '../launcher/owner.js';
import { majorOf } from '../launcher/pick.js';
import { siteOf } from '../launcher/site.js';
import { failuresOf, siteRecord, storeOf } from '../launcher/store.js';
import { siteDescription } from '../site-description.js';
import { lastWords, TrialFailure, UpdateFailure, UpdateRefusal } from './refusals.js';
import { holdSite, SiteHeld } from './site-hold.js';
import { mailServerOf } from './tell-admins.js';
import { timerChoice } from './timer-choice.js';
import { updateMail } from './timer-mail.js';
import { timerSettings } from './timer-settings.js';
import { serverOf, serverSettings, updateSite } from './update.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

// How long an update may be refused for what may pass by itself, such as a registry that does not
// answer, before the Admins are told: a day, but for the hour by which a tick of the next night's
// window may come before this one's did.
const DAY = 23 * HOUR;

// How long a mail that cannot be sent is tried.
const WEEK = 7 * 24 * HOUR;

// What refuses an update until a person puts it right, by the refusal's name (refusals.js), which the
// Admins are told of at once.
const FOR_A_PERSON = ['room', 'files', 'unfinished'];

// How many trials running may end with no clear cause, each a refusal by the name `trial`, whatever
// its words, before the Admins are told: the release may be at fault as well as the server, and
// nothing else tells of it, since such an end is not recorded as the release's.
const UNCLEAR = 3;

// The command that shows the timer's journal, as whoever runs the server types it.
const JOURNAL = 'sudo journalctl -u konzilo-auto-update --since -1d';

// How long after the attempt `tries` of an update that is refused the next is made: from five
// minutes, twice as long each time, to an hour, less a minute, since no two ticks are as far apart.
const waitAfter = (tries) => Math.min(5 * 2 ** (tries - 1), 60) * MINUTE - MINUTE;

// The timer's notes in `file`: { said, told, refused, mails }, `said` what it has said once of a site
// it leaves alone; `told` { waiting, major }, as timerChoice() takes it; `refused` how the update of
// the release in use is refused, or null; and `mails` those to send, each { kind, subject, text,
// language, at, known }.
function notesIn(file) {
  const none = { said: null, told: {}, refused: null, mails: [] };
  try {
    return { ...none, ...JSON.parse(readFileSync(file, 'utf8')) };
  } catch {
    // None yet, or none that can be read: what it told of may be told once more.
    return none;
  }
}

// What tells one refusal from another: its name, else its words without what changes from one time to
// the next, such as a size or a moment.
const reasonOf = (error) => error.what ?? error.message.replace(/[0-9a-f]{7,}|\d+/g, '#');

// Runs the timer for a site, `at` as timerOn() gives it, at the moment `now`, and says in the journal,
// by `log`, what it does: the run's exit status, 0 where it did what a tick does, whatever came of
// it, 1 where a setting of its own or a fault stops it, and 4 where the site may be down.
export async function tick(at, { now = new Date(), log }) {
  let mode;
  let window;
  try {
    ({ mode, window } = timerSettings(at.settings()));
  } catch (error) {
    if (!(error instanceof UpdateRefusal)) throw error;
    log(error.message);
    return 1;
  }
  if (mode === 'off') {
    log('the update timer is off, so nothing is asked and nothing is taken');
    return 0;
  }

  const notes = notesIn(at.notes);
  let noted = JSON.stringify(notes);
  const note = () => {
    const text = JSON.stringify(notes);
    if (text === noted) return;
    writeWhole(at.notes, `${text}\n`);
    // It names the site's Admins while a mail to them waits.
    chmodSync(at.notes, 0o600);
    noted = text;
  };
  if (notes.refused && notes.refused.from !== at.inUse()) notes.refused = null;

  let releases = [];
  try {
    releases = await at.releases();
  } catch (error) {
    if (!(error instanceof UpdateRefusal)) throw error;
    log(`${error.message}: asking again at the next tick`);
  }
  const chosen = () => timerChoice({ releases, inUse: at.inUse(), named: at.named(), mode, minute: now.getHours() * 60 + now.getMinutes(), window, failures: at.failures(), files: at.files(), told: notes.told });

  // An update that was stopped is finished, or brought back from, before anything newer is taken.
  const unfinished = () => {
    if (mode !== 'take') return null;
    try {
      return at.unfinishedUpdate();
    } catch (error) {
      return { unreadable: error };
    }
  };
  const waiting = () => notes.refused !== null && now.getTime() < notes.refused.next;
  const first = chosen();
  const toUpdate = (choice) => !waiting() && (unfinished() !== null || choice.take !== null);
  const urgent = () => notes.mails.some(({ kind }) => kind === 'down');
  if (!toUpdate(first) && !first.waits && !first.major && notes.mails.length === 0) {
    note();
    return 0;
  }

  // Said once of a site that is left alone, for what there is to do on it.
  const alone = (why, words) => {
    const said = `${why} ${first.take?.version ?? first.waits ?? first.major ?? ''}`.trim();
    if (notes.said !== said && (first.take || first.waits || first.major)) log(words);
    if (first.take || first.waits || first.major) notes.said = said;
    note();
    return 0;
  };
  if (at.restoreUnfinished()) return alone('restoring', 'an import or a restore of the site has not finished, so the update timer leaves it alone until it has');
  if (!at.runs() && unfinished() === null && !urgent()) return alone('stopped', 'the site does not run, so the update timer leaves it alone until it does: start it with konzilo start');
  notes.said = null;

  try {
    await at.hold();
  } catch (error) {
    if (!(error instanceof SiteHeld)) throw error;
    log(error.message);
    note();
    return 0;
  }

  // Writes a mail of the kind `kind` out, for the Admins, whose addresses `known` are kept with it.
  const queue = (kind, about, known = []) => {
    if (!at.mailServer()) {
      log('this server sends no mail, so the site\'s Admins are not told');
      return;
    }
    const commands = { update: at.command(['update']), major: at.command(['update', '--major', about.version ? majorOf(about.version) : '']), start: at.command(['start']), log: JOURNAL };
    notes.mails.push({ kind, ...updateMail(kind, { ...at.about(), ...about, commands }), at: now.getTime(), known });
  };
  // Sends each mail that waits, in turn, and keeps one that cannot be sent for the next tick.
  const send = async () => {
    const left = [];
    for (const mail of notes.mails) {
      const { subject, text, language, known } = mail;
      try {
        const { refused } = await at.tell({ mail: { subject, text, language }, known });
        log(`told the site's Admins by mail: ${JSON.stringify(subject)}${refused.length > 0 ? `, which the mail server refused for ${refused.length} of them` : ''}`);
      } catch (error) {
        const old = now.getTime() - mail.at >= WEEK;
        log(`the mail ${JSON.stringify(subject)} could not be sent${old ? ' for a week, and is given up' : ', and is tried again at the next tick'}: ${lastWords(error)}`);
        if (!old) left.push(mail);
      }
    }
    notes.mails = left;
    note();
  };

  await send();
  const choice = chosen();
  let status = 0;
  let passed = false;
  if (toUpdate(choice)) {
    const inUse = at.inUse();
    const mark = unfinished();
    const version = mark?.version ?? choice.take?.version ?? null;
    const { bound = 'minor' } = mark ? {} : choice.take;
    // Asked before the update, since Forgejo may not answer after it.
    let known = [];
    try {
      if (at.mailServer()) ({ addresses: known } = await at.tell({ mail: null, known: [] }));
    } catch (error) {
      log(`Forgejo does not say who the site's Admins are before the update: ${lastWords(error)}`);
    }
    const about = { from: mark?.inUse ?? inUse, version };
    try {
      if (mark?.unreadable) throw Object.assign(new UpdateRefusal(mark.unreadable.message), { what: 'unfinished' });
      log(mark ? `an update to Konzilo ${version} did not finish: finishing it, or bringing back the version before it` : `Konzilo ${version} is out: updating the site from Konzilo ${inUse}, its files left as they are`);
      const { release, updated } = await at.update({ releaseOnly: true, bound });
      notes.refused = null;
      passed = updated;
      if (updated && release !== about.from) queue('kept', { ...about, version: release }, known);
    } catch (error) {
      log(error instanceof UpdateRefusal || error instanceof TrialFailure || error instanceof UpdateFailure ? error.message : error.stack);
      if (error instanceof TrialFailure || error instanceof UpdateFailure) {
        notes.refused = null;
        const kind = error instanceof TrialFailure ? 'failed' : error.broughtBack ? 'broughtBack' : 'down';
        if (kind === 'down') status = 4;
        if (kind === 'down' || version !== about.from) queue(kind, { ...about, worse: error.worse, said: error.message }, known);
      } else {
        const reason = reasonOf(error);
        const before = notes.refused ?? { from: inUse, tries: 0, told: [] };
        const same = before.reason === reason;
        const since = same ? before.since : now.getTime();
        const running = same ? before.running + 1 : 1;
        const tries = before.tries + 1;
        const stands = error.what === 'trial' ? running >= UNCLEAR : FOR_A_PERSON.includes(error.what) || now.getTime() - since >= DAY;
        const tell = stands && !before.told.includes(reason);
        notes.refused = { from: inUse, reason, since, running, tries, next: now.getTime() + waitAfter(tries), told: tell ? [...before.told, reason] : before.told };
        if (tell) queue(error.what === 'unfinished' ? 'interrupted' : 'stuck', { ...about, what: error.what, said: error.message }, known);
        if (!(error instanceof UpdateRefusal)) status = 1;
      }
    }
  } else {
    const from = at.inUse();
    if (choice.waits) {
      log(`Konzilo ${choice.waits} is out, and waits, since the update timer only tells: take it with konzilo update`);
      notes.told = { ...notes.told, waiting: choice.waits };
      queue('waits', { from, version: choice.waits });
    }
    if (choice.major) {
      const major = majorOf(choice.major);
      const builtIn = at.builtIn();
      log(`Konzilo ${choice.major}, of a newer major, ${major}, is out, which the update timer never takes: ${builtIn ? `take it, with its built-in templates, by: konzilo update --major ${major}` : 'it waits for the site\'s developer, who names it in the site\'s files'}`);
      notes.told = { ...notes.told, major };
      queue('major', { from, version: choice.major, builtIn });
    }
  }
  note();
  if (!passed) await send();
  return status;
}

// The interface language of the site in `folder` (ADR 0066), as its description has it.
function languageOf(folder) {
  try {
    return siteDescription(JSON.parse(readFileSync(siteDescriptionFileOf(folder), 'utf8'))).interfaceLanguage;
  } catch {
    // One the build says is wrong, and why.
    return SOURCE_LANGUAGE;
  }
}

// The site in `folder` on a server, as tick() asks it, each a seam a test may stand in for.
export function timerOn({ folder, env = process.env, log }) {
  const server = serverOf({ folder, env });
  const store = storeOf(env);
  let settings;
  const read = () => (settings ??= serverSettings(folder, server.docker));
  const mailServer = () => mailServerOf(read());
  return {
    // The file of the timer's notes.
    notes: join(dirname(folder), 'update-timer.json'),
    settings: read,
    releases: async () => (await server.releases()).map(({ version }) => version),
    // Asked again each time, since a person's command may change it before the site is held.
    inUse: () => siteRecord(store, folder)?.release ?? server.inUse(),
    named: () => siteOf(folder).major,
    failures: () => failuresOf(store, folder),
    files: () => server.git.head(),
    runs: () => server.runs(),
    builtIn: () => !server.ownTemplates() && server.git.remote() === null,
    unfinishedUpdate: () => server.unfinishedUpdate(),
    restoreUnfinished: () => server.restoreUnfinished(),
    hold: () => holdSite(folder, 'konzilo auto-update run', { env, log, release: env.KONZILO_RELEASE }),
    update: (options) => updateSite(server, { log, ...options }),
    about: () => ({ language: languageOf(folder), site: read().KONZILO_PUBLIC_HOST }),
    command: (args) => asOwner(folder, ownerOf(folder), args),
    mailServer,
    // Sends `mail` to the site's Admins, or, where it is null, only asks who they are, by the program
    // of the release in use (bin/konzilo-tell-admins.js).
    tell: async ({ mail, known }) => {
      const { from, smtp, passwordFile } = mailServer();
      const volumes = passwordFile && existsSync(passwordFile) ? [`${passwordFile}:/smtp-password:ro`] : [];
      return JSON.parse(server.docker.runService('accounts', ['node', '/konzilo/bin/konzilo-tell-admins.js'], { input: JSON.stringify({ mail, from, smtp, known }), volumes }));
    },
  };
}
