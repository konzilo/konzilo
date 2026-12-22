// The one copy of a site's code that a developer's commands share in Konzilo's image (ADR 0011). Each
// `konzilo dev`, `konzilo build` and `konzilo run <script>` of a site makes that copy ready as it
// starts, `konzilo dev` also where the site's packages change, and several may work in it at a time.
// So that none takes what another does there for its own, or for a person's, they keep beside it:
//
// - `copy-hold`, a file a command holds alone while it makes the copy, and a run holds from when it is
//   asked to end, or its script has ended, until what the script wrote is given back, along with any
//   other run that ends. A command that starts meanwhile thus waits, and starts from what was given
//   back; and no copy is listed while it is half made.
// - `copy-made-by`, the mark: the command that made the copy last. A run whose copy another has made
//   since knows by it that what is gone from there, or changed, may be that command's doing.
// - `commands/`, a file for each command, which it holds for as long as it lives, with what it is, so
//   that a run knows whether another run's script writes in the copy beside its own.
//
// Each is held by flock(2)'s lock on an open file, as a server's site is (src/update/site-hold.js): the
// kernel lets it go as the command ends, however it ends. So a run that was killed, or a Docker that
// was restarted, holds nobody up, and no clock is asked, which stands still while a computer sleeps.

import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, constants, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const pause = (ms) => new Promise((go) => setTimeout(go, ms));

const opened = (file, flags = constants.O_CREAT) => openSync(file, constants.O_RDONLY | flags, 0o644);
const failed = (error, status, words) => new Error(`cannot hold the copy of the site's code: ${error?.message ?? (words?.trim() || `flock ended with ${status}`)}`);

// Whether the open file `held` is now locked, for this command alone, or, where `shared` is set, along
// with others that share it. It waits for nobody.
function locks(held, { shared = false } = {}) {
  const { status, error, stderr } = spawnSync('flock', ['-n', shared ? '-s' : '-x', '3'], { stdio: ['ignore', 'ignore', 'pipe', held], encoding: 'utf8' });
  if (error || ![0, 1].includes(status)) throw failed(error, status, stderr);
  return status === 0;
}

// The same for this command alone, once whoever holds the file has let it go.
const waitsFor = (held) => new Promise((done, fail) => {
  const waiting = spawn('flock', ['-x', '3'], { stdio: ['ignore', 'ignore', 'inherit', held] });
  waiting.once('error', (error) => fail(failed(error)));
  waiting.once('close', (status) => (status === 0 ? done() : fail(failed(null, status))));
});

// What a file here says, or null where it says nothing whole.
function read(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

// What a command that others wait for is doing, by its state, as it is said.
const DOES = {
  makes: 'makes the copy of the site\'s code ready',
  ends: 'is ending, and gives back to the site\'s folder what it wrote',
};

// This command's part in the copy in the work folder `work`: `what` it is, as a person writes it, such
// as `konzilo run check`; `writes`, whether a script of the site's works in the copy; `follows`, whether
// it keeps the copy following the site's folder; `log(line)`, by which it says what it waits for.
export function sharedCopy(work, { what, writes = false, follows = false, log = () => {} }) {
  const id = randomBytes(6).toString('hex');
  const hold = join(work, 'copy-hold');
  const mark = join(work, 'copy-made-by');
  const commands = join(work, 'commands');
  const own = join(commands, id);
  const says = (state) => writeFileSync(own, JSON.stringify({ what, writes, follows, state }));
  let lives = null;
  let beside = [];
  let followed = false;
  let ends = null;
  let holding = null;

  // Each other command, { id, lives, what, writes, follows, state }, `lives` whether it still runs. One
  // that has written nothing of itself yet has just begun, and is taken for one that does both.
  const others = () => readdirSync(commands).filter((name) => name !== id).flatMap((name) => {
    let file;
    try {
      file = opened(join(commands, name), 0);
    } catch (error) {
      // Ended as it was looked for.
      if (error.code === 'ENOENT') return [];
      throw error;
    }
    try {
      return [{ id: name, lives: !locks(file), ...(read(join(commands, name)) ?? { what: 'another command', writes: true, follows: true }) }];
    } finally {
      closeSync(file);
    }
  });
  const isMine = () => read(mark)?.id === id;

  return {
    id,

    // Makes the copy by `make(killed)`, once no other command makes it or gives back from it, and
    // gives what that gives; `killed`, each run, by its `id`, that was killed as it gave back.
    async makes(make) {
      mkdirSync(commands, { recursive: true });
      const held = opened(hold);
      try {
        if (!locks(held)) {
          const waited = others().filter((one) => one.lives && DOES[one.state]);
          if (waited.length > 0) log(`waiting for ${waited.map((one) => `${one.what}, which ${DOES[one.state]}`).join(', and for ')}`);
          await waitsFor(held);
        }
        const there = others();
        const dead = there.filter((one) => !one.lives);
        beside = there.filter((one) => one.lives && one.writes).map((one) => one.what);
        followed = there.some((one) => one.lives && one.follows);
        writeFileSync(`${mark}.new`, JSON.stringify({ id, what }));
        renameSync(`${mark}.new`, mark);
        if (lives === null) {
          lives = opened(own);
          // Another that looks whether this one lives holds it for an instant.
          if (!locks(lives)) await waitsFor(lives);
        }
        says('makes');
        const made = await make(dead.filter((one) => one.writes && one.state === 'ends').map((one) => one.id));
        for (const one of dead) rmSync(join(commands, one.id), { force: true });
        says('works');
        return made;
      } finally {
        closeSync(held);
      }
    },

    // From here until this command ends no other makes the copy, unless one already does, or the copy
    // cannot be held: whether so. Asked again, it answers the same.
    ending() {
      ends ??= (async () => {
        says('ends');
        holding = opened(hold);
        while (!locks(holding, { shared: true })) {
          if (!isMine()) return false;
          await pause(50);
        }
        return true;
      })().catch(() => false);
      return ends;
    },

    // Lets go of the copy, as this command ends with all given back: first that it lives, so that the
    // one that waits for it does not take it for one that works on.
    leaves() {
      rmSync(own, { force: true });
      if (lives !== null) closeSync(lives);
      if (holding !== null) closeSync(holding);
      lives = holding = null;
    },

    // Whether this command made the copy last.
    isMine,

    // The other runs, by what they are, whose scripts work in the copy now.
    working: () => others().filter((one) => one.lives && one.writes && one.state !== 'ends').map((one) => one.what),

    // The commands whose doing in the copy cannot be told from this one's, by what they are: `beside`,
    // each other run whose script worked there when this one made it; `followed`, whether a `konzilo dev`
    // lived then, one that has ended since too; and `since`, the command that has made it since, or null,
    // as a `konzilo dev` begun later has.
    met: () => ({ beside, followed, since: isMine() ? null : read(mark)?.what ?? 'another command' }),
  };
}
