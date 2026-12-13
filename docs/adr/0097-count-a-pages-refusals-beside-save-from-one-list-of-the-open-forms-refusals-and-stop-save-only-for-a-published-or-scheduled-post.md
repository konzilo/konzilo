# ADR 0097: Count a page's refusals beside Save from one list of the open form's refusals, and stop Save only for a published or scheduled post

**Date:** 2026-12-13 · **Status:** Accepted. Settled by Thomas on 2026-12-13: on a label and in the count a refusal is a *problem*, in Swedish *problem*, "1 problem on the page", "4 problems on the page", "1 problem på sidan", "4 problem på sidan", while *refusal* stays the glossary's term, the code's and the documents'; the form keeps its one Save, a draft always saves, and a published or scheduled post is stopped while its page has refusals; the count beside Save leads to each in turn; and a body of the Crepe field has the count and the same rule at Save as one of the structure field.

Technical choices Thomas may veto. Those a reader meets are each checked against the convention of its craft:

- **No code of a site's runs in the editor.** The editor has a site's own reasons from the live preview's answer to each draft, and where the preview gives no answer, the early check's refusals alone ([ADR 0060](0060-let-a-site-declare-its-components-and-check-what-they-hold.md)). A published Save that only the site's check would refuse then goes through, and the build refuses the post.
- **The preview's last answer stands while a newer draft waits for its own,** so the count is a moment behind what is typed, as the page is, and does not fall to the early check's count and rise again between two answers.
- **A Save waits three seconds at most** for the preview's answer to the draft as it stands, and the preview sends that draft with no pause meanwhile. Longer than a draft takes to be answered on a small site, and no longer than a save itself takes.
- **On a site in several languages each language's status decides for its own body.** A language that is a draft never stops the Save; one that is published or scheduled stops it while its body has a refusal, and the words at Save count the refusals that stop it, each named by its language.
- **The count is a button in the form's bar, just before Save, after the link to the live preview:** its words beside a warning icon, in the colours Sveltia tells an error in, and gone at none. Its name is the count's own words, and what a press does, *Show the next problem*, is its description, the browser's tooltip. It stands in a status region that is there before the first refusal is, so that a screen reader is told when the count changes (WAI-ARIA, `role="status"`; WCAG 4.1.3).
- **A press moves the focus to the block,** as a link in a summary of a form's errors moves it to the field (WCAG technique G139): in the tree to the selected block's form, in the Markdown and in the Crepe field's text to the caret, which is put at the start of the line the refusal is about, or of the block's text.
- **A block several refusals stand on is one stop of the turn,** and the count counts each refusal, so that it adds up with the marks a field puts on its blocks. The turn goes on from the block last shown: where that one has been put right, to the next down the page.
- **A language no pane shows is passed by the turn,** since no field holds its body, while the count still counts it. A field Sveltia has not drawn yet, which it does only once the field is in sight, is brought into sight and then asked.
- **The words at Save open with a sentence that holds the count,** *The page has 1 problem, so the site cannot publish it, and nothing has been saved.*, *The page has 4 problems…*, in Swedish *Sidan har 1 problem, så webbplatsen kan inte publicera den, och inget har sparats.*, *Sidan har 4 problem…*, since a sentence of running prose opens with a word and is recast where it would open with a numeral (The Chicago Manual of Style, 9.5; Svenska skrivregler). They go on to say that the text is still there, and then how to go on: *Put the problem right*, in Swedish *Åtgärda problemet*, a problem there being *åtgärdat* where a fault is *rättat*, or choose the status *Draft* to save it as a draft, the status named as the form names it. Each refusal follows on a line of its own, so that a form with no preview, whose field marks nothing, still says what is wrong.
- **The form's bodies are read from Sveltia's draft four times a second** while a form is open, since the draft says nothing when it changes and no patch of Sveltia is added for it. A body that has not changed costs a comparison.

## Context

A body's refusals reached an editor in two places that did not agree. The early check, the intake's own check in the browser, stopped every Save whose body it refused, a draft's too, so that work in progress could not be put away. The live preview's answer to each draft, which alone holds a site's own reasons, was shown in a note above the page and stopped nothing, so a published page that only the site's check refused was saved and then refused by the build. Nothing said how many refusals a page had.

## Decision

