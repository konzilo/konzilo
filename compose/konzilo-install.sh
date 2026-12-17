#!/usr/bin/env bash
# The line that installs a Konzilo site on a fresh Ubuntu 26.04 LTS server (ADR 0002, ADR 0005), run
# as root, which each release carries with its SHA-256 (docs/agents/release.md):
#
#   curl -fsSLO https://github.com/konzilo/konzilo/releases/download/vX.Y.Z/konzilo-install.sh &&
#     echo '<its SHA-256>  konzilo-install.sh' | sha256sum -c - && sudo bash konzilo-install.sh
#
# It prepares the server: Docker from Docker's own packages, at the version the site's core release
# names in its versions.env, with user namespaces, so that no container's user is one of the
# server's; a firewall that lets in SSH, 80 and 443 alone, for the server itself and for every port a
# container publishes; the system's unattended security updates; and the account `konzilo`, which
# owns the site and runs it. Then it clones the site repository into /srv/konzilo/site, asks for the
# site's names, the SMTP server, the first Admin and the backup's destination and level, writes
# server.env, makes the secrets in /srv/konzilo/secrets, checks the signatures of the core's images
# the site pins against the core's maintainers' key, starts the site, says which DNS records to set,
# and shows the backup's key once. compose/README.md, A site on a server of its own, says the rest.
#
# Each answer may be given as a flag instead, and with no terminal it runs where every one is given,
# naming each that is missing otherwise; the level's flag names one of the three levels, `basic`
# where none is given, and one's own times and counts are set in server.env afterwards. A second run
# changes nothing, and asks nothing once server.env is written. Given the backup's key of a server
# whose backup it is, and --restore, it brings the site back from the newest backup before its first
# start, on a new server, with the same answers.
#
#   --repository <address>          the site repository, which `konzilo` clones; by SSH, the key it
#                                   makes for it, which it shows, is to be added as a read-only
#                                   deploy key
#   --public-host <name>            the public site's name, such as example.org
#   --admin-host <name>             the editor's, such as cms.example.org, with Forgejo at git. and
#                                   the live preview at preview. before it
#   --certificate-email <address>   the address the CA may write to about the certificates
#   --smtp <host>[:<port>]          the SMTP server Forgejo sends its mail through
#   --mail-from <address>           the address Forgejo's mail comes from
#   --first-admin-username <name>, --first-admin-name <name>, --first-admin-email <address>
#                                   the first Admin, whom the first start invites by mail
#   --backup <destination>|none     the backup's destination, a restic repository as restic names
#                                   one, such as sftp:<user>@<host>:<path> or s3:<host>/<bucket>, or
#                                   none, with a warning at every start
#   --backup-level basic|standard|extended
#   and, where they are needed, --smtp-user <name>, --smtp-password-file <file>,
#   --smtp-protocol smtps|smtp+starttls|smtp, --backup-access <file>, --backup-ssh-key <file>,
#   --backup-known-hosts <file>, --backup-key <file>, --certificate-ca <address>,
#   --certificate-roots <file>, --setting <KEY>=<value>, as often as needed, for any other setting
#   of server.env, and --restore.

set -euo pipefail

# Where the server keeps the site, by the account that owns it.
readonly OWNER=konzilo
readonly HOME_FOLDER=/srv/konzilo
readonly SITE_FOLDER=/srv/konzilo/site
readonly SECRETS=/srv/konzilo/secrets
readonly SETTINGS=/srv/konzilo/site/server.env
readonly SIGNING_KEY=/etc/konzilo/image-signing-key.pub
readonly COMMAND=/usr/local/bin/konzilo
readonly FIREWALL=/usr/local/sbin/konzilo-firewall

# The public half of the key the core's maintainers sign each release's images by, the same as
# compose/image-signing-key.pub, which a test holds it to.
readonly IMAGE_SIGNING_KEY='-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE00zqnvoDI7SiRF/x7KPhSbDn449k
q6RROmT1AtFczo10gy2F7e1l6GVKfg+FgUnBFLGgfNxTY0iftz/EUTWqiA==
-----END PUBLIC KEY-----'

# The fingerprint of the key Docker signs its Ubuntu packages by, as Docker's install guide gives it.
readonly DOCKER_REPOSITORY_KEY=9DC858229FC7DD38854AE2D88D81803C0EBFCD88

say() { printf 'konzilo-install: %s\n' "$*" >&2; }
fail() {
	say "$1"
	exit "${2:-1}"
}

# Whether anything on the server was changed by this run.
changed=0

# Where a restore the line began is marked until it has finished (restore_site).
restore_mark=$HOME_FOLDER/restore-unfinished

# --- The answers. ---

repository='' public_host='' admin_host='' certificate_email='' smtp='' mail_from=''
first_admin_username='' first_admin_name='' first_admin_email=''
backup='' backup_level='' backup_access='' backup_ssh_key='' backup_known_hosts='' backup_key=''
smtp_user='' smtp_password_file='' smtp_protocol='' certificate_ca='' certificate_roots=''
backup_times='' backup_keep='' settings_given='' restore=0

# Whether the line may ask: a terminal on its standard input.
interactive() { [ "${KONZILO_INSTALL_ASK:-}" = 1 ] || [ -t 0 ]; }

usage() {
	sed -n '2,/^$/{s/^# \{0,1\}//;p;}' "${BASH_SOURCE[0]:-konzilo-install.sh}" >&2 2>/dev/null || true
}

# The flags that take a value.
readonly FLAGS='--repository --public-host --admin-host --certificate-email --certificate-ca --certificate-roots --smtp --smtp-user --smtp-password-file --smtp-protocol --mail-from --first-admin-username --first-admin-name --first-admin-email --backup --backup-level --backup-access --backup-ssh-key --backup-known-hosts --backup-key --setting'

