#!/bin/sh
# The hosted trial's steps on a runner of GitHub's (.github/workflows/hosted-trial.yml, ADR 0109).
# Everything their commands write goes to a file on the runner, which no log shows and nothing
# uploads; the public log gets only what --print gives of a group's result, sanitised, and, where a
# group could not run, the end of that file, sanitised too.
#
#   hosted-trial.sh plan    the plan of the checkout's commit, as the step's outputs: SCOPE, pilot or
#                           due; FILES, the files due, or none for every portable file; WORKERS
#   hosted-trial.sh group   the group GROUP of the plan PLAN, and what a public log may show of it
#
# Node and npm come from the pinned Node's image by its digest, the image the core's own images are
# built from, as scripts/linux.sh runs the Linux part in it.

set -eu

here=$(cd "$(dirname "$0")" && pwd)
work="${RUNNER_TEMP:?}/hosted"
raw="$work/raw.log"
mkdir -p "$work"

# The end of what the commands wrote, sanitised, where a step failed before it had a result.
tail_shown() {
	echo "hosted-trial: $1; the end of what its commands wrote, sanitised:"
	tail -n 40 "$raw" | node --input-type=module -e "import { sanitise } from '$here/sanitise.js'; let text = ''; process.stdin.on('data', (chunk) => { text += chunk; }).on('end', () => process.stdout.write(sanitise(text)));"
}

node_from_image() {
	release=$(sh "$here/versions" NODE_RELEASE)
	image="node:$release-bookworm-slim@sha256:$(sh "$here/versions" NODE_DIGEST)"
	name="hosted-node-$$"
	docker pull --quiet "$image" >>"$raw" 2>&1
	docker create --name "$name" "$image" >>"$raw" 2>&1
	mkdir -p "$work/node"
	docker cp "$name:/usr/local/." "$work/node" >>"$raw" 2>&1
	docker rm "$name" >>"$raw" 2>&1
	PATH="$work/node/bin:$PATH"
	export PATH
	[ "$(node --version)" = "v$release" ] || { echo "hosted-trial: Node is $(node --version), not v$release"; exit 1; }
}

case "${1-}" in
plan)
	node_from_image
	node "$here/hosted.js" plan --scope "${SCOPE:-due}" --files "${FILES:-}" --workers "${WORKERS:-5}" --out "$work/plan.json" >>"${GITHUB_OUTPUT:?}"
	node "$here/hosted.js" plan --scope "${SCOPE:-due}" --files "${FILES:-}" --workers "${WORKERS:-5}"
	;;
group)
	printf '%s\n' "${PLAN:?}" >"$work/plan.json"
	if ! node_from_image; then
		echo "hosted-trial: Node could not be taken from its image"
		exit 1
	fi
	status=0
	# Its progress, in its own words alone, to the log as it happens, on descriptor 3.
	HOSTED_PROGRESS_FD=3 node "$here/hosted-job.js" --plan "$work/plan.json" --group "${GROUP:?}" --out "$work/out" 3>&1 >>"$raw" 2>&1 || status=$?
	node "$here/hosted-job.js" --print "$work/out/result.json" || tail_shown "group $GROUP has no result"
	[ "$status" -eq 0 ] || [ -f "$work/out/result.json" ] || tail_shown "group $GROUP ended with $status"
	exit "$status"
	;;
*)
	echo "usage: hosted-trial.sh plan|group" >&2
	exit 2
	;;
esac
