#!/bin/sh
# The site's code, from the folder this runs in, in a folder of this container's own, with its
# dependencies. The site's folder is read-only and may lack dependencies for this platform: its
# node_modules stays in the volume, and never comes from a host's. A local copy's passwords and
# settings, and a server's settings, which Compose alone reads, are no code and stay out. What is
# given here is left out too. The code is copied at every start, so that a change to it reaches the
# program, and what the site's folder no longer holds is taken out of the copy first, so that nothing
# a person has taken away is built (site-copy.js); but the dependencies are installed only when what
# they are installed from has changed since the last install that ended (installed-from.js), so that
# a start with nothing changed runs no npm and needs no network. The record of that is
# node_modules/.konzilo-installed-from in the copy, written once an install has ended and removed
# before one begins, so that an install that fails or is stopped leaves none and the next start
# installs again.
#
# The site's code takes the core and Astro from this image, linked into the copy at every start,
# with the core's own dependencies beside the copy, and npm installs only the site's own packages,
# from its lock, with no package that one of them names as a peer, so that there is one Astro, the
# image's (image-packages.js, ADR 0011). A site that lists the core or Astro among its own packages
# is refused, naming both, and nothing is copied (src/site-packages.js).
#
#   prepare-site.sh <the program's work folder> [what tar leaves out, such as --exclude=./content]
set -eu

work=$1
shift
script_folder=$(cd "$(dirname "$0")" && pwd)
export HOME="$work/home"
mkdir -p "$HOME" "$work/site"

node "$script_folder/image-packages.js" check .
site=$(pwd)
installed_from=$(node "$script_folder/installed-from.js" .)
node "$script_folder/site-copy.js" clear . "$work/site" "$installed_from" "$@"
tar --exclude=./node_modules --exclude=./dist --exclude=./.astro --exclude=./.git \
	--exclude=./local-secrets --exclude=./.env --exclude=./server.env "$@" -cf - . | tar -xf - -C "$work/site"

cd "$work/site"
record=node_modules/.konzilo-installed-from
if [ -f "$record" ]; then
	node "$script_folder/image-packages.js" link .
	exit 0
fi
node "$script_folder/image-packages.js" unlink .
npm install --install-links --omit=peer --no-audit --no-fund --loglevel=error
node "$script_folder/image-packages.js" link .
node "$script_folder/site-copy.js" note "$site" . "$installed_from" "$@"
printf '%s\n' "$installed_from" >"$record.new"
mv "$record.new" "$record"
