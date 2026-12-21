// The archive's instruction, `README.md` (ADR 0006): for a developer who does not know Konzilo,
// in English, what each part is, how to run the site from it, how to check that it works, what it
// leaves out and why, and the public sources it needs. Made from the manifest of the archive it
// is in. Every address in its prose is a Markdown link.

import { majorOf } from '../launcher/pick.js';
import { LOCAL_NAMES } from '../local-names.js';

const CORE_PAGE = 'https://github.com/konzilo/konzilo';

const LIST = new Intl.ListFormat('en-GB', { type: 'conjunction' });

// What the service's data holds in the archive whose manifest is `manifest`, from its parts, each
// there or not by the archive's kind and whether visitors' data was left on the server.
function serviceData(manifest) {
  const whole = isWhole(manifest);
  const visitors = !manifest.visitorsLeftOnServer;
  const held = [
    visitors && 'each form\'s submissions',
    'each form\'s recipients and retention',
    visitors && 'the consent records',
    'the consent revisions and the days\' counts of records not stored',
    whole ? 'the mail settings, the mail server\'s password among them' : 'the mail settings without the mail server\'s password',
    'the incoming feeds',
    whole ? 'the data sources\' settings, state and posts' : 'the data sources\' settings that are not secret, their state and posts',
    'who pushed each save',
    'the policy\'s counts of what it blocked',
    whole && 'the share links',
  ].filter(Boolean);
  return `The service's data, SQLite: ${LIST.format(held)}.${visitors ? '' : ' Visitors\' data is not in it: the export left it on the server.'}`;
}

// The parts, by where they lie in the archive, one path or several, each with what it is, or
// what gives that from the manifest.
const PARTS = [
  ['konzilo-archive.json', 'The manifest: what this archive is, the versions of Konzilo and of Forgejo that made it, the hosts the site answered on, and every part\'s path, size and SHA-256. Check a part against it with `sha256sum <part>` on Linux, or `shasum -a 256 <part>` on macOS.'],
  ['site.bundle', 'The site repository, the site\'s own code, with every branch and tag, as a Git bundle. `git clone site.bundle <folder>` makes a working copy of it.'],
  ['forgejo/forgejo.db', 'Forgejo\'s database, SQLite: the accounts, the teams, the repositories\' settings, who pushed what, and the OAuth clients.'],
  ['forgejo/repositories/<owner>/<repository>.bundle', 'Each Git repository Forgejo holds, with every branch and tag, as a Git bundle: `source`, the content people edit, the branch `konzilo-purges` among its refs, which records each purge; and `content`, what each build published. A repository with no commit has no bundle.'],
  ['forgejo/lfs/<ID>', 'Each Git LFS object the repositories name, the originals of the images and documents, by its ID, the SHA-256 of its bytes.'],
  [['forgejo/avatars/', 'forgejo/repo-avatars/'], 'The accounts\' and the repositories\' pictures.'],
  ['forgejo/keys/', 'Only in a whole archive: the keys Forgejo generated in its settings, `app.ini`, and the key it signs OAuth\'s tokens with, `jwt/private.pem`, without which the second factors and the tokens in its database do not work.'],
  ['state/', 'Only in a whole archive: the second-factor keys of the instance\'s account, of the machine accounts and of a local copy\'s people, and the instance\'s token, as Konzilo\'s seed keeps them.'],
  ['service/service.sqlite', serviceData],
  ['release/', 'The release in use: `release/pages/` holds the site\'s pages as visitors got them, beside the web server\'s rules, `web-rules.caddy`, its redirects, `_redirects`, and its consent revision, `consent.json`.'],
];

const isWhole = (manifest) => manifest.kind === 'whole';
const holds = (manifest, part) => manifest.holds.includes(part);

