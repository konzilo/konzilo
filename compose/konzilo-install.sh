#!/usr/bin/env bash
# The line that installs a Konzilo site on a fresh Ubuntu 26.04 LTS server (ADR 0002, ADR 0005), run
# as root. Each release carries it signed by the core's maintainers' key, and the guide at the
# release's tag gives it with its SHA-256, compose/README.md, Installing a site by one line, which
# docs/agents/release.md writes at the release's commit.
#
# It prepares the server: Docker from Docker's own packages, at the version the site's core release
# names in its versions.env, with user namespaces, so that no container's user is one of the
# server's; a firewall that lets in SSH, at the ports sshd listens on, and 80 and 443 alone, for the
# server itself and for every port a container publishes; the system's unattended security updates;
# and the account `konzilo`, which owns the site and runs it. Then it clones the site repository into
# /srv/konzilo/site, asks for the site's names, the SMTP server, the first Admin and the backup's
# destination and level, writes server.env, makes the secrets in /srv/konzilo/secrets, checks the
# signatures of the core's images the site pins against the core's maintainers' key before any of
# them runs, brings the site back from its backup where it is asked to, starts the site, says which
# DNS records to set, and shows the backup's key once, or, where a run stops before its end, at the
# end of the next. compose/README.md says the rest.
#
# Each answer may be given as an option instead. ANSWERS and MORE below list the options once, for
# the parser, the help and the check of what is missing alike, and server.env is read as Compose
# reads it, by Compose itself (read_settings).

set -euo pipefail

# Where the server keeps the site, by the account that owns it, below KONZILO_INSTALL_ROOT where a
# test sources the line.
root=''
if [ "${KONZILO_INSTALL_SOURCED:-}" = 1 ]; then root=${KONZILO_INSTALL_ROOT:-}; fi
readonly OWNER=konzilo
readonly HOME_FOLDER=$root/srv/konzilo
readonly SITE_FOLDER=$HOME_FOLDER/site
readonly SECRETS=$HOME_FOLDER/secrets
readonly SETTINGS=$SITE_FOLDER/server.env
# The files Compose reads the site's settings from in its folder, the site's and then the server's,
# as COMPOSE_ENV_FILES names them.
readonly ENV_FILES=.env,server.env
readonly SIGNING_KEY=$root/etc/konzilo/image-signing-key.pub
readonly COMMAND=$root/usr/local/bin/konzilo
readonly FIREWALL=$root/usr/local/sbin/konzilo-firewall
# What the line made and has not yet shown, a file each, which the run that reaches its end shows.
readonly UNSHOWN=$root/var/lib/konzilo-install/unshown
# The mark `konzilo restore` leaves beside the site's folder while a restore has not finished
# (restore_site).
readonly RESTORE_MARK=$HOME_FOLDER/restore-unfinished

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

# A request the line cannot take, said as GNU says one, with where its help is.
usage_error() { fail "$1"$'\n'"Try 'bash konzilo-install.sh --help' for more information." 2; }

# Whether anything on the server was changed by this run.
changed=0

# The temporary files and folders of this run, a line each, which go when it ends, however it ends.
temporary=''
remove_temporary() {
	local path
	while IFS= read -r path; do
		[ -z "$path" ] || rm -rf -- "$path"
	done <<<"$temporary"
}
trap remove_temporary EXIT

# Makes a temporary file, or a folder with -d, which goes when the run ends, into `variable`.
temporary() {
	local made
	made=$(mktemp ${2:+"$2"}) || fail "cannot make a temporary file"
	temporary="$temporary$made"$'\n'
	printf -v "$1" '%s' "$made"
}

# --- The answers. ---

repository='' public_host='' admin_host='' certificate_email='' smtp='' mail_from=''
first_admin_username='' first_admin_name='' first_admin_email=''
backup='' backup_level='' backup_access='' backup_ssh_key='' backup_known_hosts='' backup_key=''
smtp_user='' smtp_password_file='' smtp_protocol='' certificate_ca='' certificate_roots=''
backup_times='' backup_keep='' settings_given='' restore=''

