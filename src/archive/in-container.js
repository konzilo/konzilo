// The import's steps inside a throwaway container of the core's own image (volumes.js), each by its
// name, with the volumes it reads mounted at the folders the project's services mount them at; what
// a step learns it writes as JSON. The first password's step runs in a container of the seed's
// instead, which reaches Forgejo, and so does the design's. An export's are the backup's (src/backup/collect.js).
//
//   use-release NAME  /public: makes the release NAME the one in use
//   first-password NAME  /state, in the seed's container: gives the person NAME the password on
//                     its standard input through Forgejo's API, and forgets their key
//   asked-purge       /purge-control: keeps the purge asked for and not made alone, and says it
//   design NAME ABOUT  /state, /site, /control, /backup-control and /work, in the seed's container: takes in
//                     the design on its standard input, gives the site's, or brings back the one
//                     before, by the NAME import, export or previous, told ABOUT as JSON

import { readFileSync } from 'node:fs';
import { text } from 'node:stream/consumers';

import { arrangement } from '../arrangement.js';
import { designStep, storeInProject } from '../design/step.js';
import { forgetKey } from '../people.js';
import { purgeControl } from '../purge/control.js';
import { givePassword } from './first-password.js';
import { useRelease } from './volumes.js';

const token = () => readFileSync('/state/instance-token', 'utf8').trim();
const say = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
const [step, ...rest] = process.argv.slice(2);

switch (step) {
  case 'use-release':
    say({ key: useRelease('/public', rest[0]) });
    break;
  case 'first-password': {
    const given = await givePassword({ forgejo: arrangement().forgejo, token: token(), name: rest[0], password: await text(process.stdin) });
    say(given.missing ? given : { ...given, ...forgetKey('/state', given.login) });
    break;
  }
  case 'asked-purge':
    say(purgeControl('/purge-control').keepAsked());
    break;
  case 'design':
    say(await designStep(rest, { store: storeInProject({ token: token() }) }));
    break;
  default:
    process.stderr.write(`No step ${step}\n`);
    process.exit(2);
}
