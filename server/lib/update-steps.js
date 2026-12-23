// How long each step of an update took on a server of the server test, as `konzilo update` says it
// in its last lines (src/update/update.js), into the run's record beside what the budgets measure
// (ADR 0005, ADR 0013): the release fetched and checked and its images pulled, the room looked at,
// the data's steps on a copy, the trial build, whole and in its own steps, the backup beside it, the
// hand-over of its pages, the second backup and how long what people save was held, where the data
// moves, and the switch, the only one the site itself is moved by.

const SAID = /^konzilo: the update's steps took, in seconds: (.+)$/;

// The seconds of each step by its name, from what the update `said`, or null where it says none.
export function updateSteps(said) {
  const line = said.split('\n').map((one) => SAID.exec(one.trim())?.[1]).findLast(Boolean);
  if (!line) return null;
  return Object.fromEntries(line.split(', ').map((one) => {
    const [, name, seconds] = /^(.+) (\d+(?:\.\d+)?)$/.exec(one);
    return [name, Number(seconds)];
  }));
}

// Marks in the run's record `run`, where there is one, how long each step of the update to `version`
// took, of the test file `file`, on a site with `content`, with the most its trial took, `most`, as
// watchTrial() says it, where that was watched, and gives a line that says it.
export function noteUpdate(run, { file, version, content, said, most = null }) {
  const seconds = updateSteps(said);
  if (seconds === null) return `the update to ${version} says nothing of its steps' time`;
  run?.mark({ mark: 'update', file, version, content, seconds, ...(most ? { most } : {}) });
  return `the update to ${version}, with ${content}, took ${Object.entries(seconds).map(([name, one]) => `${name} ${one} s`).join(', ')}${most ? `; its trial took ${(most.disk / 1e9).toFixed(2)} GB of the disk and ${(most.memory / 1e9).toFixed(2)} GB of memory at most` : ''}`;
}

// A program for the server that says `copied` once the trial build of an update of the site's project
// `project` has its copy of the site, after which nothing saved is in it, and nothing before then.
export const trialCopied = ({ project }) => `id=$(docker ps --quiet --filter label=com.docker.compose.project=${project} --filter label=com.docker.compose.service=trial | head -1); if [ -n "$id" ] && docker logs "$id" 2>/dev/null | grep -qF '${JSON.stringify({ copied: true })}'; then echo copied; fi`;

// A program for the server that watches the trial of an update of the site's project `project` until
// the file `until` is there, and says the most it took as JSON, { disk, memory }, in bytes: its work
// volume on the disk, and the memory of its container's processes, without the files the system
// keeps for it, which it gives back where another needs the room.
export const watchTrial = ({ project, until }) => [
  'disk=0; memory=0',
  `while [ ! -e ${until} ]; do`,
  `  at=$(docker volume inspect --format '{{.Mountpoint}}' ${project}_trial-work 2>/dev/null) && held=$(du -sk "$at" 2>/dev/null | cut -f1) && [ "\${held:-0}" -gt "$disk" ] && disk=$held`,
  `  id=$(docker ps --quiet --no-trunc --filter label=com.docker.compose.project=${project} --filter label=com.docker.compose.service=trial | head -1)`,
  '  [ -n "$id" ] && took=$(awk \'$1 == "anon" { print $2 }\' "/sys/fs/cgroup/system.slice/docker-$id.scope/memory.stat" 2>/dev/null) && [ "${took:-0}" -gt "$memory" ] && memory=$took',
  '  sleep 2',
  'done',
  `rm -f ${until}`,
  'printf \'{"disk":%s,"memory":%s}\\n\' "$((disk * 1024))" "$memory"',
].join('\n');
