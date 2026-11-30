// Which share links a site has and how long they last (ADR 0032). The server's setting,
// KONZILO_SHARE_LINKS, allows both kinds, personal links alone, or none, and its ceilings hold the
// days a link lasts and the days a personal link's record is kept after it ends; no Admin can
// change any of them. Under them, an Admin's site settings, the core's settings group `shareLinks`
// in settings.json, give both figures, three days and 30 until set. The service in its role for
// editors and the editor's generated configuration read the server's alike.

import declaration from './format/settings-groups.json' with { type: 'json' };

export const OPEN = 'open';
export const PERSONAL = 'personal';

// The server's settings, by their names in the environment.
export const SHARE_LINKS_SETTING = 'KONZILO_SHARE_LINKS';
export const DAYS_CEILING_SETTING = 'KONZILO_SHARE_DAYS_CEILING';
export const RECORD_DAYS_CEILING_SETTING = 'KONZILO_SHARE_RECORD_DAYS_CEILING';

// The kinds each value of KONZILO_SHARE_LINKS allows.
const MODES = { both: [OPEN, PERSONAL], personal: [PERSONAL], none: [] };

// The most days a link lasts where the server sets no ceiling.
export const DAYS_CEILING = 30;

// An Admin's settings group, and its defaults, as the core declares them.
export const SHARE_GROUP = 'shareLinks';
const { days: DAYS, recordDays: RECORD_DAYS } = declaration[SHARE_GROUP].settings;
export const SHARE_DAYS = DAYS.default;
export const RECORD_KEPT_DAYS = RECORD_DAYS.default;

// A whole number from `least`, as given or written in figures, or null.
const wholeOf = (value, least) => {
  const number = typeof value === 'string' && /^\s*[0-9]{1,6}\s*$/.test(value) ? Number(value) : value;
  return Number.isSafeInteger(number) && number >= least ? number : null;
};

// The server's settings from `environment`: { kinds, ceilings: { days, recordDays } }, the kinds
// allowed, OPEN and PERSONAL, and each ceiling, the record's null where there is none. A value
// that is none of those throws, naming the setting, so that a site never shares more than its
// server meant.
export function shareServerSettings(environment) {
  const mode = environment[SHARE_LINKS_SETTING] || 'both';
  if (!Object.hasOwn(MODES, mode)) throw new Error(`${SHARE_LINKS_SETTING} must be both, personal or none, not ${JSON.stringify(mode)}`);
  const ceiling = (name, least) => {
    const given = environment[name];
    if (given === undefined || given === '') return null;
    const days = wholeOf(given, least);
    if (days === null) throw new Error(`${name} must be a whole number of days from ${least}, not ${JSON.stringify(given)}`);
    return days;
  };
  return {
    kinds: [...MODES[mode]],
    ceilings: { days: ceiling(DAYS_CEILING_SETTING, DAYS.min) ?? DAYS_CEILING, recordDays: ceiling(RECORD_DAYS_CEILING_SETTING, RECORD_DAYS.min) },
  };
}

// The days a link lasts and the days a personal link's record is kept after it ends, { days,
// recordDays }, from the site settings an Admin saved, `settings`, as settings.json holds them, or
// null, each under its ceiling of `ceilings`. A value no Admin could have saved counts as unset.
export function shareFigures(settings, ceilings) {
  const group = settings !== null && typeof settings === 'object' ? settings[SHARE_GROUP] : null;
  const given = group !== null && typeof group === 'object' ? group : {};
  const under = (days, ceiling) => (ceiling === null ? days : Math.min(days, ceiling));
  return {
    days: under(wholeOf(given.days, DAYS.min) ?? SHARE_DAYS, ceilings.days),
    recordDays: under(wholeOf(given.recordDays, RECORD_DAYS.min) ?? RECORD_KEPT_DAYS, ceilings.recordDays),
  };
}
