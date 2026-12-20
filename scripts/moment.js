// A moment as the lines of the gate, its heartbeat and the machine's turn show it: to the minute,
// in UTC, the zone the gate record and the reports' names keep, and said so, 2026-12-20 12:40 UTC,
// as the gate's summary shows when a kept pass ran (scripts/gate-passes.js).
export const shownAt = (at) => {
  const iso = new Date(at).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
};
