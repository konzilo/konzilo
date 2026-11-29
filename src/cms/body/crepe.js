// The editor itself: `CrepeBuilder` with the parts ADR 0030 names, and a type's elements
// deciding its schema, toolbar and block menu. Left out for every type: Crepe's image block,
// LaTeX, CodeMirror, the top bar and AI, a separator, a task list and an upload. Formulas are the
// field's own (formulas.js).

import { CrepeBuilder } from '@milkdown/crepe/builder';
import { blockEdit } from '@milkdown/crepe/feature/block-edit';
import { cursor } from '@milkdown/crepe/feature/cursor';
import { linkTooltip } from '@milkdown/crepe/feature/link-tooltip';
import { listItem } from '@milkdown/crepe/feature/list-item';
import { placeholder } from '@milkdown/crepe/feature/placeholder';
import { table as tableFeature } from '@milkdown/crepe/feature/table';
import { toolbar } from '@milkdown/crepe/feature/toolbar';
import { commandsCtx, editorViewCtx, editorViewOptionsCtx, parserCtx, remarkStringifyOptionsCtx, serializerCtx } from '@milkdown/kit/core';
import { blockConfig } from '@milkdown/kit/plugin/block';
import { uploadPlugin } from '@milkdown/kit/plugin/upload';
import {
  blockquoteAttr,
  blockquoteKeymap,
  blockquoteSchema,
  bulletListAttr,
  bulletListKeymap,
  bulletListSchema,
  clearTextInCurrentBlockCommand,
  hardbreakFilterNodes,
  codeBlockAttr,
  codeBlockKeymap,
  codeBlockSchema,
  createCodeBlockCommand,
  createCodeBlockInputRule,
  docSchema,
  headingAttr,
  headingKeymap,
  headingSchema,
  hrAttr,
  hrSchema,
  imageAttr,
  imageSchema,
  insertHrCommand,
  insertHrInputRule,
  insertImageCommand,
  isMarkSelectedCommand,
  listItemAttr,
  listItemKeymap,
  listItemSchema,
  orderedListAttr,
  orderedListKeymap,
  orderedListSchema,
  remarkPreserveEmptyLinePlugin,
  syncHeadingIdPlugin,
  syncListOrderPlugin,
  updateImageCommand,
  wrapInBlockquoteCommand,
  wrapInBlockquoteInputRule,
  wrapInBulletListCommand,
  wrapInBulletListInputRule,
  wrapInHeadingCommand,
  wrapInHeadingInputRule,
  wrapInOrderedListCommand,
  wrapInOrderedListInputRule,
} from '@milkdown/kit/preset/commonmark';
import {
  autoInsertSpanPlugin,
  extendListItemSchemaForTask,
  footnoteDefinitionSchema,
  footnoteReferenceSchema,
  insertTableCommand,
  insertTableInputRule,
  keepTableAlignPlugin,
  remarkGFMPlugin,
  tableCellSchema,
  tableEditingPlugin,
  tableHeaderRowSchema,
  tableHeaderSchema,
  tableRowSchema,
  tableSchema,
  wrapInTaskListInputRule,
} from '@milkdown/kit/preset/gfm';
import { findParent } from '@milkdown/kit/prose';
import { $remark } from '@milkdown/kit/utils';