# Reads the flags in "$@" into the answers, refusing one it does not know.
read_flags() {
	while [ $# -gt 0 ]; do
		local flag=$1 value=''
		case $flag in
		--restore)
			restore=1
			shift
			continue
			;;
		-h | --help)
			usage
			exit 0
			;;
		--*=*)
			value=${flag#*=}
			flag=${flag%%=*}
			shift
			;;
		--*)
			case " $FLAGS " in *" $flag "*) ;; *) fail "unknown option '$flag'; try 'konzilo-install.sh --help'" 2 ;; esac
			[ $# -ge 2 ] || fail "$flag needs a value" 2
			value=$2
			shift 2
			;;
		*) fail "unknown argument '$flag'; try 'konzilo-install.sh --help'" 2 ;;
		esac
		case $flag in
		--repository) repository=$value ;;
		--public-host) public_host=$value ;;
		--admin-host) admin_host=$value ;;
		--certificate-email) certificate_email=$value ;;
		--certificate-ca) certificate_ca=$value ;;
		--certificate-roots) certificate_roots=$value ;;
		--smtp) smtp=$value ;;
		--smtp-user) smtp_user=$value ;;
		--smtp-password-file) smtp_password_file=$value ;;
		--smtp-protocol) smtp_protocol=$value ;;
		--mail-from) mail_from=$value ;;
		--first-admin-username) first_admin_username=$value ;;
		--first-admin-name) first_admin_name=$value ;;
		--first-admin-email) first_admin_email=$value ;;
		--backup) backup=$value ;;
		--backup-level)
			case $value in
			basic | standard | extended) backup_level=$value ;;
			custom) fail "--backup-level takes basic, standard or extended; one's own times and counts are set in server.env afterwards, as KONZILO_BACKUP_TIMES and KONZILO_BACKUP_KEEP (compose/README.md, The backup's settings)" 2 ;;
			*) fail "--backup-level takes basic, standard or extended, not $value" 2 ;;
			esac
			;;
		--backup-access) backup_access=$value ;;
		--backup-ssh-key) backup_ssh_key=$value ;;
		--backup-known-hosts) backup_known_hosts=$value ;;
		--backup-key) backup_key=$value ;;
		--setting)
			grep -Eq '^[A-Z][A-Z0-9_]*=' <<<"$value" || fail "--setting takes KEY=value: $value" 2
			settings_given="$settings_given$value"$'\n'
			;;
		*) fail "unknown option '$flag'; try 'konzilo-install.sh --help'" 2 ;;
		esac
	done
}

# Asks `question` where the line may ask and `variable` holds nothing, with `offered` as the answer
# an empty line gives.
ask() {
	local variable=$1 question=$2 offered=${3:-} answer
	[ -z "${!variable}" ] || return 0
	interactive || return 0
	if [ -n "$offered" ]; then
		read -r -p "$question [$offered]: " answer || true
		answer=${answer:-$offered}
	else
		read -r -p "$question: " answer || true
	fi
	printf -v "$variable" '%s' "$answer"
}

# Asks `question` once where the line may ask and `variable` holds nothing, an empty answer leaving
# it so.
ask_optional() {
	local variable=$1 question=$2 answer
	[ -z "${!variable}" ] || return 0
	interactive || return 0
	read -r -p "$question (empty for none): " answer || true
	printf -v "$variable" '%s' "$answer"
}

# Asks for a password, unseen, into the file it makes, where the line may ask and none is given.
ask_secret_file() {
	local variable=$1 question=$2 answer file
	[ -z "${!variable}" ] || return 0
	interactive || return 0
	read -r -s -p "$question (empty for none): " answer || true
	printf '\n' >&2
	[ -n "$answer" ] || return 0
	file=$(mktemp)
	printf '%s\n' "$answer" >"$file"
	printf -v "$variable" '%s' "$file"
}

# The backup's level: `basic` where no flag names one and nothing may be asked; asked otherwise,
# among the three and one's own times and counts.
choose_level() {
	[ -z "$backup_level" ] || return 0
	if ! interactive; then
		backup_level=basic
		return 0
	fi
	local answer
	cat >&2 <<'LEVELS'
How often the site is backed up, and how long each backup is kept:
  1  basic      each night at 03:00, keeping 7 daily
  2  standard   each night at 03:00, keeping 14 daily and 4 weekly
  3  extended   each hour on the hour, keeping 48 hourly, 30 daily, 8 weekly and 6 monthly
  4  custom     your own times and counts
LEVELS
	while :; do
		read -r -p 'Level [1]: ' answer || true
		case ${answer:-1} in
		1 | basic) backup_level=basic ;;
		2 | standard) backup_level=standard ;;
		3 | extended) backup_level=extended ;;
		4 | custom) backup_level=custom ;;
		*)
			say "choose 1, 2, 3 or 4"
			continue
			;;
		esac
		break
	done
	[ "$backup_level" = custom ] || return 0
	while [ -z "$backup_times" ]; do
		read -r -p 'Times, in the site'"'"'s time zone, apart by spaces: HH:MM each day, *:MM each hour [03:00]: ' backup_times || true
		backup_times=${backup_times:-03:00}
		grep -Eq '^(([01][0-9]|2[0-3]|\*):[0-5][0-9])( ([01][0-9]|2[0-3]|\*):[0-5][0-9])*$' <<<"$backup_times" || {
			say "each time is HH:MM or *:MM, such as 02:30 14:30"
			backup_times=''
		}
	done
	while [ -z "$backup_keep" ]; do
		read -r -p 'What to keep, apart by spaces: hourly=, daily=, weekly=, monthly=, yearly=, last= [daily=7]: ' backup_keep || true
		backup_keep=${backup_keep:-daily=7}
		grep -Eq '^(hourly|daily|weekly|monthly|yearly|last)=[1-9][0-9]*( (hourly|daily|weekly|monthly|yearly|last)=[1-9][0-9]*)*$' <<<"$backup_keep" || {
			say "each count is a name and a whole number, such as daily=7 weekly=4"
			backup_keep=''
		}
	done
}

