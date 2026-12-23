// The process in which a trial build loads one data source's module (sources.js): it imports the
// file it is given, looks whether it has the function a run calls, and runs nothing of it. It says
// what is wrong on its standard error, and exits 1.

import { writeSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const end = (status, words = '') => {
  if (words) writeSync(2, `${words}\n`);
  process.exit(status);
};
try {
  const { read } = await import(pathToFileURL(process.argv[2]).href);
  if (typeof read !== 'function') end(1, 'the module exports no function read({ state, settings, now, fetch })');
  end(0);
} catch (thrown) {
  end(1, thrown instanceof Error ? thrown.message : String(thrown));
}
