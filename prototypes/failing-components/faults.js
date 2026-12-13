// PROTOTYPE, throwaway. Every fault the site can find in a component, told for whoever wrote it.
// The design system gives each reason as one English sentence that states the rule; here each is
// told again, by hand, as it might give them:
//
//   short      a few words that name the fault, for a list and for the page
//   what       the fault in the editor's own terms: the form's labels, the value written, and what
//              the component does take
//   how        what to do about it
//   about      the block within the component the fault is about, where it is about one:
//              { kinds, name?, text? }, so that the fault is shown on that block
//   attribute  the setting it is about, where it is about one
//   fixes      what would put it right, each a change the editor could make with one click:
//              { do, attribute?, value? }, made into changes in problems.js

import { ATTRIBUTE_LABELS, COMPONENT_LABELS } from './swedish.js';

const SURFACES = 'page, raised, inverse, tint, brand eller accent';
// A text the design system quotes, in Swedish quotation marks, and as it stands in the body.
const q = (quoted) => `”${quoted.replace(/^“|”$/g, '')}”`;
const bare = (quoted) => quoted.replace(/^“|”$/g, '').replace(/…$/, '');
const labelOf = (attribute) => ATTRIBUTE_LABELS[attribute] ?? attribute;
const unset = (attribute) => ({ do: 'unset', attribute });
const capital = (words) => words.charAt(0).toLocaleUpperCase('sv') + words.slice(1);

// A block as the design system names it in a reason, in Swedish, with how to find it.
const NAMED = {
  'a picture': ['En bild', { kinds: ['image'] }],
  'an eyebrow': ['En överrad', { kinds: ['leaf'], name: 'eyebrow' }],
  'a second styled list of actions': ['En andra lista med knappar', { kinds: ['container'], name: 'list' }],
  'a gallery': ['Ett galleri', { kinds: ['gallery'] }],
  'a list': ['En lista', { kinds: ['list'] }],
  'a quotation': ['Ett citat', { kinds: ['quote'] }],
  'a table': ['En tabell', { kinds: ['other'] }],
  'a code block': ['Ett kodblock', { kinds: ['other'] }],
  'an embed': ['En inbäddning', { kinds: ['embed'] }],
  footnotes: ['Fotnoterna', { kinds: ['other'] }],
};
const ENGLISH_COMPONENTS = { opening: 'hero', 'fact box': 'aside', 'styled list': 'list', 'table of contents': 'toc', 'small print': 'small' };
function blockNamed(words) {
  const text = /^the (paragraph|heading|picture) (“.*”)$/.exec(words);
  if (text) {
    const [kind, name] = { paragraph: ['paragraph', 'Stycket'], heading: ['heading', 'Rubriken'], picture: ['image', 'Bilden'] }[text[1]];
    return [`${name} ${q(text[2])}`, { kinds: [kind], text: bare(text[2]) }];
  }
  if (NAMED[words]) return NAMED[words];
  const component = /^the (.+)$/.exec(words);
  if (component) {
    const name = ENGLISH_COMPONENTS[component[1]] ?? component[1].replaceAll(' ', '-');
    return [`Blocket ${COMPONENT_LABELS[name] ?? component[1]}`, { kinds: ['container', 'leaf'], name }];
  }
  return ['Ett block', null];
}

const CENTRED = (what) => () => ({
  short: 'Sektionen kan inte centreras',
  what,
  how: 'Ändra Justering till start, eller bygg om sektionen så att delarna står under varandra.',
  attribute: 'align',
  fixes: [unset('align')],
});
const NO_HEADINGS = (short, what, how) => () => ({ short, what, how, fixes: [{ do: 'addCardHeading' }] });