# Asks for what is not given, where it may, and refuses, naming each flag, what is still missing.
gather() {
	ask repository 'The site repository, as git clones it'
	ask public_host 'The public site'"'"'s name, such as example.org'
	ask admin_host 'The editor'"'"'s name, with Forgejo at git. and the live preview at preview. before it' "${public_host:+cms.$public_host}"
	ask certificate_email 'An address the certificates'"'"' CA may write to'
	ask smtp 'The SMTP server Forgejo sends its mail through, <host>:<port>'
	ask_optional smtp_user 'Its username'
	if [ -n "$smtp_user" ]; then ask_secret_file smtp_password_file 'Its password'; fi
	ask mail_from 'The address Forgejo'"'"'s mail comes from' "${public_host:+konzilo@$public_host}"
	ask first_admin_username 'The first Admin'"'"'s username'
	ask first_admin_name 'The first Admin'"'"'s full name'
	ask first_admin_email 'The first Admin'"'"'s e-mail address, where the link to choose a password goes'
	ask backup 'The backup'"'"'s destination, as restic names one, such as sftp:<user>@<host>:<path>, or none' none
	if [ -n "$backup" ] && [ "$backup" != none ]; then
		choose_level
		case $backup in
		sftp:*) ;;
		/*) ;;
		*) ask_optional backup_access 'The file of what reaches it, KEY=value lines' ;;
		esac
	fi

	local missing='' variable
	for variable in repository public_host admin_host certificate_email smtp mail_from \
		first_admin_username first_admin_name first_admin_email backup; do
		[ -n "${!variable}" ] || missing="$missing --${variable//_/-}"
	done
	[ -z "$missing" ] || fail "with no terminal, every answer is a flag, and these are missing:$missing" 2
	check_answers
}

# Refuses an answer the site would refuse, naming its flag, before anything is changed.
check_answers() {
	local name='^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'
	grep -Eq "$name" <<<"$public_host" || fail "--public-host is a name, such as example.org, not $public_host" 2
	grep -Eq "$name" <<<"$admin_host" || fail "--admin-host is a name, such as cms.example.org, not $admin_host" 2
	[ "$admin_host" != "$public_host" ] || fail "--admin-host is another name than the public host's" 2
	grep -Eq '^[A-Za-z0-9.-]+(:[0-9]+)?$' <<<"$smtp" || fail "--smtp is a host and a port, such as smtp.example.net:587, not $smtp" 2
	local address
	for address in certificate_email mail_from first_admin_email; do
		grep -Eq '^[^@ ]+@[^@ ]+\.[^@ ]+$' <<<"${!address}" || fail "--${address//_/-} is an e-mail address, not ${!address}" 2
	done
	case $smtp_protocol in '' | smtps | smtp+starttls | smtp) ;; *) fail "--smtp-protocol takes smtps, smtp+starttls or smtp, not $smtp_protocol" 2 ;; esac
	case $backup in none | sftp:*@*:* | s3:* | azure:* | gs:* | swift:* | rest:https://* | rclone:*:* | /*) ;; *) fail "--backup is a restic repository, such as sftp:<user>@<host>:<path>, or none, not $backup" 2 ;; esac
	[ "$backup" != none ] || backup_level=''
	local file
	for file in smtp_password_file backup_access backup_ssh_key backup_known_hosts backup_key certificate_roots; do
		[ -z "${!file}" ] || [ -r "${!file}" ] || fail "--${file//_/-} names a file that is not there: ${!file}" 2
	done
	return 0
}

# The lines of server.env the answers give, each --setting in place of a line of the same setting.
settings_text() {
	local keys line
	keys=$(sed -n 's/^\([A-Z][A-Z0-9_]*\)=.*/\1/p' <<<"$settings_given")
	while IFS= read -r line; do
		if [[ $line != \#* ]] && [ -n "$keys" ] && grep -qx "${line%%=*}" <<<"$keys"; then continue; fi
		printf '%s\n' "$line"
	done < <(answered_settings)
	printf '%s' "$settings_given"
}

# The lines of server.env the answers give.
answered_settings() {
	local host=${smtp%%:*} port='' roots=''
	[ "$host" = "$smtp" ] || port=${smtp#*:}
	[ -z "$certificate_roots" ] || roots=$HOME_FOLDER/certificate-roots.pem
	cat <<SETTINGS
# This server's settings, which Compose reads after the site's .env where COMPOSE_ENV_FILES says
# so, as the konzilo account's shell and the konzilo command have it (compose/README.md, What a
# server sets). Written by konzilo-install.sh; never in Git.
COMPOSE_FILE=compose.yaml:vendor/konzilo/compose/server.yaml
COMPOSE_PROFILES=
KONZILO_PORT_MAIL=
KONZILO_SECRETS=$SECRETS
KONZILO_PUBLIC_HOST=$public_host
KONZILO_ADMIN_HOST=$admin_host
KONZILO_CERTIFICATE_EMAIL=$certificate_email
SETTINGS
	[ -z "$certificate_ca" ] || printf 'KONZILO_CERTIFICATE_CA=%s\n' "$certificate_ca"
	[ -z "$roots" ] || printf 'KONZILO_CERTIFICATE_ROOTS_FILE=%s\n' "$roots"
	printf 'KONZILO_FORGEJO_MAIL=true\n'
	[ -z "$smtp_protocol" ] || printf 'KONZILO_FORGEJO_MAIL_PROTOCOL=%s\n' "$smtp_protocol"
	printf 'KONZILO_FORGEJO_MAIL_FROM=%s\n' "$mail_from"
	printf 'KONZILO_FORGEJO_SMTP_ADDR=%s\n' "$host"
	[ -z "$port" ] || printf 'KONZILO_FORGEJO_SMTP_PORT=%s\n' "$port"
	[ -z "$smtp_user" ] || printf 'KONZILO_FORGEJO_SMTP_USER=%s\n' "$smtp_user"
	[ -z "$smtp_password_file" ] || printf 'KONZILO_FORGEJO_SMTP_PASSWORD_FILE=%s/forgejo-smtp-password\n' "$SECRETS"
	printf 'KONZILO_FIRST_ADMIN_USERNAME=%s\n' "$first_admin_username"
	printf 'KONZILO_FIRST_ADMIN_NAME=%s\n' "$first_admin_name"
	printf 'KONZILO_FIRST_ADMIN_EMAIL=%s\n' "$first_admin_email"
	if [ "$backup" != none ]; then
		printf 'KONZILO_BACKUP_1=%s\n' "$backup"
		printf 'KONZILO_BACKUP_1_LEVEL=%s\n' "$backup_level"
		[ -z "$backup_access" ] || printf 'KONZILO_BACKUP_1_ACCESS_FILE=%s/backup-1-access\n' "$SECRETS"
		printf 'KONZILO_BACKUP_KEY_FILE=%s/backup-key\n' "$SECRETS"
		case $backup in sftp:*)
			printf 'KONZILO_BACKUP_SSH_KEY_FILE=%s/backup-ssh-key\n' "$SECRETS"
			printf 'KONZILO_BACKUP_KNOWN_HOSTS_FILE=%s/backup-known-hosts\n' "$SECRETS"
			;;
		esac
		if [ "$backup_level" = custom ]; then
			printf 'KONZILO_BACKUP_TIMES=%s\n' "$backup_times"
			printf 'KONZILO_BACKUP_KEEP=%s\n' "$backup_keep"
		fi
	fi
}

# --- The server. ---

# `owner`, user:group, by their numbers, as stat gives them, a user with no name among them.
numbers() {
	local user=${1%%:*} group=${1#*:}
	[[ $user =~ ^[0-9]+$ ]] || user=$(id -u "$user")
	[[ $group =~ ^[0-9]+$ ]] || group=$(getent group "$group" | cut -d: -f3)
	printf '%s:%s\n' "$user" "$group"
}

# Whether `path` has `mode` and `owner`.
holds() { [ "$(stat -c '%a %u:%g' "$1")" = "${2#0} $(numbers "$3")" ]; }

# Writes standard input to `path`, with `mode` and `owner`, where it differs from what is there.
write_file() {
	local path=$1 mode=$2 owner=$3 new
	new=$(mktemp)
	cat >"$new"
	if [ -f "$path" ] && cmp -s "$new" "$path" && holds "$path" "$mode" "$owner"; then
		rm -f "$new"
		return 1
	fi
	install -D -m "$mode" -o "${owner%%:*}" -g "${owner#*:}" "$new" "$path"
	rm -f "$new"
	changed=1
}

# Makes `path`, a folder, with `mode` and `owner`, where it is not so.
folder() {
	local path=$1 mode=$2 owner=$3
	if [ -d "$path" ] && holds "$path" "$mode" "$owner"; then return 0; fi
	install -d -m "$mode" -o "${owner%%:*}" -g "${owner#*:}" "$path"
	changed=1
}

apt_install() {
	DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1 apt-get -o DPkg::Lock::Timeout=600 install -qq -y --no-install-recommends "$@" >/dev/null
	changed=1
}

# Whether the package `package` is installed, held or not, at `version` where it is given.
installed() {
	local status
	status=$(dpkg-query -W -f '${Status} ${Version}' "$1" 2>/dev/null) || return 1
	case $status in "install ok installed "* | "hold ok installed "*) ;; *) return 1 ;; esac
	[ -z "${2:-}" ] || [ "${status##* }" = "$2" ]
}

