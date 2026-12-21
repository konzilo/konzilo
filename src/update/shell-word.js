// `word` as a shell takes it in a command a refusal gives to be typed: as it is where it holds no
// more than a name, a path or an address does, else quoted.
export const shellWord = (word) => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll('\'', '\'\\\'\'')}'`);