// The design system's reasons, each by how it begins.
const SITE_FAULTS = [
  // An opening.
  [/^An opening holds no heading of its own/, () => ({
    short: 'Inledningen har en egen rubrik',
    what: 'En inledning visar sidans titel som sin rubrik och kan inte ha en till.',
    how: 'Gör om rubriken till ett stycke, eller ta bort den och skriv orden i sidans titel.',
    about: { kinds: ['heading'] },
    fixes: [{ do: 'toParagraph' }, { do: 'removeBlock' }],
  })],
  [/^An opening holds its pictures one to a paragraph/, () => ({
    short: 'Ett galleri kan inte stå i inledningen',
    what: 'En inledning tar sina bilder en och en: en logotyp före texten och en bild sist. Ett galleri har ingen plats där.',
    how: 'Ta bort galleriet och lägg in bilden för sig.',
    about: { kinds: ['gallery'] },
    fixes: [{ do: 'removeBlock' }],
  })],
  [/^An opening holds at most two pictures, .* and this holds (\d+)\.$/, (m) => ({
    short: `${m[1]} bilder, men högst två får finnas`,
    what: `En inledning rymmer högst två bilder: en logotyp före texten och en bild sist. Den här har ${m[1]}.`,
    how: 'Ta bort bilder tills högst två är kvar.',
  })],

  // A section, centred.
  [/^A section that begins with a picture/, CENTRED('En sektion som börjar med en bild ställer bilden bredvid rubriken och texten. Då går den inte att centrera.')],
  [/^A section with its body in columns sets its two blocks side by side/, CENTRED('En sektion med innehållet i kolumner ställer sina två block sida vid sida. Då går den inte att centrera.')],
  [/^A section with a form right after its heading/, CENTRED('En sektion med ett formulär direkt efter rubriken ställer formuläret bredvid rubriken. Då går den inte att centrera.')],
  [/^A section with a heading and an accordion alone/, CENTRED('En sektion med bara en rubrik och ett dragspel ställer dragspelet bredvid rubriken. Då går den inte att centrera.')],
  [/^A section with a heading and paragraphs alone/, CENTRED('En sektion med bara en rubrik och stycken ställer styckena bredvid rubriken. Då går den inte att centrera.')],
  [/^A section with its body in columns holds one post list/, () => ({
    short: 'Kolumnerna rymmer inte det här innehållet',
    what: 'En sektion med innehållet i kolumner rymmer två saker efter rubriken: en inläggslista som visas som kort och ett citat, i valfri ordning.',
    how: 'Flytta övriga block till en egen sektion, eller ta bort kolumnerna under Innehåll.',
    attribute: 'body',
    fixes: [unset('body')],
  })],

  // A call to action.
  [/^A call to action sets its actions beside its words already, so its body cannot be in columns/, () => ({
    short: 'En uppmaning kan inte ha kolumner',
    what: 'En uppmaning ställer redan knapparna bredvid texten, så innehållet kan inte också stå i kolumner.',
    how: 'Ta bort kolumnerna under Innehåll, eller ta bort typen cta.',
    attribute: 'body',
    fixes: [unset('body'), unset('type')],
  })],
  [/^A call to action sets its actions beside its words, so it cannot be centred/, () => ({
    short: 'En uppmaning kan inte centreras',
    what: 'En uppmaning ställer knapparna bredvid texten, så den går inte att centrera.',
    how: 'Ändra Justering till start, eller ta bort typen cta.',
    attribute: 'align',
    fixes: [unset('align'), unset('type')],
  })],
  [/^A call to action has a heading, written as ##, and this has none/, () => ({
    short: 'Rubrik saknas',
    what: 'En uppmaning ska ha en rubrik. Utan den står texten för sig själv, utan något som säger vad den gäller.',
    how: 'Lägg till en rubrik överst i sektionen.',
    fixes: [{ do: 'addHeading' }],
  })],
  [/^A call to action's heading is written as ##, and (“.*”) is written as (#+)\.$/, (m) => ({
    short: 'Rubriken har fel nivå',
    what: `En uppmanings rubrik ska vara på nivå 2. Rubriken ${q(m[1])} är på nivå ${m[2].length}.`,
    how: 'Gör om rubriken till nivå 2. I Markdown skrivs den med två #.',
    about: { kinds: ['heading'], text: bare(m[1]) },
    fixes: [{ do: 'level2' }],
  })],
  [/^A call to action ends with its actions/, () => ({
    short: 'Knappar saknas',
    what: 'En uppmaning ska sluta med sina knappar. Utan dem uppmanar den inte till något.',
    how: 'Lägg till en formaterad lista av typen actions sist i sektionen, med en länk för varje knapp.',
    fixes: [{ do: 'addActions' }],
  })],
  [/^A call to action holds an eyebrow, its heading, one short paragraph and its actions, in that order, and (.+) has no place in it/, (m) => {
    const [name, about] = blockNamed(m[1]);
    return {
      short: `${name} står på fel plats`,
      what: `En uppmaning rymmer bara en överrad, en rubrik, ett kort stycke och knapparna, i den ordningen. ${name} passar inte in där det står.`,
      how: 'Flytta blocket till sin plats i ordningen med pilarna, lägg det i en egen sektion, eller ta bort det.',
      about,
      fixes: about ? [{ do: 'ownSection' }, { do: 'removeBlock' }] : [],
    };
  }],

  // A styled list.
  [/^Only a styled list of logos takes colours, so colors="(.+?)" would be dropped/, (m, { node }) => ({
    short: 'Färger går bara att välja för logotyper',
    what: `Färger styr hur logotyper ritas, så valet gäller bara listor av typen logos. Den här listan ${node?.attrs.type ? `är av typen ${node.attrs.type}` : 'har ingen typ'}, så ”${m[1]}” skulle inte göra något.`,
    how: 'Ta bort Färger, eller ändra Typ till logos om listan ska visa logotyper.',
    attribute: 'colors',
    fixes: [unset('colors'), { do: 'set', attribute: 'type', value: 'logos' }],
  })],
  [/^A styled list holds one Markdown list, and this holds none/, () => ({
    short: 'Listan har inga punkter',
    what: 'En formaterad lista ska innehålla en punktlista, och den här har ingen. Ett stycke räknas inte som en punkt.',
    how: 'Lägg till en Lista i blocket, med ”Lägg till här …”, och skriv punkterna i den.',
    fixes: [{ do: 'addList' }],
  })],
  [/^A styled list holds one Markdown list, and this holds (\d+)\./, (m) => ({
    short: `${m[1]} listor, men bara en får finnas`,
    what: `En formaterad lista ska innehålla en enda punktlista. Den här har ${m[1]}.`,
    how: 'Slå ihop listorna till en, eller ge varje lista en egen formaterad lista.',
  })],
  [/^Each action in a styled list of actions is one link and nothing else, .* and (“.*”) is not\.$/, (m) => ({
    short: 'En punkt är inte en länk',
    what: `I en lista med knappar ska varje punkt vara en länk och inget annat. Punkten ${q(m[1])} är inte det.`,
    how: 'Gör om punkten till en länk, skriven som [Texten](adressen), eller ta bort den.',
    about: { kinds: ['item'], text: bare(m[1]) },
    fixes: [{ do: 'removeBlock' }],
  })],
  [/^A styled list of actions has at most one main action, .* and this has (\d+)\.$/, (m) => ({
    short: `${m[1]} huvudknappar, men bara en får finnas`,
    what: `Huvudknappen är länken i fetstil, och en lista med knappar får bara ha en. Den här har ${m[1]} länkar i fetstil.`,
    how: 'Ta bort fetstilen från alla länkar utom den som ska vara huvudknapp.',
    fixes: [{ do: 'oneMain' }],
  })],
  [/^Each (label|term) in a styled list of (values|descriptions) has its .* and (“.*”) has none\.$/, (m) => ({
    short: m[1] === 'label' ? 'En punkt saknar sitt värde' : 'En punkt saknar sin beskrivning',
    what: `I en lista av typen ${m[2] === 'values' ? 'values' : 'description'} ska varje punkt ha ${m[1] === 'label' ? 'sitt värde' : 'sin beskrivning'} under sig, som en punkt inuti punkten. Punkten ${q(m[3])} har ingen.`,
    how: 'Lägg till en underpunkt under punkten.',
    about: { kinds: ['item'], text: bare(m[3]) },
  })],
  [/^Each logo in a styled list of logos is one picture, .* and (“.*”) is not\.$/, (m) => ({
    short: 'En punkt är inte en bild',
    what: `I en lista med logotyper ska varje punkt vara en bild, eller en bild som är en länk, och inget annat. Punkten ${q(m[1])} är inte det.`,
    how: 'Byt punkten mot en bild, eller ta bort den.',
    about: { kinds: ['item'], text: bare(m[1]) },
    fixes: [{ do: 'removeBlock' }],
  })],
  [/^Each figure in a styled list of figures begins .* and (“.*”) (does not begin with its value in bold|has no words after its value|has (\d+) notes|has a list under its note)\.$/, (m) => {
    const fault = {
      'does not begin with its value in bold': ['Ett nyckeltal saknar värde', 'börjar inte med ett värde i fetstil', 'Skriv värdet först i punkten och gör det fetstilt.'],
      'has no words after its value': ['Ett nyckeltal saknar ord efter värdet', 'har inga ord efter värdet', 'Skriv vad värdet gäller efter det.'],
      'has a list under its note': ['En not har en lista under sig', 'har en lista under sin not', 'Ta bort listan under noten.'],
    }[m[2]] ?? ['Ett nyckeltal har flera noter', `har ${m[3]} noter`, 'Ta bort noter tills högst en är kvar.'];
    return {
      short: fault[0],
      what: `Varje nyckeltal börjar med sitt värde i fetstil, följt av orden, och får ha högst en not, skriven som en punkt under det. Punkten ${q(m[1])} ${fault[1]}.`,
      how: fault[2],
      about: { kinds: ['item'], text: bare(m[1]) },
    };
  }],

  // What is made of headings: cards, an accordion, tabs, a table of contents, a choice.
  [/^Cards begin at their headings/, NO_HEADINGS('Korten saknar rubriker', 'Varje kort börjar vid en rubrik, och här finns ingen. Utan rubriker blir det inga kort.', 'Lägg till en rubrik för varje kort, med kortets text under.')],
  [/^An accordion's items begin at their headings/, NO_HEADINGS('Dragspelet saknar rubriker', 'Varje del i ett dragspel börjar vid en rubrik, och här finns ingen.', 'Lägg till en rubrik för varje del, med delens text under.')],
  [/^Tabs begin at their headings/, NO_HEADINGS('Flikarna saknar rubriker', 'Varje flik börjar vid en rubrik, och här finns ingen.', 'Lägg till en rubrik för varje flik, med flikens innehåll under.')],
  [/^A table of contents lists the headings/, NO_HEADINGS('Innehållsförteckningen saknar rubriker', 'En innehållsförteckning listar rubrikerna som står i den, och här finns inga.', 'Lägg till de rubriker som ska listas.')],
  [/^A choice's answers begin at their headings/, NO_HEADINGS('Valet saknar svar', 'Varje svar i ett val börjar vid en rubrik, och här finns ingen.', 'Lägg till en rubrik för varje svar.')],
  [/^A choice offers at least two answers/, () => ({
    short: 'Valet har bara ett svar',
    what: 'Ett val ska erbjuda minst två svar, vart och ett vid en rubrik. Det här har ett.',
    how: 'Lägg till en rubrik till, för det andra svaret.',
    fixes: [{ do: 'addCardHeading', last: true }],
  })],
  [/^A table of contents takes one paragraph before/, () => ({
    short: 'För mycket före första rubriken',
    what: 'En innehållsförteckning får ha ett enda stycke före sin första rubrik, som etikett, och inget annat där.',
    how: 'Ta bort eller flytta det som står före första rubriken, utom ett stycke.',
  })],
  [/^Cards that lead on take no markers: .* markers="(.+?)" would be dropped/, (m) => ({
    short: 'Länkkort kan inte ha markörer',
    what: `Kort av typen navigation ritas som länkkort med en pil och har ingen plats för markörer. Markören ”${m[1]}” skulle falla bort.`,
    how: 'Töm Markörer. Ska korten ha markörer tar du i stället bort typen.',
    attribute: 'markers',
    fixes: [unset('markers'), unset('type')],
  })],
  [/^Numbered cards are drawn as steps/, () => ({
    short: 'Numrerade kort kan inte ha bild bakom eller symbol',
    what: 'Numrerade kort ritas som steg, och steg har varken bild bakom texten eller symbol.',
    how: 'Töm Markörer, eller ta bort Bild och Symbol.',
    fixes: [unset('markers'), unset('picture'), unset('symbol')],
  })],
  [/^Steps marked by their headings take no picture/, () => ({
    short: 'Steg kan inte ha bild bakom eller symbol',
    what: 'Kort med markören heading ritas som steg som markeras med sina rubriker. Steg har varken bild bakom texten eller symbol.',
    how: 'Ta bort Bild och Symbol, eller töm Markörer.',
    fixes: [unset('picture'), unset('symbol'), unset('markers')],
  })],
  [/^Each card that leads on has a link for its whole heading, and the card (“.*”) has not\.$/, (m) => ({
    short: 'Ett länkkort saknar länk',
    what: `I kort av typen navigation ska hela rubriken vara en länk, eftersom kortet leder dit. Kortet ${q(m[1])} har ingen sådan.`,
    how: 'Gör om hela rubriken till en länk, skriven som [Rubriken](adressen).',
    about: { kinds: ['heading'], text: bare(m[1]) },
  })],
  [/^A card that leads on has its heading as its only link, and the card (“.*”) has another\.$/, (m) => ({
    short: 'Ett länkkort har fler än en länk',
    what: `Ett länkkort har rubriken som sin enda länk. Kortet ${q(m[1])} har en länk till i sin text.`,
    how: 'Ta bort länken ur kortets text.',
    about: { kinds: ['heading'], text: bare(m[1]) },
  })],
  [/^Each card shows its picture as a symbol here, and the card (“.*”) has no picture\.$/, (m) => ({
    short: 'Ett kort saknar bild',
    what: `Korten visar sin bild som symbol, och kortet ${q(m[1])} har ingen bild att visa.`,
    how: 'Lägg till en bild i kortet, eller ta bort Symbol.',
    about: { kinds: ['heading'], text: bare(m[1]) },
    fixes: [unset('symbol')],
  })],
  [/^A step marked by its heading holds words and no picture, and the step (“.*”) has one/, (m) => ({
    short: 'Ett steg har en bild',
    what: `Steg som markeras med sina rubriker rymmer text men ingen bild. Steget ${q(m[1])} har en.`,
    how: 'Ta bort bilden, eller töm Markörer för att rita vanliga kort.',
    about: { kinds: ['heading'], text: bare(m[1]) },
    fixes: [unset('markers')],
  })],
  [/^People's cards take no markers: .* markers="(.+?)" would be dropped/, () => ({
    short: 'Personkort kan inte ha markörer',
    what: 'Ett personkort har varken nummer eller märke, så markören skulle falla bort.',
    how: 'Töm Markörer.',
    attribute: 'markers',
    fixes: [unset('markers')],
  })],
  [/^People's cards show each picture as a portrait above the name, so picture="(.+?)"/, () => ({
    short: 'Personkort kan inte ha bild bakom',
    what: 'Personkort visar varje bild som ett porträtt ovanför namnet, så valet under Bild skulle inte göra något.',
    how: 'Ta bort Bild.',
    attribute: 'picture',
    fixes: [unset('picture')],
  })],
  [/^People's cards show each picture as a portrait, not as a symbol, so symbol="(.+?)"/, () => ({
    short: 'Personkort kan inte ha symbol',
    what: 'Personkort visar varje bild som ett porträtt, inte som en symbol, så valet under Symbol skulle inte göra något.',
    how: 'Ta bort Symbol.',
    attribute: 'symbol',
    fixes: [unset('symbol')],
  })],
  [/^A person's name is not a link, and the card (“.*”) has one/, (m) => ({
    short: 'En persons namn är en länk',
    what: `I personkort är namnet ingen länk. Kortet ${q(m[1])} har en länk i rubriken, och den skulle inte leda någonstans.`,
    how: 'Skriv länken som ett eget stycke under namnet. En e-postadress eller ett telefonnummer ritas då som kontaktuppgift.',
    about: { kinds: ['heading'], text: bare(m[1]) },
  })],
  [/cannot be centred/, CENTRED('Sektionens delar står sida vid sida, och då går den inte att centrera.')],
];