check_system() {
	[ "$(id -u)" = 0 ] || fail "run it as root, with sudo"
	# shellcheck disable=SC1091
	. /etc/os-release
	[ "${ID:-}" = ubuntu ] && [ "${VERSION_ID:-}" = 26.04 ] || fail "it prepares Ubuntu 26.04 LTS, and this is ${PRETTY_NAME:-another system}"
	[ "$(nproc)" -ge 2 ] || fail "a site needs two processors at least, and this server has $(nproc)"
}

# The system's own packages the line needs, and its unattended security updates, which Ubuntu
# turns on by itself and the line keeps on.
system_packages() {
	local missing='' package
	for package in ca-certificates curl git gnupg iptables openssh-client unattended-upgrades; do
		installed "$package" || missing="$missing $package"
	done
	if [ -n "$missing" ]; then
		say "installing$missing"
		apt-get -o DPkg::Lock::Timeout=600 update -qq
		# shellcheck disable=SC2086
		apt_install $missing
	fi
	write_file /etc/apt/apt.conf.d/20auto-upgrades 0644 root:root <<'UPDATES' || true
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
UPDATES
	local unit
	for unit in unattended-upgrades.service apt-daily.timer apt-daily-upgrade.timer; do
		if ! systemctl is-enabled --quiet "$unit" || ! systemctl is-active --quiet "$unit"; then
			systemctl enable --now --quiet "$unit"
			changed=1
		fi
	done
}

# The account that owns the site and runs it, whose shell has Compose read server.env after .env.
owner_account() {
	if ! id "$OWNER" >/dev/null 2>&1; then
		say "making the account $OWNER, which owns the site"
		useradd --system --create-home --home-dir "$HOME_FOLDER" --shell /bin/bash --user-group "$OWNER"
		changed=1
	fi
	folder "$HOME_FOLDER" 0755 "$OWNER:$OWNER"
	if ! grep -q '^export COMPOSE_ENV_FILES=.env,server.env$' "$HOME_FOLDER/.bashrc" 2>/dev/null; then
		{
			printf '\n# The site'"'"'s settings, then the server'"'"'s, for docker compose in %s.\n' "$SITE_FOLDER"
			printf 'export COMPOSE_ENV_FILES=.env,server.env\n'
		} >>"$HOME_FOLDER/.bashrc"
		chown "$OWNER:$OWNER" "$HOME_FOLDER/.bashrc"
		changed=1
	fi
}

as_owner() { runuser -u "$OWNER" -- env HOME="$HOME_FOLDER" "$@"; }

