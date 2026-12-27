// The thread that ends the process it runs in (child.js) as soon as the process holds more memory than it
// may, or has worked longer than it may on what it was last given: `memory`, in MB, all that the system
// counts as its own, whatever it is held for; and `work`, in ms of the processors' time, or null, so that a
// busy machine takes none of it.

import { parentPort, workerData } from 'node:worker_threads';

import { OVER } from './over.js';

const { memory, work } = workerData;

// How often it looks, in ms: a picture takes a tenth of a second or so to fill as much as it may.
const LOOKS = 10;

const worked = () => {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
};

// What the process had worked as it was given what it works on now, or null while it rests.
let from = null;
parentPort.on('message', (begins) => {
  from = begins ? worked() : null;
});

setInterval(() => {
  if (process.memoryUsage.rss() > memory * 1024 * 1024) process.kill(process.pid, OVER.memory);
  else if (work !== null && from !== null && worked() - from > work) process.kill(process.pid, OVER.work);
}, LOOKS);
