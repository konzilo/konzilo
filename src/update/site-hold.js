// One command at a time changes a server's site (ADR 0013): each command that changes it, as the
// launcher's table lists them (src/launcher/owner.js), and the line that installs a site
// (compose/konzilo-install.sh), holds the site while it runs, and any of them met meanwhile refuses,
// changes nothing, and says which runs, and since when. What only reads the site takes no hold and
// is not held up, nor is the backup's program, nor `konzilo compose`, a person's own word to Compose.
//
// The hold is flock(2)'s lock on an open file, `site-hold` beside the site's folder, as the marks
// of an update and a restore are beside it. The kernel keeps it for as long as a process has that
// open file, and lets it go as the last of them ends, however it ends, so a command that was killed,
// or a server that was restarted, leaves none, and no process's number is ever asked. The file
// itself says nothing by being there; in it stands the command that took the hold last, when, and the
// number of its process, a line each, for the words of the one that is refused alone: the number
// tells words of the command that holds the site from those an earlier one left.
//
// Node takes no such lock itself: `flock` of util-linux, which every Debian and Ubuntu has, takes it
// on the open file handed to it, where it stays once `flock` has ended. A command that hands itself
// on to another release hands that open file on too (hand-over.js), as descriptor 3, with
// KONZILO_HOLDS_SITE naming it, so that the site is held through the whole of it, and so does the
// install line to the commands it runs, by the launcher (src/launcher/main.js). Each Docker command
// that a command runs on the site has it too (compose-project.js), since Docker's goes on where the
// command that asked is killed, so that the site is held until that has ended as well.

import { spawnSync } from 'node:child_process';
import { chownSync, constants, openSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { Refusal } from '../archive/refusal.js';
import { momentOf } from '../format/moment.js';
import { HANDED, HOLDS_SITE } from '../launcher/main.js';
import { ownerOf, shownAccount } from '../launcher/owner.js';
import { siteRecord, storeOf } from '../launcher/store.js';

// The hold's file for the site in `folder`.
export const siteHoldOf = (folder) => join(dirname(folder), 'site-hold');

// The descriptor of the open file by which this process holds a site, or null while it holds none.
let holding = null;
export const heldSite = () => holding;

// That another command holds the site, or that it cannot be held, nothing changed.
export class SiteHeld extends Refusal {}

// How long the words of the command that has just taken the hold are waited for, in ms, since it
// writes them once it has it.
const WORDS = 2000;

// Whether the process of the number `pid` runs, another account's too.
function runs(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

// What holds the site by the hold's file `file`, said: the command whose words are there, where its
// process runs, which are waited for; else what a command that was stopped started, such as a Docker
// command, or the release it was handed to; or, where there are none, as on a full disk, another
// command.
async function holderSaid(file) {
  const until = Date.now() + WORDS;
  for (;;) {
    const [command, since, pid] = readFileSync(file, 'utf8').split('\n');
    const said = Boolean(command && since && Number(pid) > 0);
    if (said && runs(Number(pid))) return `${command}, begun at ${since}, still runs on this site`;
    if (Date.now() >= until) return said ? `${command}, begun at ${since}, was stopped, but what it started still runs on this site` : 'another command still runs on this site';
    await new Promise((go) => setTimeout(go, 50));
  }
}

// Holds the site in `folder` for `command`, as a person writes it, such as `konzilo start`, until
// this process ends: the descriptor of the open file that holds it, or null where the install line
// holds it and that file did not reach this process, or where the machine has no `flock`, which
// `log` says. A SiteHeld where another command holds it, where it cannot be held, or where the site
// no longer runs `release`, the release Konzilo's command picked to run this one by before it could
// hold the site, since another command took the site to a newer one as this one began.
export async function holdSite(folder, command, { env = process.env, log = () => {}, release } = {}) {
  if (env[HOLDS_SITE]) return (holding = env[HOLDS_SITE] === String(HANDED) ? HANDED : null);
  const file = siteHoldOf(folder);
  let held;
  try {
    held = openSync(file, constants.O_RDONLY | constants.O_CREAT, 0o644);
  } catch (error) {
    throw new SiteHeld(`cannot hold the site against another command, by ${file}: ${error.message}, so ${command} changes nothing: let ${shownAccount(ownerOf(folder))}, the account that owns the site's folder, write in the folder it lies in, and run it again`);
  }
  const taken = spawnSync('flock', ['-n', String(HANDED)], { stdio: ['ignore', 'ignore', 'pipe', held], env, encoding: 'utf8' });
  if (taken.error?.code === 'ENOENT') {
    log('this machine has no flock, so nothing keeps another command from changing the site meanwhile');
    return null;
  }
  if (taken.status === 1) {
    throw new SiteHeld(`${await holderSaid(file)}, so ${command} changes nothing meanwhile: run it again once that has ended`);
  }
  if (taken.status !== 0) throw new SiteHeld(`cannot hold the site against another command, by ${file}: ${taken.error?.message ?? (taken.stderr.trim() || `flock ended with ${taken.status}`)}, so ${command} changes nothing: run it again once that is put right`);
  // Taken by root, such as by sudo, it stays the account's to take and to write.
  if (process.getuid?.() === 0) {
    const { uid, gid } = statSync(folder);
    chownSync(file, uid, gid);
  }
  try {
    writeFileSync(file, `${command}\n${momentOf(new Date())}\n${process.pid}\n`);
  } catch {
    // The site is held all the same, on a full disk too, and the one refused says `another command`.
  }
  const now = release && siteRecord(storeOf(env), folder)?.release;
  if (now && now !== release) throw new SiteHeld(`another command took the site from Konzilo ${release} to Konzilo ${now} just before this one, so ${command} changes nothing: run it again`);
  return (holding = held);
}
