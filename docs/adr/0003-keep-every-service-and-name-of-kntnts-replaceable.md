# ADR 0003: Keep every service and name of Kntnt's replaceable

**Date:** 2026-11-01, amended 2026-11-12, 2026-11-26 and 2026-11-30 · **Status:** Accepted, settled by Thomas on 2026-11-01: services and domains specific to Kntnt are replaceable, and the core runs without them, as a stated principle, because Konzilo may become open source. Settled on 2026-11-12, when the forms' submissions were first mailed, as technical choices Thomas may veto: the mail adapter, `none` until an Admin chooses SMTP, is chosen with its settings by an Admin on the editor's *Mail* page and kept in the service's data, beside each form's recipients, rather than in a settings file in Git, since its password is a secret and its recipients are where visitors' messages go (ADR 0044); SMTP is spoken with Node's own sockets, by STARTTLS, which is never left out where it was chosen, by TLS from the first byte, or by neither, for a relay in the same network, with a password sent only encrypted and the server's certificate checked; a local copy writes each mail to the service's log, as it would have been sent, and sends none, by `KONZILO_MAIL_TO_LOG` in Compose, on by default and turned off by a server, whichever adapter an Admin chooses; the password kept is for the server, the port and the username it was given with alone, and asked for again where any of them changes, so that it never signs in to another server; and a mail that could not be sent is said on the *Mail* page by its kind, with the server's reply, its code and its text, and nothing else of the server's or of Node's. Settled on 2026-11-30, when Forgejo's own mail was built for the *Users* page ([ADR 0008](0008-give-customers-three-roles-admin-editor-and-reviewer.md)), as technical choices Thomas may veto: Forgejo's mailer is on in Compose by default and writes each mail to Forgejo's log, by its `dummy` protocol and a log writer of its own that takes nothing but the mail, so that the rest of its log stays at warnings; a server names the protocol, the SMTP server, its port, its username and the sender by Compose's settings `KONZILO_FORGEJO_MAIL_PROTOCOL`, `KONZILO_FORGEJO_SMTP_ADDR`, `KONZILO_FORGEJO_SMTP_PORT`, `KONZILO_FORGEJO_SMTP_USER` and `KONZILO_FORGEJO_MAIL_FROM`, and the password by a file, `KONZILO_FORGEJO_SMTP_PASSWORD_FILE`, which Forgejo is given as a secret, a local copy's an empty file of the core's; `KONZILO_FORGEJO_MAIL=false` turns it off; and whether Forgejo can send mail is read from its own page of a forgotten password, which shows its form only where it can, since its API says nothing of its mailer.

## Decision

Nothing in the core may require a service or a name that only Kntnt has. Each concern is an adapter chosen in settings, and each can be switched off.

| Concern | Kntnt's choice | Without it |
|---|---|---|
| DNS | ClouDNS | Records are set by hand; the command says which |
| Mail, Forgejo's too | Postmark | SMTP, or none: a form keeps its submissions, and resets are done by command |
| Monitoring | NodePing | No checks, and `status` still answers |
| Off-site backup | Storage Box through restic | Any restic target, or none, with a warning |
| Core and code access | GitHub App | Public packages, or a token |
| Hosts | `konzilo.app`, `konzilo.net` | Any domains, from settings, with `/konzilo` as a redirect to the admin host |
| Search | Typesense | Optional |

- No code path in the core may test for a Kntnt name, and no default may point at one.
- DNS, monitoring and the GitHub App belong to the hosting layer. Backups and hosts are the core's settings, in a server's settings file, since one's own server needs them too, and Kntnt's own values live in Kntnt's server settings. The forms' mail is the core's too, and a site's own setting: its adapter is chosen, with its settings, in the site's settings, which are kept in the service rather than in a file, since they hold a password, and set by an Admin on the *Mail* page, Kntnt's own values as any other's. All a server's settings say of it is that the server sends, which a local copy does not.
- **Incoming feeds** (2026-11-26, [ADR 0079](0079-mirror-an-incoming-feeds-items-as-published-posts-that-only-the-feed-reader-changes.md)) name no service: any RSS 2.0 or Atom feed is read, an adapter an Admin turns on by adding a feed on the *Feeds* page and off by removing every feed, and with none nothing is read.
- **The forms' mail** goes through the adapter an Admin chooses on the editor's *Mail* page, `none` or SMTP, kept in the service's data with its settings, and is off until an Admin turns it on. A local copy writes each mail it would send to the service's log, and sends none, until a server turns that off by `KONZILO_MAIL_TO_LOG`.
- **Forgejo's own mail** (2026-11-30), such as the link to choose a password that a colleague an Admin adds gets ([ADR 0008](0008-give-customers-three-roles-admin-editor-and-reviewer.md)), is Forgejo's mailer, set by the server: a local copy has Forgejo write each mail to its log, and send none, and a server gives it an SMTP server, its password as a file ([ADR 0005](0005-build-every-container-for-security-and-performance-and-guard-both-with-budgets.md)). Which settings file a server holds them in belongs to the server's settings. Where Forgejo cannot send mail, no colleague is added, and no first password is shown instead ([ADR 0007](0007-sign-in-through-the-customers-own-forgejo-with-two-factors-and-close-the-rest-at-the-proxy.md)).

## Why

A local copy has none of the external ones, so every acceptance run proves the rule.

## Consequences

- A run with no adapters is the default for Compose, and a server test proves the same on a real server.
