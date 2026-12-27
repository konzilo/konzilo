// A developer's `konzilo dev`, `konzilo build` and `konzilo run <script>` (ADR 0011). On the
// developer's computer, where the site's files hold neither the core nor Astro, each runs in
// Konzilo's image as Compose's one-off service `develop`, with the site's folder mounted
// (bin/konzilo-develop.js); in the image, in a copy that takes both from there, each is what it
// says (in-image.js), so that the template's `npm run dev` and `npm run build`, which call them, do
// the same in either place.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { UsageError } from '../archive/command.js';
import { formerNamesTold } from '../former-packages.js';
import { siteComposeEnvironment } from '../site-compose.js';
import { astroIn, scriptIn, takesThisCore } from './in-image.js';
import { checkedSite, LocalCopyRefusal, settingsOf } from './local-copy.js';
import { oneOff } from './one-off.js';
import { makingWorkFolder, thisPerson, userFor, whoseFiles } from './person.js';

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

// Runs `develop` on the site at `site` with `args`, and Compose's `options`, for `person`
// (person.js): its exit status.
async function inImage(site, options, args, env, person) {
  const user = userFor(whoseFiles({ site, person }), env);
  // The one project's files, as every command on the copy has them.
  const project = { user };
  // A script has time to end where a signal ends it, and what it wrote is given back; a build that
  // is not done, and a dev server, have nothing to give.
  const givesBack = args[0] === 'run';
  if (user === null) return oneOff(site, options, args, env, { ...project, givesBack });
  // What is piped into the command is its own container's, which starts next.
  const { options: asImage, args: making } = makingWorkFolder(user.uid);
  const made = await oneOff(site, asImage, making, env, { ...project, input: 'ignore' });
  if (made !== 0) return made;
  return oneOff(site, ['--user', `${user.uid}:${user.gid}`, ...options], args, env, { ...project, givesBack });
}

// Runs `command` with `args` in the working folder `folder`, of the site at `site`, in the
// environment `env`, for `person`; `say(text)` writes the command's own output, and `log(line)` what is
// called by a former name that stops nothing. Gives its exit status.
export async function develop(command, args, { folder, site, env, say, log = () => {}, person = thisPerson() }) {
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
    return inImage(site, [], ['run', script, ...rest], env, person);
  }
  formerNamesTold(site).forEach(log);
  if (command === 'dev') {
    const settings = settingsOf(site, siteComposeEnvironment({ site, env, user: null }));
    say(`The dev server: http://${settings.KONZILO_LOCAL_HOST || 'localhost'}:${settings.KONZILO_PORT_DEV || DEV_PORT}, reloading as the site's files change\n`);
  }
  return inImage(site, command === 'dev' ? ['--service-ports'] : [], [command, ...args], env, person);
}
