// The core's texts a site may give its own of, in each of its languages
//: the language switcher's label, a post list's text where it
// matches nothing, a form's texts, search's, a page not found's, the frame's,
// the components' and the heading of "Recommended reading". The core gives each in
// English and Swedish; a site gives its own per language in
// `konzilo({ texts })`, and its main language's in `emptyList` and
// `formTexts`; a language the core writes no texts in takes English, which
// the build warns of, naming each text the site has not given.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { givenTexts, siteTexts } from '../src/astro/site-texts.js';

const language = (locale, main = false) => ({ locale, tag: locale.replace('_', '-'), prefix: locale.slice(0, 2), main });
const swedishAndEnglish = [language('sv_SE', true), language('en_GB')];

test('each language takes the core\'s texts in it, the main language the site\'s own in emptyList and formTexts, and any the site gives per language over them', () => {
  const given = givenTexts({ en_GB: { languageSwitcher: 'Other languages', forms: { send: 'Send it' }, search: { label: 'Find' } } });
  const { texts, warnings } = siteTexts(swedishAndEnglish, given, { emptyList: 'Inget här.', forms: { send: 'Skicka in' } });

  assert.deepEqual(warnings, []);
  assert.deepEqual(Object.keys(texts), ['sv_SE', 'en_GB']);
  assert.equal(texts.sv_SE.languageSwitcher, 'Språk');
  assert.equal(texts.sv_SE.emptyList, 'Inget här.');
  assert.equal(texts.sv_SE.forms.send, 'Skicka in');
  assert.equal(texts.sv_SE.search.label, 'Sök');
  assert.equal(texts.en_GB.languageSwitcher, 'Other languages');
  assert.equal(texts.en_GB.emptyList, 'Nothing to show yet.');
  assert.equal(texts.en_GB.forms.send, 'Send it');
  assert.equal(texts.en_GB.search.label, 'Find');
  assert.equal(texts.en_GB.search.submit, 'Search');
});

test('the plain text of a page not found is the core\'s in each language, and the site\'s where it gives its own', () => {
  const given = givenTexts({ en_GB: { notFound: { title: 'Lost' } } });
  const { texts } = siteTexts(swedishAndEnglish, given);
  assert.deepEqual(texts.sv_SE.notFound, { title: 'Sidan finns inte', text: 'Det finns ingen sida på den här adressen. Den kan ha flyttats, eller så är länken hit fel.', start: 'Gå till startsidan' });
  assert.deepEqual(texts.en_GB.notFound, { title: 'Lost', text: 'There is no page at this address. It may have moved, or the link that led here may be wrong.', start: 'Go to the start page' });
  assert.throws(() => givenTexts({ de_DE: { notFound: { heading: 'Weg' } } }), /texts\.de_DE\.notFound\.heading is not one of the texts of a page not found, which are title, text, start/);
  assert.throws(() => givenTexts({ de_DE: { notFound: { title: '' } } }), /texts\.de_DE\.notFound\.title must be a text/);
});

