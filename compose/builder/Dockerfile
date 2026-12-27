# The builder: Node, Git, Git LFS, the core and Astro, for the seed, a site's build, the live
# preview, the data sources, the purge, the accounts and the tools. A site's code takes the core and
# Astro from here, and npm, the one package manager its role needs, installs only the site's own
# packages (ADR 0005, ADR 0011). It is built in stages, each of which keeps what only builds it out
# of the image: Git LFS's, which holds Go, Git LFS's source and its modules, and the dependencies',
# which holds npm's cache and what only develops the core.

ARG NODE
ARG NODE_DIGEST
ARG GO
ARG GO_DIGEST

# Git LFS from its makers' tag, as Go's module proxy serves it, checked with every module it takes
# against Go's checksum database, and built as its makers build their release, by the Go
# versions.env pins, whose standard library has the fixes since theirs, on the machine that builds,
# for the platform the image is for. It is built as what a module of the build's own requires, so
# that the modules versions.env raises are raised, for fixes its makers have not released yet,
# while Git LFS still names its own version to the scan. It leaves out only what `go generate` adds
# to the makers' build, its help pages and translations, which nothing here shows.
FROM --platform=${BUILDPLATFORM} docker.io/library/golang:${GO}-alpine@sha256:${GO_DIGEST} AS git-lfs
ARG GIT_LFS
ARG X_NET
ARG KLAUSPOST_COMPRESS
ARG TARGETOS
ARG TARGETARCH
WORKDIR /git-lfs
RUN set -eu; \
	export CGO_ENABLED=0 GOOS="$TARGETOS" GOARCH="$TARGETARCH" GOTOOLCHAIN=local GOPROXY=https://proxy.golang.org GOSUMDB=sum.golang.org; \
	go mod init build; \
	go get "github.com/git-lfs/git-lfs/v3@v$GIT_LFS" "golang.org/x/net@v$X_NET" "github.com/klauspost/compress@v$KLAUSPOST_COMPRESS"; \
	go build -trimpath -mod=readonly -ldflags='-s -w' -o /out/git-lfs github.com/git-lfs/git-lfs/v3; \
	go clean -cache -modcache

# The core's dependencies and Astro, which a site's code takes from the image (ADR 0011), each at
# the version the lock gives: every package of the lock installed, then Astro made one of the
# core's dependencies, which it is to a site, so that npm takes away what only develops the core
# and leaves Astro with all it needs, needing nothing from the network for it.
FROM node:${NODE}-bookworm-slim@sha256:${NODE_DIGEST} AS dependencies
WORKDIR /konzilo
COPY package.json package-lock.json ./
RUN set -eu; \
	npm ci --no-audit --no-fund --loglevel=error; \
	node -e 'const fs = require("node:fs"); const manifest = JSON.parse(fs.readFileSync("package.json", "utf8")); manifest.dependencies.astro = manifest.devDependencies.astro; delete manifest.devDependencies; fs.writeFileSync("package.json", JSON.stringify(manifest));'; \
	npm prune --omit=dev --offline --no-audit --no-fund --loglevel=error; \
	find node_modules -mindepth 1 -maxdepth 1 -type d -empty -exec rmdir {} +

FROM node:${NODE}-bookworm-slim@sha256:${NODE_DIGEST}
COPY --from=git-lfs /out/git-lfs /usr/local/bin/git-lfs
# The day a release takes the distribution's updates, so that it takes them anew rather than from
# what an earlier build left in Docker's cache; none for a build by Compose.
ARG UPDATED
# The distribution's newest packages, its security updates among them; then apt and dpkg go,
# their record staying, so that the image holds neither and the list of its contents names what
# is in it. Git brings Perl, whose own package manager, CPAN, goes, its commands with it.
RUN set -eu; \
	export DEBIAN_FRONTEND=noninteractive; \
	apt-get update -qq; \
	apt-get upgrade -qq -y >/dev/null; \
	apt-get install -qq -y --no-install-recommends git ca-certificates >/dev/null; \
	git lfs install --skip-repo --system >/dev/null; \
	rm -rf /usr/bin/cpan /usr/bin/cpan5.* /usr/bin/instmodsh /usr/share/perl/*/CPAN.pm /usr/share/perl/*/CPAN; \
	apt-get purge -qq -y --allow-remove-essential --auto-remove apt >/dev/null; \
	rm -rf /var/lib/apt /var/cache/apt /var/log/apt; \
	dpkg --purge --force-remove-essential --force-depends dpkg >/dev/null 2>&1
WORKDIR /konzilo
COPY package.json package-lock.json ./
COPY --from=dependencies /konzilo/node_modules node_modules
COPY bin bin
COPY src src
COPY site-template/demo-content site-template/demo-content
# Konzilo's built-in templates, which a site with none of its own runs (ADR 0011).
COPY site-template/files site-template/files
COPY compose/seed compose/seed
COPY compose/builder/prepare-site.sh compose/builder/prepare-site.sh
COPY compose/builder/installed-from.js compose/builder/installed-from.js
COPY compose/builder/image-packages.js compose/builder/image-packages.js
COPY compose/builder/site-copy.js compose/builder/site-copy.js
# A volume takes its first owner from the folder it is mounted on.
RUN mkdir -p /state /work /public /admin-config /control /thumbnails /preview-secret /builder-secret /editors-secret /typesense-secret /search-route /service-data /not-found /not-found-log /searches /searches-log /purge-secret /purge-control /accounts-secret /accounts-control /sources-control /share-releases /secret && chown 1000:1000 /state /work /public /admin-config /control /thumbnails /preview-secret /builder-secret /editors-secret /typesense-secret /search-route /service-data /not-found /not-found-log /searches /searches-log /purge-secret /purge-control /accounts-secret /accounts-control /sources-control /share-releases /secret
# Where `purge` hands the backup each purge made (ADR 0099), and where it holds the saves as it pushes
# (ADR 0078).
RUN mkdir -p /purges-made /backup-control && chown 1000:1000 /purges-made /backup-control
# Where `person`, the one container of a local copy on Linux that runs as the developer, copies the
# site and its passwords for the services (compose/person.yaml). It writes there by the containers'
# group, 1000, and whatever it makes there is that group's, whichever user it runs as.
RUN install -d -o 1000 -g 1000 -m 2770 /person/site /person/secrets
USER 1000:1000
