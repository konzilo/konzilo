#!/bin/sh
# Make a new site's key, Forgejo's database and the instance's administrator, once, before
# Forgejo first starts. It runs inside Forgejo's own image, since only its command can make
# the first account. The account still has to be given its password (bin/konzilo-forgejo-secrets.js)
# and to set up a second factor (the seed).
set -eu

# Forgejo's setup must be able to write in its custom folder, so the core's templates
# are copied in rather than mounted, and a raise of the core reaches them.
mkdir -p /var/lib/gitea/custom/templates
cp -R /konzilo/templates/. /var/lib/gitea/custom/templates/

# The footer's link beside the recovery key asks the editor's origin alone, and draws what that
# origin alone answers (ADR 0007), so its mark becomes the origin Compose gives, an origin and
# nothing else, which is all that reaches the script.
if ! printf '%s' "$KONZILO_ADMIN_ORIGIN" | grep -Eqx '^https?://([A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(:[0-9]+)?$'; then
	echo "KONZILO_ADMIN_ORIGIN is no origin: $KONZILO_ADMIN_ORIGIN" >&2
	exit 1
fi
sed -i "s|@KONZILO_ADMIN_ORIGIN@|$KONZILO_ADMIN_ORIGIN|" /var/lib/gitea/custom/templates/custom/footer.tmpl

# The change of an older site's key was stopped half-way (src/forgejo-secrets/key.js), and until the
# next step has ended it, Forgejo's commands refuse the database. All below was done when it was made.
if [ -e /var/lib/gitea/custom/conf/konzilo-key-on-its-way ]; then
	exit 0
fi

# The key by which Forgejo locks people's second factors and whatever else it keeps locked, which it
# has a public one in place of where its settings hold none, is this site's own before there is
# anything to lock (ADR 0007). It goes through a file, since every list of processes shows an argument.
if [ ! -e /var/lib/gitea/data/gitea.db ]; then
	(umask 077 && forgejo generate secret SECRET_KEY >/tmp/secret-key)
	FORGEJO__security__SECRET_KEY__FILE=/tmp/secret-key environment-to-ini --config "$GITEA_APP_INI" >/dev/null
fi

forgejo migrate >/dev/null
# Forgejo's command takes a password as an argument alone, or makes one up and says it, which is
# thrown away here. The next step gives the account the site's own in its place, and knows by its
# having to change it that it has yet to.
if ! forgejo admin user list --admin | awk '{print $2}' | grep -qx konzilo; then
	forgejo admin user create --admin --username konzilo --email konzilo@localhost.invalid \
		--random-password --random-password-length 64 --must-change-password=true >/dev/null
fi
