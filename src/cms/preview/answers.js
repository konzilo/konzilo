// What the pane's client tells the editor's list of the open form's refusals
// (form-refusals/list.js): each answer to a draft, by the language the draft's file is in and
// the body it held, since a refusal's lines and paths are that body's, with the blocks the page
// marks for it; that the preview is off;
// and that the pane is gone. The list hurries the client when a Save waits for its answer.

import { languageOf } from '../form-language.js';
import { SETTLES_WITHIN } from '../form-refusals/list.js';

// `list`: the list. `client`: the pane's (client.js). Gives what ends it, once the pane is gone.
export function answersInto(list, client) {
  const preview = list.preview({ hurry: () => client.hurry(SETTLES_WITHIN) });
  const stop = client.follow((answer) => {
    if (answer === null) preview.off();
    else preview.answered({ locale: languageOf({ file: answer.draft.path }), body: answer.draft.fields?.body, refusals: answer.refusals, marked: answer.marked });
  });
  return () => {
    stop();
    preview.close();
  };
}
