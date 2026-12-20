// What the server test reads around each of its measures (server/budgets.test.js), outside the
// time a measure takes: each container of the site's project as its cgroup keeps it, the processor
// it took, in how many of the scheduler's periods its ceiling held it back and for how long, its
// memory, its peak and any memory killed, and the server's swap. A ceiling's measure says how long
// a step took; these say how much the ceiling held each container back meanwhile, for a ceiling to
// be judged by (ADR 0005).
//
// A container started again, made again, made or stopped during a measure is said so, since its
// cgroup's counters begin again from nothing at each start: a counter read from a new cgroup is
// that cgroup's whole, never a rise of the old one's, and a counter that fell is no figure at all.

const MiB = 1024 * 1024;
const COUNTERS = ['usage_usec', 'nr_periods', 'nr_throttled', 'throttled_usec'];

// What the server runs, as root, to read each container of the Compose project `project`, running
// or not, and each running one's cgroup, found from its process; and the server's swap: one line a
// fact, `container <name> <id> <running> <pid> <started> <oom-killed>`, then `cpu`, `memory` and
// `events` lines of its own, and `host` lines.
export const READ = (project) => [
  `ids=$(docker ps -aq --no-trunc --filter label=com.docker.compose.project=${project})`,
  'if [ -n "$ids" ]; then',
  '  docker inspect -f \'{{.Name}} {{.Id}} {{.State.Running}} {{.State.Pid}} {{.State.StartedAt}} {{.State.OOMKilled}}\' $ids | while read -r name id running pid started oom; do',
  '    echo "container ${name#/} $id $running $pid $started $oom"',
  '    if [ "$running" = true ] && [ "$pid" -gt 0 ]; then',
  '      path=/sys/fs/cgroup$(sed -n \'s/^0:://p\' /proc/$pid/cgroup 2>/dev/null)',
  '      sed \'s/^/cpu /\' "$path/cpu.stat" 2>/dev/null',
  '      echo "memory peak $(cat "$path/memory.peak" 2>/dev/null || echo -)"',
  '      echo "memory current $(cat "$path/memory.current" 2>/dev/null || echo -)"',
  '      sed \'s/^/events /\' "$path/memory.events" 2>/dev/null',
  '    fi',
  '  done',
  'fi',
  'grep -E \'^(pswpin|pswpout) \' /proc/vmstat | sed \'s/^/host /\'',
  'grep -E \'^(SwapTotal|SwapFree):\' /proc/meminfo | awk \'{ print "host", $1, $2 }\'',
].join('\n');

const number = (text) => (text === undefined || text === '-' ? null : Number(text));

// What READ printed: { containers: { <name>: { id, running, started, oomKilled, cpu, memory,
// events } }, host: { pswpin, pswpout, swapTotalKiB, swapFreeKiB } }, a stopped container's cpu,
// memory and events null, and a memory peak the kernel does not keep null.
export function readingsOf(text) {
  const containers = {};
  const host = {};
  let current = null;
  for (const line of text.split('\n')) {
    const [kind, key, ...rest] = line.trim().split(/\s+/);
    if (kind === 'container') {
      const [id, running, , started, oom] = rest;
      current = { id, running: running === 'true', started, oomKilled: oom === 'true', cpu: null, memory: null, events: null };
      containers[key] = current;
    } else if (kind === 'cpu' && current) {
      (current.cpu ??= {})[key] = number(rest[0]);
    } else if (kind === 'memory' && current) {
      (current.memory ??= { peak: null, current: null })[key] = number(rest[0]);
    } else if (kind === 'events' && current) {
      (current.events ??= {})[key] = number(rest[0]);
    } else if (kind === 'host') {
      const names = { pswpin: 'pswpin', pswpout: 'pswpout', 'SwapTotal:': 'swapTotalKiB', 'SwapFree:': 'swapFreeKiB' };
      if (names[key]) host[names[key]] = number(rest[0]);
    }
  }
  return { containers, host };
}

const mebibytes = (bytes) => (bytes === null || bytes === undefined ? null : Math.round((bytes / MiB) * 10) / 10);
const counters = (cpu, from = null) => Object.fromEntries(COUNTERS.map((key) => [key, (cpu?.[key] ?? 0) - (from?.[key] ?? 0)]));

