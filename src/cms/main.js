// The editor page's one script: the editor (editor.js), unless the page is the sign-in window going
// on to Forgejo at once, in which nothing of the editor, nor of Sveltia, is so much as evaluated
// (sign-in-window.js, ADR 0007).

import { handedOn } from './sign-in-window.js';

if (!handedOn) await import('./editor.js');
