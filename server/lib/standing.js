// Holds back a test that stands on one that did not pass (server/site.test.js), so that a red is
// followed by no red of its own making, and by no work that could prove nothing: a server
// installed, names moved, certificates taken.

// A test as `test` takes one, a name, options and its work, whose options name it as `key` in
// `tests`, an account of each test by its key, { on }, the keys of those it stands on, each told
// before it. Where one of them failed, or was skipped, the test is skipped, none of its work done,
// with a reason that names it, and what it was skipped for in turn. Any other test runs. A test
// counts as failed from its start until it passes, so that one its timeout ended, whose work may go
// on, holds back what stands on it too.
export function standing(test, tests) {
  // How each test ended, by its key: `passed`, `failed` or `skipped`, and, of a skipped one, the
  // failed one it was `since`.
  const ended = new Map();
  const heldBack = (key) => {
    for (const under of tests[key].on) {
      const { how, since } = ended.get(under) ?? { how: 'skipped' };
      if (how === 'failed') return { reason: `it stands on ${under}, which failed`, since: under };
      if (how === 'skipped') return { reason: `it stands on ${under}, which was skipped${since ? ` since ${since} failed` : ''}`, since };
    }
    return null;
  };
  return (name, options, work) => {
    const { key } = options;
    if (!Object.hasOwn(tests, key)) throw new Error(`the account of the tests holds no ${key}, which the test "${name}" is said to be`);
    return test(name, options, async (context) => {
      const held = heldBack(key);
      if (held) {
        ended.set(key, { how: 'skipped', since: held.since });
        context.skip(held.reason);
        return;
      }
      ended.set(key, { how: 'failed' });
      await work(context);
      ended.set(key, { how: 'passed' });
    });
  };
}
