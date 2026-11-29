// Internal links in the body field (ADR 0035), in Crepe's link tooltip, which is extended and not
// replaced (ADR 0030). Words typed in its address field search the service's list of titles, and
// a title chosen there writes `konzilo:<ID>`, with one of a post's headings' anchors where one is
// chosen; an address of the site's own, typed or pasted, that is a listed post's or term page's
// current address becomes one silently. The tooltip, and the preview of a link the pointer is
// over, say what an internal link leads to, and when its target is not published or is gone.

import { linkEditTooltip, linkPreviewTooltip, linkTooltipAPI } from '@milkdown/kit/component/link-tooltip';
import { editorViewCtx, schemaCtx } from '@milkdown/kit/core';
import { DOMSerializer } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey, TextSelection } from '@milkdown/kit/prose/state';
import { $prose } from '@milkdown/kit/utils';

import { internalHref, isAddress, matchingTitles, ownAddressHref, targetOf } from './link-targets.js';
import { say } from '../interface-language.js';

const INTERNAL = 'konzilo:';

const element = (tag, className, parent) => {
  const made = document.createElement(tag);
  if (className) made.className = className;
  parent?.append(made);
  return made;
};

// Whether a listed post or term is published, else what it is: a draft, scheduled, or neither.
const stateOf = (entry) => {
  if (entry.published) return say('body.linkPublished');
  if (entry.status === 'draft') return say('body.linkDraft');
  if (entry.status === 'scheduled') return say('body.linkScheduled');
  return say('body.linkNotPublished');
};

