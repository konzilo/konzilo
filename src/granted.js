// What a person has said yes to removing in another way than an operator's code, as the build's
// deletion guard takes it (ADR 0028): an Admin's yes to a data source's run held back, which the
// service writes, the builder hands the intake, and the intake reports what of it a build removed.
// What a yes names has one shape, { posts, dated, rows }: `posts` the posts withdrawn, by the ledger's
// key for each; `dated` those dated ahead, by the same, which come back by themselves at their date, so
// that a yes to that is none to removing them for good; and `rows` by their dataset's name, each as
// rowKey() gives it. The builder hands the intake a list of yeses, each in that shape with the source
// commit it was written for, [{ commit, posts, dated, rows }], as what it covers goes by what the source
// has held since (still-granted.js). It reads values, and reaches nothing.

export const NOTHING_GRANTED = Object.freeze({ posts: Object.freeze([]), dated: Object.freeze([]), rows: Object.freeze({}) });

const isTexts = (value) => Array.isArray(value) && value.every((one) => typeof one === 'string');
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

// `value` as a yes, { posts, dated, rows }, each key once and each part left out as none, or null
// where it is of no such shape: a yes read from a file another hand may have written, or half
// written, says nothing.
export function grantedOf(value) {
  if (!isObject(value)) return null;
  const { posts = [], dated = [], rows = {} } = value;
  if (!isTexts(posts) || !isTexts(dated) || !isObject(rows) || !Object.values(rows).every(isTexts)) return null;
  return { posts: [...new Set(posts)], dated: [...new Set(dated)], rows: Object.fromEntries(Object.entries(rows).map(([dataset, keys]) => [dataset, [...new Set(keys)]])) };
}

// `value` as a list of yeses, each with the source commit it was written for, null where that is not
// known yet: { commit, posts, dated, rows }; or null where it is of no such shape.
export function yesesOf(value) {
  if (!Array.isArray(value)) return null;
  const yeses = value.map((one) => {
    const granted = grantedOf(one);
    return granted && { commit: typeof one.commit === 'string' ? one.commit : null, ...granted };
  });
  return yeses.includes(null) ? null : yeses;
}

// What the yeses of `list` say together, each as grantedOf() gives one: each post and each row any
// of them names, once.
export function mergedGranted(list) {
  const posts = new Set();
  const dated = new Set();
  const rows = new Map();
  for (const { posts: keys = [], dated: until = [], rows: byDataset = {} } of list) {
    for (const key of keys) posts.add(key);
    for (const key of until) dated.add(key);
    for (const [dataset, rowKeys] of Object.entries(byDataset)) {
      if (!rows.has(dataset)) rows.set(dataset, new Set());
      for (const key of rowKeys) rows.get(dataset).add(key);
    }
  }
  return { posts: [...posts], dated: [...dated], rows: Object.fromEntries([...rows].filter(([, keys]) => keys.size > 0).map(([dataset, keys]) => [dataset, [...keys]])) };
}

// What of `granted` a build spends by removing `removed`, both in the yes's shape.
export function grantedWithin(granted, removed) {
  const posts = new Set(removed.posts ?? []);
  const dated = new Set(removed.dated ?? []);
  const rows = new Map(Object.entries(removed.rows ?? {}).map(([dataset, keys]) => [dataset, new Set(keys)]));
  return {
    posts: (granted.posts ?? []).filter((key) => posts.has(key)),
    dated: (granted.dated ?? []).filter((key) => dated.has(key)),
    rows: Object.fromEntries(Object.entries(granted.rows ?? {}).map(([dataset, keys]) => [dataset, keys.filter((key) => rows.get(dataset)?.has(key))]).filter(([, keys]) => keys.length > 0)),
  };
}

// Whether `granted` names anything.
export const grantsAny = (granted) => (granted?.posts?.length ?? 0) > 0 || (granted?.dated?.length ?? 0) > 0 || Object.values(granted?.rows ?? {}).some((keys) => keys.length > 0);
