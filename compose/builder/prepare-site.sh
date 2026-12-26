#!/bin/sh
# The site's code, from the folder this runs in, in a folder of this container's own, with its
# dependencies. The site's folder is read-only and may lack dependencies for this platform: every
# node_modules, a workspace's own among them, stays in the volume, and never comes from a host's. A local copy's passwords and
# settings, and a server's settings, which Compose alone reads, are no code and stay out. What is
# given here is left out too. The code is copied at every start, so that a change to it reaches the
# program, and what the site's folder no longer holds is taken out of the copy first, so that nothing
# a person has taken away is built (site-copy.js); but the dependencies are installed only when what
# they are installed from has changed since the last install that ended (installed-from.js), so that
# a start with nothing changed runs no npm and needs no network. The record of that is
# node_modules/.konzilo-installed-from in the copy, written once an install has ended.
#
# An install is made in a folder of its own beside the copy, from the site's code alone, and takes the
# copy's place once it has ended, so that the copy then holds what npm and the packages' own scripts
# make among the code, wherever they make it, and one that fails or is stopped takes nothing away and
# is made again at the next start. A copy that an earlier release made tells nothing of what an install
# made there, so it is installed once more though nothing has changed; where that fails, as with no
# network, or takes longer than half of what a start is given, the program goes on with the copy as it
# was, whatever the site's folder no longer holds still in it, and the next start tries again.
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
installed_from=$(node "$script_folder/installed-from.js" .)

site_copy() {
	command=$1
	shift
	node "$script_folder/site-copy.js" "$command" . "$work" "$installed_from" "$@"
}

# The site's code into the folder named first.
code_into() {
	into=$1
	shift
	tar --exclude=node_modules --exclude=./dist --exclude=./.astro --exclude=./.git \
		--exclude=./local-secrets --exclude=./.env --exclude=./server.env "$@" -cf - . | tar -xf - -C "$into"
}

# Takes the install's folder away, the folders in it opened first where a script has closed one.
no_install() {
	rm -rf "$work/install" 2>/dev/null || { chmod -R u+rwX "$work/install" && rm -rf "$work/install"; }
}

# The install's folder without what an install left there. A path within it that a script wrote down
# as it ran leads to the copy, which took its place.
end_install() {
	no_install
	mkdir "$work/install"
	ln -s ../site "$work/install/site"
}

# What a start left that was stopped once the new copy was in place.
if [ -d "$work/install" ] && [ ! -L "$work/install/site" ]; then end_install; fi

standing=$(site_copy standing "$@")
if [ "$standing" != installed ]; then
	# A start is given ten minutes (compose.yaml), and half of that is what an install may take of it
	# where the program can go on without.
	limit=
	if [ "$standing" = unsure ] && command -v timeout >/dev/null; then limit='timeout --kill-after=10 300'; fi
	status=0
	{
		no_install && mkdir -p "$work/install/site" && code_into "$work/install/site" "$@" && site_copy begin "$@" &&
			(cd "$work/install/site" && $limit npm install --install-links --omit=peer --no-audit --no-fund --loglevel=error) &&
			site_copy check "$@"
	} || status=$?
	if [ "$status" -eq 0 ]; then
		site_copy take "$@"
		end_install
		node "$script_folder/image-packages.js" link "$work/site"
		exit 0
	fi
	end_install
	if [ "$standing" = changed ]; then exit "$status"; fi
	echo "prepare-site: the site's packages could not be installed anew (status $status), so the program goes on with them as they were, and tries again at its next start. Until then it may still use a page or a file that was taken out of the site's code." >&2
fi
site_copy clear "$@"
code_into "$work/site" -X "$work/left-out" "$@"
node "$script_folder/image-packages.js" link "$work/site"
