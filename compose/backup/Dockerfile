# The backup (ADR 0099): Node and the core, which collect a site's parts and write its archive; Git,
# which bundles the site's repository; restic and rclone, each from its vendor's image, pinned by
# the digest of its index in versions.env, both programs that need no library of the system's;
# OpenSSH's client, by which restic reaches an SFTP destination; and the certificate roots, by
# which restic and rclone check a destination's certificate. Node runs each program by its path,
# through no shell, so the image keeps no shell, and no Perl, which Git brings and nothing of the
# backup runs. The core's dependencies are installed in a stage of their own, so that it holds no
# package manager, npm neither (ADR 0005).

ARG NODE
ARG NODE_DIGEST
ARG RESTIC
ARG RESTIC_DIGEST
ARG RCLONE
ARG RCLONE_DIGEST

FROM docker.io/restic/restic:${RESTIC}@sha256:${RESTIC_DIGEST} AS restic
FROM docker.io/rclone/rclone:${RCLONE}@sha256:${RCLONE_DIGEST} AS rclone

FROM node:${NODE}-bookworm-slim@sha256:${NODE_DIGEST} AS dependencies
WORKDIR /konzilo
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=peer --no-audit --no-fund

FROM node:${NODE}-bookworm-slim@sha256:${NODE_DIGEST}
# The day a release takes the distribution's updates, so that it takes them anew rather than from
# what an earlier build left in Docker's cache; none for a build by Compose.
ARG UPDATED
# The distribution's newest packages, its security updates among them; then apt and dpkg go,
# their record staying, so that the image holds neither and the list of its contents names what
# is in it. Perl, adduser and debconf, which are written in it, and bash go by dpkg too, while a
# shell runs their scripts, and dash, the shell, last, by its own list of files, its record and
# its hold on /bin/sh with it, since no script can run once it is gone. A volume takes its first
# owner from the folder it is mounted on, the containers' user, as each other image that mounts it
# gives it.
RUN set -eu; \
	export DEBIAN_FRONTEND=noninteractive; \
	apt-get update -qq; \
	apt-get upgrade -qq -y >/dev/null; \
	apt-get install -qq -y --no-install-recommends git openssh-client ca-certificates >/dev/null; \
	apt-get purge -qq -y --allow-remove-essential --auto-remove apt >/dev/null; \
	rm -rf /var/lib/apt /var/cache/apt /var/log/apt; \
	rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/docker-entrypoint.sh; \
	mkdir -p /forgejo-data /service-data /state /public /control /purge-control /backup-control /backup-work /purges-made; \
	chown 1000:1000 /forgejo-data /service-data /state /public /control /purge-control /backup-control /backup-work /purges-made; \
	dpkg --purge --force-remove-essential --force-depends adduser debconf bash perl perl-base perl-modules-5.36 libperl5.36 liberror-perl >/dev/null 2>&1; \
	dpkg --purge --force-remove-essential --force-depends dpkg >/dev/null 2>&1; \
	while read -r path; do [ -d "$path" ] || rm -f "$path"; done </var/lib/dpkg/info/dash.list; \
	rm -f /var/lib/dpkg/info/dash.*; \
	awk 'BEGIN { RS = ""; ORS = "\n\n" } !($1 == "Package:" && $2 == "dash")' /var/lib/dpkg/status >/var/lib/dpkg/status.new; \
	mv /var/lib/dpkg/status.new /var/lib/dpkg/status; \
	awk 'NR % 3 == 1 { path = $0 } NR % 3 == 2 { to = $0 } NR % 3 == 0 && $0 != "dash" { print path; print to; print }' /var/lib/dpkg/diversions >/var/lib/dpkg/diversions.new; \
	mv /var/lib/dpkg/diversions.new /var/lib/dpkg/diversions
COPY --from=restic /usr/bin/restic /usr/local/bin/restic
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/rclone
WORKDIR /konzilo
COPY package.json package-lock.json ./
COPY --from=dependencies /konzilo/node_modules node_modules
COPY bin bin
COPY src src
USER 1000:1000
# Node's image starts each command through a shell script, which no shell here could run.
ENTRYPOINT []
CMD ["node", "/konzilo/bin/konzilo-backup.js"]