// What a setting's values mean, where the names alone do not say.
const VALUES = {
  'cards.type': 'navigation ger kort som länkar vidare och people ger personkort. Vanliga kort har ingen typ.',
  'section.type': 'cta gör sektionen till en uppmaning. En vanlig sektion har ingen typ.',
  'list.type': 'En vanlig punktlista med designens punkter har ingen typ.',
  'section.surface': 'tint, brand och accent finns också i andra och tredje färgen, till exempel tint-secondary.',
  'hero.surface': 'tint, brand och accent finns också i andra och tredje färgen, till exempel tint-secondary.',
};
const PATTERNS = {
  anchor: ['Ett ankare får bara innehålla små bokstäver a–z, siffror, bindestreck och understreck.', 'Skriv om ankaret utan mellanslag, stora bokstäver och å, ä, ö.'],
  'list.markers': ['Markörer anges med ett värde för varje nivå, åtskilda med /: v eller ✓ för bock, x eller ✗ för kryss, eller en numrering (1, a, A, i, I, α eller aa) med punkt eller parentes efter.', 'Skriv till exempel ✓, 1. eller 1./a).'],
  'cards.markers': ['Kort tar en enda markör: v eller ✓ för bock, x eller ✗ för kryss, en numrering (1, a, A, i, I, α eller aa) med punkt eller parentes efter, eller heading för steg som markeras med sina rubriker.', 'Skriv till exempel ✓, 1. eller heading.'],
};
const list = (values) => (values.length < 2 ? values.join('') : `${values.slice(0, -1).join(', ')} eller ${values.at(-1)}`);

