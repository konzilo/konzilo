// A repository's address as Konzilo says it again, on a terminal or in a command it gives to be
// typed.

// The address `address` as an update shows it: a password in it, set by hand, left out, and over
// HTTP or HTTPS the name too, which may be a token.
export const shownAddress = (address) => address.replace(/^(https?:\/\/)[^/]*@/i, '$1').replace(/^([a-z][a-z0-9+.-]*:\/\/[^/:@]*):[^/]*@/i, '$1@');

// The argument `argument` of a command as it is said again: an address, on its own or after an
// option and `=`, as shownAddress() shows it.
export const shownArgument = (argument) => {
  const [option] = /^--[a-z-]+=/.exec(argument) ?? [''];
  return `${option}${shownAddress(argument.slice(option.length))}`;
};