// The frame names its menus and labels the publisher's details, and an article names the related
// posts under it, in each page's language, as the 404 page writes its text.
test('the frame\'s texts and the heading of related posts are the core\'s in each language, and the site\'s where it gives its own', () => {
  const given = givenTexts({ en_GB: { frame: { mainMenu: 'Menu' }, recommendedReading: 'More like this' } });
  const { texts } = siteTexts(swedishAndEnglish, given);
  assert.deepEqual(texts.sv_SE.frame, { mainMenu: 'Huvudmeny', legalPages: 'Juridiska sidor', organisationNumber: 'Organisationsnummer', vatNumber: 'Momsregistreringsnummer', tradeRegister: 'Registrerad i {register}', supervisoryAuthority: 'Tillsynsmyndighet', skip: 'Hoppa till innehållet', menu: 'Meny', linkMenu: 'Huvudlänkar', openSearch: 'Sök', closeSearch: 'Stäng sökrutan', language: 'Språk' });
  assert.deepEqual(texts.en_GB.frame, { mainMenu: 'Menu', legalPages: 'Legal pages', organisationNumber: 'Organisation number', vatNumber: 'VAT number', tradeRegister: 'Registered in {register}', supervisoryAuthority: 'Supervisory authority', skip: 'Skip to content', menu: 'Menu', linkMenu: 'Main', openSearch: 'Search', closeSearch: 'Close search', language: 'Language' });
  assert.equal(texts.sv_SE.recommendedReading, 'Rekommenderad läsning');
  assert.equal(texts.en_GB.recommendedReading, 'More like this');
  assert.throws(() => givenTexts({ de_DE: { frame: { button: 'Menü' } } }), /texts\.de_DE\.frame\.button is not one of the texts of the page's frame, which are mainMenu, legalPages, organisationNumber, vatNumber, tradeRegister, supervisoryAuthority, skip, menu, linkMenu, openSearch, closeSearch, language/);
  assert.throws(() => givenTexts({ de_DE: { recommendedReading: '' } }), /texts\.de_DE\.recommendedReading must be a text/);
  // The trade register's text places the register's name, so that a language may put it where its
  // word order has it, and a site's own text of it must place it too.
  assert.equal(givenTexts({ de_DE: { frame: { tradeRegister: 'Im {register} eingetragen' } } }).de_DE.frame.tradeRegister, 'Im {register} eingetragen');
  assert.throws(() => givenTexts({ de_DE: { frame: { tradeRegister: 'Handelsregister' } } }), /texts\.de_DE\.frame\.tradeRegister must place \{register\}, as the core's text does: Registered in \{register\}/);
  const [warning] = siteTexts([language('sv_SE', true), language('de_DE')]).warnings;
  assert.match(warning, /recommendedReading, /);
  assert.match(warning, /frame\.mainMenu, frame\.legalPages, /);
});

test('a site in one language, or none, takes the core\'s texts in it, or English', () => {
  assert.equal(siteTexts([{ locale: 'sv_SE', tag: 'sv-SE', prefix: null, main: true }]).texts.sv_SE.emptyList, 'Inget att visa ännu.');
  assert.deepEqual(Object.keys(siteTexts([]).texts), ['']);
  assert.equal(siteTexts([]).texts[''].languageSwitcher, 'Languages');
});

test('a language the core writes no texts in takes English, and the warning names each text the site has not given in it', () => {
  const given = givenTexts({ de_DE: { languageSwitcher: 'Sprachen', search: { label: 'Suche' } } });
  const { texts, warnings } = siteTexts([language('sv_SE', true), language('de_DE')], given);

  assert.equal(texts.de_DE.languageSwitcher, 'Sprachen');
  assert.equal(texts.de_DE.emptyList, 'Nothing to show yet.');
  assert.equal(texts.de_DE.search.label, 'Suche');
  assert.equal(texts.de_DE.search.submit, 'Search');
  assert.equal(warnings.length, 1);
  const [warning] = warnings;
  assert.match(warning, /^Konzilo writes no texts of its own in de_DE, so the pages in de_DE show its own words in English/);
  assert.match(warning, /konzilo\(\{ texts: \{ de_DE: \{ … \} \} \}\)/);
  assert.match(warning, /astro\.config\.mjs: emptyList, recommendedReading, forms\.required, /);
  assert.match(warning, /forms\.send, /);
  assert.match(warning, /search\.submit/);
  assert.match(warning, /notFound\.title, notFound\.text, notFound\.start/);
  assert.doesNotMatch(warning, /languageSwitcher|search\.label\b/);
});

test('a text the core has not got, or one that is no text, fails at once, naming it', () => {
  assert.throws(() => givenTexts({ de_DE: { switcher: 'Sprachen' } }), /texts\.de_DE\.switcher is not one of the texts a site gives, which are languageSwitcher, emptyList, recommendedReading, forms, search, notFound, frame/);
  assert.throws(() => givenTexts({ de_DE: { emptyList: '' } }), /texts\.de_DE\.emptyList must be a text/);
  assert.throws(() => givenTexts({ de_DE: { forms: { submit: 'Go' } } }), /texts\.de_DE\.forms\.submit is not one of the form's texts/);
  assert.throws(() => givenTexts({ de_DE: { search: { find: 'Suche' } } }), /texts\.de_DE\.search\.find is not one of search's texts/);
  assert.throws(() => givenTexts({ German: {} }), /texts\.German is not a locale/);
});

// A component writes words of its own, such as the breadcrumbs' name to a screen reader and a filtered
// list's count, in each page's language.
test('the components\' texts are the core\'s in each language, and the site\'s where it gives its own, a count placing each number', () => {
  const given = givenTexts({ en_GB: { components: { contents: 'On this page', count: '{count} of {total} {noun} shown' } } });
  const { texts } = siteTexts(swedishAndEnglish, given);
  assert.equal(texts.sv_SE.components.contents, 'Innehåll');
  assert.equal(texts.sv_SE.components.count, 'Visar {count} av {total} {noun}');
  assert.equal(texts.en_GB.components.contents, 'On this page');
  assert.equal(texts.en_GB.components.count, '{count} of {total} {noun} shown');
  assert.equal(texts.en_GB.components.seeAlso, 'See also');
  assert.throws(() => givenTexts({ de_DE: { components: { count: '{count} Beiträge' } } }), /texts\.de_DE\.components\.count must place \{total\}, as the core's text does: Showing \{count\} of \{total\} \{noun\}/);
  assert.throws(() => givenTexts({ de_DE: { components: { trail: 'Pfad' } } }), /texts\.de_DE\.components\.trail is not one of the texts of the components, which are contents, seeAlso, /);
  const [warning] = siteTexts([language('sv_SE', true), language('de_DE')]).warnings;
  assert.match(warning, /components\.contents, components\.seeAlso, /);
});