- **One list.** The editor keeps, for the open form, the refusals of its bodies that stand on blocks (`src/cms/form-refusals/list.js`): for each language's body, those the live preview answered its draft with, a site's own reasons among them, and where no preview answers for that language, because none is open, it is off or it shows another language, the early check's alone. One refusal is shaped as the preview's answer has it, whichever gave it, with the language of its body. Whatever counts refusals or marks a block goes by this list, and is told when it changes. A refusal that stands on no block, such as a field's, is not in it, and is told where it was.
- **Where the list has it from.** The form's bodies are read from Sveltia's draft, every language's the form holds, those of a pane not shown among them. The pane's client tells the list of each draft it had answered, with the body that draft held, since a refusal's lines and paths are that body's, and that it is off.
- **The blocks the page marks.** With each answer the client tells the list which blocks the page marks for it ([ADR 0032](0032-preview-live-beside-the-form-and-share-a-draft-through-a-secret-link.md)), and the list holds them beside the refusals, by the language of the body, and tells whoever watches when they change. A field that draws the page's line round the same block goes by them, as the structure field's tree does ([ADR 0065](0065-let-a-type-edit-its-bodies-as-a-tree-of-their-levels.md)). Only a preview knows them: a body no preview answers for has none.
- **The count** stands beside Save in every form with a body, of the structure field and of the Crepe field, in the interface language, and is gone at none. It counts the bodies of every language the form holds.
- **It leads to each in turn.** A press asks the field that holds the next refused block to show it, by an event on the editor's window that names the refusal, its block's path and the line it is about; the field shows it in the view it has open and says that it has. In the structure field's tree the block is selected and opened; in its Markdown, and in the Crepe field's, the caret is put at the refusal's line; in the Crepe field's text the caret is put in the block. The field tells the page of the block as it does of any block it shows, so the page brings it into sight. After the last comes the first.
- **Save.** A post whose status is a draft, or that names none, is saved whatever its page's refusals. One whose status is published or scheduled is stopped before the save is made while its page has a refusal, with how many it has, how to go on, and each refusal, and the form keeps what was written. At Save the list gives the refusals of the bodies as they stand: the preview's answer to exactly that body, waited for within the limit, and where none comes, the early check's alone. A check that could not run lets the save through. The intake remains the check that counts.
- **The words** are *problem* on every label, in both catalogues.

## Why

- A draft is nobody's business but its editor's ([ADR 0031](0031-show-a-publish-within-a-minute-with-its-status-and-any-refusal.md)), and the build reads no draft's body, so stopping its Save protected nothing and cost the editor a place to put unfinished work.
- A published or scheduled page the site would refuse is better stopped before the save than refused by the build after it, where the editor has left the form.
- One list keeps the count, the marks and the rule at Save from disagreeing: each asks the same thing.
- The preview already runs the site's own check on each draft, on the server, with the site's code. Reading its answer costs nothing and keeps a site's code out of the editor.

## Considered and rejected

- **The site's component check run in the browser.** It would run a site's code, or a design package's, with the editor's sign-in ([ADR 0060](0060-let-a-site-declare-its-components-and-check-what-they-hold.md)).
- **The early check's refusals whenever the body is newer than the preview's answer.** The count would fall and rise again at each key where only the site's check refuses something, and so would every mark.
- **Two buttons, one to save a draft and one to publish.** Sveltia has one Save, and a post's status is a field of its form.
- **A patch of Sveltia that tells the core of each change of the draft.** Each patch must be looked at again at every raise of Sveltia ([ADR 0029](0029-configure-sveltia-from-the-description-and-patch-its-npm-build.md)), and reading the draft a few times a second needs none.
- **The focus left on the count,** so that it can be pressed again at once from the keyboard. Whoever is led to a refusal is there to put it right, and the caret promised in its block is no caret without the focus.

## Consequences

- A draft with refusals is saved, and its form shows them again when it is opened. Its publish status says a draft and nothing more.
- A published page with a refusal cannot be saved until it is put right or made a draft.
- With the preview off, a refusal only the site's own check gives is not counted and does not stop a Save; the build refuses the post, and its publish status says why.
- A field that marks its blocks reads the list for its own language and watches it; one that has done an act asks for the refusals anew.

## What practice has shown

- `acceptance/form-refusals.test.js` holds, in Chromium, Firefox and WebKit, against a site in Compose with a component and a check of its own: the count, its fall to none as each refusal is put right, the turn through the refused blocks in the tree, in its Markdown and in the Crepe field's text and Markdown, a draft saved with a refused component in its source, a published Save stopped with nothing committed, a refusal only the site's check gives counted and stopping a published Save while the preview answers, and with the preview off the early check's refusals alone counted and stopping it.
