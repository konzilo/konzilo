// Why a run of a data source failed (ADR 0044, ADR 0079), by the kind the service keeps as the
// source's last failure, which the editor's *Sources* and *Publishing* pages say in words, and the
// time a run may take, past which it fails as `timeout`, which they name. This module imports
// nothing, so that the editor's code in the browser reads it as the service does.

// The time a run may take, its fetches and its answer whole.
export const RUN_TIME = 120_000;

// The kinds of failure a source's run is recorded with, beside each post or row the last build
// refused as the source wrote it, which the build's record says (refusedOf() of
// src/service/source-records.js): `timeout`, past the time a run may take; `threw`, with the
// module's message; `invalid`, naming what in its answer is of no shape the core takes;
// `too-large`, its answer or its state over its limit; `dataset-too-large`, naming each dataset its
// rows would make larger than a dataset may be; and `not-saved`, where what it gave could not be
// written to the source repository.
export const SOURCE_FAILURES = Object.freeze({ TIMEOUT: 'timeout', THREW: 'threw', INVALID: 'invalid', TOO_LARGE: 'too-large', DATASET_TOO_LARGE: 'dataset-too-large', NOT_SAVED: 'not-saved' });
