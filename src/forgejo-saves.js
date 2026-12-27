// What an answer of Forgejo's to a save through its API says of the save: whether another came first,
// and whether it is worth making again, which it is a few times, after a wait. The builder's own
// saves, the service's for editors and the editor's code in the browser share it, so it imports
// nothing.

// How many times a save is made at most.
const TRIES = 4;

const wait = (ms) => new Promise((go) => setTimeout(go, ms));

// Whether `answer`, Forgejo's to a save it turned away, a Response whose body nobody has read, which
// this reads, says that another save came first: the version is out of date or the file made since
// (409, 422), or gone since (404), or another push moved the branch while Forgejo made this save's,
// which it answers 403, as it does an account that may not save, so that only its message, which
// begins `PushRejected`, tells the two apart.
export async function anotherCameFirst(answer) {
  const said = await answer.json().catch(() => null);
  return [404, 409, 422].includes(answer.status) || (answer.status === 403 && String(said?.message).startsWith('PushRejected '));
}

// After Forgejo turned the save's try number `tried` away with `answer`, as anotherCameFirst() takes
// it: waits, by `pause(ms)`, and gives true where the save is worth making again, after another came
// first, a lock or Forgejo's own failure, before the last try; else gives false at once. Each wait is
// longer than the one before, and by a little chance, so that two saves that collided do not collide
// again.
export async function saveAgain(answer, tried, pause = wait) {
  if (tried >= TRIES || !(await anotherCameFirst(answer) || answer.status === 423 || answer.status >= 500)) return false;
  await pause(200 * tried + Math.random() * 400);
  return true;
}