import { componentKeys, containerKeys, containerNode, containerView, inLabel, insertComponent, labelledLeafNode, labelledLeafView, leafNode, leafView } from './component-node.js';
import rules from '../../format/rules.json' with { type: 'json' };
import { siteComponents } from './components.js';
import { editEmbed } from './embed-edit.js';
import { editForm } from './form-edit.js';
import { formNode, formView, insertForm, insertObjection, objectionNode, objectionView } from './form-nodes.js';
import { internalLinks } from './internal-links.js';
import { readFormat, writerOptions } from './format.js';
import { linkOptions } from './link-options.js';
import {
  atEmptyBlock,
  bodyDocument,
  canMarkFootnote,
  citation,
  embedNode,
  embedView,
  fieldKeys,
  fieldMarks,
  footnotesInStep,
  galleriesHoldTwo,
  galleryCaption,
  galleryCaptionView,
  galleryNode,
  galleryView,
  headingInputRule,
  headingWithAnchor,
  imageNode,
  imageStaysAnImage,
  imageView,
  inImageCaption,
  insertEmbed,
  insertFootnote,
  insertGallery,
  insertImage,
  isEmbeddable,
  keptBlock,
  LABELLED_LEAF,
  markOrder,
  noLevelOne,
  onDocumentChange,
  quoteWithCitation,
  subscript,
  superscript,
  addTableCaption,
  inTableCaption,
  tableCaption,
  tableCaptions,
  tableCaptionView,
  toggleCitation,
  toggleSubscript,
  toggleSuperscript,
} from './nodes.js';
import { captionLine, inCell, oneLine, reducedText, reducePasted } from './paste.js';
import { blockAt } from './place.js';
import { addPostList, insertPostList, postListKeys, postListNode, postListView, termsReader } from './post-list-node.js';
import { say } from '../interface-language.js';

const ICON = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="currentColor">${body}</svg>`;
const ICONS = {
  superscript: ICON('<path d="M5 6h2.5l3.5 5.2L14.5 6H17l-4.7 7L17 20h-2.5l-3.5-5.2L7.5 20H5l4.7-7z"/><path d="M21 8h-4V7l2.3-2.1c.5-.5.7-.8.7-1.1 0-.4-.3-.7-.8-.7-.5 0-.9.3-1.3.8l-.8-.8C17.7 2.4 18.5 2 19.3 2 20.5 2 21.3 2.7 21.3 3.8c0 .7-.3 1.2-1 1.8L18.9 6.9H21z"/>'),
  subscript: ICON('<path d="M5 4h2.5l3.5 5.2L14.5 4H17l-4.7 7L17 18h-2.5L11 12.8 7.5 18H5l4.7-7z"/><path d="M21 22h-4v-1l2.3-2.1c.5-.5.7-.8.7-1.1 0-.4-.3-.7-.8-.7-.5 0-.9.3-1.3.8l-.8-.8c.6-.7 1.4-1.1 2.2-1.1 1.2 0 2 .7 2 1.8 0 .7-.3 1.2-1 1.8L18.9 20.9H21z"/>'),
  footnote: ICON('<path d="M4 18h9v-2H4zm0-5h13v-2H4zm0-7v2h16V6z"/><path d="M19 12h2v8h-2z"/>'),
  citation: ICON('<path d="M4 6h16v2H4zm0 5h10v2H4zm9 5h7v2h-7z"/>'),
  embed: ICON('<path d="M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm0 2v10h16V7zm6 2 5 3-5 3z"/>'),
  gallery: ICON('<path d="M22 16V4c0-1.1-.9-2-2-2H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2m-11-4 2.03 2.71L16 11l4 5H8zM2 6v14c0 1.1.9 2 2 2h14v-2H4V6z"/>'),
  image: ICON('<path d="M5 21q-.825 0-1.412-.587T3 19V5q0-.825.588-1.412T5 3h14q.825 0 1.413.588T21 5v14q0 .825-.587 1.413T19 21zm0-2h14V5H5zm1-2h12l-3.75-5-3 4L9 13zM5 19V5z"/>'),
  formula: ICON('<path d="M18 4H6v2.2l6.2 5.8L6 17.8V20h12v-3h-2v1H9.4l5.6-6-5.6-6H16v1h2z"/>'),
  component: ICON('<path d="M4 4h7v7H4zm2 2v3h3V6zm7-2h7v7h-7zm2 2v3h3V6zM4 13h7v7H4zm2 2v3h3v-3zm7-2h7v7h-7zm2 2v3h3v-3z"/>'),
  form: ICON('<path d="M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zm1 2v12h14V6zm2 2h10v2H7zm0 4h10v2H7zm6 3h4v2h-4z"/>'),
  objection: ICON('<path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm0 2a8 8 0 0 0-6.3 12.9L16.9 5.7A8 8 0 0 0 12 4zm6.3 3.1L7.1 18.3A8 8 0 0 0 18.3 7.1z"/>'),
  postList: ICON('<path d="M3 5h4v4H3zm6 1h12v2H9zM3 10h4v4H3zm6 1h12v2H9zm-6 4h4v4H3zm6 1h12v2H9z"/>'),
};

// What an element brings, which goes when a type does not take it.
const PARTS = {
  heading: [headingAttr, headingSchema, wrapInHeadingCommand, headingKeymap],
  list: [bulletListAttr, bulletListSchema, bulletListKeymap, wrapInBulletListCommand, wrapInBulletListInputRule, orderedListAttr, orderedListSchema, orderedListKeymap, wrapInOrderedListCommand, wrapInOrderedListInputRule, listItemAttr, listItemSchema, listItemKeymap, syncListOrderPlugin, extendListItemSchemaForTask],
  quote: [blockquoteAttr, blockquoteSchema, blockquoteKeymap, wrapInBlockquoteCommand, wrapInBlockquoteInputRule],
  code: [codeBlockAttr, codeBlockSchema, codeBlockKeymap, createCodeBlockCommand, createCodeBlockInputRule],
  table: [tableSchema, tableHeaderRowSchema, tableRowSchema, tableHeaderSchema, tableCellSchema, insertTableCommand, insertTableInputRule, keepTableAlignPlugin, autoInsertSpanPlugin, tableEditingPlugin],
  footnotes: [footnoteDefinitionSchema, footnoteReferenceSchema],
};

// What no type has: a separator, an image of Milkdown's, a task list, an upload, a preserved
// empty line, an id on a heading, and a `# ` that makes a level 1 heading.
const NEVER = [docSchema, hrAttr, hrSchema, insertHrCommand, insertHrInputRule, imageAttr, imageSchema, insertImageCommand, updateImageCommand, wrapInTaskListInputRule, uploadPlugin, remarkPreserveEmptyLinePlugin, syncHeadingIdPlugin, wrapInHeadingInputRule];

