// What a run of the suite against a live copy came to, a reporter of Node's test runner beside its
// own (scripts/acceptance.js, ADR 0014): at the end, each test it left out, by its whole name and
// why, so that what no live run has proved is said and not looked for; and, where
// KONZILO_LIVE_RESULT names a file, the whole of it there, as JSON, for the live run
// (server/lib/live-part.js): { passed, failed, skipped }, how many tests passed, the whole name of
// each that failed by a fault of its own, and { name, why } of each left out.

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Whether what passed is a file in which no test ran, which the runner says as a test by its path.
const isFile = ({ name, nesting, file }) => nesting === 0 && file !== undefined && resolve(name) === resolve(file);

export default async function* liveReporter(events) {
  const result = { passed: 0, failed: [], skipped: [] };
  // The names of the suites a test is in, outermost first, and last its own.
  let names = [];
  for await (const { type, data } of events) {
    if (type === 'test:start') names = [...names.slice(0, data.nesting), data.name];
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    const name = [...names.slice(0, data.nesting), data.name].join(' > ');
    if (data.skip !== undefined) result.skipped.push({ name, why: data.skip === true || data.skip === '' ? 'it says not why' : data.skip });
    else if (type === 'test:fail') {
      if (!['subtestsFailed', 'cancelledByParent'].includes(data.details.error?.failureType)) result.failed.push(name);
    } else if (data.details.type !== 'suite' && !isFile(data)) result.passed += 1;
  }
  if (process.env.KONZILO_LIVE_RESULT) writeFileSync(process.env.KONZILO_LIVE_RESULT, JSON.stringify(result));
  yield result.skipped.length === 0 ? '\nevery test was run on the live copy\n' : `\nnot run on the live copy, ${result.skipped.length}:\n${result.skipped.map(({ name, why }) => `  ${why}: ${name}\n`).join('')}`;
}
