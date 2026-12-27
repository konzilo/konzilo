// A developer's commands of `konzilo` (ADR 0011): `new-site`, which makes a site on Konzilo's
// built-in templates, `eject`, which writes them out as the site's own, and the commands that run
// the site in Konzilo's images with its folder mounted, `up`, `down`, `code`, `dev`, `build`, `run`
// and `compose`. What each is asked is read here, and what it does is in the modules beside this
// one. They run as the rest of `konzilo` runs (bin/konzilo.js): a request they cannot take is a
// UsageError, and what they will not do a Refusal.

import { UsageError } from '../archive/command.js';
import { ejectTemplates } from '../built-in-templates.js';
import { develop } from './develop.js';
import { checkedSite, composeOn, down, up } from './local-copy.js';
import { MAJOR_FORM } from '../launcher/pick.js';
import { MAJOR } from '../launcher/site.js';
import { nameRefused, newSite } from './new-site.js';

// What each command is asked, and what it does, as its usage says.
const USAGES = {
  'new-site': {
    lines: ['konzilo new-site [--major <major>] <name>'],
    text: `new-site makes the site <name> in a folder of that name here, a Git repository of one commit,
         on Konzilo's built-in templates, its package.json naming the major of the release in use,
         or of the newest release of the major given, such as "1", or below 1.0.0 the minor, such
         as "0.43". Its files hold no core, no Astro and no Compose file: Konzilo's images bring
         them.`,
  },
  eject: {
    lines: ['konzilo eject'],
    text: `eject    writes the built-in templates' files into the site's folder as the site's own, which it
         runs on from then on and no update changes: its Astro configuration, its site description
         and src/. It refuses outside a site's folder, where the site has templates of its own, or
         where it holds a file it would write. On a server it commits them in the site's
         repository, and where Git cannot, takes back what it wrote.`,
  },
  up: {
    lines: ['konzilo up [<option of docker compose up>...]'],
    text: `up       starts the site's whole local copy, with Forgejo and the editor, in Konzilo's images, as
         docker compose up --wait does, returns once its hosts answer, and says their addresses.
         --build builds the images first, where Konzilo's command runs a checkout of the core.`,
  },
  down: {
    lines: ['konzilo down [<option of docker compose down>...]'],
    text: `down     stops the local copy and keeps what is saved in it, as docker compose down does, and
         takes that too with --volumes. A konzilo dev, konzilo build or konzilo run that still
         runs goes on, and konzilo down says which.`,
  },
  code: {
    lines: ['konzilo code [<name>]'],
    text: `code     prints the account's current second-factor code, or the person <name>'s, to sign in to
         the local copy's editor.`,
  },
  dev: {
    lines: ['konzilo dev [<option of astro dev>...]'],
    text: `dev      runs Astro's dev server on the site's code in Konzilo's image, at the site's port,
         KONZILO_PORT_DEV, reloading as the site's files change. npm run dev calls it.`,
  },
  build: {
    lines: ['konzilo build [<option of astro build>...]'],
    text: `build    builds the site's pages in Konzilo's image into its dist/, with the demo content where
         the site has no content. npm run build calls it.`,
  },
  run: {
    lines: ['konzilo run <script> [<argument>...]'],
    text: `run      runs a script of the site's own package.json in Konzilo's image, where the core and
         Astro resolve, and gives back to the site's folder what the script wrote there.`,
  },
  compose: {
    lines: ['konzilo compose <command of docker compose> [<argument>...]'],
    text: `compose  runs any of Compose's own commands on the local copy, such as ps or logs builder, with
         the release's Compose file and the site's settings, since the site's files hold none.`,
  },
};

// The developer's commands, by name.
export const DEVELOPER_COMMANDS = Object.freeze(Object.keys(USAGES));

// The usage of the developer's command `command`, or of each where it is none.
export function developerUsageOf(command) {
  const shown = Object.hasOwn(USAGES, command) ? [USAGES[command]] : Object.values(USAGES);
  return [
    'Usage, in a site\'s folder, or for new-site where the site\'s folder goes:',
    ...shown.flatMap(({ lines }) => lines.map((line) => `  ${line}`)),
    '',
    ...shown.map(({ text }) => text),
  ].join('\n');
}

