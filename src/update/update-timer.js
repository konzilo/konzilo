// What the update timer does at a tick on a server (ADR 0013), as `konzilo auto-update run`, which
// systemd runs every five minutes (compose/konzilo-install.sh): it asks the release address what is
// out, takes what timer-choice.js chooses by updateSite(), the site's files left as they are, so
// through the trial beside the site, and tells the site's Admins what came of it. It holds the site
// only once there is something to take or to tell (site-hold.js), and goes away where a person's
// command holds it; it leaves a site that is stopped alone, but for one an update left half way,
// which it finishes, or brings the version before back to, until timer-standing.js gives it up to a
// person.
//
// What it must remember between two ticks is in its notes (timer-notes.js), each mail written out
// whole, since the release that wrote it may not be the one that sends it: a mail that an update
// passed is sent at the next tick, by the release then in use, since this one's Compose files are no
// longer the site's.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { siteDescriptionFileOf } from '../built-in-templates.js';
import { SOURCE_LANGUAGE } from '../catalogues.js';
import { momentOf } from '../format/moment.js';
import { AddressSilence, listedReleases } from '../launcher/address.js';
import { asOwner, ownerOf } from '../launcher/owner.js';
import { compareMajors, compareVersions, majorOf } from '../launcher/pick.js';
import { siteOf } from '../launcher/site.js';
import { failuresOf, siteRecord, storeOf } from '../launcher/store.js';
import { siteDescription } from '../site-description.js';
import { lastWords, TrialFailure, UpdateFailure, UpdateRefusal } from './refusals.js';
import { holdSite, SiteHeld } from './site-hold.js';
import { restoreLeft } from './stopped-update.js';
import { mailServerOf } from './tell-admins.js';
import { timerChoice } from './timer-choice.js';
import { updateMail } from './timer-mail.js';
import { timerNotes } from './timer-notes.js';
import { timerSettings } from './timer-settings.js';
import { downAgain, refusedAgain } from './timer-standing.js';
import { behind, nodeBehind, UNITS, unitsBehind } from './timer-units.js';
import { serverOf, serverSettings, updateSite, waitsForOwner } from './update.js';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

// How long a mail that cannot be sent is tried, and how long the release address may be silent before
// the Admins are told: a week, and a day's worth of ticks in it, since a server that was off, or
// whose clock was wrong, has tried neither for as long as the clock says.
const WEEK = 7 * DAY;
const TICKS = 288;
const aWeek = ({ since, tries }, now) => now - since >= WEEK && tries >= TICKS;

// How long a restore or an import that has not finished is left to whoever began it, before the
// Admins are told.
const AT_IT = HOUR;

// The longest the timer leaves the release address alone on its word, since a wrong clock, on either
// side, would else have it ask no more.
const LEFT_ALONE = HOUR;

// The mails of a site that may be down, which go to the first Admin of the settings where nobody
// knows of any other.
const URGENT = ['down', 'left', 'restoring'];

// The command that shows the timer's journal, as whoever runs the server types it.
const JOURNAL = 'sudo journalctl -u konzilo-auto-update --since -1d';

// What an update's mark is known by, though it is written anew as the update goes on.
const markOf = (mark) => (mark.unreadable ? 'unreadable' : `${mark.at ?? ''} ${mark.version}`);

const minorOf = (version) => version.split('.').slice(0, 2).join('.');