// Whether an element is a directive: one of the core's, a post list, a form or the right to object,
// or a component of the site's own.
const isDirective = (element) => Boolean(rules.elements[element]?.directive) || Object.values(siteComponents()).some((component) => component.element === element);

// The site's own components a type takes, leaves and containers, in the order the site declares them.
const componentsTaken = (takes) => Object.values(siteComponents()).filter((component) => takes(component.element));

// `site`: the site's forms, { forms, labels, editable }, and whether it counts visits without
// storage before consent, `countsWithoutStorage`, which decide whether a form and the right to
// object are on offer. `lists`: a post list's model and the reader of its terms, or null.
const menu = (takes, images, formulas, site, lists) => {
  // A list needs a type to list and a presentation to show it by, which the site declares.
  const offersLists = lists !== null && Object.keys(lists.model.types ?? {}).length > 0 && Object.keys(lists.model.presentations ?? {}).length > 0;
  const headings = takes('heading') ? {} : null;
  const withImages = takes('image') && images !== null;
  const withGalleries = withImages && takes('gallery');
  const withForms = takes('form') && site.forms.length > 0;
  const withObjection = takes('consent-objection') && site.countsWithoutStorage;
  const item = (name) => ({ label: say(name) });
  return {
    // Close to its block, so that the field's left margin need not be wider than it is.
    blockHandle: { getOffset: () => 6 },
    textGroup: {
      label: say('body.textGroup'),
      text: item('body.text'),
      h1: null,
      h2: headings && item('body.heading2'),
      h3: headings && item('body.heading3'),
      h4: headings && item('body.heading4'),
      h5: headings && item('body.heading5'),
      h6: headings && item('body.heading6'),
      quote: takes('quote') ? item('body.quote') : null,
      divider: null,
    },
    listGroup: takes('list') ? { label: say('body.listGroup'), bulletList: item('body.bulletList'), orderedList: item('body.orderedList'), taskList: null } : null,
    advancedGroup: takes('code') || takes('table') || withImages || takes('embed') || takes('block-math') || withForms || withObjection || offersLists
      ? { label: say('body.moreGroup'), image: null, math: null, codeBlock: takes('code') ? item('body.code') : null, table: takes('table') ? item('body.table') : null }
      : null,
    buildMenu(builder) {
      const components = componentsTaken(takes);
      if (components.length > 0) {
        const group = builder.addGroup('components', say('body.componentGroup'));
        for (const component of components) {
          group.addItem(`component-${component.name}`, {
            label: component.label,
            icon: ICONS.component,
            onRun: (ctx) => {
              const commands = ctx.get(commandsCtx);
              commands.call(clearTextInCurrentBlockCommand.key);
              commands.call(insertComponent.key, component.name);
            },
          });
        }
      }
      if (takes('quote')) {
        builder.getGroup('text').addItem('citation', {
          label: say('body.citation'),
          icon: ICONS.citation,
          onRun: (ctx) => {
            const commands = ctx.get(commandsCtx);
            commands.call(clearTextInCurrentBlockCommand.key);
            commands.call(toggleCitation.key);
          },
        });
      }
      if (takes('embed')) {
        builder.getGroup('advanced').addItem('embed', {
          label: say('body.embed'),
          icon: ICONS.embed,
          onRun: (ctx) => {
            const commands = ctx.get(commandsCtx);
            commands.call(clearTextInCurrentBlockCommand.key);
            void editEmbed().then((answer) => {
              if (answer) commands.call(insertEmbed.key, answer.address);
              ctx.get(editorViewCtx).focus();
            }).catch((error) => console.warn(`The embed was not put in: ${error.message}`));
          },
        });
      }
      // Before the block formula, so that `/form` comes to the form first.
      if (withForms) {
        builder.getGroup('advanced').addItem('form', {
          label: say('body.form'),
          icon: ICONS.form,
          onRun: (ctx) => {
            const commands = ctx.get(commandsCtx);
            commands.call(clearTextInCurrentBlockCommand.key);
            void editForm(site).then((answer) => {
              if (answer) commands.call(insertForm.key, answer);
              ctx.get(editorViewCtx).focus();
            }).catch((error) => console.warn(`The form was not put in: ${error.message}`));
          },
        });
      }
      if (withObjection) {
        builder.getGroup('advanced').addItem('objection', {
          label: say('body.objection'),
          icon: ICONS.objection,
          onRun: (ctx) => {
            const commands = ctx.get(commandsCtx);
            commands.call(clearTextInCurrentBlockCommand.key);
            commands.call(insertObjection.key);
          },
        });
      }
      if (takes('block-math')) {
        builder.getGroup('advanced').addItem('formula', {
          label: say('body.blockFormula'),
          icon: ICONS.formula,
          onRun: (ctx) => {
            const commands = ctx.get(commandsCtx);
            commands.call(clearTextInCurrentBlockCommand.key);
            void formulas.editFormula({ display: true }).then((answer) => {
              if (answer?.latex) commands.call(formulas.insertBlockFormula.key, answer.latex);
              ctx.get(editorViewCtx).focus();
            }).catch((error) => console.warn(`The formula was not put in: ${error.message}`));
          },
        });
      }
      if (offersLists) {
        builder.getGroup('advanced').addItem('postList', {
          label: say('body.postList'),
          icon: ICONS.postList,
          onRun: (ctx) => {
            const commands = ctx.get(commandsCtx);
            commands.call(clearTextInCurrentBlockCommand.key);
            void addPostList(lists.model, lists.reader).then((line) => {
              if (line) commands.call(insertPostList.key, line);
              ctx.get(editorViewCtx).focus();
            }).catch((error) => console.warn(`The post list was not put in: ${error.message}`));
          },
        });
      }
      if (withImages) {
        builder.getGroup('advanced').addItem('image', {
          label: say('body.image'),
          icon: ICONS.image,
          onRun: (ctx) => {
            const commands = ctx.get(commandsCtx);
            commands.call(clearTextInCurrentBlockCommand.key);
            void images.choose().then((chosen) => {
              if (chosen) commands.call(insertImage.key, chosen);
              ctx.get(editorViewCtx).focus();
            }).catch((error) => console.warn(`The image was not put in: ${error.message}`));
          },
        });
      }
      if (withGalleries) {
        builder.getGroup('advanced').addItem('gallery', {
          label: say('body.gallery'),
          icon: ICONS.gallery,
          onRun: (ctx) => {
            const commands = ctx.get(commandsCtx);
            commands.call(clearTextInCurrentBlockCommand.key);
            void images.chooseSeveral().then((chosen) => {
              if (chosen) commands.call(insertGallery.key, chosen);
              ctx.get(editorViewCtx).focus();
            }).catch((error) => console.warn(`The gallery was not put in: ${error.message}`));
          },
        });
      }
    },
  };
};

