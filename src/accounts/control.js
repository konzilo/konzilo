// What the service for editors and the accounts' program share, in a folder only the two of them
// mount (ADR 0008), so that no other program, the builder that runs the site's code least of all,
// can ask for an account: a request, such as a colleague to add or a role to change, and the
// program's answer, each by the request's name, and each taken as soon as it is read. Written whole
// and then moved into place, so that a reader never meets half a file.

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const REQUEST = 'accounts-request.json';
const ANSWER = 'accounts-answer.json';

// The name the service gives a request.
export const isRequestId = (id) => typeof id === 'string' && /^[0-9a-z-]{1,64}$/.test(id);

// `folder`: the folder, or null for none, where what is written is kept in memory alone, as for a
// service with no accounts' program beside it.
export function accountsControl(folder) {
  const kept = new Map();
  const write = (name, value) => {
    if (folder === null) return void kept.set(name, JSON.stringify(value));
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, `${name}.new`), `${JSON.stringify(value)}\n`);
    renameSync(join(folder, `${name}.new`), join(folder, name));
  };
  const read = (name) => {
    try {
      const value = JSON.parse(folder === null ? kept.get(name) ?? 'null' : readFileSync(join(folder, name), 'utf8'));
      return isRequestId(value?.id) ? value : null;
    } catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
      throw error;
    }
  };
  const takeIf = (name, id) => {
    if (read(name)?.id !== id) return;
    if (folder === null) kept.delete(name);
    else rmSync(join(folder, name), { force: true });
  };
  return {
    // What the service asks, { id, kind, ... }, and the program takes by its name.
    ask: (request) => write(REQUEST, request),
    request: () => read(REQUEST),
    takeRequest: (id) => takeIf(REQUEST, id),
    // The program's answer, { id, ... }, which the service reads by the request's name and takes.
    answer: (answer) => write(ANSWER, answer),
    answerTo: (id) => {
      const answer = read(ANSWER);
      return answer?.id === id ? answer : null;
    },
    takeAnswer: (id) => takeIf(ANSWER, id),
  };
}
