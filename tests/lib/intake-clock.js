// The clock of an intake a test runs, loaded with `--import` before the intake's command: the
// command runs at the moment KONZILO_TEST_NOW names, as it does with `--now`, where it is given no
// moment of its own, so that a build stands where the test puts it, on either side of a moment.

if (process.env.KONZILO_TEST_NOW && !process.argv.includes('--now')) process.argv.push('--now', process.env.KONZILO_TEST_NOW);
