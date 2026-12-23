// What the update timer does at a tick on a server (ADR 0013), as `konzilo auto-update run`, which
// systemd runs every five minutes (compose/konzilo-install.sh): it asks the release address what is
// out, takes what timer-choice.js chooses by updateSite(), the site's files left as they are, so
// through the trial beside the site, and tells the site's Admins what came of it. It holds the site
// only once there is something to take or to tell (site-hold.js), and goes away where a person's
// command holds it; it leaves a site that is stopped alone, but for one an update left half way,
// which it takes as it is where it is whole all the same (whole-again.js), and else finishes, or brings
// the version before back to, until timer-standing.js gives it up to a person.
//
// What it must remember between two ticks is in its notes (timer-notes.js), each mail written out
// whole, since the release that wrote it may not be the one that sends it: a mail that an update
// passed is sent at the next tick, by the release then in use, since this one's Compose files are no
// longer the site's.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { FOLDERS } from '../backup/collect.js';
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
import { downAgain, refusedAgain, tellAnew } from './timer-standing.js';
import { behind, nodeBehind, UNITS, unitsBehind } from './timer-units.js';
import { serverOf, serverSettings, updateSite, waitsForOwner } from './update.js';
import { looksWhole, settleWhole } from './whole-again.js';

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

// How long an update waits for a backup under way, which it would cut off: longer than a night's takes,
// and no longer, since a site's first one, to a slow destination, may take a day, and is to keep no
// security patch out.
const BACKUP = 2 * HOUR;

// Since when a backup has been under way at `now`, by `state`, what the backup's program last said of
// the destinations, for as long as an update waits for it, a moment in ms; or null. One that began a
// moment after the tick counts too.
function backingUp(state, now) {
  const since = (Array.isArray(state?.destinations) ? state.destinations : []).map((one) => Date.parse(one?.trying)).filter((at) => Math.abs(now - at) < BACKUP);
  return since.length > 0 ? Math.min(...since) : null;
}

// The mails of a site that may be down, which go to the first Admin of the settings where nobody
// knows of any other, and which are news no more once it runs.
const URGENT = ['down', 'left', 'restoring'];

// The command that shows the timer's journal, as whoever runs the server types it.
const JOURNAL = 'sudo journalctl -u konzilo-auto-update --since -1d';

