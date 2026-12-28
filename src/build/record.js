// What a site's builds leave behind, in one folder that the builder and the service share: the build
// request, the record of the last build, the code of a deletion an operator has confirmed, an Admin's
// yes to each data source's run held back, the source commit the content repository is made from, when
// each data source last succeeded, and the build log (ADR 0031); and what a purge needs of them, which
// the purge's own program shares too (ADR 0078): two marks, one while a purge holds the builds back
// and one while a build runs, so that neither runs while the other does, and when the last purge was
// done, by which a backup tells a release built before it (ADR 0099). The builder locks a file beside
// its mark for as long as it builds, so that the mark of one that was killed is told at once from
// that of a build that runs, however long; and so does an update for its claim on them. What the
// service asks of the purge's program is in a folder the builder does not share (purge/control.js).
// Written whole and then moved into place, so that a reader never meets half a file.

import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { commandTimeLimit } from '../arrangement.js';
import { isLocked, lockFile } from '../file-lock.js';
import { grantedOf } from '../granted.js';
import { removeMarkIf } from '../mark-file.js';
import { carryingWords, withoutWords } from '../refusals.js';

const REQUEST = 'build-request';
const RECORD = 'published.json';
const CONFIRMED = 'confirmed-deletion';
const GRANTED = 'granted';
const CONTENT = 'content-source';
const SUCCESSES = 'source-successes.json';
const LOG = 'build-log.jsonl';
const PURGING = 'purging';
const BUILDING = 'building';
// The file the builder locks while it builds, and the line of what it notes as it starts that says so.
const BUILDING_LOCK = 'building-lock';
const LOCKS = 'locks its builds';
const VERSION = 'of Konzilo ';
const STARTED = 'builder-started';
// The file an update locks while it has a claim on the builds.
const UPDATING_LOCK = 'updating-lock';
const PURGED = 'purged';