# The options, each `option|value|variable|what it gives`, the value empty where it takes none,
# and `\n` in what it gives where the help goes on below: the answers, each asked at a terminal
# where it is not given, then those given where they are needed.
readonly ANSWERS=(
	"--repository|<address>|repository|the site repository, as git clones it; by\nSSH, the key the line makes for the account\nkonzilo, which it shows, is to be added to\nthe repository as a read-only deploy key"
	"--public-host|<name>|public_host|the public site's name, such as example.org"
	"--admin-host|<name>|admin_host|the editor's, such as cms.example.org, with\nForgejo at git. and the live preview at\npreview. before it"
	"--certificate-email|<address>|certificate_email|the address the certificates' CA may write to"
	"--smtp|<host>[:<port>]|smtp|the SMTP server Forgejo sends its mail through,\nat its protocol's own port where none is given"
	"--mail-from|<address>|mail_from|the address Forgejo's mail comes from"
	"--first-admin-username|<name>|first_admin_username|the first Admin's username, whom the first\nstart invites by mail"
	"--first-admin-name|<name>|first_admin_name|the first Admin's full name"
	"--first-admin-email|<address>|first_admin_email|the first Admin's e-mail address, where the\nlink to choose a password goes"
	"--backup|<destination>|backup|the backup's destination, a restic repository\nas restic names one, such as\nsftp:<user>@<host>:<path> or\ns3:<host>/<bucket>, or none, which warns at\nevery start"
	"--backup-level|<level>|backup_level|basic, standard or extended, basic where none\nis given; one's own times and counts are set\nin server.env afterwards"
)
readonly MORE=(
	"--smtp-user|<name>|smtp_user|the username Forgejo signs in to the SMTP\nserver with"
	"--smtp-password-file|<file>|smtp_password_file|the file of its password"
	"--smtp-protocol|<protocol>|smtp_protocol|smtps, smtp+starttls or smtp; by the port where\nnone is given"
	"--backup-access|<file>|backup_access|the file of what reaches the destination,\nKEY=value lines, such as an S3 access key"
	"--backup-ssh-key|<file>|backup_ssh_key|the SSH key the backup signs in to an SFTP\ndestination by; where none is given, one is\nmade, whose public half is shown"
	"--backup-known-hosts|<file>|backup_known_hosts|the SFTP server's host key, as known_hosts\nholds it; where none is given, it is read from\nthe server, and its fingerprint shown"
	"--backup-key|<file>|backup_key|the backup's key, of a server whose backup it\nis; where none is given, one is made and shown"
	"--certificate-ca|<address>|certificate_ca|the ACME directory of a CA other than\nLet's Encrypt's"
	"--certificate-roots|<file>|certificate_roots|its root certificates, PEM, where the system\ndoes not trust it"
	"--setting|<KEY>=<value>|settings_given|any other setting of server.env, in place of\na line the answers give, as often as needed"
	"--restore||restore|bring the site back from the newest backup at\nits destination before its first start, on a\nnew server, given its --backup-key"
)
# Its own help, which read_options() takes before the rest, listed last.
readonly HELP="-h, --help|||print this help and exit"

# The help of the options `entries`, a line each, and lines below where it goes on.
options_help() {
	local entry option value variable what line first
	for entry in "$@"; do
		IFS='|' read -r option value variable what <<<"$entry"
		first="$option${value:+ $value}"
		while IFS= read -r line; do
			printf '  %-29s  %s\n' "$first" "$line"
			first=''
		done < <(printf '%b\n' "$what")
	done
}

usage() {
	cat <<'USAGE'
Usage: sudo bash konzilo-install.sh [OPTION]...
Prepare this fresh Ubuntu 26.04 LTS server and install a Konzilo site on it:
Docker with user namespaces, a firewall, unattended security updates, the
account konzilo, the site repository in /srv/konzilo/site, its settings in
server.env there, its secrets in /srv/konzilo/secrets, and its start, once the
signatures of the core's images check. Then say which DNS records to set, and
show the backup's key once.

At a terminal, it asks for each answer not given as an option; with no
terminal, each is given, and it names each that is missing.

The answers:
USAGE
	options_help "${ANSWERS[@]}"
	printf '\nWhere they are needed:\n'
	options_help "${MORE[@]}"
	printf '\n'
	options_help "$HELP"
	cat <<'USAGE'

Once server.env is written, its settings stand, and no run asks for them
again: a second run changes nothing, and one that stopped goes on, run again,
where it stopped, asking for one thing alone, the SMTP server's password, where
it stopped before it kept it.

Exit status: 0 where the site is installed and runs, 1 where something failed,
as said, and 2 where the options cannot be taken.
USAGE
}

# The entry of the option `option` among ANSWERS and MORE, or none.
option_entry() {
	local entry
	for entry in "${ANSWERS[@]}" "${MORE[@]}"; do
		if [ "${entry%%|*}" = "$1" ]; then
			printf '%s\n' "$entry"
			return 0
		fi
	done
	return 1
}

# Reads the options in "$@" into the answers, refusing one it does not know.
read_options() {
	local given option value entry takes variable
	while [ $# -gt 0 ]; do
		given=$1
		shift
		case $given in
		-h | --help)
			usage
			exit 0
			;;
		--*=*) option=${given%%=*} ;;
		--*) option=$given ;;
		*) usage_error "unknown argument '$given'" ;;
		esac
		entry=$(option_entry "$option") || usage_error "unknown option '$option'"
		IFS='|' read -r _ takes variable _ <<<"$entry"
		if [ -z "$takes" ]; then
			[ "$given" = "$option" ] || usage_error "$option takes no value"
			printf -v "$variable" '%s' 1
			continue
		fi
		if [ "$given" = "$option" ]; then
			[ $# -ge 1 ] || usage_error "$option needs a value"
			value=$1
			shift
		else
			value=${given#*=}
		fi
		case $option in
		--backup-level)
			case $value in
			basic | standard | extended) ;;
			custom) fail "--backup-level takes basic, standard or extended; one's own times and counts are set in server.env afterwards, as KONZILO_BACKUP_TIMES and KONZILO_BACKUP_KEEP (compose/README.md, The backup's settings)" 2 ;;
			*) fail "--backup-level takes basic, standard or extended, not $value" 2 ;;
			esac
			;;
		--setting)
			grep -Eq '^[A-Z][A-Z0-9_]*=' <<<"$value" || fail "--setting takes KEY=value: $value" 2
			settings_given="$settings_given$value"$'\n'
			continue
			;;
		esac
		printf -v "$variable" '%s' "$value"
	done
}

