# The backup (ADR 0099): Node, Git and the core, to collect a site's parts and write its archive,
# OpenSSH's client, by which restic reaches an SFTP destination, and restic and rclone, each from
# its vendor's image, pinned by the digest of its index in versions.env, both programs that need no
# library of the system's.

ARG NODE
ARG NODE_DIGEST
ARG RESTIC
ARG RESTIC_DIGEST
ARG RCLONE
ARG RCLONE_DIGEST

FROM docker.io/restic/restic:${RESTIC}@sha256:${RESTIC_DIGEST} AS restic
FROM docker.io/rclone/rclone:${RCLONE}@sha256:${RCLONE_DIGEST} AS rclone

FROM node:${NODE}-bookworm-slim@sha256:${NODE_DIGEST}
RUN apt-get update -qq \
	&& apt-get install -qq --no-install-recommends git openssh-client ca-certificates >/dev/null \
	&& rm -rf /var/lib/apt/lists/*
COPY --from=restic /usr/bin/restic /usr/local/bin/restic
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/rclone
WORKDIR /konzilo
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=peer --no-audit --no-fund
COPY bin bin
COPY src src
# A volume takes its first owner from the folder it is mounted on, the containers' user, as each
# other image that mounts it gives it.
RUN mkdir -p /forgejo-data /service-data /state /public /control /purge-control /backup-control /backup-work /purges-made \
	&& chown node:node /forgejo-data /service-data /state /public /control /purge-control /backup-control /backup-work /purges-made
USER node
CMD ["node", "/konzilo/bin/konzilo-backup.js"]