# The site repository, cloned by the account that owns it; by SSH, with a key of the account's own,
# shown, which the repository is to let in as a read-only deploy key.
site_repository() {
	if [ -d "$SITE_FOLDER/.git" ]; then return 0; fi
	case $repository in
	http://* | https://* | file://* | /*) ;;
	*)
		if [ ! -f "$HOME_FOLDER/.ssh/id_ed25519" ]; then
			folder "$HOME_FOLDER/.ssh" 0700 "$OWNER:$OWNER"
			as_owner ssh-keygen -q -t ed25519 -N '' -C "$OWNER@$(hostname)" -f "$HOME_FOLDER/.ssh/id_ed25519"
			changed=1
		fi
		as_owner git config --global core.sshCommand 'ssh -o StrictHostKeyChecking=accept-new'
		;;
	esac
	say "cloning $repository into $SITE_FOLDER"
	if ! as_owner git clone --quiet "$repository" "$SITE_FOLDER"; then
		if [ -f "$HOME_FOLDER/.ssh/id_ed25519.pub" ]; then
			say "the repository did not let $OWNER in. Add this key to it as a read-only deploy key, and run the line again:"
			cat "$HOME_FOLDER/.ssh/id_ed25519.pub"
		fi
		fail "cannot clone $repository"
	fi
	changed=1
}

# A pin of the core release the site pins, read by that release's own reader of its versions.env.
pin() {
	sh "$SITE_FOLDER/vendor/konzilo/scripts/versions" "$1" || fail "the core release the site pins names no $1 in vendor/konzilo/versions.env"
}

site_pins() {
	[ -f "$SITE_FOLDER/vendor/konzilo/scripts/versions" ] && [ -f "$SITE_FOLDER/vendor/konzilo/compose/server.yaml" ] ||
		fail "the site in $SITE_FOLDER pins no release of the core, whose files a server runs from its vendor/konzilo/ (site-template/README.md, A site that pins a release)"
	DOCKER=$(pin DOCKER)
	DOCKER_COMPOSE=$(pin DOCKER_COMPOSE)
}

# The newest of Docker's packages of `package` whose version is `version`.
docker_version_of() {
	apt-cache madison "$1" | awk '{ print $3 }' | grep -E "^([0-9]+:)?${2//./\\.}-" | head -n 1
}

# Docker Engine and Compose from Docker's own packages, at the versions the site's core release
# names, held there, with user namespaces, under which a container's users are none of the server's,
# and the containers' logs in the system's journal, which keeps them within its bounds, and where a
# jail against guessing passwords reads them (compose/README.md).
docker_engine() {
	# shellcheck disable=SC1091
	. /etc/os-release
	if [ ! -f /etc/apt/keyrings/docker.asc ]; then
		install -m 0755 -d /etc/apt/keyrings
		curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc.new
		local keys
		keys=$(mktemp -d)
		[ "$(GNUPGHOME=$keys gpg --show-keys --with-colons /etc/apt/keyrings/docker.asc.new 2>/dev/null | awk -F: '/^fpr/ { print $10; exit }')" = "$DOCKER_REPOSITORY_KEY" ] || {
			rm -rf "$keys"
			fail "the key at download.docker.com is not Docker's, $DOCKER_REPOSITORY_KEY"
		}
		rm -rf "$keys"
		mv /etc/apt/keyrings/docker.asc.new /etc/apt/keyrings/docker.asc
		chmod 0644 /etc/apt/keyrings/docker.asc
		changed=1
	fi
	if write_file /etc/apt/sources.list.d/docker.list 0644 root:root <<SOURCES; then apt-get -o DPkg::Lock::Timeout=600 update -qq; fi
deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $VERSION_CODENAME stable
SOURCES
	write_file /etc/docker/daemon.json 0644 root:root <<'DAEMON' && daemon_changed=1 || daemon_changed=0
{
  "userns-remap": "default",
  "log-driver": "journald"
}
DAEMON
	local engine compose
	engine=$(installed docker-ce && dpkg-query -W -f '${Version}' docker-ce || true)
	compose=$(installed docker-compose-plugin && dpkg-query -W -f '${Version}' docker-compose-plugin || true)
	if ! grep -Eq "^([0-9]+:)?${DOCKER//./\\.}-" <<<"$engine" || ! grep -Eq "^${DOCKER_COMPOSE//./\\.}-" <<<"$compose"; then
		apt-get -o DPkg::Lock::Timeout=600 update -qq
		engine=$(docker_version_of docker-ce "$DOCKER")
		compose=$(docker_version_of docker-compose-plugin "$DOCKER_COMPOSE")
		[ -n "$engine" ] || fail "Docker's packages for Ubuntu $VERSION_ID hold no Docker Engine $DOCKER"
		[ -n "$compose" ] || fail "Docker's packages for Ubuntu $VERSION_ID hold no Docker Compose $DOCKER_COMPOSE"
		say "installing Docker Engine $DOCKER and Docker Compose $DOCKER_COMPOSE"
		apt-mark unhold docker-ce docker-ce-cli docker-compose-plugin containerd.io >/dev/null 2>&1 || true
		apt_install --allow-downgrades docker-ce="$engine" docker-ce-cli="$engine" docker-compose-plugin="$compose" containerd.io
		daemon_changed=1
	fi
	# Held where they are, so that no upgrade of the system's moves them.
	local package held
	held=$(apt-mark showhold)
	for package in docker-ce docker-ce-cli docker-compose-plugin containerd.io; do
		if ! grep -qx "$package" <<<"$held"; then
			apt-mark hold "$package" >/dev/null
			changed=1
		fi
	done
	if [ "$daemon_changed" = 1 ]; then
		systemctl restart docker
		changed=1
	fi
	[[ $(docker info --format '{{.SecurityOptions}}') == *name=userns* ]] || fail "Docker runs without user namespaces, though /etc/docker/daemon.json asks for them"
	if [[ " $(id -nG "$OWNER") " != *' docker '* ]]; then
		usermod -a -G docker "$OWNER"
		changed=1
	fi
}

