// The thread a design is read in (read-apart.js): a function of read.js, by its name, and what it is
// called with.

import { parentPort, workerData } from 'node:worker_threads';

import { handedOver, takenOver } from './read-apart.js';
import * as reading from './read.js';

const { work, given } = workerData;
const { refusals, design, files } = await reading[work](...takenOver(given));
const { list, transferList } = handedOver([refusals, design, files]);
parentPort.postMessage(list, transferList);
