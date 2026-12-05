// What an Admin may save of a data source on the *Sources* page (ADR 0079): its settings, kept in
// the service's data and never in Git, as the mail settings are (ADR 0003), and whether it is turned
// off. What the page is shown is in sources-shown.js. This module imports nothing, so that the
// editor's code in the browser reads its limit as the service does.

// The longest value a setting may have: a key or an address, not a document.
export const VALUE_AT_MOST = 4096;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
// What an Admin saves of a source, `given`, { settings, off }, either left out to keep what is
// kept, checked against `declared`, its declaration, and `kept`, its settings as kept: { problems },
// by where each is, `settings.<name>` or `off`, or { settings, off }, what to keep. Each value is a
// text of no control character. A secret one is kept as given, as the *Mail* page keeps a password,
// left empty keeps its value, and given as null removes it; one that is not secret is trimmed, and
// left empty is cleared. A setting the declaration no longer names is not kept.
export function checkSourceSettings(given, { declared, kept, off }) {
  if (!isObject(given)) return { problems: { '': 'malformed' } };
  const problems = {};
  const declaredOf = new Map(declared.settings.map((one) => [one.name, one]));
  const settings = Object.fromEntries(Object.entries(kept).filter(([name]) => declaredOf.has(name)));
  if (given.settings !== undefined && !isObject(given.settings)) problems.settings = 'malformed';
  for (const [name, value] of Object.entries(isObject(given.settings) ? given.settings : {})) {
    const setting = declaredOf.get(name);
    if (!setting) {
      problems[`settings.${name}`] = 'unknown';
      continue;
    }
    if (setting.secret && value === null) {
      delete settings[name];
      continue;
    }
    const taken = typeof value === 'string' && !setting.secret ? value.trim() : value;
    if (typeof taken !== 'string' || /[\0-\x1f\x7f]/.test(taken)) problems[`settings.${name}`] = 'malformed';
    else if (taken.length > VALUE_AT_MOST) problems[`settings.${name}`] = 'too-long';
    else if (!(setting.secret && taken === '')) settings[name] = taken;
  }
  if (given.off !== undefined && typeof given.off !== 'boolean') problems.off = 'malformed';
  if (Object.keys(problems).length > 0) return { problems };
  return { settings, off: given.off ?? off };
}
