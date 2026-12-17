# The backup (ADR 0099): Node, Git and the core, to collect a site's parts and write its archive,
# OpenSSH's client, by which restic reaches an SFTP destination, and restic and rclone, each from
# its vendor's image, pinned by the digest of its index in versions.env, both programs that need no
# library of the system's. It takes the distribution's newest packages, its security updates among
# them, and then apt and dpkg go, their record staying, so that the list of its contents names what
# is in it; the core's dependencies are installed in a stage of their own, so that it holds no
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
# A volume takes its first owner from the folder it is mounted on, the containers' user, as each
# other image that mounts it gives it.
RUN set -eu; \
	apt-get update -qq; \
	apt-get upgrade -qq -y >/dev/null; \
	apt-get install -qq -y --no-install-recommends git openssh-client ca-certificates >/dev/null; \
	apt-get purge -qq -y --allow-remove-essential --auto-remove apt >/dev/null; \
	rm -rf /var/lib/apt /var/cache/apt /var/log/apt; \
	dpkg --purge --force-remove-essential --force-depends dpkg >/dev/null 2>&1; \
	rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx; \
	mkdir -p /forgejo-data /service-data /state /public /control /purge-control /backup-control /backup-work /purges-made; \
	chown node:node /forgejo-data /service-data /state /public /control /purge-control /backup-control /backup-work /purges-made
COPY --from=restic /usr/bin/restic /usr/local/bin/restic
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/rclone
WORKDIR /konzilo
COPY package.json package-lock.json ./
COPY --from=dependencies /konzilo/node_modules node_modules
COPY bin bin
COPY src src
USER node
CMD ["node", "/konzilo/bin/konzilo-backup.js"]
