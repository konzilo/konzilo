# ADR 0067: Draw the live preview's page again under a view transition, and keep its scroll

**Date:** 2026-11-10, amended 2026-11-11, 2026-12-13, 2026-12-15, 2026-12-20 and 2026-12-26 · **Status:** Accepted. Settled by Thomas: the preview draws a page again without an empty frame, keeping the scroll, on every site with no script of its own, and a browser without view transitions reloads it on a white frame, with the scroll kept (2026-11-10). The rest is a technical choice; Thomas may veto, among them that a transition the browser skips is the page's to hold, whatever the browser skipped it for, so that it is never an error nothing handled, and that the page drawn is then shown without the fade (2026-12-20).

## Decision

- **The page holds the dev server's reload.** Astro's dev server shows a change by having its script in the page reload it. In the live preview alone, a script the core writes into each page (`src/astro/preview-redraw.js`) meets that reload at the Navigation API's `navigate` event, stops it, and replaces the page's history entry with its own address instead: the same path and query, with no fragment. A reload by the page's own script is met the same way.
- **Under a view transition across documents.** The script asks for one, `@view-transition { navigation: auto; }`, in a sheet of its own that the document adopts, on the page that goes and on the page that comes. A reload never has one, and a replace within the origin does: the browser keeps the old page in view until the new one is drawn, and fades from one to the other.
- **The scroll is kept** in the frame's session storage, with the address, as the page goes. The new page, the next in the frame, reads it once, and where the browser says the page came by a replace, or does not say, goes back to it when it is revealed, and again when it is read and when it has loaded, until it is there, since it may be shorter when first drawn than when it is whole.
- **The guard lets a page replace itself with its own address,** the same path and query, sent by no form, and stops all else as [ADR 0032](0032-preview-live-beside-the-form-and-share-a-draft-through-a-secret-link.md) has it.
- **A browser without view transitions across documents,** or whose session storage is closed to the frame, reloads on the white behind the frame ([ADR 0064](0064-let-the-preview-stand-where-an-editor-wants-it-and-show-a-field-its-block-and-back.md)), and a reload keeps the scroll.
- **A page with refused blocks marked is drawn again as any other** (2026-12-13). What marks them is in the page as it is read, in a script last in its body, which takes itself out as it runs ([ADR 0032](0032-preview-live-beside-the-form-and-share-a-draft-through-a-secret-link.md)), and runs before the page has been read whole: the marks are drawn, and what stands in for a block never drawn has its height, by the time the page goes back to where it was scrolled to. The page that goes keeps the marks it has until it is gone, whatever its pane tells it of the answer the new page is drawn for.
- **A page shown with a coming version is drawn again with it** (2026-12-15). The source file asked for as its post is named in the page's address, in its query ([ADR 0098](0098-keep-a-coming-version-of-a-published-post-as-a-source-file-of-its-own-which-replaces-its-post-when-it-goes-out.md)), and the page replaces itself with its own address, query and all: the page that comes is asked for with the same file, in the pane beside a coming version's form and in a tab alike, and no page is drawn again as the post without it.
- **A page whose post is moved to another moment is drawn again at that one** (2026-12-26). It replaces itself with its own address, which names the moment the post has left, before its pane has the new one, and the gate answers with the page at the moment the post now goes out ([ADR 0032](0032-preview-live-beside-the-form-and-share-a-draft-through-a-secret-link.md)), so that no page not found comes between. The pane then gives the frame the address with the new moment, and the page there is the same. Where that address comes as the page is on its way out, the browser skips the transition it goes under, and the page that goes holds the promise of it, as the page that comes does.
- **A transition the browser skips leaves the page drawn without the fade** (2026-12-20). A browser skips a transition across documents where the frame's size changes between the page that goes and the first drawing of the page that comes, as it does when a note of the pane above the page comes or goes with an answer, or when the editor's window is resized, and it then rejects the transition's promise that it is ready. The page that comes holds that promise as it is revealed, so that a skip is never an error that nothing handled, in the frame and in the editor around it. The page, its scroll and the keyboard in the form are as they are after a transition drawn.
- **Every site has it,** with no script of its own, in the pane and in a window of its own alike, since both frame the same page.

## Why

- In Chromium, a reload in a frame showed a wholly white frame between the old page and the new, and then the new page without its pictures.
- A view transition across documents is what a browser offers to keep a page in view until the next is drawn, and it is for every navigation within an origin but a reload: hence the replace.
- Replacing the entry, rather than adding one, leaves the frame's history as a reload leaves it.

## Considered and rejected

- **Swapping the page's content by a script, as Astro's client router does.** The site's scripts would run otherwise than on the public site, and a site's own script would have to be written for it.
- **Holding the first drawing until the whole new page is read,** by `<link rel="expect" blocking="render">`. Chromium then never fades to a page half read, but WebKit shows a white frame for as long as it holds.
- **Keeping the scroll in the navigation's own state.** Chromium and WebKit drop it at a replace across documents in a frame.
- **Listening to Vite's script for its reload.** It tells a module of Vite's before it reloads, but cannot be told not to, and the page's head holds no such module.

## What practice has shown

- Chromium 156 and WebKit 27.2 draw the transition in the preview's sandboxed frame. Firefox 157 has none across documents, and reloads, keeping the scroll.
- A picture the new page shows may not be decoded when the transition begins, and fades in with it.
- WebKit 27.2 does not say how a page came (`navigation.activation`) in the frame of the window of its own, a page another window opened, though it does in the pane's. A page that waited for it there lost its scroll.
- A page of a site in Compose with two refused blocks marked, scrolled 300 pixels down, was drawn again after a change to its body with no empty frame and at the same scroll, its marks over their blocks, in Chromium, Firefox and WebKit.
- Chromium 156 and WebKit 27.2 skip the transition where the frame's size changes after the page that comes has been asked for and before it is first drawn, and rejected the promise nothing then held, *Transition was aborted because of invalid state. Viewport size changed* in Chromium and *Skipping view transition because viewport size changed.* in WebKit, with no stack, which a test that watches the editor's page meets as the page's own error. A change of size before the page that comes was answered skipped nothing. The page was drawn, at its scroll, and the form kept the keyboard, in both. Chromium's `document.activeViewTransition` holds the transition before the page is revealed, but WebKit 27.2 has none, so the page holds it at `pagereveal`, in time in both.

## Consequences

- A design's `view-transition-name`s and `::view-transition-*` rules take part in the redraw in the preview, which `docs/site-design.md` notes.
- `acceptance/preview.test.js` measures the frames of a redraw and the scroll kept, in the pane and in the window of its own, in each engine.
- `acceptance/preview-guard.test.js` changes the frame's size while the page that comes is held from being drawn, and finds the transition skipped, nothing left unhandled, the scroll kept, the page answering a click and the form's field keeping the keyboard, in each engine.
