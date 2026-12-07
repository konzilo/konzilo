// A post's field of the type `post` (ADR 0088): other posts of the site, held in the source file by
// their IDs, written in the content file as each one's title, its current address where its type has
// one, and its content file, which a template reads its entry by. A choice without a page in the
// post's language is left out with a warning, and the post is published.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { run, sourcePost, written } from './lib/intake.js';

const site = Object.freeze({
  language: 'en_GB',
  types: {
    study: {
      label: 'Case study',
      plural: 'Case studies',
      collection: 'studies',
      address: '/cases/{slug}/',
      elements: ['paragraph'],
      fields: {
        industry: { label: 'Industry', type: 'post', control: 'post', postTypes: ['industry'], most: 1 },
        speakers: { label: 'Speakers', type: 'post', control: 'post', postTypes: ['speaker', 'industry'], most: 3 },
      },
    },
    industry: { label: 'Industry', plural: 'Industries', collection: 'industries', address: '/industries/{slug}/', elements: ['paragraph'] },
    speaker: { label: 'Speaker', plural: 'Speakers', collection: 'speakers', elements: ['paragraph'] },
  },
});

const ENERGY = 'aaaaaaaaaaa1';
const RETAIL = 'aaaaaaaaaaa2';
const ADA = 'bbbbbbbbbbb1';
const THE_STUDY = 'studies/cccccccccccc.md';

const study = (fields = {}) => sourcePost({ title: 'Wind at sea', slug: 'wind', status: 'published', ...fields }, 'Text.');
const industry = (title, slug, fields = {}) => sourcePost({ title, slug, status: 'published', ...fields }, 'Text.');
const speaker = (title, slug, fields = {}) => sourcePost({ title, slug, status: 'published', ...fields }, 'She speaks.');

const base = {
  [`industries/${ENERGY}.md`]: industry('Energy', 'energy'),
  [`industries/${RETAIL}.md`]: industry('Retail', 'retail'),
  [`speakers/${ADA}.md`]: speaker('Ada Lind', 'ada-lind'),
};

// The frontmatter line of `field` in the content file at `path`, parsed.
const lineOf = (result, path, field) => {
  const line = written(result)[path]?.split('\n').find((one) => one.startsWith(`${field}: `));
  return line === undefined ? undefined : JSON.parse(line.slice(field.length + 2));
};

