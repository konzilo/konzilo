// Sveltia's configuration, made from the site description and the settings
// groups, so that nothing is stored that could drift (ADR 0029), in one interface
// language: its labels are the core's catalogues' in that language, and the
// site's own as the site description gives them in it (ADR 0066). The source files
// it reads and writes are those ADR 0026 names: a post or a term under its
// collection's folder, named by an ID that never changes, and a reference by that
// ID. Empty optional fields are left out, since the intake's schemas refuse an
// empty string.

import { adminPaths } from '../format/admin-path.js';
import { ARTICLE, AUTHORS, BUILT_IN_TYPES, CATEGORY, descriptionLabel, followsParts, imageLabel, keepsOrder, pageTypeOf, TOPICS } from '../format/built-in-types.js';
import { addressTemplate, addressTermFields, CANONICAL_PATTERN } from '../format/addresses.js';
import { comingFolder, DATE_BY_MOMENT, VERSION_MOMENT, VERSION_OF } from '../format/coming-version.js';
import { DOCUMENT, DOCUMENT_LIBRARY_FOLDER, DOCUMENT_SLUG, DOCUMENTS_FOLDER } from '../format/documents.js';
import { isOwnField, POST } from '../format/field-kinds.js';
import { IMAGE_LIBRARY_FOLDER } from '../format/masters.js';
import { MENU_DESCRIPTION_LENGTH, menuFile } from '../format/menus.js';
import { LONGEST_SLUG } from '../format/slug.js';
import { DRAFT, POST_STATUSES } from '../format/post-status.js';
import { PUBLISHED_WITH, TRANSLATIONS_TOGETHER } from '../format/publishing-sets.js';
import { DATASET_ATTRIBUTE } from '../format/components.js';
import { declaredNames, INSERT, MOMENT, POST_TYPES, postListModel } from '../site-description.js';
import { SHARING_SAFE, SHARING_SIZE } from '../format/article-parts.js';
import { TAG_MANAGER_GROUP, WITHOUT_STORAGE } from '../format/tag-manager.js';
import { UTC } from '../format/time-zone.js';
import { DISPLAY_WIDTH_WIDGET, FOCAL_POINT_WIDGET, IMAGE_WIDGET, LOSSLESS_WIDGET } from './image/widget.js';
import { DOCUMENT_COVER_WIDGET, DOCUMENT_FILE_WIDGET, DOCUMENT_PAGES_WIDGET } from './document/widget.js';
import { framesOf } from './image/frames.js';
import { STRUCTURE_WIDGET } from './structure/widget.js';
import { AUTHORS_WIDGET } from './authors/widget.js';
import { POSTS_WIDGET } from './posts/widget.js';
import { SCHEMA_WIDGET, SLUG_WIDGET, TEXT_WIDGET } from './parts/widgets.js';
import { formatOf, GIVEN_ONCE } from './given-once.js';
import { inCatalogue, interfaceLanguageTag, labelIn, labelInPhrase, localeTextIn, text } from '../catalogues.js';
import { COUNTRY, countryOptions } from '../format/countries.js';
import { BODY_WIDGET } from './body/widget.js';
import { PUBLISHING_WIDGET } from './publishing/widget.js';
import { SHARES_FIELD, SHARES_WIDGET } from './shares/widget.js';
import { PUBLISHED_WITH_WIDGET, TRANSLATIONS_TOGETHER_WIDGET } from './publishing-sets/widget.js';
import { SHARE_GROUP, shareServerSettings } from '../share-settings.js';
import { TRIGGERS_WIDGET } from './schedule/widget.js';
import { DATE_BY_MOMENT_WIDGET, VERSION_DATE_WIDGET, VERSION_OF_WIDGET } from './coming-version/widget.js';
import { COMING_VERSIONS_FIELD, COMING_VERSIONS_WIDGET, STATUS_WIDGET } from './post-status/widget.js';
import { BUILT_IN_FORMAT, GROUP_PREFIX, GROUP_WIDGET, OWN_FORMAT } from './groups/widget.js';
import { SETTING_WIDGET } from './settings/widget.js';
import { SERVICE_ID_WIDGET, SERVICES_FILE } from './services/widget.js';
import { HOST_KINDS, SAFEGUARDS, STORAGE_KINDS } from '../consent/lists.js';
import { isLocalName, LOOPBACK } from '../local-names.js';
import { COLLECTION_GROUPS, inGroups } from './list-groups.js';

// The class an article's text stands within on its page, by which its headings are drawn a step
// smaller than a page's (design/css/article-text.css).
const ARTICLE_TEXT = 'kz-article-body';

// How deep a menu's entries go in the form. Sveltia has no recursive field.
const MENU_DEPTH = 3;

const SLUG = { template: '{{uuid_short}}', editable: false };

// A post's title, which its form holds in its first field group, and which Sveltia names a post
// by, in its lists and in a choice of a post (ADR 0071).
const POST_TITLE = `${GROUP_PREFIX}name.title`;

// A field on a site in several languages: written per language, or kept alike.
const TRANSLATED = { i18n: true };
const SAME_IN_EACH = { i18n: 'duplicate' };
// A field of the site's own, as its `translated` says (site-description.js).
const wayOf = (field) => (field.translated ? TRANSLATED : SAME_IN_EACH);

// Every public host the site at the origin `site` answers on, each with its port where it has one:
// its own, and for a local copy, by whichever local name it goes by, each of the loopback's names
// at its port, as a local copy answers on them all (ADR 0002); a server's site answers on its one
// host.
function publicHosts(site) {
  const { host, hostname, port } = new URL(site);
  if (!isLocalName(hostname)) return [host];
  return [host, ...LOOPBACK.filter((name) => name !== hostname).map((name) => (port ? `${name}:${port}` : name))];
}

/**
 * @param {object} description the form siteDescription() returns
 * @param {object} place where this copy of the site is
 * @param {string} place.forgejo Forgejo's public origin
 * @param {string} place.repository `<organisation>/<repository>`
 * @param {string} place.clientId the OAuth client of this Forgejo
 * @param {string} place.site the public site's origin
 * @param {string} [place.language] the interface language, by default the site's
 * @param {object} [place.ratios] the aspect ratio of each context the site draws images in, its
 *   design's with those of its konzilo({ images }) over them, { card: '1:1' } (src/design-ratios.js),
 *   for the frames an editor places an image's focal point by
 * @param {object} [place.shareLinks] which share links the server allows and its ceilings, as
 *   share-settings.js reads them, { kinds, ceilings: { days, recordDays } }, both kinds and a link
 *   at most 30 days by default (ADR 0032)
 * @param {object} [place.bodyStyles] the site's body styles as the Crepe field loads them,
 *   { stylesheet, bodyClass }, the stylesheet's address beside this configuration and the classes
 *   a body stands within on the page, a space between them, or null (src/field-body-styles.js)
 * @param {number} [place.steps] the number of the site's last migration step, 0 where it has none
 *   (ADR 0091)
 */
