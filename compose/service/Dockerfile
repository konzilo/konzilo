# The service, in its two roles, `editors` and `visitors` (ADR 0044): Node and the service's code
# alone (ADR 0005), with no shell, no package manager and no other program. Node's own libraries
# come from the distribution's newest packages, its security updates among them, each unpacked
# with its record in /var/lib/dpkg/status.d, as an image with no package manager keeps them, so
# that the list of the image's contents names them; and the service's code is what
# compose/service/files.js chooses: the files the service's program loads and the packages they
# import, installed for the platform the image is for.

ARG NODE
ARG NODE_DIGEST

FROM node:${NODE}-bookworm-slim@sha256:${NODE_DIGEST} AS files
WORKDIR /konzilo
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=peer --no-audit --no-fund
COPY bin bin
COPY src src
# The built-in templates' site description, which the service reads for a site with no templates of
# its own (ADR 0011).
COPY site-template/files/site-description.json site-template/files/site-description.json
COPY compose/service/files.js /files.js
RUN node /files.js bin/konzilo-service.js >/tmp/files \
	&& mkdir /service && tar -cf - -T /tmp/files | tar -xf - -C /service

FROM node:${NODE}-bookworm-slim@sha256:${NODE_DIGEST} AS system
# The day a release takes the distribution's updates, so that it takes them anew rather than from
# what an earlier build left in Docker's cache; none for a build by Compose.
ARG UPDATED
RUN set -eu; \
	apt-get update -qq; \
	mkdir -p /packages /rootfs/var/lib/dpkg/status.d; \
	cd /packages; \
	apt-get download -qq base-files gcc-12-base libc6 libgcc-s1 libstdc++6 libatomic1 >/dev/null; \
	for deb in *.deb; do \
		dpkg-deb -x "$deb" /rootfs; \
		dpkg-deb -f "$deb" >"/rootfs/var/lib/dpkg/status.d/$(dpkg-deb -f "$deb" Package)"; \
	done; \
	printf 'root:x:0:0:root:/root:/nonexistent\nnode:x:1000:1000::/nonexistent:/nonexistent\n' >/rootfs/etc/passwd; \
	printf 'root:x:0:\nnode:x:1000:\n' >/rootfs/etc/group; \
	rm -rf /var/lib/apt/lists/*; \
	mkdir -p /mounts/service-data /mounts/secret /mounts/control /mounts/purge-control /mounts/accounts-control \
		/mounts/sources-control /mounts/thumbnails /mounts/not-found /mounts/not-found-log /mounts/searches \
		/mounts/searches-log /mounts/search-route /mounts/public /mounts/share-releases /mounts/site \
		/mounts/backup-control

FROM scratch
COPY --from=system /rootfs/ /
COPY --from=files /usr/local/bin/node /usr/local/bin/node
COPY --from=files /service /konzilo
# A volume takes its first owner from the folder it is mounted on.
COPY --from=system --chown=1000:1000 /mounts/ /
ENV PATH=/usr/local/bin
USER 1000:1000
