// Whether a release stands on a server (ADR 0013): each service its Compose files start has a
// container, made of the image they name, which runs, healthy where it has a check, or is done where
// it runs once; and, where the site's files moved, the programs that read them as they start were
// made since. By it an update that was stopped before it had passed is told to have come up all the
// same, or what of it did not.

// The containers of a project, as `docker compose ps --all --format json` gives them in `listed`, a
// line each or a list a line.
export const containersIn = (listed) => listed.split('\n').filter(Boolean).flatMap((line) => [JSON.parse(line)].flat());

// When `container` was made, in ms, from its `CreatedAt`, such as `2026-12-21 16:22:40 +0100 CET`,
// or NaN where that says none.
function madeAt({ CreatedAt }) {
  const [, date, time, hours, minutes] = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)\S* ([+-]\d\d)(\d\d)/.exec(CreatedAt ?? '') ?? [];
  return date ? Date.parse(`${date}T${time}${hours}:${minutes}`) : NaN;
}

// What keeps `container`, one of `service` in the resolved Compose configuration, from being up, or
// null: a program that runs on is not up where it ended, however it did, as after a stop.
function why({ State, ExitCode, Health }, { restart }) {
  if (State === 'running') return Health && Health !== 'healthy' ? `is ${Health}` : null;
  if (State === 'exited') return ExitCode === 0 && (restart ?? 'no') === 'no' ? null : `stopped with status ${ExitCode}`;
  return State === 'created' ? 'has not started' : `is ${State}`;
}

// What of a release does not stand, a phrase each, nothing where all of it does: `config` the project
// as its Compose files resolve it, `docker compose config --format json`, `containers` those of the
// project, as containersIn() gives them, and `reading` the services that read the site's files as
// they start, whose containers are made at `since`, a moment, or later where it is given.
export function whatDoesNotStand({ config, containers, reading = [], since = null }) {
  return Object.entries(config.services ?? {}).flatMap(([name, service]) => {
    const container = containers.find(({ Service }) => Service === name);
    if (!container) return [`${name} has no container`];
    if (container.Image !== service.image) return [`${name} runs another version, ${container.Image}`];
    if (since !== null && reading.includes(name) && !(madeAt(container) >= Date.parse(since))) return [`${name} has not read the site's files since they moved`];
    const said = why(container, service);
    return said ? [`${name} ${said}`] : [];
  });
}

// Waits until none of the containers `look()` gives is still starting, as after a reboot of the
// server, for `within` ms at most, as an update waits for a host to answer, and gives what of the
// release then does not stand, as whatDoesNotStand() gives it of `release`, its other arguments.
export async function untilStanding(look, release, { within = 180_000, every = 5000 } = {}) {
  const deadline = Date.now() + within;
  for (;;) {
    const containers = look();
    if (!containers.some(({ Health, State }) => State === 'running' && Health === 'starting') || Date.now() >= deadline) return whatDoesNotStand({ ...release, containers });
    await new Promise((go) => setTimeout(go, every));
  }
}