const toolbarOptions = (takes, formulas) => ({
  boldLabel: say('body.bold'),
  italicLabel: say('body.italic'),
  strikethroughLabel: say('body.strikethrough'),
  codeLabel: say('body.inlineCode'),
  linkLabel: say('body.link'),
  buildToolbar(builder) {
    const group = builder.getGroup('formatting');
    const mark = (key, name, schema, command) => group.addItem(key, {
      icon: ICONS[key],
      label: say(name),
      active: (ctx) => ctx.get(commandsCtx).call(isMarkSelectedCommand.key, schema.type(ctx)),
      onRun: (ctx) => ctx.get(commandsCtx).call(command.key),
    });
    mark('superscript', 'body.superscript', superscript, toggleSuperscript);
    mark('subscript', 'body.subscript', subscript, toggleSubscript);
    if (takes('inline-math')) {
      group.addItem('formula', {
        icon: ICONS.formula,
        label: say('body.formula'),
        active: () => false,
        onRun: (ctx) => ctx.get(commandsCtx).call(formulas.insertFormula.key),
      });
    }
    if (takes('footnotes')) {
      group.addItem('footnote', {
        icon: ICONS.footnote,
        label: say('body.footnote'),
        active: () => false,
        onRun: (ctx) => {
          if (canMarkFootnote(ctx.get(editorViewCtx).state)) ctx.get(commandsCtx).call(insertFootnote.key);
        },
      });
    }
    if (takes('quote')) {
      group.addItem('citation', {
        icon: ICONS.citation,
        label: say('body.citation'),
        active: (ctx) => ctx.get(editorViewCtx).state.selection.$from.parent.type.name === 'konzilo_citation',
        onRun: (ctx) => ctx.get(commandsCtx).call(toggleCitation.key),
      });
    }
  },
});

