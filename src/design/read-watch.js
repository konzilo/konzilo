// The thread that ends the process it runs in (read-child.js) as soon as the process holds more memory
// than it may, `memory` in MB: all that the system counts as its own, whatever it is held for.

import { workerData } from 'node:worker_threads';

// How often it looks, in ms: a picture takes a tenth of a second or so to fill as much as a design may.
const LOOKS = 10;

setInterval(() => {
  if (process.memoryUsage.rss() > workerData.memory * 1024 * 1024) process.kill(process.pid, 'SIGKILL');
}, LOOKS);