function partsOf(manifest) {
  return PARTS.filter(([path]) => {
    if (path === 'release/') return holds(manifest, 'release');
    if (path === 'forgejo/keys/' || path === 'state/') return holds(manifest, 'site') && isWhole(manifest);
    if (path === 'konzilo-archive.json') return true;
    return holds(manifest, 'site');
  }).map(([path, what]) => `- ${[path].flat().map((one) => `\`${one}\``).join(' and ')}: ${typeof what === 'function' ? what(manifest) : what}`);
}

const staticHost = [
  '## The pages on any web host',
  '',
  'Copy what `release/pages/` holds to any static web host. Each redirect is a page there, which sends the visitor on. Two things do not work on a static host, since a service of Konzilo\'s answers them: a form says that it was not sent, and the search finds nothing. The consent banner shows and remembers a visitor\'s choice, but no record of it is kept.',
  '',
  'To look at them on this machine: `npx --yes http-server release/pages -p 8080`, then open <http://localhost:8080/>.',
];

// The instruction of the archive whose manifest is `manifest`, as writeArchive() hands it over.
export function instructionOf(manifest) {
  const { site, made, core, forgejo } = manifest;
  const tag = `v${core}`;
  const lines = [
    `# The archive of the site ${site}`,
    '',
    `Made ${made} by Konzilo ${core}, with Forgejo ${forgejo}. Konzilo runs a website from a Git repository of content that people edit in a browser: Forgejo holds the content and the accounts, a builder publishes static pages from it, and a small service takes the site's forms and consent records. Its source is public: [konzilo/konzilo](${CORE_PAGE}).`,
    '',
  ];
  if (!holds(manifest, 'site')) {
    lines.push('This archive holds the site\'s published pages alone, the release in use. It cannot be imported: the content, the accounts and the code are not in it.', '', '## The parts', '', ...partsOf(manifest), '', ...staticHost, '');
    return lines.join('\n');
  }
  lines.push(
    isWhole(manifest)
      ? 'This is a **whole** archive: it keeps every secret, the accounts\' password hashes, their second factors, Forgejo\'s keys and the tokens among them, so that people sign in after an import as they did before. Whoever has this file can open everything in it. Keep it as you keep a password.'
      : 'This is a **scrubbed** archive: it holds no password, second factor, token or key. After an import, people set new passwords and second factors.',
    '',
    holds(manifest, 'release') ? 'It holds the site, its code, its content, its accounts and its data, and the release in use.' : 'It holds the site, its code, its content, its accounts and its data. The release in use is not in it; the first build makes it again.',
    '',
    '## The parts',
    '',
    ...partsOf(manifest),
    '',
    '## What it needs',
    '',
    '- Git, Node.js 26 or later and Docker with Compose, on the machine that runs the site, and Konzilo\'s command, `konzilo`, which the script for a computer that each of Konzilo\'s releases carries installs, as Konzilo\'s `compose/README.md` says.',
    `- Konzilo's public releases, [konzilo/konzilo](${CORE_PAGE}), of the major ${majorOf(core)}, at Konzilo ${core}, \`${tag}\`, or a later one: Konzilo's command takes the newest.`,
    '- npm\'s public registry, [registry.npmjs.org](https://registry.npmjs.org/), from which Konzilo\'s packages and the site\'s own install.',
    `- Public container images: Konzilo's own from GitHub's registry, \`ghcr.io/konzilo\`, and Forgejo ${forgejo} from [data.forgejo.org](https://data.forgejo.org/), each as the release names it by its digest. Konzilo's images build from its source at the tag too, from Node.js, Caddy and Typesense on [Docker Hub](https://hub.docker.com/).`,
    '',
    'Nothing else: no account, service or package that only Konzilo\'s makers have.',
    '',
    '## If it came locked',
    '',
    'An archive whose file ends in `.age` is this tar locked whole in the [age](https://age-encryption.org/) format, to a key pair or by a passphrase. `konzilo import` opens it itself: give it the file of the secret key with `--identity <file>`, or type the passphrase when it asks for it. The standard `age` command opens it too, by the secret key or by the passphrase, which it asks for, into the tar that is unpacked below:',
    '',
    '```bash',
    `age --decrypt --identity <the file of the secret key> --output ${site}.konzilo <the archive>.age`,
    `age --decrypt --output ${site}.konzilo <the archive>.age`,
    '```',
    '',
    '## Run the site from it',
    '',
    'Unpack the archive into a folder of its own, and clone the site repository beside it:',
    '',
    '```bash',
    `mkdir ${site}-archive && tar -x -f ${site}.konzilo -C ${site}-archive`,
    `git clone ${site}-archive/site.bundle ${site}`,
    `cd ${site}`,
    '```',
    '',
    'Then, in the site\'s folder:',
    '',
    '1. Set the site\'s settings in `.env`: its ports, `KONZILO_PORT_SITE`, `KONZILO_PORT_ADMIN`, `KONZILO_PORT_GIT` and `KONZILO_PORT_PREVIEW`, and, on a server, its hosts and mail, as Konzilo\'s `compose/README.md` says. This machine\'s settings win over whatever the site had: its hosts, ports, addresses and secrets.',
    '2. Put the secrets in `local-secrets/`, or where `KONZILO_SECRETS` names: `instance-password`, the password of the instance\'s account, `konzilo`, on this machine.',
    `3. Import this archive into the site's Compose project: \`konzilo import <this archive>\`. Konzilo's command runs the newest release of the major the site's \`package.json\` names as \`engines.konzilo\`, ${majorOf(core)}, or on a server the one the site runs, never one older than Konzilo ${core}, which made this archive. It checks the whole archive before it changes anything, and refuses a project that already holds data unless given \`--replace\`.`,
    '4. Start the site: `konzilo up`. The first start fetches the images, which takes some minutes.',
    '',
    'The instance\'s account, `konzilo`, belongs to whoever runs this machine: the import gives it the password in `instance-password`. It is not Konzilo\'s makers\'. The site\'s own people keep their accounts and their roles, Admin, Editor or Reviewer.',
    '',
    ...(isWhole(manifest) ? [] : [
      '## Letting people in',
      '',
      'The archive holds no password and no second factor, so after the import no one of the site\'s people can sign in until they have a password. The first start gives them one of three ways:',
      '',
      `- On a local copy, at ${LOCAL_NAMES}, ` + 'every person gets the local copy\'s known password, in `local-secrets/account-password`, or their own in `local-secrets/account-password-<name>`, and a second factor, whose code `docker compose run --rm code <name>` prints.',
      '- Elsewhere, where Forgejo sends mail, every person gets a link to choose their own password, and sets up a second factor at their first sign-in.',
      '- Otherwise, give each person a first password with `npx konzilo first-password <name>`, in the site\'s folder while it runs. It prints the password once; pass it on, and the person signs in with it, chooses their own password and sets up a second factor. Once Forgejo sends mail, an Admin can send everyone who has not signed in yet a link from the *Users* page instead.',
      '',
      'Then an Admin enters again what the archive left out: the mail server\'s password on the *Mail* page, and each data source\'s secret settings, such as a key for another service, on the *Sources* page.',
      '',
    ]),
    '## Check that it works',
    '',
    '1. Open the site at its host, and see its pages.',
    '2. Open the admin host and sign in as one of the site\'s people, with their password and their second factor.',
    '3. Change a post and save it; within a minute the site shows the change.',
    '4. Send a form on the site, and find it among the submissions in the admin.',
    '',
    '## What it leaves out, and why',
    '',
    '- What Konzilo makes again at the next start: the images, the search index, the builds\' work, the thumbnails and the editor\'s settings; the credentials each of its programs uses, which its seed makes anew; and, where the release in use is not in the archive, the release.',
    '- What it keeps only a while: the counts of addresses not found and of searches without results, the requests between its programs, and the editor\'s locks.',
    '- What this machine sets: its hosts, ports, addresses and secrets.',
    '- Git\'s hooks and settings, which never travel with a repository: Forgejo writes its own.',
    ...(manifest.visitorsLeftOnServer ? [
      '- Visitors\' data, each form\'s submissions and the consent records: the export left it on the server, as for a copy of a live site on a developer\'s own machine, so that the *Submissions* and *Consent records* pages are empty after an import, and the service takes new ones as on a new site. What changes on such a copy goes back to the live site as code, through the site repository, never as an archive.',
    ] : []),
    '',
  );
  if (holds(manifest, 'release')) lines.push(...staticHost, '');
  return lines.join('\n');
}
