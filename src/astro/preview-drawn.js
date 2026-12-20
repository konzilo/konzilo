// What tells the live preview's pane that its page is drawn and answers to a click (ADR 0032):
// once the page is read, which its own scripts are run by, and the browser has drawn a frame of
// it, whatever it still loads, such as a slow image, which the frame's load would wait for. The
// pane's word that it waits for the page then goes. It is written into the page as it stands, so
// it holds all it needs. It is on the live preview's pages alone, and says nothing in a tab of its
// own, which has no pane to tell.

// `kind`: what the pane knows the word by. The pane is the only thing that can frame this page, by
// the gate's policy, so the word may be addressed to whoever is around it.
export function previewDrawn(kind) {
  if (window.parent === window) return;

  // The frame the browser draws next holds the page read; the word goes once it has been drawn.
  const say = () => requestAnimationFrame(() => setTimeout(() => window.parent.postMessage({ type: kind }, '*')));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', say, { once: true });
  else say();
}
