// Internal links in the body field (ADR 0035), in Crepe's link tooltip, which is extended and not
// replaced (ADR 0030). Words typed in its address field search the service's list of titles, and
// a title chosen there writes `konzilo:<ID>`, with one of a post's headings' anchors where one is
// chosen; an address of the site's own, typed or pasted, that is a listed post's or term page's
// current address becomes one silently. A document of the document library is listed beside them,
// marked as a document, and has no heading. The tooltip, and the preview of a link the pointer is
// over, say what an internal link leads to, and when its target is not published or is gone; a
// document is published with the post that links to it, so it has no state of its own.

import { linkPreviewTooltip } from '@milkdown/kit/component/link-tooltip';
import { schemaCtx } from '@milkdown/kit/core';
import { DOMSerializer } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey, TextSelection } from '@milkdown/kit/prose/state';
import { $prose } from '@milkdown/kit/utils';

import { isInternal } from '../../format/internal-link.js';
import { made } from '../elements.js';
import { say } from '../interface-language.js';
import { extendLinkTooltip, mappedAfter } from './link-tooltip.js';
import { hrefTo, isAddress, isDocument, matchingTitles, ownAddressHref, targetOf } from './link-targets.js';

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
  const kindOf = (entry) => (isDocument(entry) ? say('body.linkDocument') : entry.type !== undefined ? links.types?.[entry.type] ?? entry.type : links.taxonomies?.[entry.taxonomy] ?? entry.taxonomy);
  // What a listed post or term is, its language on a site in several, and whether it is published;
  // a document, that it is one.
  const aboutLine = (entry) => (isDocument(entry) ? kindOf(entry) : [kindOf(entry), entry.language, stateOf(entry)].filter(Boolean).join(' · '));
  // The list of titles held, the last read, or null before one is.
  const held = () => titles?.held() ?? null;
  // Asks for the list, anew where the last answer is old, and `then` once it has come.
  const fetchTitles = (then, failed = () => {}) => {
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
    if (isInternal(value)) return value;
    return ownAddressHref(value, held(), { hosts, language });
  };
  // A line saying what an internal link leads to, in `into`: its title, what it is and whether it
  // is published, and why the site shows the link's text alone where it does.
  const describe = (into, href) => {
    const about = into.querySelector('.konzilo-link-about') ?? made('div', 'konzilo-link-about', into);
    about.replaceChildren();
    about.hidden = !isInternal(href) || titles === null;
    if (about.hidden) return null;
    const list = held();
    if (list === null) {
      made('p', 'konzilo-link-note', about, say('body.linkSearching'));
      return null;
    }
    const target = targetOf(href, list, language);
    if (target.entry === null) {
      made('p', 'konzilo-link-note', about, say('body.linkGone', { id: target.id }));
      return target;
    }
    const line = made('p', 'konzilo-link-title', about);
    made('strong', '', line, target.entry.title);
    made('span', 'konzilo-link-kind', line, aboutLine(target.entry));
    if (!target.entry.published && !isDocument(target.entry)) made('p', 'konzilo-link-note', about, say('body.linkUnpublished'));
    return target;
  };

  // The edit tooltip's own part: the titles found, the heading to lead to, and what the link
  // leads to. `open` is the link the tooltip is on, { view, mark, from, to }, mark null for a new.
  let open = null;
  let tooltip = null;
  let panel = null;

  const inputOf = () => tooltip?.querySelector('input.input-area') ?? null;

  const makePanel = () => {
    const part = made('div', 'konzilo-link-target');
    const list = made('ul', 'konzilo-link-matches', part);
    list.id = `konzilo-link-matches-${Math.random().toString(36).slice(2)}`;
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', say('body.linkMatches'));
    const note = made('p', 'konzilo-link-note', part);
    const heading = made('label', 'konzilo-link-heading', part);
    made('span', '', heading, say('body.linkHeading'));
    const choice = made('select', '', heading);
    choice.addEventListener('change', () => {
      const target = targetOf(finalHref(inputOf()?.value ?? ''), held(), language);
      if (target?.entry) setInput(hrefTo(target.entry, language, choice.value || null));
    });
    return { element: part, list, note, heading, choice, matches: [], active: -1 };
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
      const option = made('li', 'konzilo-link-match');
      option.id = `${panel.list.id}-${at}`;
      option.setAttribute('role', 'option');
      made('span', 'konzilo-link-match-title', option, entry.title);
      made('span', 'konzilo-link-kind', option, aboutLine(entry));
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
      fetchTitles((next) => {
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
      fetchTitles(() => refresh(), () => {
        if ((inputOf()?.value.trim() ?? '') === value) {
          describe(panel.element, null);
          showNote(say('body.linkTitlesOff'));
        }
      });
    }
    const anchors = target?.entry?.anchors ?? [];
    if (anchors.length === 0) return;
    const none = made('option', '', null, say('body.linkNoHeading'));
    none.value = '';
    panel.choice.replaceChildren(none, ...anchors.map(({ anchor, text }) => {
      const option = made('option', '', null, text || anchor);
      option.value = anchor;
      return option;
    }));
    panel.choice.value = anchors.some(({ anchor }) => anchor === target.anchor) ? target.anchor : '';
    panel.heading.hidden = false;
  };

  const choose = (entry) => {
    setInput(hrefTo(entry, language));
    inputOf()?.focus();
  };

  // The link made or changed as Crepe makes it, with `href`, which Crepe would not take, since it
  // makes a link only to an address with a scheme it knows. A new link with no text is its
  // target's title. The cursor goes after the link, which closes the tooltip as Crepe's own done
  // does.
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

  extendLinkTooltip(editor, {
    opened: ({ view, mark, from, to, tooltip: found }) => {
      open = { view, mark, from, to };
      panel ??= makePanel();
      if (found !== tooltip) {
        tooltip = found;
        tooltip?.querySelector(':scope > .link-edit, :scope > *')?.after(panel.element);
        if (tooltip && !panel.element.isConnected) tooltip.append(panel.element);
      }
      // Once Crepe has put the link's address in the field.
      setTimeout(refresh, 0);
    },
    // The list is asked for as the editor opens, so that a paste finds it.
    made: () => fetchTitles(() => {}),
    gone: () => {
      panel?.element.remove();
      open = null;
      panel = null;
      tooltip = null;
    },
    listeners: [['keydown', onKey, true], ['pointerdown', onPress, true], ['input', onInput]],
  });

  editor.config((ctx) => {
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
          if (held() === null && isInternal(mark.attrs.href)) {
            fetchTitles(() => describe(preview, mark.attrs.href), () => {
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
        return isInternal(mark.attrs.href) && Array.isArray(drawn) ? [drawn[0], { ...drawn[1], href: mark.attrs.href }, ...drawn.slice(2)] : drawn;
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
            const mapped = mappedAfter(transactions, number, index);
            step.getMap().forEach((_start, _end, from, to) => ranges.push([mapped(from, -1), mapped(to, 1)]));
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