describe('a field of the type post', () => {
  test('is written as the chosen post\'s title, address and content file, one where its most is 1', () => {
    const result = run({ ...base, [THE_STUDY]: study({ industry: ENERGY }) }, site);
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(lineOf(result, 'studies/wind.md', 'industry'), { title: 'Energy', url: '/industries/energy/', file: 'industries/energy.md' });
  });

  test('holds a list in the order chosen, each once, and a post of a type without an address without one', () => {
    const result = run({ ...base, [THE_STUDY]: study({ speakers: [ADA, RETAIL, ADA] }) }, site);
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(result.warnings.filter((one) => one.file === THE_STUDY), [], 'a site in one language chooses a post without an address in its one language, with no warning');
    assert.deepEqual(lineOf(result, 'studies/wind.md', 'speakers'), [
      { title: 'Ada Lind', file: 'speakers/ada-lind.md' },
      { title: 'Retail', url: '/industries/retail/', file: 'industries/retail.md' },
    ]);
  });

  test('follows the chosen post\'s new title and slug, with the source unchanged', () => {
    const first = run({ ...base, [THE_STUDY]: study({ industry: ENERGY }) }, site);
    const renamed = run({ ...base, [`industries/${ENERGY}.md`]: industry('Clean energy', 'clean-energy'), [THE_STUDY]: study({ industry: ENERGY }) }, site, { ledger: first.ledger });
    assert.deepEqual(renamed.refusals, []);
    assert.deepEqual(lineOf(renamed, 'studies/wind.md', 'industry'), { title: 'Clean energy', url: '/industries/clean-energy/', file: 'industries/clean-energy.md' });
  });

  test('leaves out a choice without a page now, with a warning naming the field and the post, and publishes the post', () => {
    for (const [files, words] of [
      [{ [`industries/${ENERGY}.md`]: industry('Energy', 'energy', { status: 'draft' }) }, 'the field Industry chooses ‘Energy’, which has no page now, so it is left out until it does'],
      [{ [`industries/${ENERGY}.md`]: industry('Energy', 'energy', { status: 'scheduled', date: '2027-01-01T08:00:00Z' }) }, 'the field Industry chooses ‘Energy’, which has no page now, so it is left out until it does'],
      [{ [`industries/${ENERGY}.md`]: undefined }, `the field Industry chooses a post that no longer exists (${ENERGY}), so it is left out until it is restored`],
    ]) {
      const given = Object.fromEntries(Object.entries({ ...base, ...files, [THE_STUDY]: study({ industry: ENERGY }) }).filter(([, contents]) => contents !== undefined));
      const result = run(given, site);
      assert.deepEqual(result.refusals, []);
      assert.match(written(result)['studies/wind.md'], /^title: "Wind at sea"$/m);
      assert.equal(lineOf(result, 'studies/wind.md', 'industry'), undefined);
      const warning = result.warnings.find((one) => one.file === THE_STUDY);
      assert.equal(warning.field.name, 'industry');
      assert.equal(warning.reason, words);
    }
  });

  test('leaves out a post of a type without an address that is not published, and keeps the others', () => {
    const result = run({ ...base, [`speakers/${ADA}.md`]: speaker('Ada Lind', 'ada-lind', { status: 'draft' }), [THE_STUDY]: study({ speakers: [ADA, ENERGY] }) }, site);
    assert.deepEqual(lineOf(result, 'studies/wind.md', 'speakers'), [{ title: 'Energy', url: '/industries/energy/', file: 'industries/energy.md' }]);
    assert.equal(result.warnings.find((one) => one.file === THE_STUDY).reason, 'the field Speakers chooses ‘Ada Lind’, which is not published now, so it is left out until it is');
  });

  test('leaves out a post of a type it does not choose among, with a warning', () => {
    const result = run({ ...base, [THE_STUDY]: study({ industry: ADA }) }, site);
    assert.deepEqual(result.refusals, []);
    assert.equal(lineOf(result, 'studies/wind.md', 'industry'), undefined);
    assert.equal(result.warnings.find((one) => one.file === THE_STUDY).reason, 'the field Industry chooses ‘Ada Lind’, which is not of a type the field chooses among, so it is left out; choose another');
  });

  test('refuses a value that is no ID, more posts than its most, and none where it is required, each naming the field', () => {
    const required = { ...site, types: { ...site.types, study: { ...site.types.study, fields: { ...site.types.study.fields, industry: { ...site.types.study.fields.industry, required: true } } } } };
    for (const [fields, words, described = site] of [
      [{ industry: { id: ENERGY } }, 'the field Industry holds posts by their IDs, not ‘{"id":"aaaaaaaaaaa1"}’'],
      [{ industry: 'not an id' }, 'the field Industry holds posts by their IDs, not ‘not an id’'],
      [{ industry: [ENERGY, RETAIL] }, 'the field Industry holds more posts than the 1 it takes; choose fewer'],
      [{ speakers: [ADA, ENERGY, RETAIL, 'dddddddddddd'] }, 'the field Speakers holds more posts than the 3 it takes; choose fewer'],
      [{}, 'the site cannot publish a post without the field Industry; fill it in', required],
    ]) {
      const result = run({ ...base, [THE_STUDY]: study(fields) }, described);
      const [refusal] = result.refusals;
      assert.equal(refusal?.file, THE_STUDY, JSON.stringify(fields));
      assert.equal(refusal.field.name, Object.keys(fields)[0] ?? 'industry');
      assert.equal(refusal.reason, words);
    }
  });

  test('a required field whose choice has lost its page leaves it out with a warning, and publishes the post', () => {
    const required = { ...site, types: { ...site.types, study: { ...site.types.study, fields: { industry: { ...site.types.study.fields.industry, required: true } } } } };
    const result = run({ ...base, [`industries/${ENERGY}.md`]: industry('Energy', 'energy', { status: 'draft' }), [THE_STUDY]: study({ industry: ENERGY }) }, required);
    assert.deepEqual(result.refusals, []);
    assert.ok(written(result)['studies/wind.md']);
  });

  test('deleting the chosen post goes through, and restoring it brings the choice back', () => {
    const first = run({ ...base, [THE_STUDY]: study({ industry: ENERGY }) }, site);
    const { [`industries/${ENERGY}.md`]: _gone, ...without } = base;
    const deleted = run({ ...without, [THE_STUDY]: study({ industry: ENERGY }) }, site, { ledger: first.ledger });
    assert.deepEqual(deleted.refusals, []);
    assert.equal(written(deleted)['industries/energy.md'], undefined);
    assert.equal(lineOf(deleted, 'studies/wind.md', 'industry'), undefined);
    assert.match(deleted.warnings.find((one) => one.file === THE_STUDY).reason, /no longer exists/);
    const restored = run({ ...base, [THE_STUDY]: study({ industry: ENERGY }) }, site, { ledger: deleted.ledger });
    assert.deepEqual(lineOf(restored, 'studies/wind.md', 'industry'), { title: 'Energy', url: '/industries/energy/', file: 'industries/energy.md' });
  });
});

