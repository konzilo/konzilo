// Whether people may have saved on a server's site since bringing the previous version back stopped
// the new one, after which nothing of it ran (stopped-update.js). All that people save comes through
// the web server, `web`, which alone has ports of the server's own, so only a site whose web server
// has been up since may hold what somebody saved. Docker starts Forgejo again by itself as the server
// restarts, where a restore was stopped with Forgejo alone up, and nobody saves through that. It is
// told by the web server's own containers, each its ID and when Docker last started it, as they were
// once the site was stopped against as they are: the same one, started no more, has not been up, and
// no clock is asked, which may have been set meanwhile. One made since says nothing of the one it took
// the place of. Taking a backup in removes the web server's container and the volume of its data
// together, so that where the volume is there without the container, somebody took the site down by
// hand, whatever ran before. Where it cannot be told, the site counts as one that has run.

import { lastWords } from './refusals.js';

// Whether a container in the state `State`, as `docker compose ps` gives it, is up, or was a moment
// ago, whatever its health.
const isUp = ({ State }) => !['exited', 'created', 'dead'].includes(State);
const isWeb = ({ Service }) => Service === 'web';

// Whether the site runs, by the project's containers, `containers`: whether its web server is up, since
// a restore leaves Forgejo up alone, for the person to start the rest.
export const siteRuns = (containers) => containers.some((one) => isWeb(one) && isUp(one));
// Whether the purge's program runs, without which no purge that holds the site's builds ends.
export const purgesRun = (containers) => containers.some((one) => one.Service === 'purge' && isUp(one));

// What a restore starts by itself, Forgejo and the purge's program, with no web server beside it.
const OF_A_RESTORE = ['forgejo', 'forgejo-init', 'forgejo-secrets', 'purge'];

const LIST = new Intl.ListFormat('en-GB', { type: 'conjunction' });

// That it has run, or that whether it has cannot be told, and `why`.
const opened = (why) => ({ told: true, why });
const untold = (why) => ({ told: false, why });

// How the web server stands once the site is stopped, for the update's mark: each container of it,
// { id, startedAt }, but one that is up all the same, as where a person started it meanwhile.
// `look()` gives the project's containers, as containersIn() gives them (up.js), and
// `startedAt(container)` when Docker last started one, its year 1 where it never did.
export const webStopped = ({ look, startedAt }) => look().filter((one) => isWeb(one) && !isUp(one)).map((one) => ({ id: one.ID, startedAt: startedAt(one) }));

// Whether people may have saved on the site since its web server stood as `stopped`, what
// webStopped() gave then, or null where the mark holds nothing of it: null where nobody can have,
// else { told, why }, `told` whether that is told, since the site has run, or cannot be, and `why` a
// phrase of the site as "it", which says which it is no more. `look` and `startedAt` as
// webStopped() takes them, and `keptData()` whether the volume of the web server's data is there.
export function openedSince({ look, stopped, startedAt, keptData }) {
  try {
    const containers = look();
    const web = containers.filter(isWeb);
    if (web.some(isUp)) return opened('it runs now');
    if (web.length === 0) {
      const others = containers.filter((one) => isUp(one) && !OF_A_RESTORE.includes(one.Service)).map(({ Service }) => Service);
      if (others.length > 0) return untold(`its web server has no container, though ${LIST.format(others)} ${others.length === 1 ? 'runs' : 'run'}`);
      return keptData() ? untold('the container of its web server has been removed') : null;
    }
    if (!Array.isArray(stopped)) return untold('the update\'s mark does not say how the site\'s web server stood when the new version was stopped');
    const now = web.map((one) => ({ id: one.ID, startedAt: startedAt(one) }));
    if (now.some((one) => Number.isNaN(Date.parse(one.startedAt)))) return untold('Docker does not say when its web server was started');
    const others = now.filter((one) => !stopped.some(({ id, startedAt: at }) => id === one.id && at === one.startedAt));
    if (others.length === 0) return null;
    return others.some((one) => Date.parse(one.startedAt) > 0) ? opened('it has run since the new version was stopped') : untold('the container of its web server has been made anew');
  } catch (error) {
    return untold(lastWords(error).replace(/\.$/, ''));
  }
}
