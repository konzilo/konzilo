// The countries a setting or a field shown as a country chooses among (`"control": "country"`,
// site-description.js): every country ISO 3166-1 assigns a two-letter code, by that code, which the
// source and the structured data hold. Their names are Intl's own (`Intl.DisplayNames`, type
// `region`), in whatever language they are shown in, the build's and the browser's alike, as the
// consent texts name a service provider's country: the core keeps no list of names. It reads no
// file, so that the description's checker, the intake, the build and the editor read it alike.

// The control that shows a text as a choice of a country.
export const COUNTRY = 'country';

// Every country's two-letter code, ISO 3166-1 alpha-2, in the order of the codes.
export const COUNTRY_CODES = Object.freeze(`AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ
CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH
GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB
LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM
PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG
TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW`.split(/\s+/));

const CODES = new Set(COUNTRY_CODES);

// Whether a value is a country's two-letter code, as the source holds it: in capitals, with nothing
// around it.
export const isCountryCode = (value) => typeof value === 'string' && CODES.has(value);

// Intl's names of countries in a language, a language tag such as `sv-SE`.
const namesIn = (language) => new Intl.DisplayNames([language], { type: 'region' });

// A country's name by its code in a language, `language` a language tag such as `sv-SE`: `Sverige`
// for `SE` in Swedish, `Sweden` in English. A value that is no code is given back as it is.
export function countryName(code, language) {
  if (!isCountryCode(code)) return code;
  return namesIn(language).of(code) ?? code;
}

// Every country as a choice offers it in a language: { value, label }, its code and its name in
// that language, ordered by the name as the language orders text.
export function countryOptions(language) {
  const names = namesIn(language);
  const collator = new Intl.Collator(language);
  return COUNTRY_CODES.map((value) => ({ value, label: names.of(value) ?? value })).sort((one, other) => collator.compare(one.label, other.label));
}

// The code a country's name gives in any of `languages`, each a language tag, ignoring case and the
// spaces around it, or a code written as one in any case: `SE` for `Sverige` in Swedish or `sweden`
// in English. Null for a name that gives no code, or gives different codes in different languages.
export function countryCodeOf(name, languages) {
  if (typeof name !== 'string') return null;
  const wanted = name.trim();
  if (wanted === '') return null;
  if (isCountryCode(wanted.toUpperCase())) return wanted.toUpperCase();
  const found = new Set();
  for (const language of languages) {
    const names = namesIn(language);
    const folded = wanted.toLocaleLowerCase(language);
    for (const code of COUNTRY_CODES) if ((names.of(code) ?? '').toLocaleLowerCase(language) === folded) found.add(code);
  }
  return found.size === 1 ? [...found][0] : null;
}