describe('a field of the type post on a site in two languages', () => {
  const several = { ...site, language: undefined, languages: ['en_GB', 'sv_SE'] };
  const files = {
    [`industries/en-GB/${ENERGY}.md`]: industry('Energy', 'energy'),
    [`industries/sv-SE/${ENERGY}.md`]: industry('Energi', 'energi'),
    [`industries/en-GB/${RETAIL}.md`]: industry('Retail', 'retail'),
    [`speakers/en-GB/${ADA}.md`]: speaker('Ada Lind', 'ada-lind'),
  };
  const studies = (fields) => ({ 'studies/en-GB/cccccccccccc.md': study(fields), 'studies/sv-SE/cccccccccccc.md': sourcePost({ title: 'Vind till havs', slug: 'vind', status: 'published', ...fields }, 'Text.') });

  test('chooses the chosen post\'s translation in each language, held the same in both', () => {
    const result = run({ ...files, ...studies({ industry: ENERGY }) }, several);
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(lineOf(result, 'studies/en-GB/wind.md', 'industry'), { title: 'Energy', url: '/en/industries/energy/', file: 'industries/en-GB/energy.md' });
    assert.deepEqual(lineOf(result, 'studies/sv-SE/vind.md', 'industry'), { title: 'Energi', url: '/sv/industries/energi/', file: 'industries/sv-SE/energi.md' });
  });

  test('takes the main language\'s choice in a translation that holds another, with a warning', () => {
    const result = run({ ...files, 'studies/en-GB/cccccccccccc.md': study({ industry: ENERGY }), 'studies/sv-SE/cccccccccccc.md': sourcePost({ title: 'Vind till havs', slug: 'vind', status: 'published', industry: RETAIL }, 'Text.') }, several);
    assert.deepEqual(lineOf(result, 'studies/sv-SE/vind.md', 'industry'), { title: 'Energi', url: '/sv/industries/energi/', file: 'industries/sv-SE/energi.md' });
    assert.ok(result.warnings.some((one) => one.file === 'studies/sv-SE/cccccccccccc.md' && one.field?.name === 'industry'));
  });

  test('leaves out a post with an address that has no translation in the language, and takes one without an address as it is, each with a warning', () => {
    const result = run({ ...files, ...studies({ speakers: [ADA, RETAIL] }) }, several);
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(lineOf(result, 'studies/sv-SE/vind.md', 'speakers'), [{ title: 'Ada Lind', file: 'speakers/en-GB/ada-lind.md' }]);
    const reasons = result.warnings.filter((one) => one.file === 'studies/sv-SE/cccccccccccc.md').map((one) => one.reason);
    assert.deepEqual(reasons, [
      'the field Speakers chooses ‘Ada Lind’, which has no translation in Swedish (Sweden), so it chooses the post as it is',
      'the field Speakers chooses ‘Retail’, which has no translation in Swedish (Sweden), so it is left out until it has one',
    ]);
  });
});

