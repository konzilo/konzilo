// The passphrase an archive is locked or opened by, typed at the terminal when `konzilo` asks for
// it, unseen, and never given on the command line, where a shell's history and the list of
// processes would keep it. As `age` does, it is read from the terminal itself, not from standard
// input, so that a command with its input piped still asks the person at the keyboard.

import { openSync } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import tty from 'node:tty';

import { Refusal } from './refusal.js';

// A passphrase not given, said in plain words. `interrupted`: whether it was Ctrl-C.
export class PassphraseRefusal extends Refusal {
  constructor(message, { interrupted = false } = {}) {
    super(message);
    this.interrupted = interrupted;
  }
}

// This process's terminal: { input, output, close() }, or null where it has none.
export function openTerminal() {
  let fds;
  try {
    fds = [openSync('/dev/tty', 'r'), openSync('/dev/tty', 'w')];
  } catch {
    return null;
  }
  const [input, output] = [new tty.ReadStream(fds[0]), new tty.WriteStream(fds[1])];
  return {
    input,
    output,
    close() {
      input.destroy();
      output.destroy();
    },
  };
}

const ESCAPE = '\u001b';

// The keys a terminal sends as an escape sequence, such as an arrow key, `ESC [ A`, and a function
// key, `ESC O P` or `ESC [ 15 ~`, left out whole, as ECMA-48 frames them: { take(character) },
// which gives whether `character` belongs to a sequence, the bytes of one arriving in reads of
// their own or not.
function escapes() {
  // Where in a sequence the last character left it: outside one, after ESC, in a control
  // sequence, `ESC [`, until its final byte, or after `ESC O`, before its one byte.
  let at = 'outside';
  return {
    take(character) {
      if (at === 'outside') {
        if (character !== ESCAPE) return false;
        at = 'escape';
      } else if (at === 'escape') {
        at = character === '[' ? 'control' : character === 'O' ? 'single' : 'outside';
      } else if (at === 'control') {
        if (character >= '@' && character <= '~') at = 'outside';
      } else {
        at = 'outside';
      }
      return true;
    },
  };
}

// One line typed at `terminal` after `prompt`, its keys not shown: Return ends it, Backspace takes
// the last character back, Ctrl-U the whole line, Ctrl-C or Ctrl-D on an empty line stop, and a key
// that sends an escape sequence, such as an arrow key, adds nothing. A character typed in more
// than one byte is read whole, its bytes arriving in reads of their own or not.
function typedLine({ input, output }, prompt) {
  // Before it asks, since a passphrase typed or pasted at once would be shown by the terminal.
  input.setRawMode?.(true);
  output.write(prompt);
  return new Promise((resolve, reject) => {
    const decoder = new StringDecoder('utf8');
    const sequence = escapes();
    let typed = '';
    const done = () => {
      input.off('data', key);
      input.off('end', ended);
      input.setRawMode?.(false);
      input.pause();
      output.write('\n');
    };
    const stopped = (interrupted) => {
      done();
      reject(new PassphraseRefusal('stopped: no passphrase was typed', { interrupted }));
    };
    const ended = () => stopped(false);
    function key(chunk) {
      for (const character of decoder.write(chunk)) {
        if (sequence.take(character)) continue;
        if (character === '\r' || character === '\n') {
          done();
          resolve(typed);
          return;
        }
        if (character === '\u0003' || (character === '\u0004' && typed === '')) {
          stopped(character === '\u0003');
          return;
        }
        if (character === '\u007f' || character === '\b') typed = [...typed].slice(0, -1).join('');
        else if (character === '\u0015') typed = '';
        else if (character >= ' ') typed += character;
      }
    }
    input.on('data', key);
    input.on('end', ended);
    input.resume();
  });
}

// The passphrase typed at `terminal`, this process's unless another is given, asked for twice
// where `confirm` is true, as an export asks for the one it locks by. `none`: what is said where
// there is no terminal to ask at.
export async function askPassphrase({ confirm = false, none, terminal = openTerminal() }) {
  if (terminal === null) throw new PassphraseRefusal(none);
  try {
    const passphrase = await typedLine(terminal, confirm ? 'Passphrase to lock the archive by: ' : 'Passphrase of the archive: ');
    if (!confirm) return passphrase;
    if (passphrase === '') throw new PassphraseRefusal('an empty passphrase locks nothing. Export again, and type one');
    if (await typedLine(terminal, 'The same passphrase again: ') !== passphrase) throw new PassphraseRefusal('the two passphrases differ. Export again, and type the same one twice');
    return passphrase;
  } finally {
    terminal.close();
  }
}