# The user, and group, every container's user 1000 is on the server under user namespaces, by whom
# the secrets are read.
containers_user() {
	local start group
	start=$(awk -F: '$1 == "dockremap" { print $2; exit }' /etc/subuid)
	group=$(awk -F: '$1 == "dockremap" { print $2; exit }' /etc/subgid)
	[ -n "$start" ] || fail "no range of users for Docker's user namespaces in /etc/subuid"
	[ "$start" = "$group" ] || fail "Docker's range of users in /etc/subuid, from $start, is not its range of groups in /etc/subgid, from $group"
	printf '%s\n' $((start + 1000))
}

# The firewall: SSH, 80 and 443 alone, and 443 over UDP for HTTP/3, for the server itself and for
# every port a container publishes, by chains of its own that INPUT and DOCKER-USER jump to, set
# again at each boot before Docker starts, and kept when Docker starts again.
firewall() {
	write_file "$FIREWALL" 0755 root:root <<'RULES' || true
#!/bin/sh
# Konzilo's firewall, which konzilo-install.sh wrote: SSH, 80 and 443 alone, and 443 over UDP, for
# this server and for each port a container publishes, which Docker's own rules would let in.
set -eu
for tables in iptables ip6tables; do
	icmp=icmp
	dhcp='--sport 67 --dport 68'
	if [ "$tables" = ip6tables ]; then
		icmp=ipv6-icmp
		dhcp='--sport 547 --dport 546'
	fi
	for chain in KONZILO-INPUT KONZILO-FORWARD DOCKER-USER; do
		$tables -w -n -L "$chain" >/dev/null 2>&1 || $tables -w -N "$chain"
	done
	$tables -w -F KONZILO-INPUT
	$tables -w -A KONZILO-INPUT -i lo -j RETURN
	$tables -w -A KONZILO-INPUT -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
	$tables -w -A KONZILO-INPUT -m conntrack --ctstate INVALID -j DROP
	$tables -w -A KONZILO-INPUT -p "$icmp" -j RETURN
	$tables -w -A KONZILO-INPUT -p tcp -m multiport --dports 22,80,443 -j RETURN
	$tables -w -A KONZILO-INPUT -p udp --dport 443 -j RETURN
	# shellcheck disable=SC2086
	$tables -w -A KONZILO-INPUT -p udp $dhcp -j RETURN
	$tables -w -A KONZILO-INPUT -j DROP
	$tables -w -F KONZILO-FORWARD
	$tables -w -A KONZILO-FORWARD -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
	$tables -w -A KONZILO-FORWARD -i docker0 -j RETURN
	$tables -w -A KONZILO-FORWARD -i br-+ -j RETURN
	$tables -w -A KONZILO-FORWARD -p tcp -m conntrack --ctorigdstport 80 -j RETURN
	$tables -w -A KONZILO-FORWARD -p tcp -m conntrack --ctorigdstport 443 -j RETURN
	$tables -w -A KONZILO-FORWARD -p udp -m conntrack --ctorigdstport 443 -j RETURN
	$tables -w -A KONZILO-FORWARD -j DROP
	$tables -w -C INPUT -j KONZILO-INPUT 2>/dev/null || $tables -w -I INPUT 1 -j KONZILO-INPUT
	$tables -w -C DOCKER-USER -j KONZILO-FORWARD 2>/dev/null || $tables -w -I DOCKER-USER 1 -j KONZILO-FORWARD
done
RULES
	write_file /etc/systemd/system/konzilo-firewall.service 0644 root:root <<UNIT || true
[Unit]
Description=Konzilo's firewall: SSH, 80 and 443 alone, for the server and its containers
DefaultDependencies=no
After=local-fs.target
Before=network-pre.target docker.service
Wants=network-pre.target

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=$FIREWALL

[Install]
WantedBy=multi-user.target
UNIT
	if ! systemctl is-enabled --quiet konzilo-firewall; then
		systemctl daemon-reload
		systemctl enable --quiet konzilo-firewall
		changed=1
	fi
	# The rules as they are now, which it sets again at once.
	local before after
	before=$(firewall_rules)
	"$FIREWALL"
	after=$(firewall_rules)
	[ "$before" = "$after" ] || changed=1
	systemctl is-active --quiet konzilo-firewall || systemctl start --quiet konzilo-firewall
}

# The rules of the chains the firewall sets, with no counters.
firewall_rules() {
	local tables chain
	for tables in iptables ip6tables; do
		for chain in INPUT DOCKER-USER KONZILO-INPUT KONZILO-FORWARD; do $tables -w -S "$chain" 2>/dev/null || true; done
	done
}

