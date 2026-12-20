# The builder: Node, Git, Git LFS and the core, for the seed, a site's build, the live preview,
# the data sources, the purge, the accounts and the tools. It keeps npm, the one package manager
# its role needs, which installs a site's dependencies (ADR 0005). It is built in stages, each of
# which keeps what only builds it out of the image: Git LFS's, which holds Go, Git LFS's source and
# its modules, and the dependencies', which holds npm's cache.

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

FROM node:${NODE}-bookworm-slim@sha256:${NODE_DIGEST} AS dependencies
WORKDIR /konzilo
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=peer --no-audit --no-fund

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
# A volume takes its first owner from the folder it is mounted on.
RUN mkdir -p /state /work /public /admin-config /control /thumbnails /preview-secret /builder-secret /editors-secret /typesense-secret /search-route /service-data /not-found /not-found-log /searches /searches-log /purge-secret /purge-control /accounts-secret /accounts-control /sources-control /share-releases /secret && chown 1000:1000 /state /work /public /admin-config /control /thumbnails /preview-secret /builder-secret /editors-secret /typesense-secret /search-route /service-data /not-found /not-found-log /searches /searches-log /purge-secret /purge-control /accounts-secret /accounts-control /sources-control /share-releases /secret
# Where `purge` hands the backup each purge made (ADR 0099).
RUN mkdir -p /purges-made && chown 1000:1000 /purges-made
USER 1000:1000
