// A backup destination that two restics made at once (ADR 0099), made by restic itself, for the tests
// that run in the backup's image: destination-states.mjs, and by its own command for a site's own
// destination, whose wrong key restic then tries first, and by which an archive was sent:
//
//   node made-twice.mjs <repository> <file of the backup's key>
//
// restic makes a repository as it is told, locking nothing: it looks for one, finds none, writes a
// key and then the configuration. One that is held still between its look and its key, while another
// makes the repository, is two that made it at once, as often as it is tried. When a key was made
// stands in its file beside what the password opens, and the file goes by its digest, so that one
// made now is one made an hour ago with that moment set back and its name made anew.

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const HOUR = 3_600_000;
const wait = (ms) => new Promise((go) => setTimeout(go, ms));

// restic by hand, its home and cache in `folder`, by the file of the backup's key, `key`.
export function byHand({ folder, key }) {
  const environmentOf = (repository, by = key) => ({ PATH: process.env.PATH, HOME: folder, TZ: 'UTC', RESTIC_REPOSITORY: repository, RESTIC_PASSWORD_FILE: by, RESTIC_CACHE_DIR: join(folder, 'restic-cache') });
  const restic = (repository, args, { input = '', key: by } = {}) => spawnSync('restic', args, { env: environmentOf(repository, by), input, encoding: 'utf8' });
  const must = (repository, args, options) => {
    const done = restic(repository, args, options);
    if (done.status !== 0) throw new Error(`restic ${args.join(' ')}: ${done.stderr}`);
    return done.stdout;
  };
  const held = (repository, type) => (existsSync(join(repository, type)) ? readdirSync(join(repository, type)) : []);
  const archived = (repository, words, { hint = [], tag = 'konzilo-archive', name = 'acme.konzilo', time = '2026-12-01 03:00:01' } = {}) => must(repository, [...hint, 'backup', '--quiet', '--tag', tag, '--host', 'acme', '--time', time, '--stdin', '--stdin-filename', name], { input: words });

  // A restic that begins to make the repository, held still after `ms`, once it has looked for one
  // and before it has written its key, with { goesOn() }, which lets it go on, and gives whether it
  // made one: not where it had not looked yet, and found the other's.
  async function heldStill(repository, ms) {
    const child = spawn('restic', ['init', '--quiet'], { env: environmentOf(repository), stdio: 'ignore' });
    const ended = new Promise((go) => child.on('close', go));
    await wait(ms);
    child.kill('SIGSTOP');
    return { async goesOn() {
      child.kill('SIGCONT');
      return await ended === 0;
    } };
  }
  // `make(ms)`, tried with a restic held still after a while of its own each time, since how soon one
  // looks goes by how busy the machine is, until it gives anything but null; each try has
  // `repository` anew.
  async function untilHeld(repository, make) {
    for (const ms of [200, 300, 150, 450, 250, 700, 100, 1000]) {
      const made = await make(ms);
      if (made !== null) return made;
      rmSync(repository, { recursive: true, force: true });
    }
    throw new Error('no restic was held between its look and its key');
  }

  // Two that make the repository at once: the first makes it whole, `between()` runs, and the second,
  // which had found none, then writes a key and a configuration of its own; gives { wrong, right },
  // the keys' IDs, of which the second opens the configuration.
  const madeTwice = (repository, between = () => {}) => untilHeld(repository, async (ms) => {
    const second = await heldStill(repository, ms);
    if (held(repository, 'keys').length > 0) {
      await second.goesOn();
      return null;
    }
    must(repository, ['init', '--quiet']);
    const [wrong] = held(repository, 'keys');
    await between();
    return await second.goesOn() ? { wrong, right: held(repository, 'keys').find((id) => id !== wrong) } : null;
  });

  // Sets back when the key `id` was made by `ms`, and gives its new ID.
  function setBack(repository, id, ms) {
    const file = join(repository, 'keys', id);
    const key = JSON.parse(readFileSync(file, 'utf8'));
    key.created = new Date(Date.parse(key.created) - ms).toISOString();
    const bytes = JSON.stringify(key);
    const name = createHash('sha256').update(bytes).digest('hex');
    rmSync(file, { force: true });
    writeFileSync(join(repository, 'keys', name), bytes);
    return name;
  }

  // Sets back when the key `id` was made, a second at a time, until its ID is as `asked` says of it,
  // and gives that.
  function setBackUntil(repository, id, asked) {
    let name = id;
    while (!asked(name)) name = setBack(repository, name, 1000);
    return name;
  }

  // The same destination with both keys made an hour ago and more, listed so that restic tries the
  // wrong one first, or not, as `wrongFirst` says.
  function anHourOld(repository, { wrong, right }, { wrongFirst }) {
    const kept = setBack(repository, right, HOUR);
    for (let id = wrong, tries = 1; tries < 200; tries += 1) {
      id = setBack(repository, id, tries === 1 ? HOUR : 1000);
      if ((restic(repository, ['list', 'keys', '--no-lock']).status !== 0) === wrongFirst) return { wrong: id, right: kept };
    }
    throw new Error('restic never tried the keys in that order');
  }

  return { environmentOf, restic, must, held, archived, heldStill, untilHeld, madeTwice, setBack, setBackUntil, anHourOld };
}

if (import.meta.main) {
  const [repository, key] = process.argv.slice(2);
  const folder = mkdtempSync(join(tmpdir(), 'made-twice-'));
  const { archived, madeTwice, anHourOld } = byHand({ folder, key });
  const keys = await madeTwice(repository, () => archived(repository, 'an archive nothing reads'));
  process.stdout.write(JSON.stringify(anHourOld(repository, keys, { wrongFirst: true })));
  rmSync(folder, { recursive: true, force: true });
}