// How many times running a mail may have been about to be sent, the server down before it was known
// whether it had gone, and still be sent once more.
const LOST = 2;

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

  const unfinished = () => {
    try {
      return at.unfinishedUpdate();
    } catch (error) {
      return { unreadable: error };
    }
  };
  // The releases that were refused and whose next try is not due.
  const waiting = () => Object.entries(notes.refused?.tries ?? {}).filter(([, { next }]) => now < next).map(([version]) => version);

  // What is noted of the site as the update `mark` marks left it, or null.
  const downBy = (mark) => (notes.down?.mark === markOf(mark) ? notes.down : null);

  // What there is to do, as the site stands: nothing, `said` and `words` what the journal says of
  // that, once, or at `each` tick, `mark` where an update has not finished, and `down` or `left` where
  // the site may be down by it; or `restoring`, `back`, `silent` and `units`, what there is to tell of
  // the site, `update` what there is to take, { mark } or { version, bound }, and `choice` what
  // timerChoice() gives.
  const plan = () => {
    const from = at.inUse();
    if (notes.refused && notes.refused.from !== from) notes.refused = null;
    const choice = timerChoice({ releases, inUse: from, named: at.named(), mode, minute: moment.getHours() * 60 + moment.getMinutes(), window, failures: [...at.failures(), ...waiting().map((version) => ({ version, files: null }))], files: at.files(), told: notes.told });
    const news = choice.take?.version ?? choice.waits ?? choice.major ?? '';

    if (at.restoreUnfinished()) {
      notes.restoring ??= { since: now, told: null };
      return { restoring: now - notes.restoring.since >= AT_IT && tellAnew(notes.restoring.told, now), said: `restoring ${news}`, words: 'an import or a restore of the site has not finished, so the update timer leaves it alone until it has' };
    }
    if (!notes.restoring?.told) notes.restoring = null;
    // An update that was stopped is finished, or brought back from, before anything newer is taken.
    const mark = unfinished();
    if (mark && mode === 'take') {
      const down = downBy(mark);
      const update = now < (down?.next ?? 0) ? null : { mark };
      if (down?.left) return { mark, update, left: true, each: true, words: `the site is not as it should be after an update that failed, and the update timer leaves it as it is, and only looks at each tick whether it is whole again. A person has to see to it: put right what stopped it, as the journal has it, and run konzilo start` };
      if (!update) return { mark, down: true };
      return { mark, update: waiting().includes(mark.version ?? 'unreadable') ? null : update };
    }
    if (!mark && !notes.down?.told) notes.down = null;

    const back = !mark && Boolean(notes.down?.told || notes.restoring?.told);
    const silent = Boolean(notes.silent && !notes.silent.told && aWeek(notes.silent, now));
    const units = !at.units() && notes.told.units !== UNITS;
    if (!news && !back && !silent && !units) {
      const named = at.named();
      if (mode !== 'take' || compareMajors(named, majorOf(from)) <= 0) return {};
      return { said: `named ${named}`, words: `the site's files name ${named}, and the site runs Konzilo ${from}, so the update timer takes nothing until konzilo update has taken a release of ${named}` };
    }
    if (!at.runs()) return news ? { said: `stopped ${news}`, words: 'the site does not run, so the update timer leaves it alone until it does: start it with konzilo start' } : {};
    const backup = choice.take ? backingUp(at.backup(), now) : null;
    if (backup !== null) return { back, silent, units, said: `backup ${choice.take.version}`, words: `Konzilo ${choice.take.version} is out, and waits for the backup that has been under way since ${momentOf(new Date(backup))}, for ${BACKUP / HOUR} hours at the most, since an update would cut it off` };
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
  // Looked at with the site not held, since a person may be at work on it.
  const whole = Boolean(due.mark) && !due.mark.unreadable && !due.update && await at.whole();
  if (nothing(due) && !mails() && !whole) {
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
  const mine = at.inUse();
  // The release the site is whole on though an update has not finished, or null.
  let settled = null;
  try {
    if (due.mark && !due.mark.unreadable) settled = await at.settle({ start: Boolean(due.update) });
  } catch (error) {
    // Which the update meets as well, as it is tried, and has a name for.
    log(`the update that did not finish could not be ended, though the site is whole: ${lastWords(error)}`);
  }
  status = !settled && (due.left || due.down) ? 4 : 0;
  if (!settled) say(due);

  // Writes a mail of the kind `kind` out, for the Admins.
  const queue = (kind, about) => {
    if (!at.mailServer()) {
      log('this server sends no mail, so the site\'s Admins are not told');
      return;
    }
    const commands = { update: at.command(['update']), major: at.command(['update', '--major', about.version ? majorOf(about.version) : '']), start: at.command(['start']), log: JOURNAL };
    notes.mails.push({ kind, ...updateMail(kind, { ...at.about(), ...about, builtIn: at.builtIn(), commands }), at: now, tries: 0, only: null, sending: 0 });
  };

  // The mails this tick has tried, each once, and whether the mail server takes none, which costs half
  // a minute to find out, while the site is held, since the program that sends them mounts volumes of
  // the project, which a person's restore makes anew.
  const tried = new Set();
  let unreached = false;
  const drop = (mail) => {
    notes.mails = notes.mails.filter((one) => one !== mail);
  };
  // What becomes of a mail that did not reach all it is to, said.
  const missed = (mail) => {
    if (!aWeek({ since: mail.at, tries: mail.tries }, now)) return ', and is tried again at the next tick';
    drop(mail);
    return ' for a week, and is given up';
  };
  // Sends each mail that waits and has not been tried, in turn, where this process's release is still
  // the one in use. That it is being sent is noted before it goes, so that none goes twice, but once
  // more where the server went down meanwhile; one that cannot be sent, or not to all, waits on.
  const send = async () => {
    for (const mail of notes.mails.filter((one) => !tried.has(one))) {
      if (unreached || at.inUse() !== mine) return;
      const { kind, subject, text, language, only, sending = 0 } = mail;
      const named = `the mail ${JSON.stringify(subject)}`;
      if (sending >= LOST) {
        log(`${named} was being sent as the server went down, ${LOST} times running, and may have gone, so it is not sent again`);
        drop(mail);
        continue;
      }
      mail.sending = sending + 1;
      if (!note()) {
        mail.sending = sending;
        return;
      }
      tried.add(mail);
      mail.tries += 1;
      try {
        const known = notes.admins;
        const first = known.length === 0 && (URGENT.includes(kind) || now - mail.at >= DAY - HOUR);
        const { addresses, asked, refused, later } = await at.tell({ mail: { subject, text, language }, known, only, first });
        if (asked) notes.admins = addresses;
        const gone = refused.length - later.length;
        log(`told the site's Admins by mail: ${JSON.stringify(subject)}${!asked && known.length === 0 && !only ? ', to the first Admin of server.env alone, since Forgejo did not say who they are, and nobody else is known' : ''}${gone > 0 ? `, which the mail server refused for ${gone} of them` : ''}`);
        if (later.length > 0) log(`${named} was put off for ${later.length} of them${missed(Object.assign(mail, { only: later }))}`);
        else drop(mail);
      } catch (error) {
        log(`${named} could not be sent${missed(mail)}: ${lastWords(error)}`);
        unreached = Boolean(error.unreached);
      }
      mail.sending = 0;
      if (unreached) {
        // A try of the server is one of each mail that waits for it.
        for (const other of notes.mails.filter((one) => !tried.has(one))) {
          tried.add(other);
          other.tries += 1;
          log(`the mail ${JSON.stringify(other.subject)} waits for the same server${missed(other)}`);
        }
      }
      note();
    }
  };

  // The site runs, so that what was told of its being down is over, and what had yet to be told is no
  // news.
  const runsNow = () => Object.assign(notes, { down: null, restoring: null, mails: notes.mails.filter(({ kind }) => !URGENT.includes(kind)) });
  const mayBeDown = () => Boolean(notes.down?.told || notes.restoring?.told);

  // Notes one more try to bring the site back that failed, `said` why, or that it was only looked at,
  // null, and tells of it where that is news.
  const stillDown = (mark, about, said) => {
    const { down, mail } = downAgain(downBy(mark), { mark: markOf(mark), said, now });
    notes.down = down;
    if (mail) queue(mail, { ...about, said: down.said ?? '' });
    status = 4;
  };

  // Tells what came of the update `about` where the site runs `release`: a later one, or the one before
  // where it may have been down, else, where it was `undone`, that it was, and why.
  const tellUp = (about, release, { undone = false, said = '' } = {}) => {
    const wasDown = mayBeDown();
    runsNow();
    notes.refused = null;
    if (release !== about.from) queue('kept', { ...about, version: release });
    else if (wasDown) queue('runsAgain', { ...about, version: release });
    else if (undone && !about.files) queue('broughtBack', { ...about, said });
  };

  // Whether Docker says that some of the site runs.
  const seenToRun = () => {
    try {
      return at.runs();
    } catch {
      return false;
    }
  };

  // Takes the release of `update`, or finishes or undoes the update `update.mark` was left by: whether
  // the images no longer needed may go.
  const take = async ({ mark = null, version = mark?.version ?? null, bound = 'minor' }) => {
    const inUse = at.inUse();
    const from = mark?.inUse ?? inUse;
    const about = { from, version, files: version === from };
    const down = mark && downBy(mark);
    if (down?.left || ((down || mark?.stopped) && (await at.answers().catch(() => [])).length > 0)) {
      if (!down?.left) log('the site answers in part, so the update timer does not stop it to bring it back, and looks at it again at the next tick');
      stillDown(mark, about, null);
      return false;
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
    try {
      if (mark?.unreadable) throw new UpdateRefusal(mark.unreadable.message, { what: 'unfinished' });
      log(mark ? `an update to Konzilo ${version} did not finish: finishing it, or bringing back the version before it` : `Konzilo ${version} is out: updating the site from Konzilo ${inUse}, its files left as they are`);
      const { release, updated } = await at.update({ releaseOnly: true, bound });
      // One that had passed before it was stopped is finished with nothing `updated`.
      tellUp(about, release);
      return updated || release !== from;
    } catch (error) {
      const known = [UpdateRefusal, TrialFailure, UpdateFailure].some((kind) => error instanceof kind);
      log(known ? error.message : error.stack);
      if (error instanceof TrialFailure) {
        runsNow();
        notes.refused = null;
        queue('failed', { ...about, worse: error.worse, said: error.message });
        return true;
      }
      if (error instanceof UpdateFailure && error.broughtBack) {
        // That the update was undone says that the site runs too.
        if (!about.files) runsNow();
        tellUp(about, from, { undone: true, said: error.why ?? error.message });
        return true;
      }
      const left = unfinished();
      // One stopped by a fault of the server's own may be down only where nothing of the site is seen
      // to run.
      if (error instanceof UpdateFailure && !(error.what === 'unfinished' && seenToRun())) {
        notes.refused = null;
        stillDown(left ?? { version }, about, error.why ?? error.message);
        return false;
      }
      if (!left && at.inUse() !== inUse) {
        // The update had passed, and only what came after it failed.
        tellUp(about, at.inUse());
        status = 1;
        return true;
      }
      const { refused, tell } = refusedAgain(notes.refused, { from: inUse, error, version: version ?? 'unreadable', patch: version !== null && !mark && minorOf(version) === minorOf(inUse), now });
      notes.refused = refused;
      // Only where no update is unfinished does the site run as before, which `stuck` says.
      if (tell) queue(left || error.what === 'unfinished' ? 'interrupted' : 'stuck', { ...about, what: error.what, said: error.message });
      if (!known) status = 1;
      return false;
    }
  };

  const from = at.inUse();
  let tidies = false;
  if (settled) {
    const { inUse, version } = due.mark;
    tellUp({ from: inUse, version, files: version === inUse }, settled, { undone: true, said: at.failures().findLast((one) => one.version === version)?.why ?? '' });
    tidies = true;
  }
  if (due.back) {
    runsNow();
    queue('runsAgain', { from, version: from });
  }
  // What waited goes before an update, which takes a while, and what comes of that after it.
  await send();
  if (due.restoring) {
    notes.restoring.told = now;
    queue('restoring', { from });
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
  if (due.update && !settled) {
    tidies = await take(due.update);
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
  await send();
  note();
  // Last, since it takes a while, and a server that goes down meanwhile has its mail written.
  if (tidies) at.tidy();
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
    // What the backup's program last said of the destinations, as the status address reads it
    // (service/backup-shown.js), or null where it cannot be read, as where that program is down.
    backup: () => {
      try {
        return JSON.parse(server.docker.compose('exec', '-T', 'backup', 'cat', join(FOLDERS.backupControl, 'state.json')));
      } catch {
        return null;
      }
    },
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
    // Whether the site is whole though an update of it has not finished, and that update ended there.
    whole: () => looksWhole(server),
    settle: (options) => settleWhole(server, { log, ...options }),
    hold: () => holdSite(folder, 'konzilo auto-update run', { env, log, release: env.KONZILO_RELEASE }),
    update: (options) => updateSite(server, { log, tidy: false, ...options }),
    tidy: () => server.removeOldImages(log),
    about: () => ({ language: languageOf(folder), site: read().KONZILO_PUBLIC_HOST }),
    command: (args) => asOwner(folder, ownerOf(folder), args),
    mailServer,
    // Sends `mail` to the site's Admins, or to `only`, or, where it is null, only asks who they are, by
    // the program of the release in use (bin/konzilo-tell-admins.js). An error that is `unreached` where
    // the mail server takes no mail at all.
    tell: async ({ mail, known, only = null, first = false }) => {
      const { from, smtp, passwordFile } = mailServer();
      const volumes = passwordFile && existsSync(passwordFile) ? [`${passwordFile}:/smtp-password:ro`] : [];
      const answer = JSON.parse(server.docker.runService('accounts', ['node', '/konzilo/bin/konzilo-tell-admins.js'], { input: JSON.stringify({ mail, from, smtp, known, only, first }), volumes }));
      if (answer.unreached) throw Object.assign(new Error(answer.unreached), { unreached: true });
      return answer;
    },
  };
}
