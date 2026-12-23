# The backup (ADR 0099): Node and the core, which collect a site's parts and write its archive; Git,
# which bundles the site's repository; restic and rclone, both programs that need no library of the
# system's; OpenSSH's client, by which restic reaches an SFTP destination; and the certificate roots, by
# which restic and rclone check a destination's certificate. Node runs each program by its path,
# through no shell, so the image keeps no shell, and no Perl, which Git brings and nothing of the
# backup runs. The core's dependencies are installed in a stage of their own, so that it holds no
# package manager, npm neither, and Go's stages keep Go and the sources out (ADR 0005).

ARG NODE
ARG NODE_DIGEST
ARG GO
ARG GO_DIGEST

# restic and rclone, each from its makers' tag, as Go's module proxy serves it, checked with every
# module it takes against Go's checksum database, and built with the tags and the version its
# makers' release gives it, by the Go versions.env pins, whose standard library has the fixes since
# theirs, on the machine that builds, for the platform the image is for. Each is built as what a
# module of the build's own requires, so that the modules versions.env raises are raised, for fixes
# its makers have not released yet, while it still names its own version to the scan.
FROM --platform=${BUILDPLATFORM} docker.io/library/golang:${GO}-alpine@sha256:${GO_DIGEST} AS restic
ARG RESTIC
ARG X_NET
ARG PIERREC_LZ4
ARG TARGETOS
ARG TARGETARCH
WORKDIR /restic
RUN set -eu; \
	export CGO_ENABLED=0 GOOS="$TARGETOS" GOARCH="$TARGETARCH" GOTOOLCHAIN=local GOPROXY=https://proxy.golang.org GOSUMDB=sum.golang.org; \
	go mod init build; \
	go get "github.com/restic/restic/cmd/restic@v$RESTIC" "golang.org/x/net@v$X_NET" "github.com/pierrec/lz4/v4@v$PIERREC_LZ4"; \
	go build -trimpath -mod=readonly -ldflags='-s -w' -tags selfupdate,disable_grpc_modules -o /out/restic github.com/restic/restic/cmd/restic; \
	go clean -cache -modcache

FROM --platform=${BUILDPLATFORM} docker.io/library/golang:${GO}-alpine@sha256:${GO_DIGEST} AS rclone
ARG RCLONE
ARG X_NET
ARG PIERREC_LZ4
ARG MIMETYPE
ARG TARGETOS
ARG TARGETARCH
WORKDIR /rclone
RUN set -eu; \
	export CGO_ENABLED=0 GOOS="$TARGETOS" GOARCH="$TARGETARCH" GOTOOLCHAIN=local GOPROXY=https://proxy.golang.org GOSUMDB=sum.golang.org; \
	go mod init build; \
	go get "github.com/rclone/rclone@v$RCLONE" "golang.org/x/net@v$X_NET" "github.com/pierrec/lz4/v4@v$PIERREC_LZ4" "github.com/gabriel-vasile/mimetype@v$MIMETYPE"; \
	go build -trimpath -mod=readonly -ldflags="-s -w -X github.com/rclone/rclone/fs.Version=v$RCLONE" -o /out/rclone github.com/rclone/rclone; \
	go clean -cache -modcache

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
	mkdir -p /forgejo-data /service-data /state /public /control /purge-control /backup-control /backup-work /purges-made /trial-data; \
	chown 1000:1000 /forgejo-data /service-data /state /public /control /purge-control /backup-control /backup-work /purges-made /trial-data; \
	dpkg --purge --force-remove-essential --force-depends adduser debconf bash perl perl-base perl-modules-5.36 libperl5.36 liberror-perl >/dev/null 2>&1; \
	dpkg --purge --force-remove-essential --force-depends dpkg >/dev/null 2>&1; \
	while read -r path; do [ -d "$path" ] || rm -f "$path"; done </var/lib/dpkg/info/dash.list; \
	rm -f /var/lib/dpkg/info/dash.*; \
	awk 'BEGIN { RS = ""; ORS = "\n\n" } !($1 == "Package:" && $2 == "dash")' /var/lib/dpkg/status >/var/lib/dpkg/status.new; \
	mv /var/lib/dpkg/status.new /var/lib/dpkg/status; \
	awk 'NR % 3 == 1 { path = $0 } NR % 3 == 2 { to = $0 } NR % 3 == 0 && $0 != "dash" { print path; print to; print }' /var/lib/dpkg/diversions >/var/lib/dpkg/diversions.new; \
	mv /var/lib/dpkg/diversions.new /var/lib/dpkg/diversions
COPY --from=restic /out/restic /usr/local/bin/restic
COPY --from=rclone /out/rclone /usr/local/bin/rclone
WORKDIR /konzilo
COPY package.json package-lock.json ./
COPY --from=dependencies /konzilo/node_modules node_modules
COPY bin bin
COPY src src
# The built-in templates' site description, which gives the time zone of a site with no templates of
# its own (ADR 0011).
COPY site-template/files/site-description.json site-template/files/site-description.json
USER 1000:1000
# Node's image starts each command through a shell script, which no shell here could run.
ENTRYPOINT []
CMD ["node", "/konzilo/bin/konzilo-backup.js"]
