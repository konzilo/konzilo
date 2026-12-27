// What the *Design* page asks of the service (ADR 0100), and what it makes of the answers: which
// design the site has, an import of one from a file, the one before brought back, an export; and a
// design's name, when it was chosen and by whom, and what it changed of the site's images, in words.
// It holds no React.

import { languageTag, say } from '../interface-language.js';
import { askAsAdmin, fetching } from '../service.js';
import { browserTimeZone, momentShown } from '../submissions/client.js';

const DESIGN_PATH = '/_konzilo/design';

// Which design the site has: { design }, { now, before, build, most } as the service gives it
// (src/service/design-admin.js); { adminOnly } for one who may write and is no Admin; or null where it
// cannot be told.
export const readStanding = ({ credential, ask = fetching() }) => askAsAdmin(DESIGN_PATH, { method: 'GET' }, {
  credential,
  ask,
  read: async (answer) => (answer.ok ? { design: await answer.json() } : null),
});

// What came of a save of a design: { saved }, { commit, images }, `commit` null where the site had that
// design already, and `left` too where the one before came back; { refusals }, why it was refused;
// { tooLarge }; { busy } where another is being saved; { held } where the web server answers for an
// update that holds the saves; { adminOnly }; or null where it cannot be told, which may be after it
// was saved.
const saveAnswered = async (answer) => {
  if (answer.status === 413) return { tooLarge: true };
  if (answer.status === 409) return { busy: true };
  if (answer.status === 503) return { held: true };
  if (!answer.ok && answer.status !== 422) return null;
  const { saved, refusals } = await answer.json();
  return refusals ? { refusals } : { saved };
};

// Imports the design in `file`, sent as it is.
export const importedDesign = ({ credential, file, ask = fetching() }) => askAsAdmin(`${DESIGN_PATH}/import?file=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file }, { credential, ask, read: saveAnswered });

// Brings back the design before the one saved by the commit `from`, the one the page showed, so that
// no other is replaced. What came back is in `saved`, as designNamed() takes it.
export const broughtBack = ({ credential, from, ask = fetching() }) => askAsAdmin(`${DESIGN_PATH}/previous`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ from }) }, { credential, ask, read: saveAnswered });

// The site's design as a zip, { blob, name }; { refusals }; { adminOnly }; or null.
export const exported = ({ credential, ask = fetching() }) => askAsAdmin(`${DESIGN_PATH}/export`, { method: 'GET' }, {
  credential,
  ask,
  read: async (answer) => {
    if (answer.status === 422) return { refusals: (await answer.json()).refusals };
    if (!answer.ok) return null;
    return { blob: await answer.blob(), name: /filename="([^"]+)"/.exec(answer.headers.get('content-disposition') ?? '')?.[1] ?? 'site-design.zip' };
  },
});

// Whether the design is on its way to visitors, so that it is worth asking again soon.
export const onItsWay = (answer) => ['building', 'unconfirmed'].includes(answer?.design?.build?.state);

// A design by its name, which is its file's: it has none of its own.
export const designNamed = ({ standard, file }) => (standard ? say('design.standard') : file ?? say('design.unnamed'));

// When a design was chosen and by whom, each as far as it is known.
export function chosenShown({ at, by }, timeZone = browserTimeZone()) {
  if (!at) return '';
  return by ? say('design.chosenBy', { at: momentShown(at, timeZone), by }) : say('design.chosen', { at: momentShown(at, timeZone) });
}

const IMAGES = { logo: 'design.logo', 'logo-dark': 'design.logoDark', icon: 'design.icon' };
const imagesShown = (images) => new Intl.ListFormat(languageTag(), { type: 'conjunction' }).format(images.map((name) => say(IMAGES[name])));
// What a design changed of the site's own images, or nothing.
export const replacedShown = (images) => (images.length === 0 ? '' : say('design.replaced', { images: imagesShown(images) }));
// Those the design before had, and that could not come back with it, with the logo the site keeps for the
// sake of the other, or nothing.
export function leftShown(images = [], kept = []) {
  if (images.length === 0) return '';
  return kept.length === 0 ? say('design.left', { images: imagesShown(images) }) : say('design.leftWithLogo', { images: imagesShown(images), kept: imagesShown(kept) });
}
