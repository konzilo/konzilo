#!/bin/sh
# Make Forgejo's database and the instance's administrator, once, before Forgejo
# first starts. It runs inside Forgejo's own image, since only its command can make
# the first account. The account still has to set up a second factor (the seed).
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

forgejo migrate >/dev/null
if ! forgejo admin user list --admin | awk '{print $2}' | grep -qx konzilo; then
	# Read before the account is made: one made with no password is one the seed never signs in as.
	password=$(cat /run/secrets/instance-password) || password=
	if [ -z "$password" ]; then
		echo "The file instance-password, which holds the password of Forgejo's administrator, is empty or cannot be read. It is in the folder KONZILO_SECRETS names, or, where that names none, in the site's local-secrets/. Write a password in it, and start the site again." >&2
		exit 1
	fi
	forgejo admin user create --admin --username konzilo --email konzilo@localhost.invalid \
		--password "$password" --must-change-password=false
fi
