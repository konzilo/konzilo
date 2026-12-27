// A design from outside, read as read.js reads it, in a process of its own (src/apart), so that whoever asks
// goes on with other work meanwhile, and a design that takes too much time or memory is refused.

import { apart, TookTooMuch } from '../apart/index.js';
import { refusal } from './refused.js';

// The longest a design is looked through, in ms, and the most memory the process may hold meanwhile, in
// MB, all that the system counts as its own. The service for editors holds a quarter as much, in a
// container of 384 MB. Six photographs of 24 megapixels take 220 MB, or 290 as progressive JPEGs of full
// colour, the kind that takes the most; a photograph of 50 takes 270, but as one of those 420.
const LONGEST = 60_000;
const MEMORY = 304;
// Of it, what JavaScript may hold, in MB, so that it clears up after itself in time.
const HEAP = 160;

const heavy = () => ({ refusals: [refusal('refusal.design-heavy')] });

/**
 * The functions of read.js that read a design, each in a process of its own.
 * @param {{ within?: number, memory?: number, gives?: boolean }} [limits] How long one may take, in ms, and
 *   how much memory its process may hold, in MB, past which the design is refused; and whether the bytes
 *   each is given are gone once it is called, as they are unless this is false.
 */
export function readerApart({ within = LONGEST, memory = MEMORY, gives = true } = {}) {
  const reading = apart(new URL('./read.js', import.meta.url), { within, memory, heap: HEAP, alone: true, gives });
  const refusing = (name) => async (...values) => {
    try {
      return await reading.call(name, ...values);
    } catch (error) {
      if (error instanceof TookTooMuch) return heavy();
      throw error;
    }
  };
  return { readDesign: refusing('readDesign'), checkedDesign: refusing('checkedDesign') };
}
