#!/usr/bin/env node
// The checker of a server's settings (ADR 0002), which the server overlay runs before anything else
// of the server starts: it reads the settings Compose hands it from `server.env`, and what the
// overlay mounts read-only, the site's folder at /site, the server's secrets at /secrets and the
// file of Forgejo's SMTP password at /smtp-password, to find whether either lies within the site's
// folder; says each setting it refuses on a line of its own, starting with the setting; and fails,
// so that the server does not start. `docker compose logs settings` shows what it said. It reaches
// nothing and writes nothing.

import { serverSettingsRefusals, settingsWithin } from '../src/server-settings.js';

// The file of Forgejo's SMTP password is checked where the settings name one, at the path the
// overlay then gives, and not the core's empty file, which it mounts where they do not.
const within = settingsWithin('/site', {
  KONZILO_SECRETS: '/secrets',
  KONZILO_FORGEJO_SMTP_PASSWORD_FILE: process.env.KONZILO_FORGEJO_SMTP_PASSWORD_FILE || null,
});
const refusals = serverSettingsRefusals(process.env, { within });
if (refusals.length > 0) {
  console.error(`The server does not start: ${refusals.length === 1 ? 'a setting in server.env is' : `${refusals.length} settings in server.env are`} refused.`);
  for (const { setting, says } of refusals) console.error(`${setting}: ${says}`);
  process.exit(1);
}
console.log('The server\'s settings are in order.');
