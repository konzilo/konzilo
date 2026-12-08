// The export's and the import's steps inside a throwaway container of the core's own image
// (volumes.js), each by its name, with the volumes it reads mounted at the folders the project's
// services mount them at; what a step learns it writes as JSON, or as the bytes asked for. The
// first password's step runs in a container of the seed's instead, which reaches Forgejo.
//
//   hold MARK         /control, /purge-control: names a purge that waits, runs or is unfinished,
//                     or holds the builds back by a mark that says MARK, and waits until none runs
//   standing          /purge-control: how a purge stands
//   held-by           /control: what the mark that holds the builds back says
//   release-builds MARK  /control: lets the builds go on, where the mark says MARK
//   service-copy      /service-data: the service's data, copied by SQLite's backup API
//   release-name      /public: the name of the release in use
//   use-release NAME  /public: makes the release NAME the one in use
//   first-password NAME  /state, in the seed's container: gives the person NAME the password on
//                     its standard input through Forgejo's API, and forgets their key

import { once } from 'node:events';
import { createReadStream, readFileSync, rmSync } from 'node:fs';
import { text } from 'node:stream/consumers';

import { arrangement } from '../arrangement.js';
import { forgetKey } from '../people.js';
import { givePassword } from './first-password.js';
import { buildsHeldBy, copyServiceData, holdBuilds, purgeStanding, releaseBuilds, releaseInUse, useRelease } from './volumes.js';

const say = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
const [step, ...rest] = process.argv.slice(2);

switch (step) {
  case 'hold': {
    const found = purgeStanding('/purge-control');
    if (found.standing) {
      say({ refused: found });
      break;
    }
    const { wroteMark, building } = await holdBuilds('/control', { mark: rest[0] });
    say(building ? { refused: { standing: 'building' } } : { wroteMark, snapshot: purgeStanding('/purge-control').snapshot });
    break;
  }
  case 'standing':
    say(purgeStanding('/purge-control'));
    break;
  case 'held-by':
    say({ mark: buildsHeldBy('/control') });
    break;
  case 'release-builds':
    say({ released: releaseBuilds('/control', rest[0]) });
    break;
  case 'service-copy': {
    const copy = '/tmp/konzilo-service-copy.sqlite';
    await copyServiceData('/service-data/service.sqlite', copy);
    for await (const chunk of createReadStream(copy)) if (!process.stdout.write(chunk)) await once(process.stdout, 'drain');
    rmSync(copy, { force: true });
    break;
  }
  case 'release-name':
    say({ name: releaseInUse('/public') });
    break;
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