// Runs the timer for a site, `at` as timerOn() gives it, at the moment `now`, and says in the journal,
// by `log`, what it does: the run's exit status, 0 where it did what a tick does, whatever came of
// it, 1 where a setting of its own or a fault stops it, and 4 where the site may be down.
export async function tick(at, { now: moment = new Date(), log }) {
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

  const now = moment.getTime();
  const kept = timerNotes({ file: at.notes, spare: at.spare });
  let notes = kept.read(now);
  let status = 0;
  let unwritten = false;
  // Keeps the notes, and says whether they are kept anywhere.
  const note = () => {
    try {
      const why = kept.write(notes);
      if (why && !unwritten) log(`the timer's notes could not be written to the disk, and are kept in the server's memory until it starts again: ${lastWords(why)}`);
      unwritten = Boolean(why);
      return true;
    } catch (error) {
      log(`the timer's notes could not be written, so no mail is sent, since the same one would go out at each tick: ${lastWords(error)}`);
      return false;
    }
  };

  let releases = [];
  if (!notes.quiet || now >= notes.quiet) {
    notes.quiet = null;
    try {
      releases = await at.releases();
      notes.silent = null;
    } catch (error) {
      if (!(error instanceof AddressSilence)) throw error;
      if (error.until > now) notes.quiet = Math.min(error.until, now + LEFT_ALONE);
      log(`${error.message}: asking again ${notes.quiet ? `after ${momentOf(new Date(notes.quiet))}, as it asks` : 'at the next tick'}`);
      notes.silent = { since: now, tries: 0, told: false, ...notes.silent, why: error.message };
    }
  }
  if (notes.silent) notes.silent.tries += 1;
  // Said once of each release, since a launcher's Node older than its own holds nothing up.
  const node = at.node();
  if (node && notes.node !== process.versions.node) log(nodeBehind(at.inUse(), node));
  notes.node = node && process.versions.node;

  // An update that was stopped is finished, or brought back from, before anything newer is taken.
  const unfinished = () => {
    if (mode !== 'take') return null;
    try {
      return at.unfinishedUpdate();
    } catch (error) {
      return { unreadable: error };
    }
  };
  // The releases that were refused and whose next try is not due.
  const waiting = () => Object.entries(notes.refused?.tries ?? {}).filter(([, { next }]) => now < next).map(([version]) => version);

  // What there is to do, as the site stands: nothing, `said` and `words` what the journal says of
  // that, once, or at `each` tick, and `down` or `left` where the site may be down; or `restoring`,
  // `back`, `silent` and `units`, what there is to tell of the site, `update` what there is to take,
  // { mark } or { version, bound }, and `choice` what timerChoice() gives.
  const plan = () => {
    const from = at.inUse();
    if (notes.refused && notes.refused.from !== from) notes.refused = null;
    const choice = timerChoice({ releases, inUse: from, named: at.named(), mode, minute: moment.getHours() * 60 + moment.getMinutes(), window, failures: [...at.failures(), ...waiting().map((version) => ({ version, files: null }))], files: at.files(), told: notes.told });
    const news = choice.take?.version ?? choice.waits ?? choice.major ?? '';

    if (at.restoreUnfinished()) {
      notes.restoring ??= { since: now, told: false };
      return { restoring: !notes.restoring.told && now - notes.restoring.since >= AT_IT, said: `restoring ${news}`, words: 'an import or a restore of the site has not finished, so the update timer leaves it alone until it has' };
    }
    if (!notes.restoring?.told) notes.restoring = null;
    const mark = unfinished();
    if (mark) {
      const down = notes.down?.mark === markOf(mark) ? notes.down : null;
      if (down?.left) return { left: true, each: true, words: `bringing Konzilo ${mark.inUse} back has failed, and the update timer tries no more, so a person has to see to it: put right what stopped it, as the journal has it, and run konzilo start` };
      if (now < (down?.next ?? 0)) return { down: true };
      if (waiting().includes(mark.version ?? 'unreadable')) return {};
      return { update: { mark } };
    }

    const back = Boolean(notes.down?.told || notes.restoring?.told);
    const silent = Boolean(notes.silent && !notes.silent.told && aWeek(notes.silent, now));
    const units = !at.units() && notes.told.units !== UNITS;
    if (!news && !back && !silent && !units) {
      const named = at.named();
      if (mode !== 'take' || compareMajors(named, majorOf(from)) <= 0) return {};
      return { said: `named ${named}`, words: `the site's files name ${named}, and the site runs Konzilo ${from}, so the update timer takes nothing until konzilo update has taken a release of ${named}` };
    }
    if (!at.runs()) return news ? { said: `stopped ${news}`, words: 'the site does not run, so the update timer leaves it alone until it does: start it with konzilo start' } : {};
    return { back, silent, units, update: choice.take, choice };
  };
  const say = ({ said = null, each = false, words }) => {
    if (words && (each || notes.said !== said)) log(words);
    notes.said = said;
  };

  let due = plan();
  const mails = () => notes.mails.length > 0;
  const nothing = (one) => !(one.update || one.restoring || one.back || one.silent || one.units || one.choice);
  if (due.left || due.down) status = 4;
  // What this tick has learnt, for the notes as another run beside this one has left them since.
  const learnt = () => ({ said: notes.said, silent: notes.silent, quiet: notes.quiet, restoring: notes.restoring, node: notes.node });
  if (nothing(due) && !mails()) {
    say(due);
    const own = learnt();
    notes = { ...kept.read(now), ...own };
    note();
    return status;
  }
  try {
    await at.hold();
  } catch (error) {
    if (!(error instanceof SiteHeld)) throw error;
    log(error.message);
    return 0;
  }
  // As the notes and the site stand, now that no other command changes either.
  const own = learnt();
  notes = { ...kept.read(now), ...own };
  due = plan();
  status = due.left || due.down ? 4 : 0;
  say(due);

  // Writes a mail of the kind `kind` out, for the Admins.
  const queue = (kind, about) => {
    if (!at.mailServer()) {
      log('this server sends no mail, so the site\'s Admins are not told');
      return;
    }
    const commands = { update: at.command(['update']), major: at.command(['update', '--major', about.version ? majorOf(about.version) : '']), start: at.command(['start']), log: JOURNAL };
    notes.mails.push({ kind, ...updateMail(kind, { ...at.about(), ...about, builtIn: at.builtIn(), commands }), at: now, tries: 0, only: null });
  };
  // Sends each mail that waits, in turn, each written off before it goes, so that none goes twice, and
  // keeps one that cannot be sent, or not to all, for the next tick.
  const send = async () => {
    const left = [];
    while (mails()) {
      const [mail, ...rest] = notes.mails;
      const { kind, subject, text, language, only } = mail;
      const tries = mail.tries + 1;
      const keep = (more = {}) => {
        const old = aWeek({ since: mail.at, tries }, now);
        if (!old) left.push({ ...mail, tries, ...more });
        return old ? ' for a week, and is given up' : ', and is tried again at the next tick';
      };
      notes.mails = [...left, ...rest];
      if (!note()) {
        notes.mails = [...left, mail, ...rest];
        return;
      }
      notes.mails = rest;
      try {
        const known = notes.admins;
        const first = known.length === 0 && (URGENT.includes(kind) || now - mail.at >= DAY - HOUR);
        const { addresses, asked, refused, later } = await at.tell({ mail: { subject, text, language }, known, only, first });
        if (asked) notes.admins = addresses;
        const gone = refused.length - later.length;
        log(`told the site's Admins by mail: ${JSON.stringify(subject)}${!asked && known.length === 0 && !only ? ', to the first Admin of server.env alone, since Forgejo did not say who they are, and nobody else is known' : ''}${gone > 0 ? `, which the mail server refused for ${gone} of them` : ''}`);
        if (later.length > 0) log(`the mail ${JSON.stringify(subject)} was put off for ${later.length} of them${keep({ only: later })}`);
      } catch (error) {
        log(`the mail ${JSON.stringify(subject)} could not be sent${keep()}: ${lastWords(error)}`);
      }
    }
    notes.mails = left;
    note();
  };

  // Leaves a site that could not be brought back as it stands, or tells that it is tried again.
  const stillDown = async (mark, about, said) => {
    const before = notes.down?.mark === markOf(mark) ? notes.down : null;
    const answers = (await at.answers().catch(() => [])).length > 0;
    notes.down = downAgain(before, { mark: markOf(mark), said, answers, now });
    if (notes.down.left) queue('left', { ...about, said });
    else if (!before?.told) queue('down', { ...about, said });
    status = 4;
  };

  // Takes the release of `update`, or finishes or undoes the update `update.mark` was left by: whether
  // this process's release is still the one in use, and so may send mail, and whether the images no
  // longer needed may go.
  const take = async ({ mark = null, version = mark?.version ?? null, bound = 'minor' }) => {
    const inUse = at.inUse();
    const from = mark?.inUse ?? inUse;
    const about = { from, version, files: version === from };
    if (mark?.stopped && (await at.answers().catch(() => [])).length > 0) {
      log('the site answers in part, so the update timer does not stop it to bring it back');
      await stillDown(mark, about, notes.down?.said ?? '');
      return { sends: true, tidies: false };
    }
    // Asked before the update, since Forgejo may not answer after it.
    try {
      if (at.mailServer()) {
        const { addresses, asked } = await at.tell({ mail: null, known: notes.admins });
        if (asked) notes.admins = addresses;
      }
    } catch (error) {
      log(`Forgejo does not say who the site's Admins are before the update: ${lastWords(error)}`);
    }
    const wasDown = Boolean(notes.down?.told || notes.restoring?.told);
    const over = () => Object.assign(notes, { refused: null, down: null, restoring: null });
    try {
      if (mark?.unreadable) throw new UpdateRefusal(mark.unreadable.message, { what: 'unfinished' });
      log(mark ? `an update to Konzilo ${version} did not finish: finishing it, or bringing back the version before it` : `Konzilo ${version} is out: updating the site from Konzilo ${inUse}, its files left as they are`);
      const { release, updated } = await at.update({ releaseOnly: true, bound });
      over();
      if (updated && release !== from) queue('kept', { ...about, version: release });
      else if (wasDown) queue('runsAgain', { ...about, version: release });
      return { sends: !updated, tidies: updated };
    } catch (error) {
      const known = [UpdateRefusal, TrialFailure, UpdateFailure].some((kind) => error instanceof kind);
      log(known ? error.message : error.stack);
      if (error instanceof TrialFailure) {
        over();
        queue('failed', { ...about, worse: error.worse, said: error.message });
        return { sends: true, tidies: true };
      }
      if (error instanceof UpdateFailure && error.broughtBack) {
        over();
        if (!about.files) queue('broughtBack', { ...about, said: error.why ?? error.message });
        else if (wasDown) queue('runsAgain', about);
        return { sends: true, tidies: true };
      }
      if (error instanceof UpdateFailure) {
        notes.refused = null;
        await stillDown(unfinished() ?? { version }, about, error.why ?? error.message);
        return { sends: true, tidies: false };
      }
      const { refused, tell } = refusedAgain(notes.refused, { from: inUse, error, version: version ?? 'unreadable', patch: version !== null && !mark && minorOf(version) === minorOf(inUse), now });
      notes.refused = refused;
      if (tell) queue(error.what === 'unfinished' ? 'interrupted' : 'stuck', { ...about, what: error.what, said: error.message });
      if (!known) status = 1;
      return { sends: true, tidies: false };
    }
  };

  await send();
  const from = at.inUse();
  if (due.restoring) {
    notes.restoring.told = true;
    queue('restoring', { from });
  }
  if (due.back) {
    Object.assign(notes, { down: null, restoring: null });
    queue('runsAgain', { from, version: from });
  }
  if (due.silent) {
    notes.silent.told = true;
    queue('silent', { from, said: notes.silent.why });
  }
  if (due.units) {
    log(unitsBehind(from));
    notes.told = { ...notes.told, units: UNITS };
    queue('units', { from, version: from });
  }
  let ended = { sends: true, tidies: false };
  if (due.update) {
    ended = await take(due.update);
  } else if (due.choice) {
    const { waits, major: newer } = due.choice;
    if (waits) {
      log(`Konzilo ${waits} is out, and waits, since the update timer only tells: take it with konzilo update`);
      notes.told = { ...notes.told, waiting: waits };
      queue('waits', { from, version: waits });
    }
    if (newer) {
      const major = majorOf(newer);
      log(`Konzilo ${newer}, of a newer major, ${major}, is out, which the update timer never takes: ${at.builtIn() ? `take it, with its built-in templates, by: konzilo update --major ${major}` : 'it waits for the site\'s developer, who names it in the site\'s files'}`);
      notes.told = { ...notes.told, major };
      queue('major', { from, version: newer });
    }
  }
  if (ended.sends) await send();
  note();
  // Last, since it takes a while, and a server that goes down meanwhile has its mail written.
  if (ended.tidies) at.tidy();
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
  // Asked again each time, since a person's command may change it before the site is held.
  const inUse = () => siteRecord(store, folder)?.release ?? server.inUse();
  return {
    // The file of the timer's notes, and of those the disk does not take, in the folder systemd gives
    // the unit in the server's memory.
    notes: join(dirname(folder), 'update-timer.json'),
    spare: env.RUNTIME_DIRECTORY ? join(env.RUNTIME_DIRECTORY, 'update-timer.json') : null,
    settings: read,
    // Those listed down to the release in use, the newest first, since every later one of its major
    // came after it: GitHub answers 60 requests an hour from one address, and each page is one.
    releases: async () => (await listedReleases({ address: server.address, enough: (listed) => listed.some(({ version }) => majorOf(version) === majorOf(inUse()) && compareVersions(version, inUse()) <= 0) })).releases.map(({ version }) => version),
    inUse,
    named: () => siteOf(folder).major,
    failures: () => failuresOf(store, folder),
    files: () => server.git.head(),
    runs: () => server.runs(),
    answers: () => server.answering(),
    builtIn: () => waitsForOwner(server),
    units: () => !behind(env).units,
    // The Node the launcher runs on, where it is older than this release's own, or null.
    node: () => behind(env).node,
    unfinishedUpdate: () => server.unfinishedUpdate(),
    restoreUnfinished: () => {
      let begun = null;
      try {
        begun = server.unfinishedUpdate();
      } catch {
        // One that cannot be read says nothing of a restore of its own.
      }
      return restoreLeft(server, begun);
    },
    hold: () => holdSite(folder, 'konzilo auto-update run', { env, log, release: env.KONZILO_RELEASE }),
    update: (options) => updateSite(server, { log, tidy: false, ...options }),
    tidy: () => server.removeOldImages(log),
    about: () => ({ language: languageOf(folder), site: read().KONZILO_PUBLIC_HOST }),
    command: (args) => asOwner(folder, ownerOf(folder), args),
    mailServer,
    // Sends `mail` to the site's Admins, or to `only`, or, where it is null, only asks who they are, by
    // the program of the release in use (bin/konzilo-tell-admins.js).
    tell: async ({ mail, known, only = null, first = false }) => {
      const { from, smtp, passwordFile } = mailServer();
      const volumes = passwordFile && existsSync(passwordFile) ? [`${passwordFile}:/smtp-password:ro`] : [];
      return JSON.parse(server.docker.runService('accounts', ['node', '/konzilo/bin/konzilo-tell-admins.js'], { input: JSON.stringify({ mail, from, smtp, known, only, first }), volumes }));
    },
  };
}
