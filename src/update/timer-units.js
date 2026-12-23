// What the install line leaves on a server for its update timer, which no update renews (ADR 0013):
// the timer's units and Konzilo's command, the launcher, on a Node of its own. That Node runs the
// launcher alone, which asks no address on a server whose release is in the store: a release runs
// on the Node of its own images, which each update renews. Each says what it is to the release it
// starts, which tells by it whether the line is to be run again.

import { compareVersions } from '../launcher/pick.js';

// The form of the timer's units, as compose/konzilo-install.sh writes it into them: raised by one
// with each change of them that a server set up before it is to have.
export const UNITS = 1;

// Each said to whoever runs the server, `release` the one in use, `node` the launcher's Node.
const LINE_AGAIN = 'run the install line again on the server, which renews what an update does not, and leaves the site\'s files, its data and its settings as they are';
export const unitsBehind = (release) => `the update timer's units are older than Konzilo ${release} wants them: ${LINE_AGAIN}`;
export const nodeBehind = (release, node) => `Konzilo's command starts on Node ${node}, and Konzilo ${release} runs on ${process.versions.node}: ${LINE_AGAIN}`;

// What of the line's is behind this release, by the environment `env` its command got: `units`,
// whether the units are of an earlier form, and `node`, the launcher's Node where it is older than
// this release's own, or null; neither where the environment says nothing of it, as the units say
// their form to the timer's runs alone.
export function behind(env) {
  const node = env.KONZILO_LAUNCHER_NODE;
  return {
    units: Number(env.KONZILO_TIMER_UNITS) < UNITS,
    node: node && compareVersions(node, process.versions.node) < 0 ? node : null,
  };
}
