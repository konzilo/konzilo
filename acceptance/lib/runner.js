// The live preview's runner, as a suite that runs the real gate before a small site of its own
// has it: nothing to read, a timeline of now and the moments in `timeline`, each one's
// `{ at, posts }`, no source file asked for as its post, the posts in `waiting` waiting off it, every page built from what `built` holds at its path, as the real runner's
// at() gives it, or from nothing, at every moment, the 404 page from `notFound`, every draft
// taken, with no address, so that no page is known as a pane's, and a saved post's page from what `posts` holds by its source file, as
// the real runner's postPage() gives it, or none. The content folder shows whichever moment it
// was last told to, which `shown` lists in turn, and is of the version `versionNow()` gives beside
// the moment. tests/preview-runner.test.js holds it to the real
// runner's calls, all of which the gate may make.
export const runnerStandIn = ({ built = {}, posts = {}, notFound = null, timeline = [], waiting = [], shown = [], versionNow = () => '' } = {}) => {
  // A dev server starts showing now.
  let held = 'now';
  const versionAt = (moment) => `version-${moment ?? 'now'}${versionNow()}`;
  return {
    problem: () => null,
    take: async () => ({ address: null, refusals: [], moment: null }),
    refresh: async () => null,
    timeline: () => [{ at: null, posts: [] }, ...timeline],
    waiting: () => waiting,
    moment: (asked) => (Number.isNaN(Date.parse(asked)) ? null : timeline.filter(({ at }) => at <= asked).at(-1)?.at ?? null),
    coming: () => null,
    prepare: async (moment) => versionAt(moment),
    version: versionAt,
    shows: (moment) => held === (moment ?? 'now'),
    show: async (moment) => {
      const changed = held !== (moment ?? 'now');
      held = moment ?? 'now';
      shown.push(moment);
      return { changed };
    },
    at: (path) => built[path] ?? null,
    notFoundAt: () => notFound,
    pane: async () => null,
    postPage: async (file) => posts[file] ?? null,
  };
};