// A post list filters by a field of the type `post`: by an ID, which its content file names by the
// chosen post's content file in the list's language, as the field writes it, or by `this`, the post
// the list sits in, which the build resolves (ADR 0039, ADR 0088).
describe('a post list filtered by a field of the type post', () => {
  const listing = { ...site, types: { ...site.types, industry: { ...site.types.industry, elements: ['paragraph', 'post-list'] } }, presentations: { list: { label: 'List' } } };
  const list = (where) => `::post-list{type="study" presentation="list" where="${where}"}`;
  // As the intake writes it, its attributes in the order of the rule data.
  const listed = (where) => `::post-list{type="study" where="${where}" presentation="list"}\n`;
  const inIndustry = (where, more = {}) => run({ ...base, [`industries/${RETAIL}.md`]: industry('Retail', 'retail', {}).replace('Text.', list(where)), [THE_STUDY]: study({ industry: ENERGY }), ...more }, listing);
  const bodyOf = (result) => written(result)['industries/retail.md'].split('---\n\n')[1];

  test('names a post by its ID in source and by its content file in the content file, for = and for !=', () => {
    const chooses = inIndustry(`industry=${ENERGY}`);
    assert.deepEqual(chooses.refusals, []);
    assert.equal(bodyOf(chooses), listed('industry=industries/energy.md'));
    assert.equal(bodyOf(inIndustry(`industry!=${ENERGY}`)), listed('industry!=industries/energy.md'));
  });

  test('keeps this, the post the list sits in, which the build resolves', () => {
    const result = inIndustry('industry=this');
    assert.deepEqual(result.refusals, []);
    assert.equal(bodyOf(result), listed('industry=this'));
  });

  test('keeps the ID of a post without a page, which no field holds, with a warning', () => {
    const result = inIndustry(`industry=${ENERGY}`, { [`industries/${ENERGY}.md`]: industry('Energy', 'energy', { status: 'draft' }) });
    assert.deepEqual(result.refusals, []);
    assert.equal(bodyOf(result), listed(`industry=${ENERGY}`));
    assert.equal(result.warnings.find((one) => one.file === `industries/${RETAIL}.md`).reason, 'a post list’s condition on Industry names ‘Energy’, which has no page here now, so no post’s field holds it');
  });

  test('refuses a value that is no ID, and this where the list sits in a post the field does not choose among', () => {
    const notId = inIndustry('industry=not an id');
    assert.equal(notId.refusals[0].reason, 'the field ‘industry’ chooses a post by its ID or ‘this’, not ‘not an id’');
    const elsewhere = run({ ...base, [`speakers/${ADA}.md`]: speaker('Ada', 'ada').replace('She speaks.', list('industry=this')) }, { ...listing, types: { ...listing.types, speaker: { ...listing.types.speaker, elements: ['paragraph', 'post-list'] } } });
    assert.equal(elsewhere.refusals[0].reason, 'the field ‘industry’ chooses among industries, so ‘this’ in a post of speakers names a post it cannot choose');
  });

  test('on a site in two languages, names the chosen post\'s translation in the list\'s language', () => {
    const several = { ...listing, language: undefined, languages: ['en_GB', 'sv_SE'] };
    const result = run({
      [`industries/en-GB/${ENERGY}.md`]: industry('Energy', 'energy'),
      [`industries/sv-SE/${ENERGY}.md`]: industry('Energi', 'energi'),
      [`industries/en-GB/${RETAIL}.md`]: industry('Retail', 'retail').replace('Text.', list(`industry=${ENERGY}`)),
      [`industries/sv-SE/${RETAIL}.md`]: industry('Handel', 'handel').replace('Text.', list(`industry=${ENERGY}`)),
    }, several);
    assert.deepEqual(result.refusals, []);
    assert.equal(written(result)['industries/en-GB/retail.md'].split('---\n\n')[1], listed('industry=industries/en-GB/energy.md'));
    assert.equal(written(result)['industries/sv-SE/handel.md'].split('---\n\n')[1], listed('industry=industries/sv-SE/energi.md'));
  });
});

// The seed reads what the intake writes back into source (demo-source.js): a choice by the chosen
// post's ID, and a post list's condition on such a field by the ID too.
describe('a field of the type post read back into source', () => {
  test('comes back from what the intake writes as the chosen posts\' IDs, a post list\'s condition among them', async () => {
    const { sourceFrom } = await import('../src/demo-source.js');
    const { siteDescription } = await import('../src/site-description.js');
    const listing = { ...site, types: { ...site.types, industry: { ...site.types.industry, elements: ['paragraph', 'post-list'] } }, presentations: { list: { label: 'List' } } };
    const result = run({ ...base, [`industries/${RETAIL}.md`]: industry('Retail', 'retail').replace('Text.', `::post-list{type="study" presentation="list" where="industry=${ENERGY};speakers!=${ADA}"}`), [THE_STUDY]: study({ industry: ENERGY, speakers: [ADA, RETAIL] }) }, listing);
    assert.deepEqual(result.refusals, []);
    const published = result.files.filter(({ path }) => path.endsWith('.md')).map(({ path, contents }) => ({ path, content: contents }));
    const source = sourceFrom(siteDescription(listing), published);
    const idOf = (path) => /([0-9a-f]{12})\.md$/.exec(source.find((file) => file.content.includes(`slug: "${path}"`) || file.content.includes(`slug: ${path}\n`)).path)[1];
    const studyFile = source.find(({ path }) => path.startsWith('studies/')).content;
    assert.match(studyFile, new RegExp(`^industry: "?${idOf('energy')}"?$`, 'm'));
    assert.match(studyFile, new RegExp(`^speakers:\\n  - "?${idOf('ada-lind')}"?\\n  - "?${idOf('retail')}"?$|^speakers: \\["?${idOf('ada-lind')}"?, ?"?${idOf('retail')}"?\\]$`, 'm'));
    const retailFile = source.find(({ path }) => path === `industries/${idOf('retail')}.md`).content;
    assert.match(retailFile, new RegExp(`where="industry=${idOf('energy')};speakers!=${idOf('ada-lind')}"`));
    // And the intake takes that source back to the same content.
    const again = run(Object.fromEntries(source.map(({ path, content }) => [path, content])), listing);
    assert.deepEqual(again.refusals, []);
    assert.equal(written(again)['studies/wind.md'], written(result)['studies/wind.md']);
    assert.equal(written(again)['industries/retail.md'], written(result)['industries/retail.md']);
  });
});