export function buildControl(folder) {
  const place = (name) => join(folder, name);
  // `at`: when the file says it was made, now where none is given.
  const whole = (name, text, at = null) => {
    mkdirSync(dirname(place(name)), { recursive: true });
    writeFileSync(`${place(name)}.new`, text);
    if (at !== null) utimesSync(`${place(name)}.new`, at, at);
    renameSync(`${place(name)}.new`, place(name));
  };
  // The lock of the build under way, where this process builds.
  let lock = null;
  // What the builder noted as it last started, a line each, none before a first start.
  const started = () => (existsSync(place(STARTED)) ? readFileSync(place(STARTED), 'utf8').split('\n') : []);
  // What last() gives of the record, with what told the file apart when it was read: its inode,
  // which each whole write changes, its size and its time.
  let seen = null;
  const statOf = (name) => statSync(place(name), { throwIfNoEntry: false });
  // When a file was made, in ms, or null where there is none.
  const madeAt = (name) => statOf(name)?.mtimeMs ?? null;
  const record = () => {
    try {
      return withoutWords(JSON.parse(readFileSync(place(RECORD), 'utf8')));
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  };
  // When the last build was recorded, its outcome and the next scheduled moment, { at, outcome,
  // next }, or null before a first build: read again only once the file has changed, so that a
  // builder with nothing to do and a monitor can ask each second without reading a record that
  // holds every post.
  const last = () => {
    const stat = statOf(RECORD);
    if (stat === undefined) return null;
    const mark = `${stat.ino}:${stat.size}:${stat.mtimeMs}`;
    if (seen?.mark !== mark) {
      const read = record();
      seen = { mark, last: read && { at: read.at ?? null, outcome: read.outcome ?? null, next: read.next ?? null } };
    }
    return seen.last;
  };
  return {
    // A request written during a build stays for one more; many are one, which stands as the first
    // made it, so that its file says since when a build is asked for. Whoever finds one there wrote
    // what the build is to bring before it looked, and the builder reads the source after it has
    // taken the request, so that nothing is missed.
    request: () => {
      mkdirSync(folder, { recursive: true });
      try {
        writeFileSync(place(REQUEST), '', { flag: 'wx' });
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    },
    requested: () => existsSync(place(REQUEST)),
    takeRequest: () => rmSync(place(REQUEST), { force: true }),

    record,
    last,
    // When the last build was recorded, or null before a first.
    recordAt: () => last()?.at ?? null,
    // With the words of each reason in it, for another version to read (refusals.js).
    writeRecord: (record) => whole(RECORD, `${JSON.stringify(record, carryingWords, 2)}\n`),

    confirm: (code) => whole(CONFIRMED, `${code}\n`),
    // Holds for the next build alone, whatever that build finds (ADR 0028).
    takeConfirmed: () => {
      if (!existsSync(place(CONFIRMED))) return null;
      const code = readFileSync(place(CONFIRMED), 'utf8').trim();
      rmSync(place(CONFIRMED));
      return code;
    },

    // Each Admin's yes to a data source's run held back, which the service writes, as what it
    // removes, { posts, dated, rows }, as the build's deletion guard takes it (src/granted.js), with
    // the source commit it was written for, null until the service knows it: a file of its own for
    // each, so that a second yes for a source adds to the one a build has not spent, and neither
    // hand ever rewrites a file the other may be reading or removing. The service writes a yes
    // before the commit it is for, and takes it back where that commit fails or changes nothing;
    // it leaves it once the commit is known, and a build that has read that commit spends the yes,
    // or writes what is left of it, `grantLeft`, with the commit it has read, where some of the removal
    // is still to be made (ADR 0028). `grant` gives the yes's ID.
    grant: (name, granted) => {
      const id = randomBytes(8).toString('hex');
      whole(join(GRANTED, `${name}.${id}.json`), `${JSON.stringify({ ...granted, commit: null })}\n`);
      return id;
    },
    grantCommitted: (name, id, commit) => {
      const file = place(join(GRANTED, `${name}.${id}.json`));
      if (!existsSync(file)) return;
      const granted = grantedOf(JSON.parse(readFileSync(file, 'utf8')));
      if (granted !== null) whole(join(GRANTED, `${name}.${id}.json`), `${JSON.stringify({ ...granted, commit })}\n`);
    },
    grantLeft: (name, id, commit, left) => whole(join(GRANTED, `${name}.${id}.json`), `${JSON.stringify({ ...left, commit })}\n`),
    // Each yes not spent yet, { name, id, commit, posts, dated, rows }, by the source's name and ID.
    grants: () => {
      const folder = place(GRANTED);
      if (!existsSync(folder)) return [];
      const held = [];
      for (const file of readdirSync(folder).filter((one) => /^[a-z0-9-]+\.[0-9a-f]+\.json$/.test(one)).sort()) {
        const [name, id] = file.split('.');
        try {
          const read = JSON.parse(readFileSync(join(folder, file), 'utf8'));
          const granted = grantedOf(read);
          if (granted !== null) held.push({ name, id, commit: typeof read.commit === 'string' ? read.commit : null, ...granted });
        } catch {
          // One gone since the folder was read, or written by another hand, says nothing.
        }
      }
      return held;
    },
    ungrant: (name, id) => rmSync(place(join(GRANTED, `${name}.${id}.json`)), { force: true }),
    // Each yes carried over to the identity a purge gave its commit, `renamed`, { [old]: new, or null
    // where it went }, as the service tells it, without which no build would find the commit and spend
    // it; one whose commit went is taken back, so that the guard asks rather than lets anything
    // through. A build passes over a yes whose commit it does not hold, so that neither hand writes
    // one the other does.
    grantsRenamed(renamed) {
      for (const { name, id, commit, ...granted } of this.grants()) {
        if (commit === null || !Object.hasOwn(renamed, commit)) continue;
        if (renamed[commit] === null) this.ungrant(name, id);
        else this.grantLeft(name, id, renamed[commit], granted);
      }
    },

    // The source commit the content repository is made from, which a build notes just before it
    // commits there, and before the release is made: the release's own, but where that build then
    // failed, or was killed, and the site shows an earlier one. The deletion guard counts by the
    // content repository, so the service counts a data source's run by both (ADR 0028). Null before
    // a first.
    noteContent: (commit) => whole(CONTENT, `${commit}\n`),
    contentSource: () => {
      try {
        return readFileSync(place(CONTENT), 'utf8').trim() || null;
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    },

    // When each data source last succeeded, as the service keeps it, { <name>: <moment> }, which the
    // service writes after each success, and which a build hands the site's build, so that a
    // template can say how new a source's data is (ADR 0079); {} before a first.
    writeSuccesses: (successes) => whole(SUCCESSES, `${JSON.stringify(successes)}\n`),
    successes: () => {
      try {
        const read = JSON.parse(readFileSync(place(SUCCESSES), 'utf8'));
        return read !== null && typeof read === 'object' && !Array.isArray(read) ? read : {};
      } catch {
        return {};
      }
    },

    log: (line) => {
      mkdirSync(folder, { recursive: true });
      appendFileSync(place(LOG), `${JSON.stringify(line)}\n`);
    },
    // The build log without each line `names(line)` says names what a purge took, its text.
    scrubLog: (names) => {
      if (!existsSync(place(LOG))) return;
      const lines = readFileSync(place(LOG), 'utf8').split('\n').filter((line) => line !== '' && !names(line));
      whole(LOG, lines.map((line) => `${line}\n`).join(''));
    },

    // A purge holds the builds back while it runs, and waits for one that runs to end: each says
    // so first and then looks at the other, so that one of them always sees the other. An export
    // holds them as a purge does, its mark saying whose it is, `by`, so that a later one can tell
    // a mark left by an export that was stopped (src/archive/volumes.js); a purge's says nothing.
    holdBuilds: (by = '') => whole(PURGING, by),
    // Holds the builds back by the mark `by` where no mark holds them yet, at once, so that of two
    // that would hold them, a purge and a collection, one alone does; gives whether it did.
    takeBuilds: (by = '') => {
      mkdirSync(folder, { recursive: true });
      try {
        writeFileSync(place(PURGING), by, { flag: 'wx' });
        return true;
      } catch (error) {
        if (error.code === 'EEXIST') return false;
        throw error;
      }
    },
    releaseBuilds: () => rmSync(place(PURGING), { force: true }),
    // Lets the builds go where the mark that holds them still says `mark`, as it was read, and gives
    // whether it did, so that a mark another took over in between stays (src/mark-file.js).
    releaseBuildsIf: (mark) => removeMarkIf(place(PURGING), mark),
    buildsHeld: () => existsSync(place(PURGING)),
    // What the mark that holds the builds back says, or null where none does.
    buildsHeldBy: () => {
      try {
        return readFileSync(place(PURGING), 'utf8');
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    },
    // An update has a claim on the builds until `release()` is called on what this gives, or this
    // process is gone: from before it holds what people save until the new version's first build is
    // made, no purge begins and no other collection holds the builds (src/trial/claim.js). It says so
    // first and then looks at the mark, as a purge and a collection take the mark first and then ask
    // isUpdating(), so that one of them always sees the other.
    beginUpdate: () => {
      mkdirSync(folder, { recursive: true });
      return lockFile(place(UPDATING_LOCK));
    },
    isUpdating: () => isLocked(place(UPDATING_LOCK)),
    // The builder says that it builds, or that it does not: locked before the mark is there, and until
    // it is gone, so that a mark with no lock is always one left behind.
    building: (now) => {
      if (now) {
        mkdirSync(folder, { recursive: true });
        lock ??= lockFile(place(BUILDING_LOCK));
        whole(BUILDING, '');
        return;
      }
      rmSync(place(BUILDING), { force: true });
      lock?.release();
      lock = null;
    },
    // Whether a build runs: its mark is there, and its builder has not gone, as where it was killed,
    // which leaves the mark until its next start. Of a builder of an earlier release, which locks
    // nothing and says so by what it noted as it started, the mark is all there is to go by.
    isBuilding: () => existsSync(place(BUILDING)) && (isLocked(place(BUILDING_LOCK)) || !started().includes(LOCKS)),
    // The builder says which source commit the build under way has read, in the mark that says it
    // builds, so that the one never outlives the other: a build that fails takes both away, and so
    // does the builder's next start after one that was killed. It says so again where it reads the
    // source again, and nothing where no mark stands. The mark goes on saying when the build began,
    // by its file's time.
    buildingFrom: (commit) => {
      const began = statOf(BUILDING)?.mtime;
      if (began !== undefined) whole(BUILDING, commit, began);
    },
    // The builder notes, as it starts, how long it waits for a command of a build, `limit`, in ms,
    // which is its own setting, for the service to tell a build that takes too long by, that it locks
    // each build it makes, and of which version it is.
    noteStart: (limit, version) => whole(STARTED, `${limit}\n${LOCKS}\n${VERSION}${version}\n`),
    // Whether the builder that started last is of the version `version`, and has built since: so the site
    // runs that version, and an update to it has come as far as it looks for (ADR 0013).
    builtBy: (version) => started().includes(`${VERSION}${version}`) && Date.parse(last()?.at) >= madeAt(STARTED),
    // Since when, in ms, a build is asked for, one runs and the builds are held back, each null
    // where it is not so; when the builder started, null where it has not said; and how long it
    // waits for a command of a build (service/status-address.js).
    since: () => {
      const limit = Number(started()[0]);
      return { asked: madeAt(REQUEST), building: madeAt(BUILDING), held: madeAt(PURGING), started: madeAt(STARTED), limit: limit > 0 ? limit : commandTimeLimit({}) };
    },
    // What the builds not over yet bring to the site, in the order they come: the source commit the
    // one under way has read, and null, for the source as it stands, where one is asked for or the
    // one under way does not say what it has read; none where neither is so. The request is looked
    // for first, since the builder marks that it builds before it takes the request, so that no
    // build is missed between the two.
    coming: () => {
      const asked = existsSync(place(REQUEST));
      let from = null;
      try {
        from = readFileSync(place(BUILDING), 'utf8').trim();
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      return [...(from ? [from] : []), ...(asked || from === '' ? [null] : [])];
    },
    // When the last purge was done, which the purge's program notes while it still holds the
    // builds, so that a collection of the site's parts tells a release in use built before it,
    // which may hold what it took (ADR 0099); null before a first.
    notePurged: (at) => whole(PURGED, `${at}\n`),
    purgedAt: () => {
      try {
        return readFileSync(place(PURGED), 'utf8').trim() || null;
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    },
  };
}