// An editor on `root` holding `value`: { write(), view, destroy() }. `changed` is told of each
// change to the document, which may be no real edit: a trailing paragraph is one too. `images`:
// { choose(), chooseSeveral(), picture(address) } as the field gives them, or null where there
// is no library. `frames`: those an image's focal point is moved by in its dialog. `forms`: the
// names of the site's forms, `formLabels` their labels in the interface language, and `editable`
// what an editor may change of each, as the generated configuration gives them;
// `countsWithoutStorage`, whether the site counts visits without storage before consent.
// `lists`: what a post list may name, as the generated configuration gives it (post-list.js),
// and `terms(folder)` the terms of a taxonomy's folder, each { id, name }, or null where the
// source cannot be read. `classes`: those of the editor's text besides its own, for the site's
// body styles (body-styles.js).
// `titles`: the list of titles internal links are chosen from (titles.js), or null; `links`, the
// site's public hosts and what a link's targets are called, as the generated configuration gives
// them; and `language`, the tag of the language being edited on a site in several, else null.
// `directives: false` for a field whose owner holds the directives itself, the structure field's
// paragraph (ADR 0065): it offers none and keeps any as source, while the check still takes them.
export async function makeEditor({ root, value, elements, directives = true, changed, images = null, frames = [], forms = [], formLabels = {}, editable = {}, countsWithoutStorage = false, lists = null, terms = null, classes = [], titles = null, links = {}, language = null }) {
  const taken = new Set(directives ? elements : elements.filter((element) => !isDirective(element)));
  const takes = (element) => taken.has(element);
  // A post list where the type takes one and the field knows what a list may name, with its
  // dialog's model and the terms it names; elsewhere a list stays a kept block.
  const postLists = takes('post-list') && lists ? { model: lists, reader: termsReader(terms) } : null;
  const policy = { takes, holdsLists: postLists !== null, pasting: false, forms, editable };
  const site = { forms, labels: formLabels, editable, countsWithoutStorage };
  let ownPaste = false;
  // Formulas, and Temml with them, load only for a type that takes them.
  const formulas = takes('inline-math') || takes('block-math') ? await import('./formulas.js') : null;
  const crepe = new CrepeBuilder({ root, defaultValue: value });
  const { editor } = crepe;

  const leftOut = [NEVER, ...Object.entries(PARTS).filter(([element]) => !takes(element)).map(([, parts]) => parts)].flat(2);
  await editor.remove(leftOut);

  editor.config((ctx) => {
    ctx.update(remarkStringifyOptionsCtx, writerOptions);
    ctx.set(remarkGFMPlugin.options.key, { tablePipeAlign: false });
    ctx.set(hardbreakFilterNodes.key, ['table', 'table_caption', 'code_block', 'heading', 'konzilo_citation', 'konzilo_image', 'konzilo_gallery_caption', LABELLED_LEAF]);
    if (takes('heading')) {
      ctx.update(headingKeymap.key, (keys) => ({
        ...keys,
        TurnIntoH1: { ...keys.TurnIntoH1, shortcuts: [] },
        DowngradeHeading: { ...keys.DowngradeHeading, shortcuts: [] },
      }));
    }
    ctx.update(editorViewOptionsCtx, (options) => ({
      ...options,
      attributes: { ...options.attributes, spellcheck: 'true', ...(classes.length === 0 ? {} : { class: [options.attributes?.class, ...classes].filter(Boolean).join(' ') }) },
      transformPastedHTML: (html) => {
        ownPaste = html.includes('data-pm-slice');
        return html;
      },
      transformPasted: (slice, view) => (ownPaste || view.dragging ? slice : reducePasted(slice)),
      handlePaste: (view, event, given) => {
        // Plain text is read as Markdown, and what it holds of the unadmitted is reduced
        // here; pasted HTML has been through `transformPasted`.
        const { clipboardData } = event;
        if (!clipboardData || view.state.selection.$from.parent.type.spec.code) return false;
        // An address the site embeds, alone on an empty line, is what an editor pastes for one.
        const alone = clipboardData.getData('text/plain').trim();
        if (takes('embed') && atEmptyBlock(view.state) && isEmbeddable(alone)) {
          ctx.get(commandsCtx).call(insertEmbed.key, alone);
          return true;
        }
        const cell = inCell(view.state) || inLabel(view.state);
        const caption = inImageCaption(view.state) || inTableCaption(view.state);
        const put = (slice) => view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView());
        const line = (slice) => (caption ? captionLine(slice, view.state) : oneLine(slice, view.state.schema));
        if (clipboardData.getData('text/html').length > 0 || clipboardData.getData('vscode-editor-data')) {
          if (!cell && !caption) return false;
          put(line(given));
          return true;
        }
        const text = clipboardData.getData('text/plain');
        if (text.length === 0) return false;
        policy.pasting = true;
        let doc;
        try {
          doc = ctx.get(parserCtx)(text);
        } finally {
          policy.pasting = false;
        }
        const reduced = reducedText(doc);
        put(cell || caption ? line(reduced) : reduced);
        return true;
      },
    }));
  });

  const components = componentsTaken(takes);
  const containers = components.some((component) => component.form === 'container');
  editor.use(bodyDocument(takes('image') || takes('embed') || takes('block-math') || takes('table') || takes('form') || takes('consent-objection') || takes('post-list') || containers)).use(markOrder.flat()).use(keptBlock).use(superscript).use(subscript).use(toggleSuperscript).use(toggleSubscript);
  if (takes('embed')) editor.use(embedNode).use(insertEmbed).use(embedView);
  if (takes('image')) editor.use(imageNode).use(insertImage).use(imageStaysAnImage).use(imageView(images?.picture ?? null, frames));
  if (takes('image') && takes('gallery')) editor.use(galleryCaption).use(galleryNode).use(insertGallery).use(galleriesHoldTwo).use(galleryView(images, frames)).use(galleryCaptionView);
  if (takes('form')) editor.use(formNode).use(insertForm).use(formView(site));
  if (takes('consent-objection')) editor.use(objectionNode).use(insertObjection).use(objectionView);
  if (takes('table')) editor.use(tableCaption).use(addTableCaption).use(tableCaptions).use(tableCaptionView);
  if (postLists) editor.use(postListNode).use(insertPostList).use(postListKeys).use(postListView(postLists.model, postLists.reader));
  if (takes('heading')) editor.use(headingWithAnchor).use(headingInputRule);
  if (takes('quote')) editor.use(citation).use(quoteWithCitation).use(toggleCitation);
  if (takes('footnotes')) editor.use(insertFootnote).use(footnotesInStep);
  if (components.length > 0) editor.use(leafNode).use(labelledLeafNode).use(leafView).use(labelledLeafView).use(insertComponent).use(componentKeys);
  if (containers) editor.use(containerNode).use(containerView).use(containerKeys);
  // Formulas, read by the rule: `$…$` too where the type takes inline formulas.
  if (formulas) editor.use(formulas.remarkFormulas(takes('inline-math'))).use(formulas.formulaReading);
  if (takes('inline-math')) editor.use(formulas.inlineFormula).use(formulas.inlineFormulaView).use(formulas.insertFormula).use(formulas.formulaInputRule);
  if (takes('block-math')) editor.use(formulas.blockFormula).use(formulas.blockFormulaView).use(formulas.insertBlockFormula);
  editor.use(noLevelOne).use(fieldKeys).use(fieldMarks(takes('heading'))).use(onDocumentChange(changed));
  // Last among the transforms, so that it reads what Milkdown's own have made of the tree.
  editor.use($remark('konziloFormat', () => readFormat(policy)));

  crepe
    .addFeature(cursor, {})
    .addFeature(linkTooltip, { inputPlaceholder: say('body.linkPlaceholder') })
    .addFeature(placeholder, { text: say('body.placeholder'), mode: 'block' })
    .addFeature(toolbar, toolbarOptions(takes, formulas))
    .addFeature(blockEdit, menu(takes, images, formulas, site, postLists));
  // After the tooltip, whose own configuration they extend.
  linkOptions(editor);
  internalLinks(editor, { titles, links, language });
  if (takes('list')) crepe.addFeature(listItem, {});
  if (takes('table')) crepe.addFeature(tableFeature, {});
  // After the block feature, which sets its own: a gallery has one handle, and each image in it
  // moves in the gallery's own way.
  editor.config((ctx) => {
    ctx.update(blockConfig.key, ({ filterNodes }) => ({
      filterNodes: (pos, node) => filterNodes(pos, node) && !findParent(({ type }) => type.name === 'konzilo_gallery')(pos),
    }));
  });

  await crepe.create();
  return {
    write: () => editor.action((ctx) => ctx.get(serializerCtx)(ctx.get(editorViewCtx).state.doc)).replace(/\n+$/, ''),
    view: editor.action((ctx) => ctx.get(editorViewCtx)),
    run: (command) => editor.action((ctx) => ctx.get(commandsCtx).call(command)),
    // The element of the block a click in the preview's page was on (place.js), or null where it
    // is no block of this editor's.
    blockElement(place) {
      const view = editor.action((ctx) => ctx.get(editorViewCtx));
      const found = blockAt(view.state.doc, place);
      const shown = found && view.nodeDOM(found.pos);
      return shown?.nodeType === Node.ELEMENT_NODE ? shown : null;
    },
    destroy: () => crepe.destroy(),
  };
}
