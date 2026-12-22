// The site's code as Konzilo's image runs it (ADR 0011): a copy whose node_modules holds the core
// and Astro from the image (compose/builder/image-packages.js). There `konzilo dev` is Astro's dev
// server, `konzilo build` Astro's build, each with the demo content copied first where the copy has
// no content, as bin/konzilo-demo-content.js does, and `konzilo run <script>` the site's own script,
// so that the template's `npm run dev` and `npm run build` do in the image what they say.

import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// This core's own folder.
const CORE = fileURLToPath(new URL('../../', import.meta.url));
const DEMO_CONTENT = join(CORE, 'bin/konzilo-demo-content.js');

// Whether the site's code in `folder` takes this very core from its node_modules, as a copy in
// Konzilo's image does and a site's own folder on a developer's computer never does.
export function takesThisCore(folder) {
  try {
    return realpathSync(join(folder, 'node_modules/@kntnt/konzilo')) === realpathSync(CORE);
  } catch {
    return false;
  }
}

const statusOf = ({ status, signal, error }) => {
  if (error) throw error;
  return signal ? 128 : status;
};

// `command`, dev or build, with `args` given on to Astro, in the copy `folder`, in the environment
// `env`, its streams this process's: its exit status.
export function astroIn(folder, command, args, env) {
  const demo = statusOf(spawnSync(process.execPath, [DEMO_CONTENT], { cwd: folder, env, stdio: 'inherit' }));
  if (demo !== 0) return demo;
  return statusOf(spawnSync(join(folder, 'node_modules/.bin/astro'), [command, ...args], { cwd: folder, env, stdio: 'inherit' }));
}

// npm's arguments by which it runs the site's own script `script` with `args`.
export const asNpmRuns = (script, args) => ['run', '--silent', script, ...(args.length > 0 ? ['--', ...args] : [])];

// The site's own script `script` with `args`, in `folder`: its exit status.
export function scriptIn(folder, script, args, env) {
  return statusOf(spawnSync('npm', asNpmRuns(script, args), { cwd: folder, env, stdio: 'inherit' }));
}
