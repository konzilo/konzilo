# Typesense, the vendor's image (ADR 0053, ADR 0005), with a folder for its data that a user
# other than root owns, since a volume takes its first owner from the folder it is mounted on,
# and the vendor's runs as root. It takes the distribution's newest packages, its security updates
# among them, and then apt and dpkg go, so that it holds no package manager, and their record
# stays, so that the list of its contents names what is in it. Bash stays, which its health
# check needs.

ARG TYPESENSE
ARG TYPESENSE_DIGEST

FROM typesense/typesense:${TYPESENSE}@sha256:${TYPESENSE_DIGEST}
# The day a release takes the distribution's updates, so that it takes them anew rather than from
# what an earlier build left in Docker's cache; none for a build by Compose.
ARG UPDATED
RUN set -eu; \
	export DEBIAN_FRONTEND=noninteractive; \
	apt-get update -qq; \
	apt-get upgrade -qq -y >/dev/null; \
	apt-get purge -qq -y --allow-remove-essential --auto-remove apt >/dev/null; \
	rm -rf /var/lib/apt /var/cache/apt /var/log/apt; \
	dpkg --purge --force-remove-essential --force-depends dpkg >/dev/null 2>&1; \
	mkdir /data /secret; \
	chown 1000:1000 /data /secret
USER 1000:1000
