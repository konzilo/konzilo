// An archive's refusal: what a reading of an archive found that it cannot take, in plain words an
// operator can act on, the command line's, in British English. `code` names the kind of refusal
// for the code that reads it: `not-an-archive`, `damaged`, `manifest`, `newer-format`,
// `newer-core`, `newer-forgejo`, `missing`, `size`, `digest`, `unlisted`, `twice`, `absolute`,
// `outside`, `link`, `device` or `kind`; and, of a locked archive and its keys, `locked`,
// `wrong-key`, `wrong-passphrase`, `identity`, `recipient` or `unreadable`.
export class ArchiveRefusal extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ArchiveRefusal';
    this.code = code;
  }
}
