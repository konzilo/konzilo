// Who pushed each save of the source repository, as the service has learnt it (ADR 0074), kept in
// the service's data, so that a save keeps its account when Forgejo no longer has it, as after the
// account is deleted, when Forgejo drops the pusher's own copy of each entry of the repository's
// feed, and across a restart, after which only what is new is asked of the feed. Each save's
// commit with the login, the name and the moment of the push that brought it, learnt from the feed
// as the builder learns it (build/pushers.js), whoever first brought a commit being who pushed it;
// a save a purge rewrote with the push the record of purges carried over (ADR 0078); and a save
// whose identity a purge changed with what was kept of it before, where the record of purges
// names none, as of an account Forgejo no longer had when the purge read its feed. What a commit
// says of its author or committer names no one (ADR 0008).

// Each save's push, by its commit: `login` and `name` null where Forgejo had no record of its
// account, `at` the push's moment, or null with no account; `source` what said so: `feed`, the
// repository's feed; `purges`, the record of purges; or `carried`, what was kept of the save before
// a purge changed its identity. And the last event of the feed learnt, in a row of its own.
export const PUSHES_STEP = `CREATE TABLE push (
     sha TEXT PRIMARY KEY,
     login TEXT,
     name TEXT,
     at TEXT,
     source TEXT NOT NULL
   ) STRICT;
   CREATE TABLE push_feed (id INTEGER PRIMARY KEY CHECK (id = 1), last INTEGER NOT NULL) STRICT;`;

const COMMIT = /^[0-9a-f]{4,64}$/;

// `store`: the service's data, as store.js opens it. Gives { last(), learnt(pushes, last),
// fromPurges(pushes), carryOver(renamed), of(shas) }: `last` the id of the last event of the feed
// learnt, 0 before the first; `learnt` keeps what the feed said, { [sha]: { login, name, at } }, a
// commit already kept keeping its push, and the last event learnt, in one; `fromPurges` keeps the
// pushes the record of purges carried over, { [sha]: { login, name, at } or null }, over what the
// feed said, but a null over nothing kept from before the purge; `carryOver` gives each save a
// purge rewrote, { [old sha]: new sha, or null where it went }, what was kept of it before, over
// whatever is kept of its new identity but an account the record of purges names, and forgets the
// old; so that, whichever comes first, an account the record of purges names stands first, then
// what was kept of a save before a purge, then the record's word that it names none, then the
// feed's; and `of` gives what is kept of each
// of `shas`, { [sha]: { login, name, at } or null }, a commit with none kept left out.
export function pushRecord(store) {
  const lastOf = store.prepare('SELECT last FROM push_feed WHERE id = 1');
  const keepLast = store.prepare('INSERT INTO push_feed (id, last) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET last = MAX(last, excluded.last)');
  const fromFeed = store.prepare("INSERT OR IGNORE INTO push (sha, login, name, at, source) VALUES (?, ?, ?, ?, 'feed')");
  const fromRecord = store.prepare(`INSERT INTO push (sha, login, name, at, source) VALUES (?, ?, ?, ?, 'purges')
    ON CONFLICT (sha) DO UPDATE SET login = excluded.login, name = excluded.name, at = excluded.at, source = excluded.source
    WHERE excluded.login IS NOT NULL OR push.source <> 'carried'`);
  const carried = store.prepare(`INSERT INTO push (sha, login, name, at, source)
    SELECT ?, login, name, at, 'carried' FROM push WHERE sha = ? AND login IS NOT NULL
    ON CONFLICT (sha) DO UPDATE SET login = excluded.login, name = excluded.name, at = excluded.at, source = excluded.source
    WHERE push.source <> 'purges' OR push.login IS NULL`);
  const forget = store.prepare('DELETE FROM push WHERE sha = ?');
  const kept = store.prepare('SELECT sha, login, name, at FROM push WHERE sha IN (SELECT value FROM json_each(?))');
  const pushOf = ({ login, name, at }) => (login === null ? null : { login, name: name ?? login, at });

  return {
    last: () => Number(lastOf.get()?.last ?? 0),
    learnt(pushes, last) {
      store.inOne(() => {
        for (const [sha, { login, name, at }] of Object.entries(pushes)) fromFeed.run(sha, login, name, at);
        keepLast.run(last);
      });
    },
    fromPurges(pushes) {
      store.inOne(() => {
        for (const [sha, push] of Object.entries(pushes)) fromRecord.run(sha, push?.login ?? null, push?.name ?? null, push?.at ?? null);
      });
    },
    carryOver(renamed) {
      store.inOne(() => {
        for (const [old, now] of Object.entries(renamed)) {
          if (!COMMIT.test(old) || (now !== null && !COMMIT.test(now ?? ''))) continue;
          if (now !== null && now !== old) carried.run(now, old);
          if (now !== old) forget.run(old);
        }
      });
    },
    of(shas) {
      return Object.fromEntries(kept.all(JSON.stringify(shas)).map((row) => [row.sha, pushOf(row)]));
    },
  };
}