# The `konzilo` command, which runs the command of the core release the site in its folder pins,
# from that release's package in its vendor/, with Node from the image that release pins, each
# fetched by the account that runs it the first time it is needed.
konzilo_command() {
	write_file "$COMMAND" 0755 root:root <<'KONZILO' || true
#!/bin/bash
# `konzilo`, as konzilo-install.sh installs it: the command of the core release the site in the
# folder it runs in pins, from that release's package in the site's vendor/, run by Node from the
# image the release pins by its digest, each fetched into the account's cache the first time.
set -euo pipefail
fail() {
	printf 'konzilo: %s\n' "$1" >&2
	exit 1
}
[ -f vendor/konzilo/scripts/versions ] || fail "run it in the site's folder, /srv/konzilo/site, as konzilo: sudo -u konzilo -i, then cd site"
pin() { sh vendor/konzilo/scripts/versions "$1"; }
packages=(vendor/kntnt-konzilo-*.tgz)
[ "${#packages[@]}" = 1 ] && [ -f "${packages[0]}" ] || fail "the site's vendor/ holds no one package of the core, kntnt-konzilo-<version>.tgz"
package=${packages[0]##*/}
release=$(pin NODE_RELEASE)
node_image="node:$release-bookworm-slim@sha256:$(pin NODE_DIGEST)"
cache=${XDG_CACHE_HOME:-$HOME/.cache}/konzilo
node=$cache/node/$release/node
cli=$cache/cli/$(sha256sum "vendor/$package" | cut -c1-16)
if [ ! -x "$node" ]; then
	mkdir -p "$cache/node"
	work=$(mktemp -d "$cache/node/.new-XXXXXX")
	name=konzilo-node-$$
	docker create --quiet --name "$name" "$node_image" >/dev/null
	docker cp "$name:/usr/local/bin/node" "$work/node" >/dev/null || { docker rm "$name" >/dev/null; fail "cannot take Node from $node_image"; }
	docker rm "$name" >/dev/null
	rm -rf "${node%/node}"
	mv "$work" "${node%/node}"
fi
if [ ! -f "$cli/node_modules/@kntnt/konzilo/package.json" ]; then
	mkdir -p "$cache/cli"
	work=$(mktemp -d "$cache/cli/.new-XXXXXX")
	docker run --rm --userns host --user "$(id -u):$(id -g)" --env HOME=/tmp --env npm_config_cache=/tmp/npm --env npm_config_update_notifier=false \
		--volume "$PWD/vendor/$package:/vendor/$package:ro" --volume "$work:/cli" --workdir /cli "$node_image" \
		npm install --omit=dev --omit=peer --no-audit --no-fund --no-progress --loglevel=error "/vendor/$package" >/dev/null || { rm -rf "$work"; fail "cannot install the command of $package"; }
	rm -rf "$cli"
	mv "$work" "$cli"
fi
exec "$node" "$cli/node_modules/@kntnt/konzilo/bin/konzilo.js" "$@"
KONZILO
	write_file "$SIGNING_KEY" 0644 root:root <<<"$IMAGE_SIGNING_KEY" || true
}

# server.env, of the answers, readable by the account alone, since Compose reads it and no
# container does, with the server's user the containers' is under user namespaces; a second run
# leaves it as it is.
server_settings() {
	if [ -f "$SETTINGS" ]; then return 0; fi
	{
		settings_text
		grep -q '^KONZILO_CONTAINER_UID=' <<<"$settings_given" || printf 'KONZILO_CONTAINER_UID=%s\n' "$(containers_user)"
	} | write_file "$SETTINGS" 0600 "$OWNER:$OWNER" || true
}

# Writes standard input to the secret `name`, readable by the containers' user and the account that
# owns the site alone.
secret_made() {
	local file
	file=$(mktemp)
	cat >"$file"
	install -m 0640 -o "$containers" -g "$OWNER" "$file" "$SECRETS/$1"
	rm -f "$file"
	changed=1
}

# Copies `from` to the secret `name`, where it is not there, readable by the containers' user alone,
# and the account that owns the site.
secret_from() {
	local from=$1 name=$2 mode=${3:-0640}
	[ -n "$from" ] && [ ! -f "$SECRETS/$name" ] || return 0
	install -m "$mode" -o "$containers" -g "$OWNER" "$from" "$SECRETS/$name"
	changed=1
}

# The secrets the settings name, each made where it is not there and copied where it is given:
# the instance's password, the backup's key, which is shown once, its SSH key and the SFTP server's
# key, the file of what reaches the destination, Forgejo's SMTP password, and the CA's roots.
secrets() {
	containers=$(containers_user)
	folder "$SECRETS" 0750 "$containers:$OWNER"
	if [ ! -f "$SECRETS/instance-password" ]; then
		head -c 24 /dev/urandom | base64 | tr -d '/+=' | secret_made instance-password
	fi
	secret_from "$smtp_password_file" forgejo-smtp-password
	if [ -n "$certificate_roots" ] && [ ! -f "$HOME_FOLDER/certificate-roots.pem" ]; then
		install -m 0644 -o root -g root "$certificate_roots" "$HOME_FOLDER/certificate-roots.pem"
		changed=1
	fi
	[ -n "$backup" ] && [ "$backup" != none ] || return 0
	secret_from "$backup_access" backup-1-access
	secret_from "$backup_key" backup-key
	if [ ! -f "$SECRETS/backup-key" ]; then
		head -c 32 /dev/urandom | base64 | secret_made backup-key
		shown_key=$(cat "$SECRETS/backup-key")
	fi
	case $backup in sftp:*) ;; *) return 0 ;; esac
	local host=${backup#sftp:}
	host=${host#*@}
	host=${host%%:*}
	secret_from "$backup_ssh_key" backup-ssh-key
	if [ ! -f "$SECRETS/backup-ssh-key" ]; then
		ssh-keygen -q -t ed25519 -N '' -C "backup@$public_host" -f "$SECRETS/backup-ssh-key"
		chown "$containers:$OWNER" "$SECRETS/backup-ssh-key" "$SECRETS/backup-ssh-key.pub"
		chmod 0640 "$SECRETS/backup-ssh-key"
		shown_ssh_key=1
		changed=1
	fi
	secret_from "$backup_known_hosts" backup-known-hosts 0644
	if [ ! -f "$SECRETS/backup-known-hosts" ]; then
		ssh-keyscan -q -t ed25519 "$host" 2>/dev/null | secret_made backup-known-hosts
		[ -s "$SECRETS/backup-known-hosts" ] || fail "$host answers with no SSH host key, which the backup checks it by"
		say "the SFTP server $host has the key below, which the backup now trusts alone; check it against what its provider says:"
		ssh-keygen -l -f "$SECRETS/backup-known-hosts" >&2
		changed=1
	fi
}

# The site, brought back from the newest backup at its destination, where --restore asks for it and
# the project holds nothing yet. A restore the line began is marked until it has finished, since one
# that failed leaves the site stopped, and half made where the purges made since the backup could
# not all be made again, so that it may hold what they took (ADR 0099): no later run starts it, and
# one with --restore restores it again, over what the restore left.
restore_site() {
	local name
	if [ -f "$restore_mark" ]; then
		[ "$restore" = 1 ] || fail "a restore begun here did not finish, so the site is not started, since it may hold what a purge took: once what it said is put right, run the line again with --restore, which restores it again"
		say "bringing the site back from its newest backup again, over what the restore begun before left"
		(cd "$SITE_FOLDER" && as_owner "$COMMAND" restore --replace) || fail "the restore failed, as said above, so the site is not started; once that is put right, run the line again with --restore"
	else
		[ "$restore" = 1 ] || return 0
		name=$(sed -n 's/^KONZILO_SITE=//p' "$SITE_FOLDER/.env")
		if docker volume inspect "${name}_forgejo-data" >/dev/null 2>&1; then return 0; fi
		touch "$restore_mark"
		say "bringing the site back from its newest backup"
		(cd "$SITE_FOLDER" && as_owner "$COMMAND" restore) || fail "the restore failed, as said above, so the site is not started; once that is put right, run the line again with --restore"
	fi
	rm -f "$restore_mark"
	changed=1
}

# Whether the site runs: a container of each of its services, each running, and healthy where it
# has a check, or done.
site_runs() {
	local services containers state
	services=$(cd "$SITE_FOLDER" && as_owner env COMPOSE_ENV_FILES=.env,server.env docker compose config --services 2>/dev/null | sort) || return 1
	containers=$(cd "$SITE_FOLDER" && as_owner env COMPOSE_ENV_FILES=.env,server.env docker compose ps --all --format '{{.Service}} {{.State}} {{.ExitCode}} {{.Health}}' 2>/dev/null) || return 1
	[ -n "$services" ] && [ "$services" = "$(printf '%s\n' "$containers" | awk '{ print $1 }' | sort)" ] || return 1
	while read -r state; do
		case $state in
		*' running 0 healthy' | *' running 0 ' | *' running 0' | *' exited 0'*) ;;
		*) return 1 ;;
		esac
	done <<<"$containers"
}

