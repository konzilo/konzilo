// The gate's candidate images (ADR 0105): the five images its reading built in a site new-site
// made, kept under names of the gate's own and written, with what they were built from, to a file
// in the gate's folder, which KONZILO_CANDIDATE_IMAGES names to every acceptance file the gate runs
// (acceptance/lib/candidate-images.js). The gate removes them by name as it ends.

import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildsOf, CANDIDATE_IMAGES, ROLES } from '../acceptance/lib/candidate-images.js';
import { siteCompose } from '../src/site-compose.js';

const dockerRun = (args, { cwd, env } = {}) => {
  const run = spawnSync('docker', args, { cwd, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return run.status === 0 ? run.stdout : null;
};

// `folder`: where the file goes. `docker(args, { cwd, env })`: Docker's output, or null where it
// failed. Gives { keep({ directory, env }), env(), tags() }: `keep` takes the five images the site
// in `directory` built, as its Compose files in `env` name them, and says whether it kept them;
// `env` the setting that names the file to the files, once kept; `tags` the names to remove.
export function candidateImages({ folder, docker = dockerRun, name = `candidate-${process.pid}` }) {
  const file = join(folder, 'candidate-images.json');
  let kept = [];
  return {
    keep({ directory, env }) {
      const config = docker(siteCompose(directory, ['config', '--format', 'json']), { cwd: directory, env });
      const builds = config === null ? null : buildsOf(JSON.parse(config));
      if (builds === null) return false;
      const images = {};
      for (const role of ROLES) {
        const id = docker(['image', 'inspect', '--format', '{{.Id}}', builds.images[role]])?.trim();
        if (!id) return false;
        images[role] = id;
      }
      const tags = ROLES.map((role) => `konzilo-${role}:${name}`);
      for (const [at, role] of ROLES.entries()) {
        if (docker(['tag', images[role], tags[at]]) === null) {
          kept = tags.slice(0, at);
          return false;
        }
      }
      kept = tags;
      writeFileSync(file, `${JSON.stringify({ definition: builds.definition, images, tags }, null, 2)}\n`);
      return true;
    },
    env: () => (kept.length === ROLES.length ? { [CANDIDATE_IMAGES]: file } : {}),
    tags: () => kept,
  };
}
