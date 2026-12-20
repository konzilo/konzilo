// A developer's `konzilo dev`, `konzilo build` and `konzilo run <script>` (ADR 0011). On the
// developer's computer, where the site's files hold neither the core nor Astro, each runs in
// Konzilo's image as Compose's one-off service `develop`, with the site's folder mounted
// (bin/konzilo-develop.js); in the image, in a copy that takes both from there, each is what it
// says (in-image.js), so that the template's `npm run dev` and `npm run build`, which call them, do
// the same in either place.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { UsageError } from '../archive/command.js';
import { siteComposeEnvironment } from '../site-compose.js';
import { astroIn, scriptIn, takesThisCore } from './in-image.js';
import { checkedSite, composeOn, LocalCopyRefusal, settingsOf } from './local-copy.js';

// Astro's dev server's port in a copy with no KONZILO_PORT_DEV, as compose/compose.yaml has it.
export const DEV_PORT = '4321';

const scriptsOf = (folder) => Object.keys(JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')).scripts ?? {});

// What `konzilo run <args>` asks in the site's folder `folder`: { script, rest }, `rest` what
// follows the script's name, a first `--` left out.
export function runRequest(args, folder) {
  const [script, ...rest] = args;
  if (script === undefined || script.startsWith('-')) throw new UsageError(`run takes the name of a script of the site's package.json: ${scriptsOf(folder).join(', ') || 'it has none'}`);
  return { script, rest: rest[0] === '--' ? rest.slice(1) : rest };
}

// Runs `command` with `args` in the working folder `folder`, of the site at `site`, in the
// environment `env`; `say(text)` writes the command's own output. Gives its exit status.
export function develop(command, args, { folder, site, env, say }) {
  if (takesThisCore(folder)) {
    if (command !== 'run') return astroIn(folder, command, args, env);
    const { script, rest } = runRequest(args, folder);
    return scriptIn(folder, script, rest, env);
  }
  checkedSite(site, command);
  if (command === 'run') {
    const { script, rest } = runRequest(args, site);
    const scripts = scriptsOf(site);
    if (!scripts.includes(script)) throw new LocalCopyRefusal(`the site's package.json has no script ${script}: ${scripts.length > 0 ? `its scripts are ${scripts.join(', ')}` : 'it has none'}`);
    return composeOn(site, ['run', '--rm', 'develop', 'run', script, ...rest], env);
  }
  if (command === 'dev') {
    const settings = settingsOf(site, siteComposeEnvironment({ site, env }));
    say(`The dev server: http://${settings.KONZILO_LOCAL_HOST || 'localhost'}:${settings.KONZILO_PORT_DEV || DEV_PORT}, reloading as the site's files change\n`);
  }
  return composeOn(site, ['run', '--rm', ...(command === 'dev' ? ['--service-ports'] : []), 'develop', command, ...args], env);
}
