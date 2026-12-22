// Whether people may have saved on a server's site since a moment at which nothing of it ran, such
// as when bringing the previous version back stopped the new one (stopped-update.js). All that is
// saved comes through the web server, `web`, which alone has ports of the server's own, so only a
// site whose web server has been up since may hold what somebody saved. Docker starts Forgejo again
// by itself as the server restarts, where a restore was stopped with Forgejo alone up, and nobody
// saves through that. Taking a backup in removes the web server's container and the volume of its
// data together, so that where the volume is there without the container, somebody took the site
// down by hand, whatever ran before. Where it cannot be told, the site counts as one that has run.

// Whether a container in the state `State`, as `docker compose ps` gives it, is up, or was a moment
// ago, whatever its health.
const isUp = ({ State }) => !['exited', 'created', 'dead'].includes(State);

// What a restore starts by itself, Forgejo and the purge's program, with no web server beside it.
const OF_A_RESTORE = ['forgejo', 'forgejo-init', 'purge'];

const LIST = new Intl.ListFormat('en-GB', { type: 'conjunction' });

const untold = (why) => `whether the site has run since cannot be told: ${why}`;

// Why people may have saved on the site since `since`, a moment, a phrase that begins with a small
// letter, or null where nobody can have: `look()` gives the project's containers, as containersIn()
// gives them (up.js), `startedAt(container)` when Docker last started one, its year 1 where it
// never did, and `keptData()` whether the volume of the web server's data is there.
export function openedSince({ look, since, startedAt, keptData }) {
  try {
    const containers = look();
    const web = containers.filter(({ Service }) => Service === 'web');
    if (web.some(isUp)) return 'the site runs now';
    if (web.length === 0) {
      const others = containers.filter((one) => isUp(one) && !OF_A_RESTORE.includes(one.Service)).map(({ Service }) => Service);
      if (others.length > 0) return untold(`its web server has no container, though ${LIST.format(others)} ${others.length === 1 ? 'runs' : 'run'}`);
      return keptData() ? untold('the container of its web server has been removed') : null;
    }
    if (Number.isNaN(Date.parse(since))) return untold('the update\'s mark does not say when it was stopped');
    const started = web.map((one) => Date.parse(startedAt(one)));
    if (started.some(Number.isNaN)) return untold('Docker does not say when its web server was started');
    return started.some((at) => at >= Date.parse(since)) ? 'the site has run since' : null;
  } catch (error) {
    return untold(error.message.replace(/^docker \S+ failed \(\d+\): /, ''));
  }
}
