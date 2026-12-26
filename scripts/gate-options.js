// What the gate is asked to do, from the options it is given (scripts/gate.js), with no reading of
// its own. The Linux part runs in every gate but a short check, on this machine, as the workflow
// `Linux` runs it (scripts/linux.sh), unless `--linux-by-workflow` says that the workflow runs on
// the commit, so that no gate passes a commit with neither (ADR 0010).

export const OPTIONS = ['--whole', '--release', '--checks', '--short', '--linux', '--linux-by-workflow'];

const or = (words) => `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`;

// The gate's options in `given`: { short, linux, usage }. `short` is the acceptance files a short
// check runs, or null; `linux` is 'here' where the gate runs the Linux part itself, 'workflow'
// where it is left to the workflow, and null for a short check, which runs no checks; `usage` is
// what is wrong with the options, or null. `--linux` says the default outright.
export function optionsOf(given) {
  const bare = (arg) => arg.replace(/^\.\//, '');
  const short = given.includes('--short') ? given.filter((arg) => !arg.startsWith('--')).map(bare) : null;
  const unknown = given.filter((option) => !OPTIONS.includes(option) && !short?.includes(bare(option)));
  const wrong = (usage) => ({ short, linux: null, usage });
  if (unknown.length > 0) return wrong(`no option ${unknown.join(', ')}: ${or(OPTIONS)}`);
  if (short && short.length === 0) return wrong('--short names the acceptance files it runs');
  const asked = ['--linux', '--linux-by-workflow'].filter((option) => given.includes(option));
  if (short && asked.length > 0) return wrong(`--short runs no checks, so no ${asked.join(' or ')}`);
  if (asked.length > 1) return wrong('--linux runs the Linux part here, and --linux-by-workflow leaves it to the workflow: one of them');
  return { short, linux: short ? null : asked.includes('--linux-by-workflow') ? 'workflow' : 'here', usage: null };
}

// What a gate given `given` is, on a commit whose message begins with `subject`: { mode, release }.
// `mode` is 'short', 'checks', 'whole', 'release' or 'gate', by which it chooses its files, what it
// was asked for going before what the commit is, so that `--whole` keeps no pass on a release's
// commit either; `release` says whether it is a release's gate, by that message or by `--release`.
export function modeOf(given, subject) {
  const release = given.includes('--release') || /^Release \d+\.\d+\.\d+/.test(subject);
  const asked = ['short', 'checks', 'whole'].find((mode) => given.includes(`--${mode}`));
  return { mode: asked ?? (release ? 'release' : 'gate'), release };
}

// Where a gate's Linux part ran, as its last line says it, `commit` the commit gated.
export const linuxSaid = (linux, commit) => (linux === 'here'
  ? 'in Linux here, as the workflow `Linux` runs it'
  : `not in Linux here, by --linux-by-workflow: a merge rests on the workflow \`Linux\` green on ${commit}`);
