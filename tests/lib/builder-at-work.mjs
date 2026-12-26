// A builder in a process of its own, for a test to stop or to kill: the builder's life
// (src/build/requests.js) in the folder of marks given, over a build that never ends, which says
// `building` once it is under way.

import { setTimeout as after } from 'node:timers/promises';

import { buildControl } from '../../src/build/record.js';
import { buildOnRequest } from '../../src/build/requests.js';
import { endOnSignal } from '../../src/build/stopped.js';

const control = buildControl(process.argv[2]);
endOnSignal(control);
control.noteStart(60_000);
control.request();
await buildOnRequest({
  control,
  every: 10,
  build: async () => {
    process.stdout.write('building\n');
    for (;;) await after(1000);
  },
});
