// The process the migration steps run in (ADR 0091), which steps.js starts under Node's permission
// model, reading this file, the core's src/node-exit.js and a copy of the steps' folder alone: so it
// imports nothing but Node's own modules. It takes the steps and the files from its parent, imports each step in its number's
// order, hands it each file of a kind it exports a function for, not yet brought past it, and tells
// its parent each file a step changed, or the first step that threw or gave back what no file of
// its kind holds, with the file and why. Before each step and file it tells its parent which, so
// that one stopped at the time limit is named.

import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Why what a step gave back is no file of its kind, or null.
function shapeProblem(kind, value) {
  if (value === undefined) return 'the step gave nothing back: a step returns the file\'s new content, or the content it was given';
  if (kind === 'posts') return isObject(value) && isObject(value.data) && typeof value.body === 'string' ? null : 'a post is { data, body }, its frontmatter as an object and its body as text';
  if (kind === 'datasets') {
    const fine = isObject(value) && Array.isArray(value.columns) && value.columns.every((one) => typeof one === 'string') && Array.isArray(value.rows) && value.rows.every(isObject);
    return fine ? null : 'a dataset is { columns, rows }, its columns\' names and each row an object of them';
  }
  return isObject(value) ? null : `a file of ${kind} is an object, as its JSON holds it`;
}

// The function a step's module gives for a file of `kind`, of `of`, or null where it gives none.
function handOf(module, { kind, of }) {
  const given = module[kind];
  if (kind === 'menus' || kind === 'settings') return typeof given === 'function' ? given : null;
  return isObject(given) && typeof given[of] === 'function' ? given[of] : null;
}

const messageOf = (thrown) => (thrown instanceof Error ? thrown.message : String(thrown));
const told = (message) => new Promise((go) => process.send(message, go));

process.once('message', async ({ steps, items }) => {
  const values = items.map(({ value }) => value);
  const by = items.map(() => []);
  for (const step of steps) {
    let module;
    try {
      await told({ running: { step: step.name, file: null } });
      module = await import(pathToFileURL(step.file).href);
    } catch (thrown) {
      await told({ failed: { step: step.name, file: null, message: messageOf(thrown) } });
      process.exit(0);
    }
    for (const [at, item] of items.entries()) {
      if (item.from >= step.number) continue;
      const hand = handOf(module, item);
      if (hand === null) continue;
      await told({ running: { step: step.name, file: item.path } });
      let given;
      try {
        given = JSON.parse(JSON.stringify(await hand(structuredClone(values[at]), { path: item.path, id: item.id, language: item.language, ...(item.kind === 'menus' ? { name: item.of } : {}) })) ?? null) ?? undefined;
      } catch (thrown) {
        await told({ failed: { step: step.name, file: item.path, message: messageOf(thrown) } });
        process.exit(0);
      }
      const problem = shapeProblem(item.kind, given);
      if (problem) {
        await told({ failed: { step: step.name, file: item.path, message: problem } });
        process.exit(0);
      }
      if (isDeepStrictEqual(given, values[at])) continue;
      values[at] = given;
      by[at].push(step.name);
    }
  }
  await told({ changed: values.map((value, at) => ({ at, value, by: by[at] })).filter(({ by: changedBy }) => changedBy.length > 0) });
  process.exit(0);
});