// A setting with a value it does not take, told from what its component declares.
function valueFault(setting, name) {
  const label = labelOf(setting.name);
  const fixes = [...(setting.declared.values ?? []).slice(0, 6).map((value) => ({ do: 'set', attribute: setting.name, value: String(value) })), unset(setting.name)];
  if (setting.declared.values) {
    const surfaces = setting.name === 'surface';
    return {
      short: `${label}: ”${setting.value}” går inte att välja`,
      what: `${label} kan vara ${surfaces ? SURFACES : list(setting.declared.values.map(String))}. ”${setting.value}” är inget av dem.${VALUES[`${name}.${setting.name}`] ? ` ${capital(VALUES[`${name}.${setting.name}`])}` : ''}`,
      how: `Välj ett av dem under ${label}, eller ta bort inställningen.`,
      fixes: surfaces ? fixes.slice(-1) : fixes,
    };
  }
  const [what, how] = PATTERNS[`${name}.${setting.name}`] ?? PATTERNS[setting.name] ?? [`”${setting.value}” går inte att använda som ${label.toLocaleLowerCase('sv')}.`, `Skriv om ${label.toLocaleLowerCase('sv')}, eller ta bort inställningen.`];
  return { short: `${label}: ”${setting.value}” går inte att använda`, what, how, fixes: [unset(setting.name)] };
}

