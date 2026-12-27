// Which commits the files of the source repository are from, in a history that may hold merges. The role
// check (bin/konzilo-intake.js, ADR 0008) and the store of the site's design (design/store.js, ADR 0100)
// both go by it, over a history each has read in its own way.
//
// A file is from the commit that last changed it. A commit with one parent has changed the files it has
// otherwise than that parent. Git says of no merge which files it changed, though whoever makes one may
// write anything into it, or take the older of two versions. So a merge has changed each file it does not
// hold as a merge that nobody touched would: the file as the one side that changed it left it, since the
// two sides parted. A file that is so is from that side, and one that is alike on both sides is from both:
// from each commit that last changed it on either.

/**
 * @param {{ sha: string, parents: string[], changed: Iterable<string> }[]} listed Every commit of the
 *   history, in any order, each with the files it changed, which no one asks of a merge. A parent that is
 *   not among them has nothing before it, and is from where the history was read.
 * @param {string} head The newest.
 * @param {(pairs: [string | null, string][]) => Set<string>[]} differences The files in which the commits
 *   of each pair differ, null for a commit that holds none. Only what a merge asks of is asked.
 */
export function fileHistory(listed, head, differences) {
  const given = new Map(listed.map((commit) => [commit.sha, commit]));
  const commits = childrenFirst(given, head);
  const place = new Map(commits.map(({ sha }, at) => [sha, at]));

  // The newest commits both `one` and `other` stand on: where two sides parted.
  const partedAt = (one, other) => {
    const reached = new Map([[one, 1]]);
    reached.set(other, (reached.get(other) ?? 0) | 2);
    // The commits still to look at, but for those behind one found already.
    const open = new Set(reached.keys());
    const behind = new Set();
    const found = [];
    for (let at = Math.min(place.get(one), place.get(other)); open.size > 0; at += 1) {
      const { sha, parents } = commits[at];
      if (!reached.has(sha)) continue;
      open.delete(sha);
      const both = reached.get(sha) === 3;
      if (both && !behind.has(sha)) found.push(sha);
      for (const parent of parents) {
        reached.set(parent, reached.get(parent) | reached.get(sha));
        if (both) behind.add(parent);
        if (behind.has(parent)) open.delete(parent);
        else open.add(parent);
      }
    }
    return found;
  };

  // What each merge changed itself, `changed`, and the files each of its sides holds otherwise, `apart`.
  const merges = commits.filter(({ parents }) => parents.length > 1);
  const apart = differences(merges.flatMap(({ sha, parents }) => parents.map((parent) => [parent, sha])));
  const asked = [];
  for (const merge of merges) {
    merge.apart = apart.splice(0, merge.parents.length);
    const [one, other] = merge.apart;
    // More than two sides at once nobody makes for a site, so no more is let through of one than is alike.
    if (merge.parents.length > 2) merge.changed = new Set(merge.apart.flatMap((paths) => [...paths]));
    else merge.changed = new Set([...one].filter((path) => other.has(path)));
    const taken = merge.apart.map((paths) => [...paths].filter((path) => !merge.changed.has(path)));
    if (taken.every((paths) => paths.length === 0)) continue;
    const from = partedAt(...merge.parents);
    taken.forEach((paths, side) => {
      if (paths.length > 0) for (const base of from.length === 0 ? [null] : from) asked.push({ merge, paths, pair: [base, merge.parents[side]] });
    });
  }
  // The side whose version did not come along must be as it was where the two parted, wherever that was.
  const since = differences(asked.map(({ pair }) => pair));
  asked.forEach(({ merge, paths }, at) => {
    for (const path of paths) if (since[at].has(path)) merge.changed.add(path);
  });

  return {
    /** Every commit, each before those it stands on: { sha, parents, changed, apart }, `apart` of a merge. */
    commits,
    /** How many commits of the history are newer than the commit `sha`, or undefined for one not in it. */
    age: (sha) => place.get(sha),

    /**
     * The commits each of the files `paths` is from, as the commit `from` holds it, newest first: one but
     * where the two sides of a merge are alike, and none for a file no commit has changed.
     * @param {string} from
     * @param {Iterable<string>} paths
     * @param {object} [options]
     * @param {(sha: string, path: string) => boolean} [options.passes] Whether a commit's change of a file is
     *   none of its own, so that the file is from whichever changed it before.
     * @param {(commit: object) => Iterable<string>} [options.covers] The files a commit counts for though it
     *   left them as they were.
     * @returns {Map<string, string[]>}
     */
    from(from, paths, { passes = () => false, covers = () => [] } = {}) {
      const found = new Map([...paths].map((path) => [path, []]));
      // The files still sought at each commit.
      const sought = new Map([[from, new Set(found.keys())]]);
      const seekAt = (sha, wanted) => {
        if (wanted.size === 0) return;
        if (sought.has(sha)) for (const path of wanted) sought.get(sha).add(path);
        else sought.set(sha, wanted);
      };
      for (let at = place.get(from) ?? commits.length; at < commits.length && sought.size > 0; at += 1) {
        const commit = commits[at];
        const wanted = sought.get(commit.sha);
        if (wanted === undefined) continue;
        sought.delete(commit.sha);
        const settle = (path) => {
          if (wanted.delete(path)) found.get(path).push(commit.sha);
        };
        for (const path of commit.changed) if (wanted.has(path) && !passes(commit.sha, path)) settle(path);
        for (const path of covers(commit)) settle(path);
        if (commit.parents.length === 1) seekAt(commit.parents[0], wanted);
        else commit.parents.forEach((parent, side) => seekAt(parent, new Set([...wanted].filter((path) => !commit.apart[side].has(path)))));
      }
      return found;
    },

    /**
     * Whether the commit `to` is `from`, or stands on it with no commit between that changed a file of which
     * `about(path)` is true.
     */
    quietBetween(from, to, about) {
      if (!place.has(from) || !place.has(to)) return false;
      const before = new Set([from]);
      const open = new Set([to]);
      open.delete(from);
      let met = from === to;
      for (let at = place.get(to); open.size > 0 && at < commits.length; at += 1) {
        const { sha, parents, changed } = commits[at];
        if (open.delete(sha)) {
          for (const path of changed) if (about(path)) return false;
          for (const parent of parents) {
            met ||= parent === from;
            if (!before.has(parent)) open.add(parent);
          }
        } else if (before.has(sha)) {
          for (const parent of parents) {
            before.add(parent);
            open.delete(parent);
          }
        }
      }
      return met;
    },
  };
}

// The commits `head` stands on, itself first, each before its parents. The order goes by the parents alone,
// since anyone may write a commit's date.
function childrenFirst(given, head) {
  const done = new Set();
  const order = [];
  const stack = [{ sha: head, next: 0 }];
  const seen = new Set([head]);
  while (stack.length > 0) {
    const last = stack.at(-1);
    const parents = given.get(last.sha)?.parents ?? [];
    if (last.next < parents.length) {
      const parent = parents[last.next];
      last.next += 1;
      if (!seen.has(parent)) {
        seen.add(parent);
        stack.push({ sha: parent, next: 0 });
      }
      continue;
    }
    stack.pop();
    if (done.has(last.sha)) continue;
    done.add(last.sha);
    order.push({ changed: [], ...given.get(last.sha), sha: last.sha, parents });
  }
  return order.reverse();
}
