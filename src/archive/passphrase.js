// The passphrase an archive is locked or opened by, typed at the terminal when `konzilo` asks for
// it, unseen, and never given on the command line, where a shell's history and the list of
// processes would keep it. As `age` does, it is read from the terminal itself, not from standard
// input, so that a command with its input piped still asks the person at the keyboard.

import { openSync } from 'node:fs';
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

// One line typed at `terminal` after `prompt`, its keys not shown: Return ends it, Backspace takes
// the last character back, Ctrl-U the whole line, and Ctrl-C or Ctrl-D on an empty line stop.
function typedLine({ input, output }, prompt) {
  output.write(prompt);
  input.setRawMode?.(true);
  return new Promise((resolve, reject) => {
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
      reject(new PassphraseRefusal('Stopped: no passphrase was typed.', { interrupted }));
    };
    const ended = () => stopped(false);
    function key(chunk) {
      for (const character of chunk.toString('utf8')) {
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
    if (passphrase === '') throw new PassphraseRefusal('An empty passphrase locks nothing. Export again, and type one.');
    if (await typedLine(terminal, 'The same passphrase again: ') !== passphrase) throw new PassphraseRefusal('The two passphrases differ. Export again, and type the same one twice.');
    return passphrase;
  } finally {
    terminal.close();
  }
}
