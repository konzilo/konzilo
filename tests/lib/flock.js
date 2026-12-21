// The program `flock` of util-linux, which every server has, for a machine that may have none, such
// as a developer's Mac: written into the folder `bin`, which a test puts first in the PATH of what
// it runs, taking the lock the kernel keeps on the open file its caller handed it, as the program
// does given a number, `flock -n <fd>`: it ends with 1 where another holds it.

import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function flockIn(bin) {
  mkdirSync(bin, { recursive: true });
  const file = join(bin, 'flock');
  writeFileSync(file, `#!/usr/bin/perl
use strict;
use Fcntl qw(:flock);
@ARGV == 2 && $ARGV[0] eq '-n' && $ARGV[1] =~ /^\\d+$/ or exit 64;
open(my $held, "<&=$ARGV[1]") or exit 66;
exit(flock($held, LOCK_EX | LOCK_NB) ? 0 : 1);
`);
  chmodSync(file, 0o755);
  return bin;
}
