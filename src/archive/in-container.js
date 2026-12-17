// The import's steps inside a throwaway container of the core's own image (volumes.js), each by its
// name, with the volumes it reads mounted at the folders the project's services mount them at; what
// a step learns it writes as JSON. The first password's step runs in a container of the seed's
// instead, which reaches Forgejo. An export's are the backup's (src/backup/collect.js).
//
//   use-release NAME  /public: makes the release NAME the one in use
//   first-password NAME  /state, in the seed's container: gives the person NAME the password on
//                     its standard input through Forgejo's API, and forgets their key

import { readFileSync } from 'node:fs';
import { text } from 'node:stream/consumers';

import { arrangement } from '../arrangement.js';
import { forgetKey } from '../people.js';
import { givePassword } from './first-password.js';
import { useRelease } from './volumes.js';

const say = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
const [step, ...rest] = process.argv.slice(2);

switch (step) {
  case 'use-release':
    say({ key: useRelease('/public', rest[0]) });
    break;
  case 'first-password': {
    const given = await givePassword({ forgejo: arrangement().forgejo, token: readFileSync('/state/instance-token', 'utf8').trim(), name: rest[0], password: await text(process.stdin) });
    say(given.missing ? given : { ...given, ...forgetKey('/state', given.login) });
    break;
  }
  default:
    process.stderr.write(`No step ${step}\n`);
    process.exit(2);
}