// `titles`: the list as titles.js reads it, { held(), read() }, or null where there is none to
// ask. `links`: the site's public `hosts`, and what each type and taxonomy a link may lead to is
// called, `types` and `taxonomies`, as the generated configuration gives them. `language`: the tag
// of the language being edited on a site in several, else null.
export function internalLinks(editor, { titles = null, links = {}, language = null } = {}) {
  const hosts = links.hosts ?? [];
  const kindOf = (entry) => (entry.type !== undefined ? links.types?.[entry.type] ?? entry.type : links.taxonomies?.[entry.taxonomy] ?? entry.taxonomy);
  const held = () => titles?.held() ?? null;
  // The list, asked for anew where the last answer is old, and `then` once it has come.
  const fresh = (then, failed = () => {}) => {
    if (!titles) return;
    titles.read().then(then, (error) => {
      console.warn(`The list of titles could not be read: ${error.message}`);
      failed();
    });
  };
  // What a link's address becomes when the tooltip is done: an internal link's own, the internal
  // link an address of the site's own becomes, or null for any other, which Crepe makes as typed.
  const finalHref = (typed) => {
    const value = typed.trim();
    if (value.startsWith(INTERNAL)) return value;
    return ownAddressHref(value, held(), { hosts, language });
  };
  // A line saying what an internal link leads to, in `into`: its title, what it is and whether it
  // is published, and why the site shows the link's text alone where it does.
  const describe = (into, href) => {
    const about = into.querySelector('.konzilo-link-about') ?? element('div', 'konzilo-link-about', into);
    about.replaceChildren();
    const internal = typeof href === 'string' && href.startsWith(INTERNAL) ? href : null;
    about.hidden = internal === null || titles === null;
    if (about.hidden) return null;
    const list = held();
    if (list === null) {
      element('p', 'konzilo-link-note', about).textContent = say('body.linkSearching');
      return null;
    }
    const target = targetOf(internal, list, language);
    if (target.entry === null) {
      element('p', 'konzilo-link-note', about).textContent = say('body.linkGone', { id: target.id });
      return target;
    }
    const line = element('p', 'konzilo-link-title', about);
    element('strong', '', line).textContent = target.entry.title;
    element('span', 'konzilo-link-kind', line).textContent = [kindOf(target.entry), target.entry.language, stateOf(target.entry)].filter(Boolean).join(' · ');
    if (!target.entry.published) element('p', 'konzilo-link-note', about).textContent = say('body.linkUnpublished');
    return target;
  };

  // The edit tooltip's own part: the titles found, the heading to lead to, and what the link
  // leads to. `open` is the link the tooltip is on, { view, mark, from, to }, mark null for a new.
  let open = null;
  let host = null;
  let panel = null;

  const inputOf = () => host?.querySelector('input.input-area') ?? null;

  const makePanel = () => {
    const made = element('div', 'konzilo-link-target');
    const list = element('ul', 'konzilo-link-matches', made);
    list.id = `konzilo-link-matches-${Math.random().toString(36).slice(2)}`;
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', say('body.linkMatches'));
    const note = element('p', 'konzilo-link-note', made);
    const heading = element('label', 'konzilo-link-heading', made);
    element('span', '', heading).textContent = say('body.linkHeading');
    const choice = element('select', '', heading);
    choice.addEventListener('change', () => {
      const target = targetOf(finalHref(inputOf()?.value ?? ''), held(), language);
      if (target?.entry) setInput(internalHref(target.entry, language, choice.value || null));
    });
    return { element: made, list, note, heading, choice, matches: [], active: -1 };
  };

  const setInput = (value) => {
    const input = inputOf();
    if (!input) return;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };

  const showMatches = (matches) => {
    panel.matches = matches;
    panel.active = matches.length > 0 ? 0 : -1;
    panel.list.replaceChildren(...matches.map((entry, at) => {
      const option = element('li', 'konzilo-link-match');
      option.id = `${panel.list.id}-${at}`;
      option.setAttribute('role', 'option');
      element('span', 'konzilo-link-match-title', option).textContent = entry.title;
      element('span', 'konzilo-link-kind', option).textContent = [kindOf(entry), entry.language, stateOf(entry)].filter(Boolean).join(' · ');
      // The address field keeps the focus, so that typing goes on.
      option.addEventListener('pointerdown', (event) => event.preventDefault());
      option.addEventListener('click', () => choose(entry));
      return option;
    }));
    panel.list.hidden = matches.length === 0;
    markActive();
  };

  const markActive = () => {
    const input = inputOf();
    [...panel.list.children].forEach((option, at) => option.setAttribute('aria-selected', String(at === panel.active)));
    if (input) {
      input.setAttribute('aria-controls', panel.list.id);
      input.setAttribute('aria-autocomplete', 'list');
      if (panel.active >= 0 && !panel.list.hidden) input.setAttribute('aria-activedescendant', `${panel.list.id}-${panel.active}`);
      else input.removeAttribute('aria-activedescendant');
    }
  };

  const showNote = (words) => {
    panel.note.textContent = words ?? '';
    panel.note.hidden = !words;
  };

  // The panel for what the address field holds now.
  const refresh = () => {
    if (!panel) return;
    const value = inputOf()?.value.trim() ?? '';
    showMatches([]);
    showNote(null);
    panel.heading.hidden = true;
    describe(panel.element, null);
    if (value === '') return;
    if (!isAddress(value)) {
      if (!titles) return;
      const list = held();
      if (list === null) showNote(say('body.linkSearching'));
      else {
        const matches = matchingTitles(list, value, { language });
        showMatches(matches);
        if (matches.length === 0) showNote(say('body.linkNoMatch'));
      }
      fresh((next) => {
        if (next !== list && (inputOf()?.value.trim() ?? '') === value) refresh();
      }, () => {
        if ((inputOf()?.value.trim() ?? '') === value && held() === null) showNote(say('body.linkTitlesOff'));
      });
      return;
    }
    const internal = finalHref(value);
    if (internal === null) return;
    const target = describe(panel.element, internal);
    if (held() === null) {
      fresh(() => refresh(), () => {
        if ((inputOf()?.value.trim() ?? '') === value) {
          describe(panel.element, null);
          showNote(say('body.linkTitlesOff'));
        }
      });
    }
    const anchors = target?.entry?.anchors ?? [];
    if (anchors.length === 0) return;
    const none = element('option');
    none.value = '';
    none.textContent = say('body.linkNoHeading');
    panel.choice.replaceChildren(none, ...anchors.map(({ anchor, text }) => {
      const option = element('option');
      option.value = anchor;
      option.textContent = text || anchor;
      return option;
    }));
    panel.choice.value = anchors.some(({ anchor }) => anchor === target.anchor) ? target.anchor : '';
    panel.heading.hidden = false;
  };

  const choose = (entry) => {
    setInput(internalHref(entry, language));
    inputOf()?.focus();
  };

  // The link made or changed as Crepe makes it, with `href`, which Crepe would not take, since it
  // makes a link only to an address with a scheme it knows. A new link with no text is its
  // target's title. The cursor goes after the link, which closes the tooltip as Crepe's own done
  // does: an Escape would close Sveltia's form too (ADR 0030, *In Sveltia*).
  const confirm = (href) => {
    if (!open) return;
    const { view, mark, from, to } = open;
    showMatches([]);
    const tr = view.state.tr;
    let end = to;
    if (!mark || mark.attrs.href !== href) {
      const type = view.state.schema.marks.link;
      if (from === to) {
        const text = targetOf(href, held(), language)?.entry?.title ?? href;
        tr.insertText(text, from);
        end = from + text.length;
      } else tr.removeMark(from, to, type);
      tr.addMark(from, end, type.create({ ...(mark?.attrs ?? {}), href }));
    }
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end)));
  };

  const onKey = (event) => {
    if (!panel || !event.target.matches?.('input.input-area')) return;
    const listed = !panel.list.hidden && panel.matches.length > 0;
    const stop = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (listed && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      stop();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      panel.active = (panel.active + step + panel.matches.length) % panel.matches.length;
      markActive();
      return;
    }
    if (listed && event.key === 'Escape') {
      stop();
      showMatches([]);
      return;
    }
    if (event.key !== 'Enter') return;
    if (listed && panel.active >= 0) {
      stop();
      choose(panel.matches[panel.active]);
      return;
    }
    const href = finalHref(event.target.value);
    if (href === null) return;
    stop();
    confirm(href);
  };

  // Crepe's button is done on a press of the pointer, not a click.
  const onPress = (event) => {
    if (!panel || !event.target.closest?.('.button.confirm')) return;
    const href = finalHref(inputOf()?.value ?? '');
    if (href === null) return;
    event.preventDefault();
    event.stopPropagation();
    confirm(href);
  };

  // What is typed in the address field, and not a heading chosen.
  const onInput = (event) => {
    if (event.target.matches?.('input.input-area')) refresh();
  };

  const begin = (view, mark, from, to) => {
    open = { view, mark, from, to };
    panel ??= makePanel();
    // Crepe's tooltip stands beside the editor, in the element that holds it.
    const found = view.dom.parentElement?.querySelector(':scope > .milkdown-link-edit') ?? null;
    if (found !== host) {
      host?.removeEventListener('keydown', onKey, true);
      host?.removeEventListener('pointerdown', onPress, true);
      host?.removeEventListener('input', onInput);
      host = found;
      if (host) {
        host.querySelector(':scope > .link-edit, :scope > *')?.after(panel.element);
        if (!panel.element.isConnected) host.append(panel.element);
        host.addEventListener('keydown', onKey, true);
        host.addEventListener('pointerdown', onPress, true);
        host.addEventListener('input', onInput);
      }
    }
    // Once Crepe has put the link's address in the field.
    setTimeout(refresh, 0);
  };

  editor.config((ctx) => {
    ctx.update(linkTooltipAPI.key, (api) => ({
      ...api,
      addLink: (from, to) => {
        api.addLink(from, to);
        begin(ctx.get(editorViewCtx), null, from, to);
      },
      editLink: (mark, from, to) => {
        api.editLink(mark, from, to);
        begin(ctx.get(editorViewCtx), mark, from, to);
      },
    }));
    ctx.update(linkEditTooltip.key, (spec) => ({
      ...spec,
      view: (view) => {
        const inner = spec.view(view);
        // The list is asked for as the editor opens, so that a paste finds it.
        fresh(() => {});
        return {
          update: (...args) => inner.update?.(...args),
          destroy: () => {
            inner.destroy?.();
            host?.removeEventListener('keydown', onKey, true);
            host?.removeEventListener('pointerdown', onPress, true);
            host?.removeEventListener('input', onInput);
            panel?.element.remove();
            open = null;
            panel = null;
            host = null;
          },
        };
      },
    }));
    // The preview of a link the pointer is over says what an internal one leads to.
    ctx.update(linkPreviewTooltip.key, (spec) => ({
      ...spec,
      view: (view) => {
        const inner = spec.view(view);
        const show = inner.show;
        inner.show = (mark, ...rest) => {
          show(mark, ...rest);
          const preview = view.dom.parentElement?.querySelector(':scope > .milkdown-link-preview');
          if (!preview) return;
          describe(preview, mark.attrs.href);
          if (held() === null && String(mark.attrs.href).startsWith(INTERNAL)) {
            fresh(() => describe(preview, mark.attrs.href), () => {
              const about = preview.querySelector('.konzilo-link-about');
              if (about) about.querySelector('.konzilo-link-note').textContent = say('body.linkTitlesOff');
            });
          }
        };
        return inner;
      },
    }));
  });

  editor.use($prose((ctx) => {
    // A link copied within the field keeps an internal address, which the link's own drawing
    // leaves out as a scheme no browser follows.
    const base = DOMSerializer.fromSchema(ctx.get(schemaCtx));
    const marks = {
      ...base.marks,
      link: (mark, inline) => {
        const drawn = base.marks.link(mark, inline);
        return String(mark.attrs.href).startsWith(INTERNAL) && Array.isArray(drawn) ? [drawn[0], { ...drawn[1], href: mark.attrs.href }, ...drawn.slice(2)] : drawn;
      },
    };
    const clipboardSerializer = new DOMSerializer(base.nodes, marks);
    // A paste is made by whichever of the field's handlers takes it, Milkdown's among them, and
    // not each says so, so every change while one is under way is the paste's.
    let pasting = false;
    return new Plugin({
      key: new PluginKey('konziloInternalLinks'),
      props: {
        clipboardSerializer,
        handleDOMEvents: {
          paste: () => {
            pasting = true;
            setTimeout(() => {
              pasting = false;
            }, 0);
            return false;
          },
        },
      },
      // Each link pasted to an address of the site's own that leads to a listed post or term page
      // becomes an internal link, as one step of the undo with the paste.
      appendTransaction(transactions, _, state) {
        const list = held();
        if (list === null) return null;
        const { link } = state.schema.marks;
        const ranges = [];
        transactions.forEach((transaction, number) => {
          if (!pasting && !transaction.getMeta('paste') && transaction.getMeta('uiEvent') !== 'paste') return;
          transaction.steps.forEach((step, index) => {
            const later = [transaction.mapping.slice(index + 1), ...transactions.slice(number + 1).map(({ mapping }) => mapping)];
            step.getMap().forEach((_start, _end, from, to) => {
              ranges.push([later.reduce((pos, mapping) => mapping.map(pos, -1), from), later.reduce((pos, mapping) => mapping.map(pos, 1), to)]);
            });
          });
        });
        let tr = null;
        for (const [from, to] of ranges) {
          state.doc.nodesBetween(from, Math.min(to, state.doc.content.size), (node, pos) => {
            const mark = node.isText ? link.isInSet(node.marks) : null;
            const href = mark && ownAddressHref(mark.attrs.href, list, { hosts, language });
            if (!href) return;
            tr ??= state.tr;
            tr.removeMark(pos, pos + node.nodeSize, mark).addMark(pos, pos + node.nodeSize, link.create({ ...mark.attrs, href }));
          });
        }
        return tr;
      },
    });
  }));
}
