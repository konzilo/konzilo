// What a run made, removed by its names and never by a prune, then looked for again (ADR 0014): a
// Compose project by its label, containers and images by their names, and folders by their paths.
// What is left is removed once more, by the same names, and what still remains is named, so that a
// run that cannot remove something says what it left. Nothing of another name is touched, a
// Compose project beside the run's least of all.

import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';

import { siteCompose } from '../src/site-compose.js';

const onThisMachine = (args, { cwd, env } = {}) => spawnSync('docker', args, { cwd, env, encoding: 'utf8' });

const words = (text) => text.split('\n').filter(Boolean).map((line) => line.split(' '));

// Removes what a run made: `project`, its Compose project, { name, directory, env }, brought down
// in its folder with its environment, as each Compose command of a site runs, its containers,
// volumes and networks with it; `containers` and `images`, by their names; the images that builds
// by the Compose projects `untagged` made and that no name holds any more, since a later build took
// it, each by its number, found by the label Compose gives it; and `folders`. `docker`
// runs Docker's command, and `say` gets the lines that name what is left. What is left, each as
// `<kind> <name>`, or as `unchecked: <command> failed: <why>` where Docker could not be asked.
export function removeByName({ project, containers = [], images = [], untagged = [], folders = [] }, { docker = onThisMachine, say = (line) => process.stderr.write(`teardown: ${line}\n`) } = {}) {
  if (project) docker(siteCompose(project.directory, ['down', '--volumes', '--remove-orphans', '--timeout', '2']), { cwd: project.directory, env: project.env });
  if (containers.length > 0) docker(['rm', '--force', '--volumes', ...containers]);
  if (images.length > 0) docker(['image', 'rm', ...images]);
  for (const folder of folders) rmSync(folder, { recursive: true, force: true, maxRetries: 3 });

  // What is left: each { kind, name, again }, where `again` removes it by name once more.
  const leftOver = () => {
    const found = [];
    const listed = (args) => {
      const run = docker(args);
      if (run.status === 0) return words(run.stdout);
      const shown = args.filter((arg, at) => arg !== '--format' && args[at - 1] !== '--format').join(' ');
      found.push({ kind: 'unchecked:', name: `docker ${shown} failed: ${(run.stderr || `status ${run.status}`).trim().split('\n')[0]}` });
      return [];
    };
    if (project) {
      const label = `label=com.docker.compose.project=${project.name}`;
      for (const [id, name] of listed(['ps', '-a', '--filter', label, '--format', '{{.ID}} {{.Names}}'])) found.push({ kind: 'container', name, again: () => docker(['container', 'rm', '--force', '--volumes', id]) });
      for (const [name] of listed(['volume', 'ls', '--filter', label, '--format', '{{.Name}}'])) found.push({ kind: 'volume', name, again: () => docker(['volume', 'rm', '--force', name]) });
      for (const [id, name] of listed(['network', 'ls', '--filter', label, '--format', '{{.ID}} {{.Name}}'])) found.push({ kind: 'network', name, again: () => docker(['network', 'rm', id]) });
    }
    for (const container of containers) {
      for (const [, name] of listed(['ps', '-a', '--filter', `name=^${container}$`, '--format', '{{.ID}} {{.Names}}'])) found.push({ kind: 'container', name, again: () => docker(['rm', '--force', '--volumes', name]) });
    }
    if (images.length > 0) {
      for (const [name] of listed(['image', 'ls', '--format', '{{.Repository}}:{{.Tag}}', ...images.flatMap((image) => ['--filter', `reference=${image}`])])) found.push({ kind: 'image', name, again: () => docker(['image', 'rm', name]) });
    }
    for (const builder of untagged) {
      for (const [id] of listed(['image', 'ls', '--filter', `label=com.docker.compose.project=${builder}`, '--filter', 'dangling=true', '--format', '{{.ID}}'])) found.push({ kind: 'image', name: `${id}, which a build by ${builder} left without a name`, again: () => docker(['image', 'rm', id]) });
    }
    for (const folder of folders.filter(existsSync)) found.push({ kind: 'folder', name: folder, again: () => rmSync(folder, { recursive: true, force: true, maxRetries: 3 }) });
    // Containers first, which hold volumes, networks and images.
    const order = ['container', 'network', 'volume', 'image', 'folder', 'unchecked:'];
    return found.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  };

  let left = leftOver();
  if (left.some(({ again }) => again)) {
    for (const { again } of left) again?.();
    left = leftOver();
  }
  const who = project?.name ?? 'the run';
  const remaining = left.filter(({ again }) => again).map(({ kind, name }) => `${kind} ${name}`);
  const unchecked = left.filter(({ again }) => !again).map(({ name }) => name);
  if (remaining.length > 0) say(`${who} left behind what could not be removed: ${remaining.join(', ')}`);
  if (unchecked.length > 0) say(`what ${who} left could not be looked for: ${unchecked.join('; ')}`);
  return left.map(({ kind, name }) => `${kind} ${name}`);
}