// The core's own reasons, by their names in its catalogue.
const CORE_FAULTS = {
  'refusal.directive-attribute': ({ attribute }, { label }) => ({
    short: `Inställningen ”${attribute}” finns inte`,
    what: `${label} har ingen inställning som heter ”${attribute}”. Därför syns den inte heller i formuläret.`,
    how: 'Ta bort inställningen.',
    attribute,
    fixes: [unset(attribute)],
  }),
  'refusal.directive-required': ({ attribute }, { label }) => ({
    short: `${labelOf(attribute)} saknas`,
    what: `${label} behöver inställningen ${labelOf(attribute)}, och den är inte vald.`,
    how: `Välj ett värde under ${labelOf(attribute)}.`,
    attribute,
  }),
  'refusal.directive-unknown': ({ name = '' }) => ({
    short: `Komponenten ”${name.replace(/^:+/, '')}” finns inte`,
    what: `Webbplatsen har ingen komponent som heter ”${name.replace(/^:+/, '')}”.`,
    how: 'Välj en komponent som webbplatsen har, eller ta bort blocket.',
  }),
  'refusal.directive-label': (values, { label }) => ({
    short: 'Komponenten har en etikett',
    what: `${label} kan inte ha en etikett, texten inom hakparentes efter namnet.`,
    how: 'Ta bort etiketten i Markdown-vyn.',
  }),
  'refusal.directive-form': ({ name, form }) => ({
    short: 'Komponenten är skriven på fel sätt',
    what: `Webbplatsen skriver ${name} som ${form}.`,
    how: 'Skriv om den så i Markdown-vyn.',
  }),
};

// A fault told in its parts, from the site's refusal: `words`, the reason as the site gives it,
// and `reason`, its name and values where it is the core's own. `at`: { label, node, name,
// setting }, the component it was found in, and the setting the refusal is about where the
// component declares it. One the prototype has no telling of is given as it stands.
export function faultOf({ words, reason }, at) {
  if (reason?.name === 'refusal.directive-value' && at.setting?.declared) return valueFault(at.setting, at.name);
  if (reason && CORE_FAULTS[reason.name]) return CORE_FAULTS[reason.name](reason.values ?? {}, at);
  if (at.setting?.fault === 'value') return valueFault(at.setting, at.name);
  for (const [pattern, tell] of SITE_FAULTS) {
    const match = pattern.exec(words);
    if (match) return tell(match, at);
  }
  const [first, ...rest] = capital(words).split(/(?<=[.;:])\s+/);
  return { short: first.replace(/[.;:]$/, ''), what: rest.join(' ') || null, how: null };
}