# The site, where it does not run, its images' signatures checked against the core's maintainers'
# key first, by `konzilo start`.
start_site() {
	if site_runs; then return 0; fi
	say "starting the site, once its images' signatures are checked"
	(cd "$SITE_FOLDER" && as_owner "$COMMAND" start) || fail "the site did not start, as said above; once it is fixed, run the line again"
	changed=1
}

# This server's public addresses, each `A <address>` or `AAAA <address>`.
addresses() {
	local four six
	four=$(ip -4 route get 192.0.2.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -n 1) || true
	six=$(ip -6 route get 2001:db8::1 2>/dev/null | sed -n 's/.* src \([0-9a-f:]*\).*/\1/p' | head -n 1) || true
	[ -z "$four" ] || printf 'A %s\n' "$four"
	[ -z "$six" ] || printf 'AAAA %s\n' "$six"
}

# What the person does now: the DNS records, the backup's key, once, and where the first Admin's
# mail went.
tell() {
	local redirects names name record
	redirects=$(sed -n 's/^KONZILO_REDIRECT_HOSTS=//p' "$SETTINGS" | tail -n 1)
	grep -q '^KONZILO_REDIRECT_HOSTS=' "$SETTINGS" || redirects="www.$(sed -n 's/^KONZILO_PUBLIC_HOST=//p' "$SETTINGS" | tail -n 1)"
	local site admin
	site=$(sed -n 's/^KONZILO_PUBLIC_HOST=//p' "$SETTINGS" | tail -n 1)
	admin=$(sed -n 's/^KONZILO_ADMIN_HOST=//p' "$SETTINGS" | tail -n 1)
	names="$site $redirects $admin git.$admin preview.$admin"
	printf '\nSet these records at the names'"'"' DNS provider, if they are not set: the certificates come once they lead here.\n'
	for name in $names; do
		addresses | while read -r record; do printf '  %-40s %-4s %s\n' "$name." "${record%% *}" "${record#* }"; done
	done
	if [ -n "${shown_key:-}" ]; then
		printf '\nThe backup'"'"'s key, which a restore needs beside server.env, shown this once:\n\n  %s\n\n' "$shown_key"
		printf 'Keep it apart from this server, such as in a password manager: without it no backup can be read.\n'
	fi
	if [ -n "${shown_ssh_key:-}" ]; then
		local account=${backup#sftp:}
		printf '\nLet the backup in at the SFTP server %s, as %s, by adding this key to that account'"'"'s ~/.ssh/authorized_keys:\n\n  %s\n' "${account#*@}" "${account%%@*}" "$(cat "$SECRETS/backup-ssh-key.pub")"
	fi
	printf '\nThe first Admin gets a link by mail to choose a password. If none comes, run in %s, as %s:\n  konzilo first-password %s\n' "$SITE_FOLDER" "$OWNER" "$(sed -n 's/^KONZILO_FIRST_ADMIN_USERNAME=//p' "$SETTINGS" | tail -n 1)"
	printf 'Update the site with: sudo -u %s -i sh -c '"'"'cd site && konzilo update'"'"'\n' "$OWNER"
}

main() {
	read_flags "$@"
	check_system
	if [ -f "$SETTINGS" ]; then
		say "$SETTINGS is there already: its settings stand, and the answers are not asked or used"
		# What the settings name, where the secrets are made from.
		backup=$(sed -n 's/^KONZILO_BACKUP_1=//p' "$SETTINGS" | tail -n 1)
		public_host=$(sed -n 's/^KONZILO_PUBLIC_HOST=//p' "$SETTINGS" | tail -n 1)
		backup=${backup:-none}
	else
		gather
	fi
	system_packages
	owner_account
	site_repository
	site_pins
	docker_engine
	firewall
	konzilo_command
	server_settings
	secrets
	restore_site
	start_site
	if [ "$changed" = 0 ]; then
		say "this server was prepared already, and nothing changed"
	else
		say "the site is installed in $SITE_FOLDER"
	fi
	tell
}

if [ "${KONZILO_INSTALL_SOURCED:-}" != 1 ]; then main "$@"; fi
