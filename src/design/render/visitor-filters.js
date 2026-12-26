// Filtering a list by CSS. A stylesheet cannot compare a control's value with an item's, so each control carries a key the
// stylesheet knows in advance: its group's place in the form and its value's place in the group, both from 1, as `g-v`.
// An item carries the keys of every value it has, and visitor-filters.css holds one rule a group and one alternative a
// value, up to these limits. The form itself submits as an ordinary GET form.
export const FILTER_GROUPS = 3;
export const FILTER_VALUES = 24;
export function filterKeys(groups) {
  if (groups.length > FILTER_GROUPS) throw new RangeError(`A filtered list filters by CSS with at most ${FILTER_GROUPS} groups`);
  return new Map(groups.map((group, g) => {
    const values = [...new Set(group.options.map((option) => option.value).filter(Boolean))];
    if (values.length > FILTER_VALUES) throw new RangeError(`A filtered list filters by CSS with at most ${FILTER_VALUES} values a group`);
    return [group.name, new Map(values.map((value, v) => [value, `${g + 1}-${v + 1}`]))];
  }));
}
// An item's `data-konzilo-matches`: the keys of its values, in the groups' order.
export function itemMatches(keys, filters = {}) {
  return [...keys].flatMap(([name, values]) => {
    const carried = filters[name] ?? [];
    return [...values].filter(([value]) => (Array.isArray(carried) ? carried : [carried]).includes(value)).map(([, key]) => key);
  }).join(' ');
}
