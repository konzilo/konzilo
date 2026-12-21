// A way on, as a refusal gives it: `what` it does, and below it each of `commands`, on a line of
// its own, as it is typed.
export const way = (what, ...commands) => [what, ...commands.map((command) => `  ${command}`)].join('\n');
