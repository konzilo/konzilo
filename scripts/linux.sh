#!/bin/sh
# The gate's Linux part on a checkout: scripts/linux-checks.js, which runs `npm ci`, the audit,
# the check for one copy of the Markdown reader and the unit suite, in the pinned Node's image by
# its digest, the image the core's own images are built from, on a copy of the checkout that the
# image's user `node` owns and runs the checks as, since a test of a refusal on permissions would
# pass as root. The workflow .github/workflows/linux.yml runs it at every push, and `npm run gate`
# on the gate's clone, unless `--linux-by-workflow` leaves it to the workflow (ADR 0010).
#
#   linux.sh [--name CONTAINER] CHECKOUT   CONTAINER names the container, for its removal by name
#
# Needs Docker; exits with the checks' status, or 2 when used wrongly.

set -eu

here=$(dirname "$0")
name=
if [ "${1-}" = "--name" ]; then
	[ $# -ge 2 ] || { echo "linux.sh: --name needs a container's name" >&2; exit 2; }
	name=$2
	shift 2
fi
[ $# -eq 1 ] || { echo "usage: linux.sh [--name CONTAINER] CHECKOUT" >&2; exit 2; }
[ -d "$1" ] || { echo "linux.sh: no checkout at $1" >&2; exit 2; }
checkout=$(cd "$1" && pwd)
release=$(sh "$here/versions" NODE_RELEASE)
image="node:$release-bookworm-slim@sha256:$(sh "$here/versions" NODE_DIGEST)"

# What a runner of GitHub's has and the slim image lacks: git; curl, which new-site fetches a
# release's package with; and ssh-keygen, which the install line makes and reads SSH keys with.
inside='set -e
apt-get update -qq && apt-get install -qq --no-install-recommends git ca-certificates curl openssh-client >/dev/null
cp -a /source /home/node/konzilo && chown -R node:node /home/node/konzilo
su node -s /bin/sh -c "cd /home/node/konzilo && node scripts/linux-checks.js"'

echo "linux.sh: the checks in Linux, Node $release, $image"
set -- run --rm --volume "$checkout:/source:ro"
[ -z "$name" ] || set -- "$@" --name "$name"
exec docker "$@" "$image" sh -c "$inside"
