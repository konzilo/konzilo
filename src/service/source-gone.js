// What a data source's run takes off the site, counted by what the site shows, by what the content
// repository holds where that is something else, and by what each build not over yet brings to it (ADR
// 0028). A run is written, or held back for an Admin, before anyone knows how a build under way ends:
// it may go live, and the build after it then removes from what it brought, or it may fail, and the
// site stays as it is. So the run is counted against each, and an Admin is asked where any of the
// counts says that most goes. It reads values, and reaches nothing.

import { mostOf } from './source-writes.js';

// `shown`: the posts or the rows, by key, the site shows, and then those the content repository
// holds and each such build brings, in the order of the builds; one that may publish fewer than it
// has read has a count for each, the fewest first. `stays(key)`: whether the source still gives it
// once the run is written. `granted(key)`: whether an Admin has said yes to removing it, so that it
// counts neither among what goes nor among what there is. A build may leave what the source took
// away before it on the site, as while the removal waits for Forgejo to name its push, so what is
// gone of an earlier one of `shown` counts as gone of each later one too.
//
// Gives { gone, total }, the keys gone of how many, by the last count that says most goes, which holds
// all that is gone by those before it, so that a yes to it covers them; or, where none does, by what
// the site shows.
export function goneOf(shown, { stays, granted }) {
  const gone = new Set();
  const counts = shown.map((keys) => {
    const left = new Set(keys.filter(stays));
    for (const key of keys) if (!left.has(key) && !granted(key)) gone.add(key);
    return { gone: [...gone], total: gone.size + left.size };
  });
  return counts.findLast(({ gone: { length }, total }) => mostOf(length, total)) ?? counts[0];
}
