// The markup of a form on a page, for FormView.astro and for what draws a body without a site (../design/draw.js), which
// has no Astro.

import { escapeText, tag, voidTag } from '../design/render/html.js';

const wordsOf = (parts) => parts.map((part) => (typeof part === 'string' ? escapeText(part) : tag('a', { href: part.href }, escapeText(part.text)))).join('');

/**
 * A plain HTML form that posts to /_konzilo/forms/<form>: a label for every field, with the links it holds, the field's
 * kind as its input type, `required`, `maxlength` and the options as declared, the help text tied to its field, the trap
 * field hidden from people and from assistive technology, and each outcome at the id the endpoint leads a browser
 * without JavaScript back to.
 * @param {object} view The form, as formView() in forms.js gives it.
 * @returns {string}
 */
export function formHtml(view) {
  const fields = view.fields.map((field) => {
    const { id, name, required } = field;
    const words = [wordsOf(field.labelParts), required ? ` ${tag('span', { class: 'kz-form-required' }, escapeText(view.texts.required))}` : ''];
    const help = field.helpId ? tag('p', { class: 'kz-form-help', id: field.helpId }, escapeText(field.help)) : '';
    const problem = tag('p', { class: 'kz-form-problem', id: field.problemId, hidden: true });
    const about = { 'aria-describedby': field.helpId };
    const className = `kz-form-field kz-form-${field.kind}`;
    const option = (value) => tag('option', { value }, escapeText(value));
    if (field.group) {
      const radio = field.kind === 'radio';
      return tag('fieldset', { class: className, id, role: radio ? 'radiogroup' : undefined, 'aria-required': radio && required ? 'true' : undefined, ...about },
        tag('legend', {}, words), help,
        field.options.map((one) => tag('div', { class: 'kz-form-choice' },
          voidTag('input', { type: radio ? 'radio' : 'checkbox', id: one.id, name, value: one.value, required: radio && required }),
          tag('label', { for: one.id }, escapeText(one.value)))),
        problem);
    }
    if (field.kind === 'checkbox' || field.kind === 'acceptance') {
      return tag('div', { class: className }, voidTag('input', { type: 'checkbox', id, name, required, ...about }), tag('label', { for: id }, words), help, problem);
    }
    return tag('div', { class: className }, tag('label', { for: id }, words),
      field.kind === 'textarea' ? tag('textarea', { id, name, required, maxlength: field.maxLength, ...about }) : '',
      field.kind === 'select' ? tag('select', { id, name, required, ...about }, `<option value="">${escapeText(view.texts.choose)}</option>`, field.options.map(({ value }) => option(value))) : '',
      field.type ? voidTag('input', { type: field.type, id, name, required, maxlength: field.maxLength, pattern: field.pattern, autocomplete: field.autocomplete, ...about }) : '',
      help, problem);
  });
  const trap = `${view.id}-website`;
  return tag('form', {
    class: 'kz-form', id: view.id, method: 'post', action: view.preview ? undefined : view.action, 'aria-label': view.label,
    'data-konzilo-form': view.preview ? undefined : view.data, 'data-konzilo-form-preview': Boolean(view.preview),
  },
  view.preview ? tag('p', { class: 'kz-form-preview' }, escapeText(view.texts.preview)) : '',
  view.outcomes.map(({ outcome, id, parts }) => tag('div', { class: `kz-form-outcome kz-form-${outcome}`, id, tabindex: '-1', hidden: true }, tag('p', {}, wordsOf(parts)))),
  tag('div', { class: 'kz-form-fields' }, fields,
    tag('div', { class: 'kz-form-trap', 'aria-hidden': 'true' },
      tag('label', { for: trap }, escapeText(view.texts.trap)),
      voidTag('input', { type: 'text', id: trap, name: '_website', tabindex: '-1', autocomplete: 'off' })),
    voidTag('input', { type: 'hidden', name: '_page', value: view.page }),
    tag('button', { type: 'submit', class: 'kz-form-send', disabled: Boolean(view.preview) }, escapeText(view.button))));
}