// `args` as { given, rest }: `given` each option among `valued` with its one value, after it or
// after `=`; `rest` what is no option, everything after `--` among it.
function split(args, valued = {}) {
  const given = new Map();
  const rest = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--') {
      rest.push(...args.slice(index + 1));
      break;
    }
    if (!arg.startsWith('-') || arg === '-') {
      rest.push(arg);
      continue;
    }
    const equals = arg.indexOf('=');
    const flag = equals === -1 ? arg : arg.slice(0, equals);
    if (!Object.hasOwn(valued, flag)) throw new UsageError(`unknown option '${flag}'`);
    const value = equals === -1 ? args[(index += 1)] : arg.slice(equals + 1);
    if (value === undefined || value === '' || value.startsWith('--')) throw new UsageError(`${flag} takes ${valued[flag]}`);
    if (given.has(flag)) throw new UsageError(`${flag} is given once`);
    given.set(flag, value);
  }
  return { given, rest };
}

// What `konzilo new-site <args>` asks: { name, major }, `major` where one is given.
export function newSiteRequest(args) {
  const { given, rest } = split(args, { '--major': `a major, ${MAJOR_FORM}` });
  if (rest.length !== 1) throw new UsageError(rest.length === 0 ? 'new-site takes the name of the site to make' : `new-site takes one name, and was given ${rest.join(', ')}`);
  const refused = nameRefused(rest[0]);
  if (refused) throw new UsageError(refused);
  const major = given.get('--major');
  if (major !== undefined && !MAJOR.test(major)) throw new UsageError(`--major takes a major of Konzilo, ${MAJOR_FORM}, and was given ${major}`);
  return { name: rest[0], major };
}

// A request with no arguments of `command`'s.
function bare(command, args) {
  const { rest } = split(args);
  if (rest.length > 0) throw new UsageError(`${command} takes no ${rest.length === 1 ? 'argument' : 'arguments'}, and was given ${rest.join(', ')}`);
}

// The person a commit of the command `command` is by: Git's own author where the environment names
// one, else whoever Git is set up for, else the command.
function authorOf(command, env, gitConfig) {
  return {
    name: env.GIT_AUTHOR_NAME || gitConfig('user.name') || `konzilo ${command}`,
    email: env.GIT_AUTHOR_EMAIL || gitConfig('user.email') || `${command}@konzilo.invalid`,
  };
}

// Runs the developer's command `command` with `args`, in the working folder `folder`, of the site
// at `site`, for the release `release`, with the environment `env`, and gives its exit status.
// `log(line)` writes a diagnostic, `say(text)` the command's own output, and `gitConfig(key)` gives
// a value of Git's own settings, or ''.
export async function developerCommand(command, args, { folder, site = folder, release, env, log, say, gitConfig }) {
  if (command === 'new-site') {
    const { name, major } = newSiteRequest(args);
    const made = newSite({ name, within: folder, release, major, author: authorOf(command, env, gitConfig) });
    log(`made the site ${name} in ${made.folder}, for Konzilo ${made.major}, on its built-in templates`);
    // Each command, then what it does, the words in one column whatever the name's length.
    const next = [
      [`cd ${name} && konzilo up`, `the whole local copy, with Forgejo and the editor, at http://localhost:${made.ports.SITE}`],
      ['npm run dev', 'Astro\'s dev server alone, reloading as the site\'s files change'],
      ['konzilo eject', 'the built-in templates written out as the site\'s own, to change freely'],
    ];
    const width = Math.max(...next.map(([line]) => line.length));
    say(['Next:', ...next.map(([line, what]) => `  ${line.padEnd(width)}    ${what}`), ''].join('\n'));
  } else if (command === 'eject') {
    bare(command, args);
    const written = ejectTemplates(checkedSite(site, command), { git: authorOf(command, env, gitConfig) });
    log(`wrote the built-in templates of Konzilo ${release} as the site's own, ${written.length} files: the site runs on them from now on`);
    say(`${written.join('\n')}\n`);
  } else if (command === 'up') {
    return up(site, args, { env, log, say });
  } else if (command === 'down') {
    return down(site, args, { env, log });
  } else if (command === 'code') {
    const { rest } = split(args);
    if (rest.length > 1) throw new UsageError(`code takes one name at most, and was given ${rest.join(', ')}`);
    return composeOn(checkedSite(site, command), ['run', '--rm', 'code', ...rest], env);
  } else if (command === 'dev' || command === 'build' || command === 'run') {
    return develop(command, args, { folder, site, env, say, log });
  } else if (command === 'compose') {
    if (args.length === 0) throw new UsageError('compose takes a command of docker compose, such as ps');
    return composeOn(checkedSite(site, command), args, env);
  }
  return 0;
}
