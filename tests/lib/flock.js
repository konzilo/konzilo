// The program `flock` of util-linux, which every server has, for a machine that may have none, such
// as a developer's Mac: written into the folder `bin`, which a test puts first in the PATH of what
// it runs, taking the lock the kernel keeps on the open file its caller handed it, as the program
// does given a number, `flock [-n] [-s|-x] <fd>`: it waits for the lock, or with `-n` ends with 1
// where another holds it, and shares it with others that do with `-s`.

import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function flockIn(bin) {
  mkdirSync(bin, { recursive: true });
  const file = join(bin, 'flock');
  writeFileSync(file, `#!/usr/bin/perl
use strict;
use Fcntl qw(:flock);
my $fd = pop @ARGV;
my %given = map { $_ => 1 } @ARGV;
defined $fd && $fd =~ /^\\d+$/ && !(grep { !/^-[nsx]$/ } @ARGV) or exit 64;
open(my $held, "<&=$fd") or exit 66;
exit(flock($held, ($given{'-s'} ? LOCK_SH : LOCK_EX) | ($given{'-n'} ? LOCK_NB : 0)) ? 0 : 1);
`);
  chmodSync(file, 0o755);
  return bin;
}
