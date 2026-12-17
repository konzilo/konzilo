# The web server: Caddy, built from its makers' source, with no file capability, so that it runs
# with every capability dropped (ADR 0005), and the editor's static files, with the notices of
# what they hold beside them, `third-party-notices.txt`, which the build writes (ADR 0072).
# It writes the log of addresses not found, which the service folds (ADR 0040). It is built on
# Caddy's makers' image, of the same version, for what that holds beside the program: Alpine, the
# certificate roots, the types of files and Caddy's folders. The shell and wget stay, which its
# health check needs. It is built in stages, each of which keeps what only builds it out of the
# image: the editor's, which holds npm and the core's sources, and Caddy's, which holds Go,
# Caddy's source and its modules. What the last step replaces or removes, the makers' Caddy among
# it, stays in the makers' layers below it, which no container sees.

ARG NODE
ARG NODE_DIGEST
ARG GO
ARG GO_DIGEST
ARG CADDY
ARG CADDY_DIGEST

# The editor's files are the same on every platform, so they are built once, on the platform of
# the machine that builds.
FROM --platform=${BUILDPLATFORM} node:${NODE}-bookworm-slim@sha256:${NODE_DIGEST} AS editor
WORKDIR /core
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund --ignore-scripts
COPY scripts/build-editor.js scripts/notices.js scripts/wasm-reader.js scripts/
COPY src/cms src/cms
COPY src/format src/format
COPY src/catalogues.js src/checks.js src/forgejo-saves.js src/refusals.js src/submission-values.js src/trigger-words.js src/
COPY src/catalogues src/catalogues
COPY src/astro/reader-features.js src/astro/
COPY src/consent/consent-id.js src/consent/lists.js src/consent/
COPY src/feeds/failures.js src/feeds/
COPY src/intake/rules-file.js src/intake/words.js src/intake/
COPY src/migrations/core-settings.js src/migrations/migrator.js src/migrations/record.js src/migrations/
COPY src/purge/passage-text.js src/purge/
COPY src/service/source-settings.js src/service/
COPY src/sources/failures.js src/sources/
COPY src/backup/reasons.js src/backup/
RUN node scripts/build-editor.js /editor

# Caddy from its makers' tag, as Go's module proxy serves it, checked with every module it takes
# against Go's checksum database, and built as its makers build their release: their program, in a
# module of its own that requires Caddy at the tag, so that Caddy knows its version, with the same
# flags and tags, by the Go versions.env pins, whose standard library has the fixes since theirs,
# on the machine that builds, for the platform the image is for. The modules versions.env raises
# are raised, for fixes Caddy's makers have not released yet.
FROM --platform=${BUILDPLATFORM} docker.io/library/golang:${GO}-alpine@sha256:${GO_DIGEST} AS caddy
ARG CADDY
ARG X_NET
ARG KLAUSPOST_COMPRESS
ARG TARGETOS
ARG TARGETARCH
WORKDIR /caddy
RUN set -eu; \
	export CGO_ENABLED=0 GOOS="$TARGETOS" GOARCH="$TARGETARCH" GOTOOLCHAIN=local GOPROXY=https://proxy.golang.org GOSUMDB=sum.golang.org; \
	go mod init caddy; \
	go get "github.com/caddyserver/caddy/v2@v$CADDY" "golang.org/x/net@v$X_NET" "github.com/klauspost/compress@v$KLAUSPOST_COMPRESS"; \
	cp "$(go env GOMODCACHE)/github.com/caddyserver/caddy/v2@v$CADDY/cmd/caddy/main.go" main.go; \
	go mod tidy; \
	go build -trimpath -mod=readonly -ldflags='-s -w' -tags nobadger,nomysql,nopgx -o /out/caddy .; \
	go clean -cache -modcache

FROM caddy:${CADDY}-alpine@sha256:${CADDY_DIGEST}
# The day a release takes the distribution's updates, so that it takes them anew rather than from
# what an earlier build left in Docker's cache; none for a build by Compose.
ARG UPDATED
# The distribution's newest packages, its security updates among them; then apk goes, its record
# staying, so that the image holds no package manager and the list of its contents names what is in
# it. The logs of addresses not found and of searches, each in a volume of its own, which takes its
# first owner from here, and the mark by which the backup holds the saves, in a volume the backup
# writes (ADR 0099).
RUN set -eu; \
	apk upgrade --no-cache -q; \
	mkdir -p /srv/not-found /srv/searches && chown 1000:1000 /srv/not-found /srv/searches; \
	mkdir -p /srv/backup-control && chown 1000:1000 /srv/backup-control; \
	apk del --no-cache -q apk-tools
COPY --from=caddy /out/caddy /usr/bin/caddy
COPY compose/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=editor /editor /srv/admin
USER 1000:1000
