// The signals by which a process of index.js ends itself, by the limit it has passed, so that whoever
// started it can tell which: each of them ends a process that does nothing about it, and at once.
export const OVER = { memory: 'SIGTERM', work: 'SIGUSR2' };
