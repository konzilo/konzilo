# ADR 0065: Let a type edit its bodies as a tree of their levels

**Date:** 2026-11-10, amended 2026-12-13 · **Status:** Accepted as a technical choice; Thomas may veto. Chosen on 2026-12-13, technical choices Thomas may veto: a menu's empty choice is offered for a setting that neither must be set nor has a value by default, worded *(none)*, in Swedish *(ingen)*, and not for one with a value by default, since that value stands for none given and choosing it leaves the directive without the setting; a setting that must be set and is not yet says *Choose…*, *Välj…*, which cannot be chosen, and its menu is marked as required, as the body field's is; a heading's level is a menu under its text, labelled *Level*, *Nivå*, of the levels the rule data gives a heading, each as its number; a new heading is made on the third level or the nearest the rule data gives, the higher of two as near; a block is folded where it holds something and is closed, so that a card that holds nothing, and a row of text, shows its form whenever it is selected; a block moved up or down stays folded or open as it was, while one selected by its name, a search, the line at the top or a click on the page opens; and a caret keeps the focus when it folds or opens its block, so that the key that folded it opens it again.

## Decision

- **A type may choose the structure field** for its bodies, `"editor": "structure"` in the site description, in place of the body field, `"text"` by default. It is ADR 0030's one component node for pages built of components.
- **The value stays the body's Markdown,** so Sveltia saves it as any field, the early check and the intake read it as any body, and nothing after the editor changes.
- **Every level is drawn as cards within cards,** as the bands of the page: what can hold something is a card, its type a small heading above what it is about, its depth a slightly stronger tone; text, headings and items are rows in their card, their type to the right. A node's summary is its own text, else its items' headings, else the first text within it.
- **The selected node opens a small form** within itself: a component's attributes, from the site description, with their labels; a heading's text and its level, among the levels the rule data gives a heading; a paragraph in the body field itself, which places no directive, since the tree places them: no form, right to object, post list or component of the site's own, and one written there by hand stays as source; a list's items; an image from the library. A line at the top says where one is, `Page › Section › … › Item`, each part a link; a search finds a text on the page; a switch shows the file as Markdown.
- **A setting's menu can be emptied where the setting need not be set:** one that neither must be set nor has a value by default has an empty choice, with a value too, and the directive is then written without the attribute, as it is without one at its default. One that must be set has no empty choice: until it is set its menu says that one is to be chosen, in words that cannot be.
- **A block folded away is its row alone,** selected or not: its form, and the place to add to it, open again with what it holds, by its caret or its name.
- **Rows move up and down, are removed, and are added,** among the blocks and the site's components the type takes. A new heading is made on the third level, or the nearest one the rule data gives a heading.
- **The preview and the tree lead to each other** by the path the preview marks each block with (ADR 0064): a click on the page opens its row, and a row selected shows its block in the page. A body field within the tree leaves both to the tree.
- **It reads the exact form line by line,** small and synchronous, and says so where a value is written otherwise; the intake remains the check that counts.

## Why

- A page built of components opens in the body field as kept blocks of source, all of it. A tree shows what holds what, and a click on the page removes the depth: a deep item is three clicks from signing in, Save included.
- One line per node, saying what it is about, is what keeps a long page readable; every node open is too much, and only types too little.
- What a component may hold, a site's check decides, and the form is where an editor puts a page right: a setting that should not be there is taken out, and a heading is put on the level its component takes, without writing Markdown.
- A selected block that keeps its form in sight when folded seems not to fold at all, and a long page is put in order by folding its bands and moving them.

## Considered and rejected

- **The tree for every hierarchical type.** Whether a body is built of components is the site's choice, not its addresses'.
- **Parsing through the site's reader.** It would make the field wait on Sätteri's WebAssembly for every keystroke's tree.

## Consequences

- A component needs a label for the tree, which the site description already asks for (ADR 0060).
- The field's top, its search, its choice of view and the line that says where one is, stays in sight while Sveltia's form scrolls. It stands at the very top of what scrolls, since the pane that scrolls has no padding of its own there, so no row shows above it, in Chromium, Firefox and WebKit: the acceptance suite holds it for a form on its own, and it was seen to stand so with the preview beside the form and with another language's form beside it.
