# The builder: Node, Git, Git LFS and the core, for the seed, a site's build, the live preview,
# the data sources, the purge, the accounts and the tools. It keeps npm, the one package manager
# its role needs, which installs a site's dependencies; apt and dpkg go once they have installed
# the distribution's newest packages, its security updates among them, and their record stays, so
# that the list of the image's contents names what is in it (ADR 0005). Git LFS is its makers'
# release, checked against the sum versions.env keeps for the platform.

ARG NODE
ARG NODE_DIGEST

FROM node:${NODE}-bookworm-slim@sha256:${NODE_DIGEST}
ARG TARGETARCH
ARG GIT_LFS
ARG GIT_LFS_AMD64_SHA256
ARG GIT_LFS_ARM64_SHA256
ADD https://github.com/git-lfs/git-lfs/releases/download/v${GIT_LFS}/git-lfs-linux-${TARGETARCH}-v${GIT_LFS}.tar.gz /tmp/git-lfs.tar.gz
# The day a release takes the distribution's updates, so that it takes them anew rather than from
# what an earlier build left in Docker's cache; none for a build by Compose.
ARG UPDATED
RUN set -eu; \
	case "$TARGETARCH" in amd64) sum=$GIT_LFS_AMD64_SHA256 ;; arm64) sum=$GIT_LFS_ARM64_SHA256 ;; *) exit 1 ;; esac; \
	echo "$sum  /tmp/git-lfs.tar.gz" | sha256sum -c - >/dev/null; \
	tar -x -z -f /tmp/git-lfs.tar.gz -C /tmp; \
	install -m 0755 "/tmp/git-lfs-$GIT_LFS/git-lfs" /usr/local/bin/git-lfs; \
	rm -rf /tmp/git-lfs.tar.gz "/tmp/git-lfs-$GIT_LFS"; \
	apt-get update -qq; \
	apt-get upgrade -qq -y >/dev/null; \
	apt-get install -qq -y --no-install-recommends git ca-certificates >/dev/null; \
	git lfs install --skip-repo --system >/dev/null; \
	apt-get purge -qq -y --allow-remove-essential --auto-remove apt >/dev/null; \
	rm -rf /var/lib/apt /var/cache/apt /var/log/apt; \
	dpkg --purge --force-remove-essential --force-depends dpkg >/dev/null 2>&1
WORKDIR /konzilo
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=peer --no-audit --no-fund
COPY bin bin
COPY src src
COPY site-template/demo-content site-template/demo-content
COPY compose/seed compose/seed
COPY compose/builder/prepare-site.sh compose/builder/prepare-site.sh
COPY compose/builder/installed-from.js compose/builder/installed-from.js
# A volume takes its first owner from the folder it is mounted on.
RUN mkdir -p /state /work /public /admin-config /control /thumbnails /preview-secret /builder-secret /editors-secret /typesense-secret /search-route /service-data /not-found /not-found-log /searches /searches-log /purge-secret /purge-control /accounts-secret /accounts-control /sources-control /share-releases /secret && chown node:node /state /work /public /admin-config /control /thumbnails /preview-secret /builder-secret /editors-secret /typesense-secret /search-route /service-data /not-found /not-found-log /searches /searches-log /purge-secret /purge-control /accounts-secret /accounts-control /sources-control /share-releases /secret
# Where `purge` hands the backup each purge made (ADR 0099).
RUN mkdir -p /purges-made && chown node:node /purges-made
USER node
