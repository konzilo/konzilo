// Whether a release is up on a server (ADR 0013): each service its Compose files start has a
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

// Whether a service runs once and is then done, as the resolved Compose configuration has it: Docker
// does not start it again, and nothing checks its health. The builder is not started again either,
// since `up` is to say at once that a first build made no site, but it runs on, and is checked.
const once = ({ restart, healthcheck }) => (restart ?? 'no') === 'no' && (!healthcheck || healthcheck.disable === true);

// What the state of `container` is, said after its service's name.
export const stateSaid = ({ State, ExitCode, Health }) => {
  if (State === 'running') return Health && Health !== 'healthy' ? `is ${Health}` : 'runs';
  if (State === 'exited') return `stopped with status ${ExitCode}`;
  return State === 'created' ? 'has not started' : `is ${State}`;
};

// Whether `container` failed: ended with a fault, starts over and over, or runs unhealthy. One that
// is starting, or that was stopped, has not.
export const hasFailed = ({ State, ExitCode, Health }) => (State === 'exited' && ExitCode !== 0) || State === 'restarting' || Health === 'unhealthy' || State === 'dead';

// Whether `container`, one of `service` in the resolved Compose configuration, is up: a program that
// runs on is not where it ended, however it did, as after a stop.
const isUp = ({ State, ExitCode, Health }, service) => (State === 'running' ? !Health || Health === 'healthy' : State === 'exited' && ExitCode === 0 && once(service));

// What of a release is not up, { service, said, again } each, nothing where all of it is: `said` a
// phrase, and `again` whether it only stopped where Docker does not start it again by itself, as the
// builder does where the server is restarted, so that starting it again may be all it takes.
// `config`: the project as its Compose files resolve it, `docker compose config --format json`;
// `containers`: those of the project, as containersIn() gives them; and `reading`: the services that
// read the site's files as they start, whose containers are made at `since`, a moment, or later where
// it is given.
export function notUp({ config, containers, reading = [], since = null }) {
  return Object.entries(config.services ?? {}).flatMap(([name, service]) => {
    const down = (said, again = false) => [{ service: name, said: `${name} ${said}`, again }];
    const container = containers.find(({ Service }) => Service === name);
    if (!container) return down('has no container');
    if (container.Image !== service.image) return down(`runs another version, ${container.Image}`);
    if (since !== null && reading.includes(name) && !(madeAt(container) >= Date.parse(since))) return down('has not read the site\'s files since they moved');
    if (isUp(container, service)) return [];
    return down(stateSaid(container), container.State === 'exited' && (service.restart ?? 'no') === 'no' && !once(service));
  });
}

// How long a container that is starting is waited for, in ms: as long as an update waits for it,
// since a new version may make the site's first build for minutes, which none is to be undone under.
export const STARTING = 900_000;

// Waits until none of the containers `look()` gives is still starting, as after a restart of the
// server, for `within` ms at most, and gives what of the release then is not up, as notUp() gives it
// of `release`, its other arguments.
export async function untilUp(look, release, { within = STARTING, every = 5000 } = {}) {
  const deadline = Date.now() + within;
  for (;;) {
    const containers = look();
    if (!containers.some(({ Health, State }) => State === 'running' && Health === 'starting') || Date.now() >= deadline) return notUp({ ...release, containers });
    await new Promise((go) => setTimeout(go, every));
  }
}