export function cmsConfig(description, { forgejo, repository, clientId, site, preview = null, language: interfaceLanguage = description.interfaceLanguage, ratios = {}, bodyStyles = null, shareLinks = shareServerSettings({}), steps = 0 }) {
  const say = (key, values) => text(interfaceLanguage, `form.${key}`, values);
  // A label of the site's own, as its site description gives it, in the interface language.
  const own = (label) => labelIn(label, interfaceLanguage);
  // The same where Sveltia puts it in the middle of a phrase of its own, such as "Skapar {name}":
  // its first letter lowered, but in an abbreviation (ADR 0066).
  const inPhrase = (label) => labelInPhrase(label, interfaceLanguage);
  const several = description.languages.length > 1;
  const within = (extra) => (several ? extra : {});
  const { forms, editable } = declaredNames(description);
  // What the body field's block menu offers of them: each form by its label, in the interface
  // language where the site has that language, else in its main language (localeTextIn()), and the
  // right to object where the site counts visits without storage before consent.
  const formLabels = Object.fromEntries(Object.values(description.forms ?? {}).filter(Boolean).map((form) => [form.name, localeTextIn(form.label, interfaceLanguage)]));
  const countsWithoutStorage = (description.consent?.departures ?? []).some(({ departure }) => departure === WITHOUT_STORAGE) ? { countsWithoutStorage: true } : {};
  // What the body field's internal links need (ADR 0035): every public host the site answers on,
  // whose addresses of posts and term pages become internal links, and what each type and taxonomy
  // a link may lead to is called, which a title found by search is shown with.
  const labelsOf = (declared) => Object.fromEntries(Object.entries(declared ?? {}).filter(([, one]) => one.address != null).map(([name, one]) => [name, own(one.label)]));
  const links = { hosts: publicHosts(site), types: labelsOf(description.types), taxonomies: labelsOf(description.taxonomies) };

  // What a post list in a body may name (ADR 0039): postListModel() of the site, which the intake
  // checks a list against, so that the list's dialog offers exactly that, with the labels the
  // dialog and the list's sentence show in the interface language, a select's options' among
  // them, and the folder each
  // taxonomy's terms are read from by name, the main language's on a site in several. Each
  // body's field gives the type of its post beside it, `within`, which a list ordered as related
  // checks.
  const lists = (() => {
    const model = postListModel(description);
    const mainTag = several ? description.languages.find((language) => language.main).tag : null;
    const fieldLabel = (type, name) => {
      const declared = type.fields.find((one) => one.name === name);
      if (declared.kind === 'date') return say('date');
      if (declared.kind === 'modified') return say('modified');
      return own(declared.label);
    };
    // A select's options' labels in the interface language, as its field in the form shows them,
    // which a condition on it offers and the list's sentence says.
    const listedOptionLabels = (type, name) => {
      const declared = type.fields.find((one) => one.name === name);
      if (!declared.optionLabels) return {};
      return { optionLabels: Object.fromEntries(declared.options.map((value) => [value, localeTextIn(declared.optionLabels[value], interfaceLanguage)])) };
    };
    return {
      types: Object.fromEntries(Object.entries(model.types).map(([name, { taxonomies, ranks, fields }]) => {
        const type = description.types[name];
        return [name, {
          label: own(type.label),
          plural: own(type.plural),
          taxonomies: taxonomies.map((one) => {
            const taxonomy = description.taxonomies[one.name];
            return { name: one.name, label: own(taxonomy.label), plural: own(taxonomy.plural), folder: mainTag ? `${taxonomy.collection}/${mainTag}` : taxonomy.collection };
          }),
          ranks,
          fields: Object.fromEntries(Object.entries(fields).map(([field, value]) => [field, { ...value, ...listedOptionLabels(type, field), label: fieldLabel(type, field) }])),
        }];
      })),
      presentations: Object.fromEntries(Object.entries(model.presentations).map(([name, { options }]) => {
        const presentation = description.presentations[name];
        return [name, { label: own(presentation.label), options: options.map((option) => ({ ...option, label: own(presentation.options.find((one) => one.name === option.name).label) })) }];
      })),
    };
  })();

  const required = (field) => ({ required: field === true });

  // The frames an editor places an image's focal point by (image/focal-point.js), each an aspect
  // ratio and the contexts that crop an image to it: the design's, and the sharing image's, the
  // same wherever the point is moved.
  const frames = framesOf(ratios);

  // An image from the image library, the one place an editor finds images, with its alt text
  // copied in where the field has one (image/register.js). Its value is { src, alt }, as the
  // source holds it, and a post's image its focal point too, `focalPoint`, where the field has
  // `frames`.
  const smallest = description.images?.smallestWidth ? { smallestWidth: description.images.smallestWidth } : {};
  // On a site in several languages its value is each language's, so that the alt text is too.
  const imageField = (name, label, extra = {}, withAlt = true) => ({
    name,
    label: own(label),
    widget: IMAGE_WIDGET,
    alt: withAlt,
    ...smallest,
    ...extra,
    ...(withAlt ? within(TRANSLATED) : {}),
  });

  // A document library entry's title, as Sveltia names an entry by it and shows it in a choice of
  // documents: its own on a site in one language, and the main language's on a site in several,
  // where the entry holds one by locale.
  const mainLocale = description.languages.find((language) => language.main)?.locale ?? description.languages[0].locale;
  const DOCUMENT_TITLE = several ? `title.${mainLocale}` : 'title';

  // The post a choice of one leads to. A relation names one collection, so a choice
  // of a post is among the built-in pages where the site has them, and otherwise among
  // the first type with an address.
  const chooseAmong = () => pageTypeOf(description.types);

  // Nothing is made from inside another's form, but for a post's terms, where a new one is
  // what the choice is for.
  const relation = (collection, display, extra = {}) => ({
    widget: 'relation',
    collection,
    value_field: '{{slug}}',
    display_fields: [display],
    search_fields: [display],
    allow_add: false,
    ...extra,
  });

  // A value's field, by the type and control it is declared with. The core's settings give
  // their label, help and options' labels by language, as the catalogues hold them
  // (settings-groups.js), and a site's own its label as its site description does. A post's
  // field of the site's own gives its select's options' labels by locale, as visitors read them
  // (site-description.js), each shown in the interface language where the site has that
  // language, else in its main language (localeTextIn()), as a form's label is: `labelShown`
  // gives one in the interface language.
  const valueField = (setting, labelShown = own) => {
    const common = {
      name: setting.name,
      label: own(setting.label),
      required: setting.required === true,
      ...(setting.help ? { hint: own(setting.help) } : {}),
    };
    // A default that says where its value comes from, such as the site's title, is
    // the intake's to resolve; Sveltia takes only a plain value.
    const given = ['string', 'number', 'boolean'].includes(typeof setting.default) ? { default: setting.default } : {};
    // A number's bounds, which Sveltia's field holds it within before the intake would refuse it.
    const bounds = { ...(setting.min === undefined ? {} : { min: setting.min }), ...(setting.max === undefined ? {} : { max: setting.max }) };
    switch (setting.type) {
      case 'number':
        return { ...common, ...given, ...bounds, widget: 'number', value_type: 'float' };
      case 'integer':
        return { ...common, ...given, ...bounds, widget: 'number', value_type: 'int' };
      case 'boolean':
        return { ...common, ...given, widget: 'boolean', required: false };
      case 'date':
        return { ...common, ...given, widget: 'datetime', time_format: false, format: 'YYYY-MM-DD' };
      // A moment, taken in the browser's zone, which the editor names under it, and written in UTC,
      // as the post's own date is (ADR 0083).
      case MOMENT:
        return { ...common, widget: 'datetime', input_timezone: 'local', output_utc: true };
      case 'post': {
        const among = chooseAmong();
        return among === null
          ? { ...common, widget: 'string' }
          : { ...common, ...relation(among.collection, POST_TITLE), required: false };
      }
      // An insert is chosen among the posts of the one type without an address its setting
      // names, and none that is a draft, which the intake would leave out (ADR 0082).
      case INSERT:
        return { ...common, ...relation(description.types[setting.postType].collection, POST_TITLE, { filters: [{ field: `${GROUP_PREFIX}status.status`, values: [DRAFT], exclude: true }] }), required: false };
      case 'image':
        return imageField(setting.name, setting.label, { required: false });
      default:
        if (setting.control === 'select') {
          const options = setting.optionLabels ? setting.options.map((value) => ({ value, label: labelShown(setting.optionLabels[value]) })) : setting.options;
          return { ...common, ...given, widget: 'select', options };
        }
        // A country is chosen among every country, each named in the interface language and
        // ordered by that name, and stored as its two-letter code (format/countries.js).
        if (setting.control === COUNTRY) return { ...common, ...given, widget: 'select', options: countryOptions(interfaceLanguageTag(interfaceLanguage)) };
        return { ...common, ...given, widget: setting.control === 'textarea' ? 'text' : 'string' };
    }
  };

  // A setting with a default is the core's field for a setting, which draws Sveltia's own field
  // with the default where the settings file holds no value (settings/register.js, ADR 0033).
  // Sveltia gives a field's default only where the file holds the setting's group, and writes it
  // into the file at the next save, so it is given none of its own.
  const withDefault = (made) => {
    if (!('default' in made)) return made;
    return { name: made.name, label: made.label, required: false, ...(made.hint ? { hint: made.hint } : {}), widget: SETTING_WIDGET, field: made };
  };

  // A setting that is translated holds a text per language on a site in several, which Sveltia
  // offers as "Lägg till {label}", so its label is as it stands there. It is marked, so that a
  // value the file gives once is read as each language's (given-once.js).
  const settingField = (setting) => {
    if (!setting.translated || !several) return withDefault(valueField(setting));
    return {
      name: setting.name,
      label: inPhrase(setting.label),
      widget: 'object',
      required: false,
      [GIVEN_ONCE]: true,
      fields: description.languages.map((language) => withDefault(valueField({
        ...setting,
        name: language.locale,
        label: language.tag,
        translated: false,
        default: setting.defaults ? inCatalogue(setting.defaults, language.locale) : setting.default,
      }))),
    };
  };

  const settingFields = (settings) => settings.map(settingField);

  const part = (name, label, hint, fields) => ({
    name,
    label: own(label),
    widget: 'object',
    required: false,
    accordion: true,
    collapsed: true,
    ...(hint ? { hint: own(hint) } : {}),
    fields,
  });

  // Matomo's time zone, where the Tag manager settings give none, is the site's, which its field
  // shows as its default on a site that declares one (ADR 0050).
  const zoned = (group) => (group.name !== TAG_MANAGER_GROUP || description.timeZone === UTC ? group.settings
    : group.settings.map((setting) => (setting.name === 'timeZone' ? { ...setting, default: description.timeZone } : setting)));
  const groupField = (group) => {
    const parts = [
      ...settingFields(zoned(group)),
      ...group.parts.map((one) => part(one.name, one.label, one.description, settingFields(one.settings))),
      ...(group.types === null ? [] : [part('types', say('perType'), null, group.types.map((one) => part(one.type, one.label, null, settingFields(one.settings))))]),
      // A form's part by its label, one by locale in the interface language where the site has it.
      ...(group.each ?? []).map((one) => part(one.name, localeTextIn(one.label, interfaceLanguage), null, settingFields(one.settings))),
    ];
    return part(group.name, group.label, group.description, parts);
  };

  // Search, sharing and structured data: three groups of the source's own, beside the
  // post's fields, closed, since an editor who sets none of it leaves the defaults to say it
  // (ADR 0029). The content file holds them as one map (the intake's seoValue()).

  // A post of a type with a teaser, every built-in type and a type of the site's own that
  // declares one, shows in its search and sharing fields what its teaser shows, as its head
  // does (article-parts.js); another type's leave it to its templates.

  // The fields whose term a type's address holds, each by its name and its taxonomy's
  // collection, and the language folder of the term files that give a term's slug where the
  // form does not say its pane's language, the main language's, which the form reads to show
  // the post's address as its values stand (parts/address.js); a term's slug is its own in each
  // language.
  const addressTerms = (type) => {
    const fields = addressTermFields(type);
    if (fields.length === 0) return {};
    return { addressTerms: fields.map((field) => ({ name: field.name, collection: field.taxonomy.collection })), termFolder: several ? description.languages[0].tag : null };
  };

  // A post's own address, which the slug field links and the canonical address field shows while
  // the post names none: its type's address with its tokens, `{slug}` or `{path}`, its date's and
  // its term's, as the site description declares it, which the form fills from the values it
  // holds as they stand (parts/address.js); on a site in several languages one for the language
  // of each pane, by its tag, after its prefix (parts/register.js).
  const ownAddress = (type) => {
    if (type.address === null) return null;
    if (!several) return addressTemplate(type);
    return Object.fromEntries(description.languages.map((language) => [language.tag, addressTemplate(type, language)]));
  };

  // Share links are where this copy has the live preview's host, where they open, and the server
  // allows a kind of them (ADR 0032). How long they last is an Admin's site setting, each held to
  // the server's ceiling, which its hint names, and Sveltia's own field refuses a value above.
  const sharing = preview !== null && shareLinks.kinds.length > 0;
  const shareGroup = (group) => ({
    ...group,
    settings: group.settings.map((setting) => {
      const ceiling = shareLinks.ceilings[setting.name] ?? null;
      if (ceiling === null) return setting;
      return { ...setting, max: ceiling, help: `${own(setting.help)} ${say('shareLinksCeiling', { days: ceiling })}` };
    }),
  });
  const settingsGroups = description.groups.flatMap((group) => {
    if (group.name !== SHARE_GROUP) return [group];
    return sharing ? [shareGroup(group)] : [];
  });

  // The separator a title tag takes until the site's settings give another: the Search and
  // sharing settings' default (parts/register.js).
  const separator = description.groups.find((group) => group.name === 'search')?.settings.find((setting) => setting.name === 'separator')?.default ?? '';

  const seoFields = (type) => {
    const teaser = followsParts(type);
    const shown = (rule, more = {}) => (teaser ? { widget: TEXT_WIDGET, fallback: rule, ...more } : { hint: say('seoFollows') });
    const group = (name, fields) => ({
      name,
      label: say(name),
      widget: 'object',
      required: false,
      accordion: true,
      collapsed: true,
      ...within(TRANSLATED),
      fields: fields.map((one) => ({ required: false, ...one, ...within(TRANSLATED) })),
    });
    return [
      group('search', [
        { name: 'title', label: say('seoTitle'), widget: 'string', ...shown('searchTitle', { separator }) },
        { name: 'description', label: say('seoDescription'), widget: 'text', ...(teaser ? { widget: TEXT_WIDGET, multiline: true, fallback: 'searchDescription' } : {}) },
        {
          name: 'canonical',
          label: say('seoCanonical'),
          widget: TEXT_WIDGET,
          fallback: 'ownAddress',
          address: ownAddress(type),
          ...addressTerms(type),
          placeholder: say('seoCanonicalOwn'),
          hint: say('seoCanonicalHint'),
          pattern: [CANONICAL_PATTERN, say('seoCanonicalPattern')],
        },
        { name: 'noindex', label: say('seoNoindex'), widget: 'boolean' },
        { name: 'nofollow', label: say('seoNofollow'), widget: 'boolean' },
      ]),
      group('sharing', [
        imageField('image', say('seoSocialImage'), { required: false, crop: [SHARING_SIZE.width, SHARING_SIZE.height], safe: [SHARING_SAFE.width, SHARING_SAFE.height], frames, ...(type.fields.some((field) => field.kind === 'image') ? { fallback: true } : {}) }),
        { name: 'title', label: say('seoSocialTitle'), widget: 'string', ...shown('socialTitle') },
        { name: 'description', label: say('seoSocialDescription'), widget: 'text', ...(teaser ? { widget: TEXT_WIDGET, multiline: true, fallback: 'socialDescription' } : {}) },
      ]),
      group('structured', [
        // The structured data types the post's type offers, and its type's own, as the settings
        // give it before a site sets one: the first of them.
        { name: 'schema', label: say('seoSchema'), widget: SCHEMA_WIDGET, options: [...type.structuredDataTypes], type: type.name, typeLabel: inPhrase(type.plural), preset: type.structuredDataTypes[0] },
      ]),
    ];
  };

  // The teaser: what shows the post elsewhere, closed until an editor wants it otherwise. Its
  // image falls back to the main image, where the type has one; a page's and a canvas's to none.
  // On a site in several languages each field of it is each language's own, as Sveltia gives a
  // field within an object written in each language only the `i18n` of its own.
  const teaserField = (field, type) => ({
    name: field.name,
    label: say('teaser'),
    widget: 'object',
    required: false,
    accordion: true,
    collapsed: true,
    ...within(TRANSLATED),
    fields: [
      imageField('image', say('file'), { required: false, frames, ...(type.fields.some((one) => one.kind === 'image') ? { fallback: true } : {}) }),
      { name: 'headline', label: say('teaserHeadline'), widget: TEXT_WIDGET, fallback: 'teaserHeadline', required: false, ...within(TRANSLATED) },
      { name: 'text', label: say('teaserText'), widget: TEXT_WIDGET, multiline: true, fallback: 'teaserText', required: false, ...within(TRANSLATED) },
    ],
  });

  // The site's menus, each with a source file in each language on a site in several (menuFile()).
  const menus = Object.values(description.menus);
  // The menus' files in the order the site description declares the menus, from which the name in
  // breadcrumbs shows the label of the first entry that leads to the post while it is empty, as
  // the site names the post by it (parts/menu-label.js): one list, or one by language's tag.
  const menuFiles = several
    ? Object.fromEntries(description.languages.map((language) => [language.tag, menus.map((menu) => menuFile(menu.name, language.tag))]))
    : menus.map((menu) => menuFile(menu.name));

  // A part of an article that is a text: its field, which shows what it falls back to, or is
  // a button until it is wanted. An optional part of the headline stands above or below it, with
  // no label of its own: its button, and then its placeholder, say what it is.
  const PARTS = {
    breadcrumb: { widget: TEXT_WIDGET, fallback: 'breadcrumb', ...(menus.length === 0 ? {} : { menus: menuFiles }), hint: say('breadcrumbHint') },
    eyebrow: { widget: TEXT_WIDGET, add: say('addEyebrow'), placeholder: say('eyebrow'), labelled: false },
    headline: { widget: TEXT_WIDGET, placeholder: say('headline') },
    subheadline: { widget: TEXT_WIDGET, add: say('addSubheadline'), placeholder: say('subheadline'), labelled: false },
    standfirst: { widget: 'text' },
  };

  const postField = (field, type) => {
    switch (field.kind) {
      case 'date':
        // Taken in the browser's zone, which the editor names under it, and written in UTC (ADR 0071);
        // each translation's own, as part of its status (ADR 0042).
        return { name: 'date', label: say('date'), widget: 'datetime', required: false, input_timezone: 'local', output_utc: true, ...within(TRANSLATED) };
      case 'modified':
        return null;
      case 'excerpt':
        return { name: 'excerpt', label: say('excerpt'), widget: 'text', ...required(field.required), ...within(TRANSLATED) };
      case 'image':
        return imageField('image', say('image'), { required: field.required === true, frames, ...within(SAME_IN_EACH) });
      case 'seo':
        return seoFields(type);
      case 'teaser':
        return teaserField(field, type);
      case 'breadcrumb':
      case 'eyebrow':
      case 'headline':
      case 'subheadline':
      case 'standfirst': {
        return { name: field.name, label: say(field.kind), ...PARTS[field.kind], ...required(field.required), ...within(TRANSLATED) };
      }
      case 'terms':
        // Terms that keep the order the editor gives them, an article's authors, in the core's own
        // field, which reads and adds to their files where every term has one, in the main language.
        if (keepsOrder(field.taxonomy)) {
          const folder = several ? `${field.taxonomy.collection}/${description.languages.find((language) => language.main).tag}` : field.taxonomy.collection;
          return { name: field.name, label: own(field.taxonomy.plural), widget: AUTHORS_WIDGET, folder, ...required(field.required), ...within(SAME_IN_EACH) };
        }
        // A field of one term at most is one choice or none, and its source holds a text.
        return {
          name: field.name,
          label: own(field.most === 1 ? field.taxonomy.label : field.taxonomy.plural),
          ...relation(field.taxonomy.collection, 'name', { allow_add: true }),
          multiple: field.most !== 1,
          ...(field.most > 1 ? { max: field.most } : {}),
          ...required(field.required),
          ...within(SAME_IN_EACH),
        };
      case DOCUMENT:
        // Documents of the document library, chosen by search as terms are, as many as `most`
        // allows; a field of one document at most is one choice or none, and its source holds an ID.
        return {
          name: field.name,
          label: own(field.label),
          ...relation(DOCUMENT_LIBRARY_FOLDER, DOCUMENT_TITLE),
          multiple: field.most !== 1,
          ...(field.most > 1 ? { max: field.most } : {}),
          ...required(field.required),
          ...within(wayOf(field)),
        };
      case POST:
        // Posts of the types it chooses among, found by search in the list of titles as an internal
        // link's are, each by its title, its type and its state (posts/field.js), as many as `most`
        // allows; a field of one post at most is one choice or none, and its source holds an ID
        // (ADR 0088).
        return {
          name: field.name,
          label: own(field.label),
          widget: POSTS_WIDGET,
          types: field[POST_TYPES].map((name) => ({ name, label: own(description.types[name].label) })),
          multiple: field.most !== 1,
          ...(field.most > 1 ? { max: field.most } : {}),
          ...required(field.required),
          ...within(wayOf(field)),
        };
      default:
        return { ...valueField({ ...field, type: field.type, control: field.control }, (label) => localeTextIn(label, interfaceLanguage)), ...within(wayOf(field)) };
    }
  };

  // What else answers with a post: a redirect to it, or the post shown there too. Rules
  // the site keeps are the Redirects page's (ADR 0036). Sveltia counts a list and adds to it in
  // phrases of its own, so its labels are as they stand there. On a site in several languages each
  // translation has its own list, leading to, or showing, its own page, and a new translation's
  // starts empty.
  const otherAddressesField = () => ({
    name: 'otherAddresses',
    label: say('inPhrase.otherAddresses'),
    label_singular: say('inPhrase.otherAddress'),
    widget: 'list',
    required: false,
    collapsed: true,
    ...within(TRANSLATED),
    fields: [
      { name: 'address', label: say('otherPath'), widget: 'string', hint: say('otherPathHint'), pattern: ['^/(?!/)\\S*$', say('otherPathPattern')], ...within(TRANSLATED) },
      {
        name: 'answer',
        label: say('answer'),
        widget: 'select',
        default: '301',
        options: ['301', '302', '307', '308'].map((value) => ({ value, label: value })).concat({ value: 'show', label: say('otherShow') }),
        ...within(TRANSLATED),
      },
    ],
  });

  // A field group (ADR 0071): one section of the form, with one menu over every field it covers.
  // A group of the core's fields is the core's own field, which draws them and its menu; the
  // terms, which only Sveltia's relation draws, are an object, whose own menu covers them. Each
  // is a field of Sveltia's whose value holds its fields', and the editor keeps a source file
  // flat, by the fields each group holds in the format the file is read in (`konzilo.groups`).
  // On a site in several languages, a group's fields are all alike in each language, and so is
  // the group, or all per language: Sveltia keeps a field's language as a whole, so fields that
  // differ in theirs stand in groups apart.
  const languageOf = (fields) => {
    if (!several || fields.every((one) => one.i18n === undefined)) return {};
    return fields.every((one) => one.i18n === 'duplicate') ? SAME_IN_EACH : TRANSLATED;
  };
  const coreGroup = (name, label, fields) => ({
    name: `${GROUP_PREFIX}${name}`,
    label,
    widget: GROUP_WIDGET,
    required: false,
    // A new post's, from its fields' own; Sveltia gives a field's default to a new entry only.
    ...(fields.some((one) => 'default' in one) ? { default: Object.fromEntries(fields.filter((one) => 'default' in one).map((one) => [one.name, one.default])) } : {}),
    ...languageOf(fields),
    fields,
  });
  // Required, so that Sveltia shows its fields rather than a box to tick; each of them is as
  // required as it is declared.
  const termsGroup = (fields) => ({
    name: `${GROUP_PREFIX}terms`,
    label: fields.length === 1 ? fields[0].label : say('groupTerms'),
    widget: 'object',
    required: true,
    collapsed: false,
    ...languageOf(fields),
    fields,
  });

  // A group of the core's of one field, which would otherwise stand alone with Sveltia's menu: its
  // value is the field's own, under the field's name, so that no source file is read into it.
  const groupOfOne = (field) => ({ name: field.name, label: field.label, widget: GROUP_WIDGET, required: false, ...languageOf([field]), field });
  // What a group of the core's draws, through `CMS.getFieldType`: Sveltia's controls that may be
  // reused, and the core's own. Sveltia's relation is not among them.
  const DRAWN = ['string', 'text', 'number', 'select', 'datetime', IMAGE_WIDGET, TEXT_WIDGET, AUTHORS_WIDGET, POSTS_WIDGET];
  // Sveltia's menu restores a field without a default to nothing, required or not, so a required
  // field without one that would stand alone stands in a group of the core's by itself, whose menu
  // keeps it at Restore Default. A required relation keeps Sveltia's menu.
  const standing = (made) => (made.required === true && !('default' in made) && DRAWN.includes(made.widget ?? 'string') ? groupOfOne(made) : made);

  // The fields that only a group holds, by the names the core gives them: wherever a post has
  // one, it is in the same group, so that a source file is read alike whatever its type.
  const NAME_FIELDS = ['title', 'breadcrumb', 'slug'];
  const STATUS_FIELDS = ['status', 'date', 'triggers', PUBLISHED_WITH, TRANSLATIONS_TOGETHER, VERSION_MOMENT, DATE_BY_MOMENT];
  const HEADLINE_FIELDS = ['eyebrow', 'headline', 'subheadline'];
  const TERMS_FIELDS = [AUTHORS, CATEGORY, TOPICS];

  // The order of a form, by its parts: `declared` is where the fields the site declares go, on a
  // built-in type its own after the body and before the closed bars. A page and a canvas take
  // the article's parts they have, in its order, beside their parent and body; their status says
  // whether they are published, as an article's does, so neither has a publishing row.
  const ARTICLE_FORM = ['name', 'status', 'comingVersions', 'shares', 'image', 'terms', 'headline', 'standfirst', 'body', 'declared', 'teaser', 'seo', 'otherAddresses'];
  const PAGE_FORM = ['name', 'status', 'comingVersions', 'shares', 'parent', 'body', 'declared', 'teaser', 'seo', 'otherAddresses'];
  const OWN_FORM = ['name', 'status', 'comingVersions', 'shares', 'publishing', 'parent', 'body', 'declared', 'otherAddresses'];
  // A coming version's form is its type's (ADR 0098), the share links among its fields
  // (ADR 0032), under what says which post it is a coming version of, and without the list of its
  // post's coming versions.
  const comingForm = (form) => ['versionOf', ...form.filter((name) => name !== 'comingVersions')];

  // `coming`: the form of the type's coming versions, in place of its posts'.
  const typeFields = (type, { coming = false } = {}) => {
    const built = type.builtIn;
    const declared = (name) => type.fields.find((one) => one.name === name);
    const fieldOf = (name) => {
      const one = declared(name);
      return one ? postField(one, type) : null;
    };
    const head = type.fields.some((field) => field.kind === 'headline');
    // What an editor is here for first, and in sight when the entry opens, as Sveltia mounts
    // what lies further down only as it comes into view.
    // Where the type has a main headline of its own, the title is the post's working name.
    const title = head
      ? { name: 'title', label: say('workingName'), hint: say('workingNameHint'), widget: 'string', required: true, ...within(TRANSLATED) }
      : { name: 'title', label: say('title'), widget: 'string', required: true, ...within(TRANSLATED) };
    // Shown, and changed on purpose; a new post's follows its name in breadcrumbs, which is its
    // default too. On a site in several languages each translation's is its own, made from its own
    // name, and links to the address in its pane's language (ADR 0042).
    const slug = { name: 'slug', label: say('slug'), widget: SLUG_WIDGET, address: ownAddress(type), ...addressTerms(type), computed: 'slug', required: false, ...within(TRANSLATED) };
    // The status, by the core's own field (post-status/register.js): Sveltia's select of the three
    // choices, and in the form of a post that is published one line that says so, with its acts
    // under it (ADR 0098). It knows the collection of the type's coming versions, in which a new
    // one's form opens, and whether a post of the type has a page with an address.
    const status = {
      name: 'status',
      label: say('status'),
      widget: STATUS_WIDGET,
      default: DRAFT,
      required: true,
      options: POST_STATUSES.map((value) => ({ value, label: say(value) })),
      versions: comingFolder(type.collection),
      address: type.address !== null,
      ...within(TRANSLATED),
    };
    const date = fieldOf('date');
    // What a scheduled post waits for besides a moment alone, which the date holds, and in place of
    // it (ADR 0076): shown while the post is scheduled. It is offered the site's types and its
    // taxonomies' terms, in the form's language on a site in several, and knows which of the post's fields name its terms, which another post's
    // trigger may wait for.
    const triggers = {
      name: 'triggers',
      label: say('triggers'),
      widget: TRIGGERS_WIDGET,
      required: false,
      labelled: false,
      hiddenWhen: 'notScheduled',
      // A coming version keeps a moment alone in a field of its own, apart from its date.
      ...(coming ? { momentIn: VERSION_MOMENT } : {}),
      types: Object.values(description.types).map((one) => ({ name: one.name, label: own(one.label) })),
      taxonomies: Object.values(description.taxonomies).map((one) => ({
        label: own(one.plural),
        folder: several ? `${one.collection}/${description.languages.find((language) => language.main).tag}` : one.collection,
        // Each language's terms by its tag, which the form in that language offers by their names there.
        ...(several ? { folders: Object.fromEntries(description.languages.map(({ tag }) => [tag, `${one.collection}/${tag}`])) } : {}),
      })),
      termFields: type.fields.filter((one) => one.kind === 'terms').map((one) => one.name),
      type: type.name,
      ...within(TRANSLATED),
    };
    // The other posts it is published with, in a publishing set, and on a site in several languages
    // whether its translations go out together, last in the status group, or there in a group of
    // their own under it, alike in every language (ADR 0084). The set is
    // kept in a file of its own, so the first is never written to the post's file; the second is
    // written only while it is off.
    const publishedWith = {
      name: PUBLISHED_WITH,
      label: say('publishedWith'),
      widget: PUBLISHED_WITH_WIDGET,
      required: false,
      types: Object.values(description.types).map((one) => ({ name: one.name, label: own(one.label) })),
      ...within(SAME_IN_EACH),
    };
    const translationsTogether = several ? { name: TRANSLATIONS_TOGETHER, label: say('translationsTogether'), hint: say('translationsTogetherHint'), widget: TRANSLATIONS_TOGETHER_WIDGET, required: false, labelled: false, ...within(SAME_IN_EACH) } : null;
    const headline = HEADLINE_FIELDS.map(fieldOf).filter(Boolean);
    const terms = type.fields.filter((one) => TERMS_FIELDS.includes(one.name)).map((one) => postField(one, type));
    // A site's own fields on a built-in type, which the core's group draws: a value of the site's
    // own, which is never an image, or a choice of posts, which the core's own field draws. A term
    // of a taxonomy of the site's own is Sveltia's relation, and stands alone. A type of the site's
    // own has its files read in a format of its own, which holds no such group, so its fields stand
    // as declared.
    const isOwn = (one) => built !== null && isOwnField(one);
    const mine = type.fields.filter(isOwn).map((one) => postField(one, type));
    // On a site in several languages, those written per language in the group, and those the same
    // in each in a group of their own under it, each named by its way whatever the other holds, so
    // that a field is in the same group in every form (site-description.js, ownFieldsOf()).
    const ownGroups = () => {
      if (mine.length === 0) return null;
      if (!several) return coreGroup('own', say('groupOwn'), mine);
      const apart = mine.filter((one) => one.i18n === true);
      const alike = mine.filter((one) => one.i18n !== true);
      return [
        apart.length === 0 ? null : coreGroup('own', say('groupOwn'), apart),
        alike.length === 0 ? null : coreGroup('ownAlike', apart.length === 0 ? say('groupOwn') : say('groupOwnAlike'), alike),
      ].filter(Boolean);
    };
    // Fields in the order declared, with the core's in their groups, each where its first field
    // is: a type of the site's own, and the site's own fields on a built-in type.
    const inOrder = (fields) => {
      const placed = new Set();
      return fields.flatMap((one) => {
        if ([...NAME_FIELDS, ...STATUS_FIELDS].includes(one.name)) return [];
        const at = HEADLINE_FIELDS.includes(one.name) ? 'headline' : TERMS_FIELDS.includes(one.name) ? 'terms' : isOwn(one) ? 'own' : null;
        if (at === null) return postField(one, type) ?? [];
        if (placed.has(at)) return [];
        placed.add(at);
        return part(at) ?? [];
      });
    };
    const parts = {
      name: () => coreGroup('name', say('groupName'), [title, fieldOf('breadcrumb'), slug].filter(Boolean)),
      // The date and time under the status's choices, with no label of its own, and the time zone,
      // which Sveltia names, under them.
      // On a site in several languages the status, the date and the triggers are each
      // translation's own, and the publishing set alike in each, which Sveltia keeps of a field as a
      // whole, so the set is a group of its own there, under the status.
      // A coming version holds the moment it goes out apart from the post's date (ADR 0098): the
      // moment under the status, with the triggers, shown while it is scheduled, and then the date,
      // each with its label, since both stand there at once. Before the date stands the choice
      // that dates the post by the moment the version goes out, as what changes a control stands
      // before it: while it is on, the date's field takes nothing. Where the file holds no date,
      // the field reads the post's from the collection of its type (coming-version/register.js).
      status: () => {
        const moment = { name: VERSION_MOMENT, label: say('moment'), widget: 'datetime', required: false, input_timezone: 'local', output_utc: true, hiddenWhen: 'notScheduledByMoment', ...within(TRANSLATED) };
        const dated = date && [
          { name: DATE_BY_MOMENT, label: say('dateByMoment'), widget: DATE_BY_MOMENT_WIDGET, required: false, labelled: false, ...within(TRANSLATED) },
          { ...date, widget: VERSION_DATE_WIDGET, collection: type.collection },
        ];
        const own = (coming ? [status, moment, triggers, ...(dated || [])] : [status, date && { ...date, labelled: false, hiddenWhen: 'scheduledByTriggers' }, triggers]).filter(Boolean);
        const label = date ? say('groupStatus') : say('status');
        return several
          ? [coreGroup('status', label, own), coreGroup('set', say('groupSet'), [publishedWith, translationsTogether])]
          : coreGroup('status', label, [...own, publishedWith]);
      },
      // The post's coming versions, under its status, which are nothing its file holds (ADR 0098):
      // read from the service by the collection of the post's type, each leading to its form in
      // the collection of the type's coming versions, the same field in every language's pane.
      comingVersions: () => ({ name: COMING_VERSIONS_FIELD, label: say('comingVersions'), widget: COMING_VERSIONS_WIDGET, required: false, posts: type.collection, versions: comingFolder(type.collection), ...within(SAME_IN_EACH) }),
      // How it stands on the site, which is nothing the file holds (ADR 0031). A built-in type's
      // status says whether it is published, and its page opens from beside the slug, so only a
      // type of the site's own has it.
      // The post's share links, beside its status, which are nothing the file holds either
      // (ADR 0032): where this copy of the site has the live preview's host, where they open, and
      // made in each language of a site in several.
      shares: () => (!sharing ? null : { name: SHARES_FIELD, label: say('shares'), widget: SHARES_WIDGET, required: false, languages: several ? description.languages.map(({ tag }) => tag) : [], ...within(SAME_IN_EACH) }),
      publishing: () => ({ name: 'publishing', label: say('publishing'), widget: PUBLISHING_WIDGET, required: false, ...within(SAME_IN_EACH) }),
      parent: () => (type.hierarchical ? { name: 'parent', label: say('parent'), ...relation(type.collection, POST_TITLE), required: false, ...within(SAME_IN_EACH) } : null),
      body: () => ({ name: 'body', label: say('body'), widget: type.editor === 'structure' ? STRUCTURE_WIDGET : BODY_WIDGET, required: false, elements: type.elements, forms, editable, formLabels, ...countsWithoutStorage, links, ...(type.editor !== 'structure' && type.elements.includes('post-list') ? { lists, within: type.name } : {}), ...(description.images?.smallestWidth ? { smallestWidth: description.images.smallestWidth } : {}), frames, ...(built === ARTICLE ? { textClass: ARTICLE_TEXT } : {}), ...within(TRANSLATED) }),
      headline: () => (headline.length === 0 ? null : coreGroup('headline', say('groupHeadline'), headline)),
      terms: () => (terms.length === 0 ? null : termsGroup(terms)),
      own: ownGroups,
      declared: () => inOrder(built ? type.fields.filter((one) => !Object.hasOwn(BUILT_IN_TYPES[built].fields, one.name)) : type.fields),
      otherAddresses: () => (type.address === null ? null : otherAddressesField()),
      // The post a coming version is of, by its ID, which its field shows as what the form is: a
      // coming version of that post, named by its title and leading to its form in the collection
      // of its type (coming-version/register.js). Read-only to Sveltia, whose menus then leave it
      // alone as they clear a form or give it its defaults: nobody could name the post again, and
      // a coming version that names none never goes out.
      versionOf: () => ({ name: VERSION_OF, label: say('comingVersion'), widget: VERSION_OF_WIDGET, required: false, readonly: true, collection: type.collection, ...within(SAME_IN_EACH) }),
    };
    const part = (name) => (Object.hasOwn(parts, name) ? parts[name]() : fieldOf(name));
    const form = built ? (built === ARTICLE ? ARTICLE_FORM : PAGE_FORM) : OWN_FORM;
    return (coming ? comingForm(form) : form).flatMap((name) => part(name) ?? []).map(standing);
  };

  const typeCollection = (type) => ({
    name: type.collection,
    label: own(type.plural),
    label_singular: inPhrase(type.label),
    folder: type.collection,
    extension: 'md',
    format: type.builtIn ? BUILT_IN_FORMAT : OWN_FORMAT,
    create: true,
    identifier_field: POST_TITLE,
    summary: `{{${POST_TITLE}}}`,
    slug: SLUG,
    ...within(TRANSLATED),
    fields: typeFields(type),
  });

  // Which fields each group holds, in every form of a format it is in, by the format, so that the
  // editor reads a source file's fields into it and writes them back flat.
  const groupsOf = (collections) => {
    const groups = {};
    for (const made of collections) {
      const held = (groups[made.format] ??= {});
      for (const one of made.fields.filter((field) => field.name.startsWith(GROUP_PREFIX))) {
        held[one.name] = [...new Set([...(held[one.name] ?? []), ...one.fields.map((member) => member.name)])];
      }
    }
    return groups;
  };
  const postCollections = Object.values(description.types).map(typeCollection);
  // A type's coming versions (ADR 0098): a collection of their own, in the folder beside the
  // type's, with the type's form, which no list group holds, so that the editor's navigation
  // leaves it out, and which begins no entry by itself, since a coming version is begun from its
  // post. Named for its type, with what it holds in round brackets after it.
  const comingCollection = (type, at) => ({
    ...postCollections[at],
    name: comingFolder(type.collection),
    label: say('comingVersionsOf', { type: own(type.plural) }),
    label_singular: say('inPhrase.comingVersionOf', { type: inPhrase(type.label) }),
    folder: comingFolder(type.collection),
    create: false,
    fields: typeFields(type, { coming: true }),
  });
  const comingCollections = Object.values(description.types).map(comingCollection);
  const alikeFields = !several ? {} : Object.fromEntries(Object.values(description.types)
    .map((type) => [type, type.fields.filter((one) => isOwnField(one) && !one.translated).map((one) => ({ name: one.name, label: own(one.label), type: one.type }))])
    .filter(([, fields]) => fields.length > 0)
    .flatMap(([type, fields]) => [[type.collection, fields], [comingFolder(type.collection), fields]]));

  const taxonomyCollection = (taxonomy) => ({
    name: taxonomy.collection,
    label: own(taxonomy.plural),
    label_singular: inPhrase(taxonomy.label),
    folder: taxonomy.collection,
    extension: 'json',
    format: 'json',
    create: true,
    identifier_field: 'name',
    summary: '{{name}}',
    slug: SLUG,
    ...within(TRANSLATED),
    fields: [
      { name: 'name', label: say('name'), widget: 'string', ...within(TRANSLATED) },
      // A term's slug is its own in each language, made from its name there where it is left
      // empty (ADR 0042).
      { name: 'slug', label: say('slug'), widget: 'string', required: false, maxlength: LONGEST_SLUG, hint: say('slugHint'), ...within(TRANSLATED) },
      ...(taxonomy.hierarchical
        ? [{ name: 'parent', label: say('parent'), ...relation(taxonomy.collection, 'name'), required: false, ...within(SAME_IN_EACH) }]
        : []),
      // An author's description is the biography an author page shows.
      { name: 'description', label: text(interfaceLanguage, descriptionLabel(taxonomy)), widget: 'text', required: false, ...within(TRANSLATED) },
      // Its image, such as an author's portrait, where its taxonomy offers one: chosen as a
      // featured image is. On a site in several languages it is one image for every language,
      // chosen in the main language's form, `chosenIn`, and shown in the others, where its alt
      // text alone is written, each language's own (image/register.js, term-image.js); the
      // intake reads its original and its focal point from the main language's file.
      ...(taxonomy.image ? [imageField('image', text(interfaceLanguage, imageLabel(taxonomy)), { required: false, frames, ...(several ? { chosenIn: description.languages.find((language) => language.main).tag } : {}) })] : []),
    ],
  });

  // What an editor chooses from in a body (ADR 0055): no type, no page, and in one language, since
  // what a post holds of it is the post's own.
  const imageLibraryCollection = () => ({
    name: IMAGE_LIBRARY_FOLDER,
    label: say('imageLibrary'),
    label_singular: say('inPhrase.libraryImage'),
    folder: IMAGE_LIBRARY_FOLDER,
    format: 'json',
    extension: 'json',
    create: true,
    identifier_field: 'alt',
    summary: '{{alt}}',
    thumbnail: 'src',
    slug: SLUG,
    fields: [
      // The entry's own file, which a new entry uploads, and is chosen from nowhere else.
      { name: 'src', label: say('file'), widget: IMAGE_WIDGET, text: true, upload: true, required: true, ...smallest },
      // Whether the file was uploaded with Lossless compression, which the file's field draws.
      { name: 'lossless', label: say('lossless'), widget: LOSSLESS_WIDGET, required: false },
      // The widest the image is drawn where it stands alone in a body, copied into a post with it.
      { name: 'displayWidth', label: say('displayWidth'), widget: DISPLAY_WIDTH_WIDGET, required: false },
      // What every crop of the image keeps, copied into a post with it.
      { name: 'focalPoint', label: say('focalPoint'), widget: FOCAL_POINT_WIDGET, required: false, frames, hint: say('focalPointHint') },
      { name: 'alt', label: say('alt'), widget: 'string', required: true, hint: say('libraryHint') },
      { name: 'caption', label: say('caption'), widget: 'string', required: false },
    ],
  });

  // What a post names a document by (ADR 0063): no type, no page, and in one folder, its title by
  // locale on a site in several. Its file is a PDF, a JPEG, a PNG or a WebP in `documents/`, saved
  // with the entry in one commit, a PDF's page count and cover as the file's field reads and draws
  // them, the cover an image original in `media/` as any image's.
  // A title given once, as one text, is the title in every language, as the intake reads it, and
  // the library's files are read so (given-once.js).
  const documentLibraryCollection = () => ({
    name: DOCUMENT_LIBRARY_FOLDER,
    label: say('documentLibrary'),
    label_singular: say('inPhrase.libraryDocument'),
    folder: DOCUMENT_LIBRARY_FOLDER,
    format: several ? formatOf(DOCUMENT_LIBRARY_FOLDER) : 'json',
    extension: 'json',
    create: true,
    identifier_field: DOCUMENT_TITLE,
    summary: `{{${DOCUMENT_TITLE}}}`,
    thumbnail: 'cover.src',
    slug: SLUG,
    fields: [
      { name: 'file', label: say('documentFile'), widget: DOCUMENT_FILE_WIDGET, required: true, hint: say('documentFileHint'), media_folder: `/${DOCUMENTS_FOLDER}`, public_folder: `/${DOCUMENTS_FOLDER}` },
      // Written by the file's field, as the PDF it read says, null for an image. It draws nothing
      // (form.css).
      { name: 'pages', label: say('documentPages'), widget: DOCUMENT_PAGES_WIDGET, required: false },
      // Its `src`, as Sveltia shows the entry's picture in the list by; the core's field writes it all.
      { name: 'cover', label: say('cover'), widget: DOCUMENT_COVER_WIDGET, required: false, ...smallest, fields: [{ name: 'src', label: say('cover'), widget: 'image', required: false }] },
      several
        ? { name: 'title', label: say('title'), widget: 'object', required: true, [GIVEN_ONCE]: true, fields: description.languages.map((language) => ({ name: language.locale, label: language.tag, widget: 'string', required: language.main === true })) }
        : { name: 'title', label: say('title'), widget: 'string', required: true },
      { name: 'slug', label: say('slug'), widget: 'string', required: true, maxlength: LONGEST_SLUG, hint: say('documentSlugHint'), pattern: [DOCUMENT_SLUG.source, say('documentSlugPattern')] },
    ],
  });

  const among = chooseAmong();
  const entryFields = (depth) => [
    { name: 'title', label: say('label'), widget: 'string', required: false, hint: say('labelHint') },
    ...(among === null ? [] : [{ name: 'post', label: say('post'), ...relation(among.collection, POST_TITLE), required: false }]),
    { name: 'url', label: say('url'), widget: 'string', required: false, hint: say('urlHint') },
    // A line under the entry, which a large menu shows; the intake refuses more than the form takes.
    { name: 'description', label: say('description'), widget: 'string', required: false, maxlength: MENU_DESCRIPTION_LENGTH, hint: say('menuDescriptionHint', { most: MENU_DESCRIPTION_LENGTH }) },
    ...(depth > 1 ? [entriesField(depth - 1)] : []),
  ];
  const entriesField = (depth) => ({
    name: 'items',
    label: say('inPhrase.entries'),
    label_singular: say('inPhrase.entry'),
    widget: 'list',
    required: false,
    collapsed: true,
    fields: entryFields(depth),
  });

  // The services an Admin declares (ADR 0049), a plain form (ADR 0029) of the fields
  // declaredServices() checks, each labelled and explained in the interface language. A service's
  // id is the core's own field, which shows nothing: the check at Save makes it from the name once
  // and it is kept from then on, so that a departure can name it (services/register.js). Sveltia
  // counts a list and adds to it in phrases of its own, so a list's labels are as they stand there.
  const choices = (values, key) => values.map((value) => ({ value, label: say(`${key}.${value}`) }));
  const servicesFile = () => ({
    name: 'services',
    label: say('services'),
    file: SERVICES_FILE,
    format: 'json',
    fields: [{
      name: 'services',
      label: say('services'),
      label_singular: say('inPhrase.service'),
      widget: 'list',
      required: false,
      collapsed: true,
      summary: '{{fields.name}}',
      fields: [
        { name: 'id', label: say('serviceId'), widget: SERVICE_ID_WIDGET, required: false },
        { name: 'name', label: say('serviceName'), widget: 'string', required: true, hint: say('serviceNameHint') },
        { name: 'category', label: say('serviceCategory'), widget: 'select', required: true, options: choices(['functional', 'statistics', 'marketing'], 'serviceCategories'), hint: say('serviceCategoryHint') },
        {
          name: 'provider',
          label: say('serviceProvider'),
          widget: 'object',
          required: true,
          fields: [
            { name: 'name', label: say('serviceProviderName'), widget: 'string', required: true },
            { name: 'country', label: say('serviceCountry'), widget: 'string', required: true, hint: say('serviceCountryHint', { example: 'IE' }), pattern: ['^[A-Z]{2}$', say('serviceCountryPattern', { example: 'IE' })] },
            { name: 'privacyPolicy', label: say('servicePrivacyPolicy'), widget: 'string', required: true, hint: say('servicePrivacyPolicyHint'), pattern: ['^https://\\S+$', say('servicePrivacyPolicyPattern')] },
          ],
        },
        { name: 'purpose', label: say('servicePurpose'), widget: 'text', required: true, hint: say('servicePurposeHint') },
        {
          name: 'storage',
          label: say('inPhrase.serviceStorage'),
          label_singular: say('inPhrase.serviceStored'),
          widget: 'list',
          required: false,
          collapsed: true,
          summary: '{{fields.name}}',
          hint: say('serviceStorageHint'),
          fields: [
            { name: 'name', label: say('serviceStoredName'), widget: 'string', required: true },
            { name: 'kind', label: say('serviceStoredKind'), widget: 'select', required: true, options: choices(STORAGE_KINDS, 'serviceStoredKinds') },
            { name: 'lifetime', label: say('serviceLifetime'), widget: 'string', required: true, hint: say('serviceLifetimeHint') },
            { name: 'party', label: say('serviceParty'), widget: 'select', required: true, options: choices(['first', 'third'], 'serviceParties') },
          ],
        },
        {
          name: 'hosts',
          label: say('serviceHosts'),
          widget: 'object',
          required: false,
          accordion: true,
          collapsed: true,
          hint: say('serviceHostsHint'),
          fields: HOST_KINDS.map((kind) => ({
            name: kind,
            label: say(`serviceHostKinds.${kind}`),
            widget: 'list',
            required: false,
            field: { name: 'host', label: say('serviceHost'), widget: 'string' },
          })),
        },
        {
          name: 'transfers',
          label: say('inPhrase.serviceTransfers'),
          label_singular: say('inPhrase.serviceTransfer'),
          widget: 'list',
          required: false,
          collapsed: true,
          summary: '{{fields.country}}',
          hint: say('serviceTransfersHint'),
          fields: [
            { name: 'country', label: say('serviceCountry'), widget: 'string', required: true, hint: say('serviceCountryHint', { example: 'US' }), pattern: ['^[A-Z]{2}$', say('serviceCountryPattern', { example: 'US' })] },
            { name: 'safeguards', label: say('serviceSafeguards'), widget: 'select', multiple: true, required: false, options: choices(SAFEGUARDS, 'serviceSafeguardKinds'), hint: say('serviceSafeguardsHint') },
          ],
        },
      ],
    }],
  });

  // Konzilo's components and the site's, their labels, their attributes' and their values' in the interface language. An
  // attribute of the type `dataset` takes the datasets the site declares, by name, as its `values`,
  // each with its label in the interface language under `valueLabels`, which its menu shows them
  // by; the early check takes the names from them (check.js).
  const datasetValues = {
    values: Object.keys(description.datasets ?? {}),
    valueLabels: Object.fromEntries(Object.values(description.datasets ?? {}).filter(Boolean).map((dataset) => [dataset.name, own(dataset.label)])),
  };
  const attributeOf = (setting) => ({
    ...setting,
    ...(setting.label === undefined ? {} : { label: own(setting.label) }),
    ...(setting.valueLabels === undefined ? {} : { valueLabels: Object.fromEntries(Object.entries(setting.valueLabels).map(([value, one]) => [value, own(one)])) }),
    ...(setting.type === DATASET_ATTRIBUTE ? datasetValues : {}),
  });
  // The texts of a component's reasons are left out: each refusal carries its own to whoever
  // shows it (refusals.js), so the editor needs none from here.
  const components = Object.fromEntries(Object.entries(description.components).map(([name, { reasons, builtIn, ...component }]) => [name, {
    ...component,
    label: own(component.label),
    attributes: Object.fromEntries(Object.entries(component.attributes).map(([attribute, setting]) => [attribute, attributeOf(setting)])),
  }]));

  const datasetsShown = {
    languages: description.languages.map(({ locale, tag }) => ({ locale, tag })),
    declared: Object.values(description.datasets ?? {}).filter(Boolean).map((dataset) => ({
      name: dataset.name,
      label: own(dataset.label),
      columns: dataset.columns.map((column) => ({ ...column, label: own(column.label) })),
      key: dataset.key,
      source: dataset.source === null ? null : { name: dataset.source, label: own(description.sources?.[dataset.source]?.label ?? dataset.source) },
    })),
  };

  // Each collection in its list group, which the editor's list shows it under (ADR 0092), and in
  // the groups' order, each group's in the order it had: a type with an address under Content, one
  // without under Inserts, every taxonomy under Terms, the two libraries, and the site's settings
  // with its menus.
  const collectionGroups = inGroups(COLLECTION_GROUPS, [
    ...Object.values(description.types).map((type, at) => [type.address === null ? 'inserts' : 'content', postCollections[at]]),
    ...Object.values(description.taxonomies).map((taxonomy) => ['terms', taxonomyCollection(taxonomy)]),
    // Every image field chooses from it, the site's logo among them.
    ['libraries', imageLibraryCollection()],
    // Every field of kind `document` chooses from it.
    ['libraries', documentLibraryCollection()],
    ['settings', {
      name: 'settings',
      label: say('settings'),
      files: [
        {
          name: 'settings',
          label: say('settings'),
          file: 'settings.json',
          // A translated setting given once is each language's (given-once.js).
          format: several ? formatOf('settings') : 'json',
          fields: [
            { name: 'title', label: say('siteTitle'), widget: 'string', required: false },
            // Each says that an import of a design may replace it (ADR 0100).
            imageField('logo', say('logo'), { required: false, hint: say('logoFromDesign') }),
            imageField('logoDark', say('logoDark'), { required: false, hint: `${say('logoDarkHint')} ${say('logoFromDesign')}` }, false),
            imageField('icon', say('icon'), { required: false, hint: say('iconFromDesign') }, false),
            ...settingFields(description.settings),
            ...settingsGroups.map(groupField),
          ],
        },
        servicesFile(),
      ],
    }],
    ...(menus.length === 0
      ? []
      : [['settings', {
          name: 'menus',
          label: say('menus'),
          files: menus.flatMap((menu) => (several ? description.languages : [null]).map((language) => ({
            name: language ? `${menu.name}-${language.tag}` : menu.name,
            label: language ? say('menuInLanguage', { menu: own(menu.label), language: language.tag }) : own(menu.label),
            file: menuFile(menu.name, language?.tag),
            format: 'json',
            fields: [entriesField(MENU_DEPTH)],
          }))),
        }]]),
  ]);

  return {
    load_config_file: false,
    // Konzilo's own, which the editor takes out before Sveltia sees the rest: the interface
    // language this configuration is in, the site's time zone, which a post's address and the
    // form's moments name, where this copy of the site has its live preview,
    // and the collections whose posts it shows, every type's, one without an address on a page
    // of the preview's own (ADR 0082), the site's own components, which
    // its bodies may hold beside the core's elements, the fields of each field group, by the
    // format a post's files are read in, whether the site declares a form, whose submissions
    // the Submissions page shows (ADR 0045), whether it has search (ADR 0053), the site's body styles, which the body field
    // loads (ADR 0030), and the Services form's file, with every public host the site answers on,
    // which its check at Save refuses a service (ADR 0049), and whether there are share links,
    // which the *Share links* page lists (ADR 0032).
    konzilo: {
      language: interfaceLanguage,
      timeZone: description.timeZone,
      // The site's languages, which the settings page's save brings the settings through the core's
      // own migration steps in (settings/register.js, ADR 0091).
      languages: description.languages.map(({ locale, tag }) => ({ locale, tag })),
      // The link to the live preview leads elsewhere than a post's form to the start page, in the
      // editor's language where the site has it, else in the main language, the first, and from a
      // saved post's form, until the pane has shown its page, to the post in that language's folder
      // on a site in several (ADR 0032). A type's coming versions have the pane too, which draws
      // the post's page from the version's form (ADR 0098).
      ...(preview === null ? {} : { preview: { origin: preview, collections: [...Object.values(description.types).map((type) => type.collection), ...Object.values(description.types).map((type) => comingFolder(type.collection))], starts: Object.fromEntries(description.languages.map(({ locale, prefix }) => [locale, prefix === null ? '/' : `/${prefix}/`])), ...(description.languages.length > 1 ? { folders: Object.fromEntries(description.languages.map(({ locale, tag }) => [locale, tag])) } : {}) } }),
      ...(Object.keys(components).length === 0 ? {} : { components }),
      ...(Object.keys(description.forms ?? {}).length === 0 ? {} : { forms: true }),
      // The datasets the site declares, which the *Datasets* page shows and saves (ADR 0077): each
      // with its label and its columns' in the interface language, and the data source that writes
      // it, by its label, or null where editors write it; and the site's languages, a translated
      // column's value in each.
      ...(Object.keys(description.datasets ?? {}).length === 0 ? {} : { datasets: datasetsShown }),
      // Whether the site declares a data source, which the *Sources* page shows (ADR 0079).
      ...(Object.keys(description.sources ?? {}).length === 0 ? {} : { sources: true }),
      // Whether the site has search, whose searches without results the page of that name shows
      // (ADR 0053).
      ...(description.search ? { search: true } : {}),
      // The addresses of the site's admin path, at which the *Redirects* page and *Addresses not
      // found* refuse a rule, as the intake does (ADR 0093); none where it is switched off.
      ...(description.adminPath === null ? {} : { adminPaths: adminPaths(description) }),
      // The *Share links* page is wherever links open, even where the server now allows none,
      // since a personal link's record outlives the setting, which the service lists.
      ...(preview === null ? {} : { shares: true }),
      groups: groupsOf([...postCollections, ...comingCollections]),
      // The list groups the editor's list of collections shows them in, each by its name, with
      // its collections, by theirs (list-groups.js, ADR 0092).
      collectionGroups: collectionGroups.map(({ name, items }) => ({ name, collections: items.map((one) => one.name) })),
      // On a site in several languages, the fields of the site's own held the same in every
      // language, by the collection of their type, which the check at Save holds alike (alike.js).
      ...(Object.keys(alikeFields).length === 0 ? {} : { alike: alikeFields }),
      services: { file: SERVICES_FILE, publicHosts: publicHosts(site) },
      ...(bodyStyles === null ? {} : { bodyStyles }),
      // The last migration step of the code the configuration is written from, which a form holds
      // against the code's at Save, so that one opened before the code changed saves in its new
      // shape (ADR 0091).
      ...(steps > 0 ? { steps } : {}),
    },
    app_title: 'Konzilo',
    site_url: site,
    display_url: site,
    backend: {
      name: 'forgejo',
      repo: repository,
      branch: 'main',
      base_url: forgejo,
      api_root: `${forgejo}/api/v1`,
      app_id: clientId,
      auth_methods: ['oauth'],
    },
    publish_mode: 'simple',
    media_folder: 'media',
    public_folder: '/media',
    media_libraries: { stock_assets: { providers: [] } },
    output: { omit_empty_optional_fields: true, json: { indent_style: 'space', indent_size: 2 } },
    ...(several
      ? {
          i18n: {
            structure: 'multiple_folders',
            locales: description.languages.map((language) => language.tag),
            default_locale: description.languages.find((language) => language.main).tag,
            canonical_slug: { key: 'translationKey', value: '{{slug}}' },
          },
        }
      : {}),
    // Every collection in a list group, in the groups' order, and then each type's coming
    // versions', which stand in none.
    collections: [...collectionGroups.flatMap(({ items }) => items), ...comingCollections],
  };
}
