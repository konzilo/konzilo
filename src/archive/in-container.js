// The export's and the import's steps inside a throwaway container of the core's own image
// (volumes.js), each by its name, with the volumes it reads mounted at the folders the project's
// services mount them at; what a step learns it writes as JSON, or as the bytes asked for.
//
//   hold              /control, /purge-control: names a purge that waits, runs or is unfinished,
//                     or holds the builds back and waits until none runs
//   standing          /purge-control: how a purge stands
//   release-builds    /control: lets the builds go on
//   service-copy      /service-data: the service's data, copied by SQLite's backup API
//   release-name      /public: the name of the release in use
//   use-release NAME  /public: makes the release NAME the one in use
//   forget-key NAME   /state: forgets the key of the person NAME's second factor

import { once } from 'node:events';
import { createReadStream, rmSync } from 'node:fs';

import { forgetKey } from './first-password.js';
import { copyServiceData, holdBuilds, purgeStanding, releaseBuilds, releaseInUse, useRelease } from './volumes.js';

const say = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
const [step, ...rest] = process.argv.slice(2);

switch (step) {
  case 'hold': {
    const found = purgeStanding('/purge-control');
    if (found.standing) {
      say({ refused: found });
      break;
    }
    const { held } = await holdBuilds('/control');
    say({ held, snapshot: purgeStanding('/purge-control').snapshot });
    break;
  }
  case 'standing':
    say(purgeStanding('/purge-control'));
    break;
  case 'release-builds':
    releaseBuilds('/control');
    say({ released: true });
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
  case 'forget-key':
    say(forgetKey('/state', rest[0]));
    break;
  default:
    process.stderr.write(`No step ${step}\n`);
    process.exit(2);
}
