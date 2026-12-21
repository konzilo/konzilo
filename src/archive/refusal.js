// What `konzilo` will not do, said in plain words that whoever runs it can act on, in British
// English, as the command line's other messages are: shown as said, with no stack, where any other
// error is a fault of the command's own and keeps its stack. Each kind is a class of its own, by
// what refused it.
export class Refusal extends Error {
  constructor(message) {
    super(message);
    this.name = new.target.name;
  }
}

// An archive's refusal: what a reading of an archive found that it cannot take. `code` names the
// kind of refusal for the code that reads it: `not-an-archive`, `damaged`, `manifest`,
// `newer-format`, `newer-core`, `newer-forgejo`, `missing`, `size`, `digest`, `unlisted`, `twice`,
// `absolute`, `outside`, `link`, `device`, `kind` or `exists`; and, of a locked archive and its
// keys, `locked`, `wrong-key`, `wrong-passphrase`, `identity`, `recipient` or `unreadable`. `core`,
// where it is given, is the release that made the archive, a later one than reads it here.
export class ArchiveRefusal extends Refusal {
  constructor(code, message, { core = null } = {}) {
    super(message);
    this.code = code;
    this.core = core;
  }
}