# Refuses --restore without the backup's key, given or kept by a run before, since a key made anew
# reads no backup.
restore_key() {
	[ "$restore" = 1 ] && [ -z "$backup_key" ] && [ ! -f "$SECRETS/backup-key" ] || return 0
	usage_error "--restore reads the backup by the backup's key of the server whose backup it is: give it as --backup-key <file>"
}

# The files the options give that the line keeps among the secrets, each `option|variable|secret`.
readonly KEPT_FILES=(
	"--smtp-password-file|smtp_password_file|forgejo-smtp-password"
	"--backup-access|backup_access|backup-1-access"
	"--backup-key|backup_key|backup-key"
	"--backup-ssh-key|backup_ssh_key|backup-ssh-key"
	"--backup-known-hosts|backup_known_hosts|backup-known-hosts"
)

# Refuses, before it changes anything, a file an option gives that is not there, or, in a run with
# no --restore, that differs from the one this server keeps in its place: such a run keeps what the
# server has, and would leave what it is given unused. A restore puts it in place of the kept one
# (secret_from), since it reads the backup by what it is given.
kept_files() {
	local entry option variable name
	for entry in "${KEPT_FILES[@]}"; do
		IFS='|' read -r option variable name <<<"$entry"
		[ -n "${!variable}" ] || continue
		[ -r "${!variable}" ] || usage_error "$option names a file that is not there: ${!variable}"
		if [ "$restore" != 1 ] && [ -f "$SECRETS/$name" ] && ! cmp -s "${!variable}" "$SECRETS/$name"; then
			usage_error "$option names ${!variable}, which differs from $SECRETS/$name, the one this server keeps: a run without --restore keeps what the server has, so leave $option out, or put the new one in that file's place by hand"
		fi
	done
}

# Whether the line may ask: a terminal on its standard input.
interactive() { [ "${KONZILO_INSTALL_ASK:-}" = 1 ] || [ -t 0 ]; }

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

# Asks for a password, unseen, where the line may ask and none is given, into a file of the run's
# own, which goes when the run ends; an empty answer gives none, which the question offers, unless
# `needed` is 1.
ask_secret_file() {
	local variable=$1 question=$2 needed=${3:-0} answer file
	[ -z "${!variable}" ] || return 0
	interactive || return 0
	if [ "$needed" = 1 ]; then
		read -r -s -p "$question: " answer || true
	else
		read -r -s -p "$question (empty for none): " answer || true
	fi
	printf '\n' >&2
	[ -n "$answer" ] || return 0
	temporary file
	printf '%s\n' "$answer" >"$file"
	printf -v "$variable" '%s' "$file"
}

# The backup's level: `basic` where no option names one and nothing may be asked; asked otherwise,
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

# Asks for what is not given, where it may, and refuses, naming each option, what is still missing.
gather() {
	ask repository 'The site repository, as git clones it'
	ask public_host 'The public site'"'"'s name, such as example.org'
	ask admin_host 'The editor'"'"'s name, with Forgejo at git. and the live preview at preview. before it' "${public_host:+cms.$public_host}"
	ask certificate_email 'An address the certificates'"'"' CA may write to'
	ask smtp 'The SMTP server Forgejo sends its mail through, <host>[:<port>]'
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

	# Each answer but the level, which has its own where none is given.
	local missing='' entry option variable
	for entry in "${ANSWERS[@]}"; do
		IFS='|' read -r option _ variable _ <<<"$entry"
		[ "$variable" = backup_level ] || [ -n "${!variable}" ] || missing="$missing $option"
	done
	[ -z "$missing" ] || fail "with no terminal, every answer is an option, and these are missing:$missing" 2
	check_answers
}

