# PROTOTYPE: a failing component, in the structure field and the preview

Throwaway. Nothing here is part of the package: the folder stands outside `src/`, which the package ships whole. Nothing imports it, and no test covers it. Delete the folder once the question is settled.

## The question

When the site refuses a component in a page's body, how should the editor show it, so that whoever wrote it sees where the fault is and what would put it right?

In the preview there is one answer, already chosen: the failing component is drawn where it stands, blurred as it last looked, with a short label over it that says only how many faults it has, as the mark on a block in the field does where it stands for more than one, so that the marks add up to the count in the editor's bar, and a component that was never drawn gets an empty placeholder. What the fault is, the field tells: a click on the component goes to its block there, as a click on any part of the page goes to its block, and a block selected in the field is brought into sight on the page. This replaces the yellow note above the page.

The field's two views keep to the same block: into the Markdown, the caret is put on the block that was selected in the tree, with its line in the middle of what is in sight, and back in the tree the block the caret was in is selected. `layout.js` finds where each block is written.

The editor's bar, beside its buttons, says that the page has faults and how many, and the count leads to each fault in turn. While there are faults the page cannot be published, and a draft can still be saved. Neither button does anything here.

In the structure field's tree, there is a dashed red line, as the page has, round the block that has a fault and round the component the page marks for it; no level between the two has any. The line is whole, in place of the blue of a selected block, on the one of them that is selected, and on the page the component's line is whole while the selected block is that component or within it. A click on a marked component on the page selects that component's block. The failing block is the one the fault is about: where the site finds a fault in a component that is about one block within it, a heading on the wrong level or a paragraph out of place, that block is framed, not the component. While the block is folded away, the frame stands on the deepest level of it that is open, and goes inwards as the levels are opened. Each fault is told in full in the block's own form: its name, what is wrong, what to do, and buttons that do it. In the Markdown, the same words stand under the text, at the foot of what is in sight, for the block the caret is in. A way to a block, from the page or from the field, leaves the pane it was taken in still, puts the block's row at the top of the field, and lights its frame for a moment. The block's row has a mark, with the fault in short and how many faults it stands for.

In the Markdown, a line goes down the side of each directive, from the line it opens on to the line it closes on, one step in for each level. A directive with a fault, or one that holds the block with it, has a dashed red line; the one the caret is in has a whole line, blue, or red where it has a fault. Behind the lines such a directive opens and closes on, and behind a faulty block that is no directive, there is a band of the same colour. All of it is placed by where a line begins, and the textarea is left as it is: the way simplest to build. A switch beside the field's choice of view, on or off, wraps long lines or lets them run on, and the choice is kept. The field fills the pane and cannot be dragged to another size; what is told under it takes its room from it. A fault mended with its button leaves the caret in the text, on the line the block opens on, so that what is still wrong with the block goes on being told.

Two other ways were tried and thrown away: a short list of the faults that stayed at the top of the field, and the Markdown's text itself coloured and underlined, drawn again behind a textarea whose own text was not seen, with a guide to how the component is built.

## To run it

```
node prototypes/failing-components/serve.js [site folder]
```

The site folder defaults to `../konzilo-demo`, which must have been built (`dist/sv/index.html`). Then open `http://localhost:4310/`. The menu in the bar plants a fault, as an editor could have written it, and resets the page.

## To comment on it

Hold Option and click anything, in the editor or in the preview, and write what is wrong with it. A numbered pin stays on the thing, and the button in the bar lists every comment. `serve.js` keeps them in `comments.json`, in this folder, each with the view, what was clicked and the block or line it belongs to, for whoever works on the prototype to read. A comment that has been dealt with is moved to `comments-done.json`, with what was done about it, and is no longer shown.

## What is real

- The field is the structure field, mounted as the acceptance harness mounts it.
- The refusals are the site's own: `serve.js` runs the intake's body check, with the site's component checks, on each change.

## What is faked

- The Markdown is a textarea still, and what is drawn beside and behind it goes by where each line begins. Where lines are wrapped, that is read from a copy of the text that is never seen, as wide as the textarea's own.
- The real field's textarea can be dragged to another size both ways, and wraps no line.
- A block folded away is its row alone, selected or not, so a failing block folds as any other. The real field keeps a selected block's settings in sight when it is folded.
- The real editor has one button to save, and a post's state is a field of its form; the two buttons here are a sketch of saving a draft and publishing as two acts.
- A click on a part of the page finds its block by the design system's markup and the page's bands, to two levels; the real pane's page names the block by its mark, to any depth.
- The preview is the built page, and it is never drawn again. A change that the site accepts shows nowhere.
- A built page carries no block marks, so `overlay.js` finds a block by the design system's markup, and only two levels down.
- Whether a failing block was drawn before is worked out by comparing the body with the one the page was built from.
- A refusal names its block and line, not the setting. `problems.js` works the setting out from what the component declares.
- The design system gives each reason as one English sentence that states the rule, and names the component alone. `faults.js` tells every one of its reasons again in Swedish: a short name, what is wrong, what to do, which block within the component it is about, and what would put it right. `swedish.js` holds Swedish labels for the components and their settings. All of it is written by hand.
- The block a fault is about is found by the words the reason quotes, and its line in the Markdown by the same words.
- The buttons that put a fault right write the whole body again, as the tree writes it. Several do what the form cannot: take a setting out once it has a value, and change a heading's level.
