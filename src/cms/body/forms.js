// A form and the right to object, as the body field holds them: each read only where its
// paragraph is the exact form content-format.md gives, so that a value opens unchanged, and
// written back in it. A form the site does not declare, a button's text where the form allows
// none, and any other form of either stay as source, for the check to speak of at Save.

const FORM = /^::form\{name="([^"]*)"(?: button="([^"]*)")?\}$/;
const ESCAPES = [['&', '&amp;'], ['"', '&quot;'], ['}', '&#125;'], ['\n', '&#10;'], ['\r', '&#13;']];

const escaped = (value) => ESCAPES.reduce((text, [character, written]) => text.replaceAll(character, written), value);
const unescaped = (value) => ESCAPES.toReversed().reduce((text, [character, written]) => text.replaceAll(written, character), value);

// Whether a form lets an editor give its button a text where it is placed. `editable` as the
// generated configuration gives it, `{ forms: { <form>: ['button'] } }`.
export const allowsButton = (name, editable) => (editable?.forms?.[name] ?? []).includes('button');

// The directive of a form, `button` null or empty for the form's own text.
export const formText = ({ name, button }) => `::form{name="${escaped(name)}"${button ? ` button="${escaped(button)}"` : ''}}`;

// A paragraph's source as { name, button } where it is a form the site declares, in the exact
// form, or null. `forms`: the names the site declares; `editable` as for allowsButton().
export function formOf(text, { forms = [], editable = {} }) {
  const match = FORM.exec(text);
  if (match === null) return null;
  const name = unescaped(match[1]);
  const button = match[2] === undefined ? null : unescaped(match[2]);
  if (!forms.includes(name)) return null;
  if (button !== null && (!/\S/.test(button) || !allowsButton(name, editable))) return null;
  return formText({ name, button }) === text ? { name, button } : null;
}

// Whether a paragraph's source is the right to object, which has no attributes and no label.
export const OBJECTION = '::consent-objection';
export const isObjection = (text) => text === OBJECTION;