# Refuses an answer the site would refuse, naming its option, before anything is changed.
check_answers() {
	local name='^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'
	grep -Eq "$name" <<<"$public_host" || fail "--public-host is a name, such as example.org, not $public_host" 2
	grep -Eq "$name" <<<"$admin_host" || fail "--admin-host is a name, such as cms.example.org, not $admin_host" 2
	[ "$admin_host" != "$public_host" ] || fail "--admin-host is another name than the public host's" 2
	grep -Eq '^[A-Za-z0-9.-]+(:[0-9]+)?$' <<<"$smtp" || fail "--smtp is a host and, where it is not its protocol's own, a port, such as smtp.example.net:587, not $smtp" 2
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

# Writes standard input to `path`, with `mode` and `owner`, where it differs from what is there,
# whole or not at all, and returns 1 where it was so already. Its callers run it in an `if`, or
# after `||` or `&&`, where a failed step would not end the line by itself, so each step is
# checked here. It is never the end of a pipeline, which would run it in a shell of its own.
write_file() {
	local path=$1 mode=$2 owner=$3 new
	temporary new
	cat >"$new" || fail "cannot write $path"
	if [ -f "$path" ] && cmp -s "$new" "$path" && holds "$path" "$mode" "$owner"; then return 1; fi
	if ! install -D -m "$mode" -o "${owner%%:*}" -g "${owner#*:}" "$new" "$path.new" || ! mv -f "$path.new" "$path"; then
		rm -f "$path.new"
		fail "cannot write $path"
	fi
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

# The account that owns the site and runs it, whose login shell has Compose read server.env after
# .env, in ~/.profile, which a login shell reads with a terminal or without one, as
# `sudo -u konzilo -i` starts it.
owner_account() {
	if ! id "$OWNER" >/dev/null 2>&1; then
		say "making the account $OWNER, which owns the site"
		useradd --system --create-home --home-dir "$HOME_FOLDER" --shell /bin/bash --user-group "$OWNER"
		changed=1
	fi
	folder "$HOME_FOLDER" 0755 "$OWNER:$OWNER"
	if ! grep -qxF "export COMPOSE_ENV_FILES=$ENV_FILES" "$HOME_FOLDER/.profile" 2>/dev/null; then
		{
			printf '\n# The site'"'"'s settings, then the server'"'"'s, for docker compose in %s.\n' "$SITE_FOLDER"
			printf 'export COMPOSE_ENV_FILES=%s\n' "$ENV_FILES"
		} >>"$HOME_FOLDER/.profile"
		chown "$OWNER:$OWNER" "$HOME_FOLDER/.profile"
		changed=1
	fi
}

as_owner() { runuser -u "$OWNER" -- env HOME="$HOME_FOLDER" "$@"; }

# Compose in the site's folder, as the account that owns it, reading the server's settings after
# the site's.
site_compose() { (cd "$SITE_FOLDER" && as_owner env COMPOSE_ENV_FILES="$ENV_FILES" docker compose "$@"); }

# The host of the site repository, where it is reached by SSH.
repository_host() {
	local address=${repository#ssh://}
	address=${address#*@}
	printf '%s\n' "${address%%[:/]*}"
}

# The fingerprints of the keys in the known_hosts file `file`, a line each, `SHA256:… (TYPE)`.
host_keys() {
	[ -s "$1" ] || return 0
	ssh-keygen -l -f "$1" 2>/dev/null | awk '{ print $2, $NF }'
}

# Says that `server` has the host keys whose fingerprints are `fingerprints`, a line each, as
# host_keys() gives them, which `who` now trusts alone for it, to be checked.
trusted_keys() {
	say "$1 has the key below, which $2 now trusts alone for it; check it against what its provider says:"
	printf '  %s\n' "${3//$'\n'/$'\n'  }" >&2
}

# Shows the keys of the site repository's server that the account took for it by this run's clone,
# those of `known`, a known_hosts file, not among `before`, its fingerprints before the clone, so
# that each is checked as the SFTP server's is.
accepted_keys() {
	local known=$1 before=$2 added
	added=$(host_keys "$known" | grep -vxF -f <(printf '%s\n' "$before") || true)
	[ -n "$added" ] || return 0
	trusted_keys "the site repository's server $(repository_host)" "$OWNER" "$added"
}

# The site repository, cloned by the account that owns it; by SSH, with a key of the account's own,
# shown, which the repository is to let in as a read-only deploy key, the server's host key taken
# at the first connection, and its fingerprint shown.
site_repository() {
	if [ -d "$SITE_FOLDER/.git" ]; then return 0; fi
	local known=$HOME_FOLDER/.ssh/known_hosts before=''
	case $repository in
	http://* | https://* | file://* | /*) ;;
	*)
		if [ ! -f "$HOME_FOLDER/.ssh/id_ed25519" ]; then
			folder "$HOME_FOLDER/.ssh" 0700 "$OWNER:$OWNER"
			as_owner ssh-keygen -q -t ed25519 -N '' -C "$OWNER@$(hostname)" -f "$HOME_FOLDER/.ssh/id_ed25519"
			changed=1
		fi
		as_owner git config --global core.sshCommand 'ssh -o StrictHostKeyChecking=accept-new'
		before=$(host_keys "$known")
		;;
	esac
	say "cloning $repository into $SITE_FOLDER"
	if ! as_owner git clone --quiet "$repository" "$SITE_FOLDER"; then
		accepted_keys "$known" "$before"
		if [ -f "$HOME_FOLDER/.ssh/id_ed25519.pub" ]; then
			say "the repository did not let $OWNER in. Add this key to it as a read-only deploy key, and run the line again:"
			cat "$HOME_FOLDER/.ssh/id_ed25519.pub"
		fi
		fail "cannot clone $repository"
	fi
	accepted_keys "$known" "$before"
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

# Whether the file `file` holds Docker's key alone: one key, whose fingerprint is Docker's.
only_docker_key() {
	local keys listed
	temporary keys -d
	listed=$(GNUPGHOME=$keys gpg --batch --show-keys --with-colons "$1" 2>/dev/null) || return 1
	[ "$(awk -F: '$1 == "pub" { keys++; next_fingerprint = 1; next } $1 == "fpr" && next_fingerprint { print $10; next_fingerprint = 0 } END { if (keys != 1) print "and others" }' <<<"$listed")" = "$DOCKER_REPOSITORY_KEY" ]
}

# The key apt checks Docker's packages by, which holds Docker's key alone, checked at every run, and
# fetched again where it holds another.
docker_key() {
	local file=$root/etc/apt/keyrings/docker.asc new
	if [ -f "$file" ] && only_docker_key "$file"; then return 0; fi
	[ ! -f "$file" ] || say "$file holds another key than Docker's, $DOCKER_REPOSITORY_KEY, or more; fetching Docker's again"
	temporary new
	curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o "$new" || fail "cannot fetch Docker's key from download.docker.com"
	only_docker_key "$new" || fail "the key at download.docker.com is not Docker's alone, $DOCKER_REPOSITORY_KEY"
	write_file "$file" 0644 root:root <"$new" || true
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
	docker_key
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

# The ports sshd listens on, apart by commas: those its configuration names, by `sshd -T`, each
# ListenAddress's among them; those systemd listens on for it, where ssh.socket starts it, which a
# drop-in of its own may name; and those it listens on now, which a configuration changed since it
# started may no longer name. Where it cannot tell, the line stops, and the firewall stays as it
# was, since a port guessed could shut SSH out.
ssh_ports() {
	local config listening socket='' ports
	local refused="The firewall is left as it was; once"
	config=$(sshd -T 2>&1) || fail "cannot tell which ports sshd listens on, since sshd -T, which reads its configuration, failed: ${config##*$'\n'}. $refused sshd -T reads it, run the line again"
	listening=$(ss -H -t -l -n -p 2>&1) || fail "cannot tell which ports sshd listens on, since ss, which lists what listens, failed: ${listening##*$'\n'}. $refused ss lists it, run the line again"
	if systemctl is-active --quiet ssh.socket; then
		socket=$(systemctl show --property=Listen --value ssh.socket 2>&1) || fail "cannot tell which ports systemd listens on for sshd, since systemctl failed: ${socket##*$'\n'}. $refused systemctl reads ssh.socket, run the line again"
	fi
	ports=$({
		awk '$1 == "port" { print $2 } $1 == "listenaddress" { sub(/.*:/, "", $2); print $2 }' <<<"$config"
		sed -n 's/.*:\([0-9][0-9]*\) (Stream)$/\1/p' <<<"$socket"
		awk '/users:\(\("sshd",/ { sub(/.*:/, "", $4); print $4 }' <<<"$listening"
	} | awk '/^[0-9]+$/' | sort -n -u | paste -s -d, -)
	[ -n "$ports" ] || fail "cannot tell which ports sshd listens on: neither its configuration, by sshd -T, nor ssh.socket, nor what listens names one. The firewall is left as it was"
	printf '%s\n' "$ports"
}

# The firewall's script, which lets in SSH at the ports `ports`, which sshd listens on.
firewall_script() {
	printf '#!/bin/sh\n'
	printf '# Konzilo'"'"'s firewall, which konzilo-install.sh wrote: SSH, at the ports sshd listened on as it\n'
	printf '# ran, 80 and 443 alone, and 443 over UDP, for this server and for each port a container\n'
	printf '# publishes, which Docker'"'"'s own rules would let in; and, to the server itself, ICMP and\n'
	printf '# DHCP'"'"'s answers, which keep its addresses.\n'
	printf 'ssh=%s\n' "$1"
	cat <<'RULES'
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
	$tables -w -A KONZILO-INPUT -p tcp -m multiport --dports "$ssh,80,443" -j RETURN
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
}

# The firewall: SSH, at the ports sshd listens on, which a later run takes up where they changed,
# 80 and 443 alone, and 443 over UDP for HTTP/3, for the server itself and for every port a
# container publishes, by chains of its own that INPUT and DOCKER-USER jump to, set again at each
# boot before Docker starts, and kept when Docker starts again.
firewall() {
	local ports
	ports=$(ssh_ports)
	write_file "$FIREWALL" 0755 root:root < <(firewall_script "$ports") || true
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
# from that release's package in its vendor/, with the dependencies that release's lock pins by
# their integrity, and Node from the image that release pins, each fetched into the account's cache
# the first time it is needed.
konzilo_command() {
	write_file "$COMMAND" 0755 root:root <<'KONZILO' || true
#!/bin/bash
# `konzilo`, as konzilo-install.sh installs it: the command of the core release the site in the
# folder it runs in pins, from that release's package in the site's vendor/, with the dependencies
# the release's lock in vendor/konzilo/ names, each checked against the integrity the lock gives
# and none of their install scripts run, by Node from the image the release pins by its digest,
# each fetched into the account's cache the first time.
set -euo pipefail
fail() {
	printf 'konzilo: %s\n' "$1" >&2
	exit 1
}
[ -f vendor/konzilo/scripts/versions ] || fail "run it in the site's folder, /srv/konzilo/site, as konzilo: sudo -u konzilo -i, then cd site"
pin() { sh vendor/konzilo/scripts/versions "$1"; }
packages=(vendor/kntnt-konzilo-*.tgz)
[ "${#packages[@]}" = 1 ] && [ -f "${packages[0]}" ] || fail "the site's vendor/ holds no one package of the core, kntnt-konzilo-<version>.tgz"
package=${packages[0]}
lock=vendor/konzilo/package-lock.json
[ -f "$lock" ] || fail "the core release the site pins holds no lock of its dependencies, $lock"
release=$(pin NODE_RELEASE)
node_image="node:$release-bookworm-slim@sha256:$(pin NODE_DIGEST)"
cache=${XDG_CACHE_HOME:-$HOME/.cache}/konzilo
node=$cache/node/$release/node
cli=$cache/cli/$(cat "$package" "$lock" | sha256sum | cut -c1-16)
work=''
trap '[ -z "$work" ] || rm -rf "$work"' EXIT
if [ ! -x "$node" ]; then
	mkdir -p "$cache/node"
	work=$(mktemp -d "$cache/node/.new-XXXXXX")
	name=konzilo-node-$$
	docker create --quiet --name "$name" "$node_image" >/dev/null
	docker cp "$name:/usr/local/bin/node" "$work/node" >/dev/null || { docker rm "$name" >/dev/null; fail "cannot take Node from $node_image"; }
	docker rm "$name" >/dev/null
	rm -rf "${node%/node}"
	mv "$work" "${node%/node}"
	work=''
fi
if [ ! -f "$cli/node_modules/@kntnt/konzilo/package.json" ]; then
	mkdir -p "$cache/cli"
	work=$(mktemp -d "$cache/cli/.new-XXXXXX")
	tar -x -z -f "$package" -C "$work" --strip-components=1 package/package.json || fail "cannot read $package"
	cp "$lock" "$work/package-lock.json"
	docker run --rm --userns host --user "$(id -u):$(id -g)" --env HOME=/tmp --env npm_config_cache=/tmp/npm --env npm_config_update_notifier=false \
		--volume "$work:/cli" --workdir /cli "$node_image" \
		npm ci --omit=dev --omit=peer --ignore-scripts --no-audit --no-fund --no-progress --loglevel=error >/dev/null || fail "cannot install the dependencies of $package by $lock"
	mkdir -p "$work/node_modules/@kntnt/konzilo"
	tar -x -z -f "$package" -C "$work/node_modules/@kntnt/konzilo" --strip-components=1 || fail "cannot unpack $package"
	rm -rf "$cli"
	mv "$work" "$cli"
	work=''
fi
trap - EXIT
exec "$node" "$cli/node_modules/@kntnt/konzilo/bin/konzilo.js" "$@"
KONZILO
	write_file "$SIGNING_KEY" 0644 root:root <<<"$IMAGE_SIGNING_KEY" || true
}

# server.env, of the answers, readable by the account alone, since Compose reads it and no
# container does, with the server's user the containers' is under user namespaces, written whole
# or not at all; a second run leaves it as it is.
server_settings() {
	[ ! -f "$SETTINGS" ] || return 0
	local text uid
	text=$(settings_text) || exit 1
	if ! grep -q '^KONZILO_CONTAINER_UID=' <<<"$settings_given"; then
		uid=$(containers_user) || exit 1
		text="$text"$'\n'"KONZILO_CONTAINER_UID=$uid"
	fi
	write_file "$SETTINGS" 0600 "$OWNER:$OWNER" <<<"$text" || true
}

# The settings as Compose reads them in the site's folder, server.env after .env, by Compose itself,
# KEY=value a line, read once, after server.env is written.
settings_read=''
read_settings() {
	settings_read=$(site_compose config --environment) ||
		fail "Compose cannot read the site's settings in $SITE_FOLDER, as it says above"
}

# The value of the setting `key`, as read_settings() read it, empty where it is not set.
setting() { awk -v key="$1=" 'index($0, key) == 1 { value = substr($0, length(key) + 1) } END { print value }' <<<"$settings_read"; }

# Whether the setting `key` is set, empty or not.
setting_set() { grep -q "^$1=" <<<"$settings_read"; }

# Writes standard input to the secret `name`, readable by the containers' user and the account that
# owns the site alone.
secret_made() {
	local file
	temporary file
	cat >"$file" || fail "cannot write the secret $1"
	install -m 0640 -o "$containers" -g "$OWNER" "$file" "$SECRETS/$1" || fail "cannot write the secret $1 into $SECRETS"
	changed=1
}

# Copies `from` to the secret `name`, readable by the containers' user alone, and the account that
# owns the site, where it is not there; and in a run with --restore where the one there differs from
# it, saying so, since a restore reads the backup by what it is given, and a run before may have
# been given the wrong one, the public half of a key the line made and its mark to be shown going
# with it. Any other run keeps the one there, and kept_files() refused one that differs.
secret_from() {
	local from=$1 name=$2 mode=${3:-0640}
	[ -n "$from" ] || return 0
	if [ -f "$SECRETS/$name" ]; then
		[ "$restore" = 1 ] && ! cmp -s "$from" "$SECRETS/$name" || return 0
		say "putting $from in place of $SECRETS/$name, which differs from it, since a restore reads the backup by what it is given"
		rm -f "$SECRETS/$name.pub" "$UNSHOWN/$name"
	fi
	install -m "$mode" -o "$containers" -g "$OWNER" "$from" "$SECRETS/$name" || fail "cannot copy $from into $SECRETS"
	changed=1
}

# Forgejo's SMTP password, copied from the file given, among the secrets, where server.env names it
# there: a password typed at a terminal lives in a file of the run's own alone until then, so where
# a run stopped between writing server.env and keeping it, the next asks for it again, or names the
# option that gives it.
smtp_password() {
	local file=$SECRETS/forgejo-smtp-password
	if [ -z "$smtp_password_file" ] && [ ! -f "$file" ] && [ "$(setting KONZILO_FORGEJO_SMTP_PASSWORD_FILE)" = "$file" ]; then
		if ! interactive; then
			fail "server.env names Forgejo's SMTP password in $file, which no run has kept: give it by --smtp-password-file <file>, or run the line at a terminal, which asks for it"
		fi
		ask_secret_file smtp_password_file "The SMTP server's password, which server.env names and no run has kept" 1
		[ -n "$smtp_password_file" ] || fail "no password was typed for the SMTP server, which server.env names in $file and no run has kept: run the line again, and type it"
	fi
	secret_from "$smtp_password_file" forgejo-smtp-password
}

# Marks `what` made and not yet shown, which tell() shows, at the end of this run or of the next to
# reach it.
unshown() {
	if ! mkdir -p "$UNSHOWN" || ! chmod 0700 "$UNSHOWN" || ! : >"$UNSHOWN/$1"; then fail "cannot mark the $1 to be shown in $UNSHOWN"; fi
}

# The secrets the settings name, each made where it is not there and copied where it is given:
# the instance's password, the backup's key, which is shown once, its SSH key and the SFTP server's
# key, the file of what reaches the destination, Forgejo's SMTP password, and the CA's roots.
secrets() {
	containers=$(containers_user) || exit 1
	folder "$SECRETS" 0750 "$containers:$OWNER"
	local made
	if [ ! -f "$SECRETS/instance-password" ]; then
		made=$(head -c 24 /dev/urandom | base64 | tr -d '/+=')
		secret_made instance-password <<<"$made"
	fi
	smtp_password
	if [ -n "$certificate_roots" ] && [ ! -f "$HOME_FOLDER/certificate-roots.pem" ]; then
		install -m 0644 -o root -g root "$certificate_roots" "$HOME_FOLDER/certificate-roots.pem"
		changed=1
	fi
	local destination
	destination=$(setting KONZILO_BACKUP_1)
	[ -n "$destination" ] || return 0
	secret_from "$backup_access" backup-1-access
	secret_from "$backup_key" backup-key
	if [ ! -f "$SECRETS/backup-key" ]; then
		unshown backup-key
		made=$(head -c 32 /dev/urandom | base64)
		secret_made backup-key <<<"$made"
	fi
	case $destination in sftp:*) ;; *) return 0 ;; esac
	local host=${destination#sftp:}
	host=${host#*@}
	host=${host%%:*}
	secret_from "$backup_ssh_key" backup-ssh-key
	if [ ! -f "$SECRETS/backup-ssh-key" ]; then
		unshown backup-ssh-key
		ssh-keygen -q -t ed25519 -N '' -C "backup@$(setting KONZILO_PUBLIC_HOST)" -f "$SECRETS/backup-ssh-key"
		chown "$containers:$OWNER" "$SECRETS/backup-ssh-key" "$SECRETS/backup-ssh-key.pub"
		chmod 0640 "$SECRETS/backup-ssh-key"
		changed=1
	fi
	secret_from "$backup_known_hosts" backup-known-hosts 0644
	if [ ! -f "$SECRETS/backup-known-hosts" ]; then
		made=$(ssh-keyscan -q -t ed25519 "$host" 2>/dev/null) || true
		[ -n "$made" ] || fail "$host answers with no SSH host key, which the backup checks it by"
		secret_made backup-known-hosts <<<"$made"
		trusted_keys "the SFTP server $host" 'the backup' "$(host_keys "$SECRETS/backup-known-hosts")"
	fi
}

# The site, brought back from the newest backup at its destination, where --restore asks for it and
# the project holds nothing yet, by `konzilo restore`, which checks the signatures of the core's
# images the site pins before it runs any of them, and marks a restore on a server until it has
# finished, RESTORE_MARK, since one that failed leaves the site stopped, and half made where the
# purges made since the backup could not all be made again, so that it may hold what they took
# (ADR 0099): while the mark is there, no run of the line starts the site, nor `konzilo start` or
# `konzilo update`, and a run with --restore restores it again, over what the restore left.
restore_site() {
	if [ -f "$RESTORE_MARK" ]; then
		[ "$restore" = 1 ] || fail "a restore begun on this server did not finish, so the site is not started, since it may hold what a purge made since the backup took. Run the line again with --restore, which restores it again over what that one left; or, where the site was brought back otherwise since, such as by konzilo import, remove $RESTORE_MARK and run the line again"
		let_in_first
		say "bringing the site back from its newest backup again, over what the restore begun before left, once its images' signatures are checked"
		(cd "$SITE_FOLDER" && as_owner "$COMMAND" restore --replace) || fail "the restore failed, as said above, so the site is not started; once that is put right, run the line again with --restore"
	else
		[ "$restore" = 1 ] || return 0
		local volume
		volume="$(setting KONZILO_SITE)_forgejo-data"
		if docker volume inspect "$volume" >/dev/null 2>&1; then
			say "the site's Forgejo volume, $volume, is there already, so --restore brings nothing back, and the site starts with what it holds. To bring it back from its newest backup over that, run konzilo restore --replace in $SITE_FOLDER, as $OWNER, which removes what the site holds first"
			return 0
		fi
		let_in_first
		say "bringing the site back from its newest backup, once its images' signatures are checked"
		(cd "$SITE_FOLDER" && as_owner "$COMMAND" restore) || fail "the restore failed, as said above, so the site is not started; once that is put right, run the line again with --restore"
	fi
	changed=1
}

# The public half of the SSH key the line made for an SFTP destination, where it has not shown it,
# shown before a restore, which signs in by it: the SFTP server lets in no key before its owner adds
# it, so the run stops there, and the next, once it is let in, restores.
let_in_first() {
	[ -f "$UNSHOWN/backup-ssh-key" ] || return 0
	show_ssh_key
	fail "the restore signs in to the SFTP server by the key above, which it does not let in yet: let it in, and run the line again with --restore"
}

# Whether the site runs: a container of each of its services, each running, and healthy where it
# has a check, or done.
site_runs() {
	local services containers state
	services=$(site_compose config --services 2>/dev/null | sort) || return 1
	containers=$(site_compose ps --all --format '{{.Service}} {{.State}} {{.ExitCode}} {{.Health}}' 2>/dev/null) || return 1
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

# The public half of the backup's SSH key, with where to let it in, shown once.
show_ssh_key() {
	local account
	account=$(setting KONZILO_BACKUP_1)
	account=${account#sftp:}
	account=${account%%:*}
	printf '\nLet the backup in at the SFTP server %s, as %s, by adding this key to that account'"'"'s ~/.ssh/authorized_keys:\n\n  %s\n' "${account#*@}" "${account%%@*}" "$(cat "$SECRETS/backup-ssh-key.pub")"
	rm -f "$UNSHOWN/backup-ssh-key"
}

# What the person does now: the DNS records; what the line made and has not shown yet, the backup's
# key and its SSH key's public half, each shown once, by this run or, where one stopped before its
# end, by the next; and where the first Admin's mail went.
tell() {
	local site admin redirects name record
	site=$(setting KONZILO_PUBLIC_HOST)
	admin=$(setting KONZILO_ADMIN_HOST)
	if setting_set KONZILO_REDIRECT_HOSTS; then redirects=$(setting KONZILO_REDIRECT_HOSTS); else redirects="www.$site"; fi
	printf '\nSet these records at the names'"'"' DNS provider, if they are not set: the certificates come once they lead here.\n'
	for name in $site $redirects $admin "git.$admin" "preview.$admin"; do
		addresses | while read -r record; do printf '  %-40s %-4s %s\n' "$name." "${record%% *}" "${record#* }"; done
	done
	if [ -f "$UNSHOWN/backup-key" ]; then
		printf '\nThe backup'"'"'s key, which a restore needs beside server.env, shown this once:\n\n  %s\n\n' "$(cat "$SECRETS/backup-key")"
		printf 'Keep it apart from this server, such as in a password manager: without it no backup can be read.\n'
		rm -f "$UNSHOWN/backup-key"
	fi
	if [ -f "$UNSHOWN/backup-ssh-key" ]; then show_ssh_key; fi
	printf '\nThe first Admin gets a link by mail to choose a password. If none comes, run in %s, as %s:\n  konzilo first-password %s\n' "$SITE_FOLDER" "$OWNER" "$(setting KONZILO_FIRST_ADMIN_USERNAME)"
	printf 'Update the site with: sudo -u %s -i sh -c '"'"'cd site && konzilo update'"'"'\n' "$OWNER"
}

main() {
	read_options "$@"
	check_system
	restore_key
	kept_files
	if [ -f "$SETTINGS" ]; then
		say "$SETTINGS is there already: its settings stand, and the answers are not asked or used"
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
	read_settings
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
