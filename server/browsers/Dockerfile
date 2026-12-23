# The server test's browsers, on its throwaway server: Playwright's image, with Chromium, Firefox
# and WebKit, which Playwright's own server hands the test on this machine, at a port the container
# publishes on the server's loopback alone, reached through SSH. Each engine trusts the root certificates in roots/, where the CA is
# none of the public ones, such as Let's Encrypt's staging CA, as Linux tells each to, and no check
# of a certificate is turned off (ADR 0014): WebKit by the system's store, Chromium by the user's
# NSS database, and Firefox by an enterprise policy, which Playwright's Firefox reads from the file
# PLAYWRIGHT_FIREFOX_POLICIES_JSON names; and so does Playwright's server itself, a program of
# Node's, by the system's store, which asks for a page in a browser's place where a test holds a
# request back. With no roots given, each trusts the public CAs alone.
#
# Its context: this Dockerfile, the core's own playwright-core, the client's version, in
# playwright-core/, and the roots, one PEM file each, in roots/.

ARG PLAYWRIGHT
ARG PLAYWRIGHT_DIGEST

FROM mcr.microsoft.com/playwright:v${PLAYWRIGHT}-noble@sha256:${PLAYWRIGHT_DIGEST}
RUN apt-get update -qq \
	&& apt-get install -qq -y --no-install-recommends libnss3-tools >/dev/null \
	&& rm -rf /var/lib/apt/lists/*
WORKDIR /browsers
COPY playwright-core playwright-core
COPY roots roots
RUN set -eu; \
	mkdir -p /root/.pki/nssdb; \
	certutil -d sql:/root/.pki/nssdb -N --empty-password; \
	installed=; \
	for root in roots/*.pem; do \
		[ -s "$root" ] || continue; \
		name=$(basename "$root" .pem); \
		cp "$root" "/usr/local/share/ca-certificates/$name.crt"; \
		certutil -d sql:/root/.pki/nssdb -A -t C,, -n "$name" -i "$root"; \
		installed="$installed\"/browsers/$root\","; \
	done; \
	update-ca-certificates >/dev/null; \
	printf '{"policies":{"Certificates":{"Install":[%s]}}}\n' "${installed%,}" >/browsers/policies.json
ENV PLAYWRIGHT_FIREFOX_POLICIES_JSON=/browsers/policies.json \
	NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt
CMD ["node", "playwright-core/cli.js", "run-server", "--host", "0.0.0.0", "--port", "3000"]