// What a measure took of each container and of the server, from the reading `before` it to the one
// `after`: each container's { since, cpu, memory, oom, oomKills, oomKilled }, `since` saying what its
// counters run from: `before`, the reading before the measure; `started again`, `made again` or
// `made`, a new cgroup's, from nothing; or no figure, where it `stopped`, is `gone`, ran `not
// running` before or after, as one that runs once at a start, or its `counters begun again` with
// no other sign; and the server's swap.
export function changeOf(before, after) {
  const containers = {};
  for (const name of [...new Set([...Object.keys(before.containers), ...Object.keys(after.containers)])].sort()) {
    const was = before.containers[name];
    const now = after.containers[name];
    if (!now) {
      containers[name] = { since: 'gone', cpu: null, memory: null, oom: null, oomKills: null, oomKilled: null };
      continue;
    }
    if (!now.running) {
      containers[name] = { since: was?.running ? 'stopped' : 'not running', cpu: null, memory: null, oom: null, oomKills: null, oomKilled: now.oomKilled };
      continue;
    }
    const since = !was ? 'made' : was.id !== now.id ? 'made again' : (was.started !== now.started || !was.running) ? 'started again' : 'before';
    const from = since === 'before' ? was : null;
    const cpu = counters(now.cpu, from?.cpu);
    const memory = {
      peakMiB: mebibytes(now.memory?.peak),
      peakIn: from && !(now.memory?.peak > from.memory?.peak) ? 'earlier' : 'measure',
      currentMiB: mebibytes(now.memory?.current),
    };
    if (Object.values(cpu).some((value) => value < 0)) {
      containers[name] = { since: 'counters begun again', cpu: null, memory, oom: null, oomKills: null, oomKilled: now.oomKilled };
      continue;
    }
    containers[name] = {
      since,
      cpu,
      memory,
      oom: (now.events?.oom ?? 0) - (from?.events?.oom ?? 0),
      oomKills: (now.events?.oom_kill ?? 0) - (from?.events?.oom_kill ?? 0),
      oomKilled: now.oomKilled,
    };
  }
  const used = ({ swapTotalKiB = 0, swapFreeKiB = 0 }) => swapTotalKiB - swapFreeKiB;
  return {
    containers,
    host: {
      swappedInPages: (after.host.pswpin ?? 0) - (before.host.pswpin ?? 0),
      swappedOutPages: (after.host.pswpout ?? 0) - (before.host.pswpout ?? 0),
      swapUsedKiB: { before: used(before.host), after: used(after.host) },
    },
  };
}

const times = (count) => (count === 1 ? 'once' : `${count} times`);

// A line of what `change` says: each container a ceiling held back, most first, by how many periods
// of how many and for how long; any memory killed; the swap; and each container with no figure.
export function heldBack(change) {
  const entries = Object.entries(change.containers);
  const held = entries.filter(([, { cpu }]) => cpu?.nr_throttled > 0).sort(([, a], [, b]) => b.cpu.throttled_usec - a.cpu.throttled_usec)
    .map(([name, { cpu }]) => `${name} in ${cpu.nr_throttled} of ${cpu.nr_periods} periods, ${(cpu.throttled_usec / 1e6).toFixed(2)} s`);
  const killed = entries.filter(([, { oomKills, oomKilled }]) => oomKills > 0 || oomKilled).map(([name, { oomKills }]) => `${name} ${times(Math.max(oomKills ?? 0, 1))}`);
  const { swappedInPages: swappedIn, swappedOutPages: swappedOut } = change.host;
  const unread = entries.filter(([, { since }]) => ['stopped', 'gone', 'counters begun again'].includes(since)).map(([name, { since }]) => (since === 'counters begun again' ? `${name}'s counters begun again` : `${name} ${since}`));
  return [
    `held back: ${held.length > 0 ? held.join(', ') : 'none'}`,
    killed.length > 0 ? `memory killed in ${killed.join(', ')}` : 'no memory killed',
    swappedIn || swappedOut ? `swapped ${swappedIn} ${swappedIn === 1 ? 'page' : 'pages'} in and ${swappedOut} out` : 'no swap',
    ...unread,
  ].join('; ');
}
