#!/usr/bin/env node
// The checker of a server's settings (ADR 0002), which the server overlay runs before anything else
// of the server starts: it reads the settings Compose hands it from `server.env`, and what the
// overlay mounts read-only, the site's folder at /site, the server's secrets at /secrets, the file
// of Forgejo's SMTP password at /smtp-password and the backup's files of secrets below /backup, to
// find whether any lies within the site's folder, and to read each backup destination's access;
// says each setting it refuses on a line of its own, starting with the setting; and fails, so that
// the server does not start. `konzilo compose logs settings` shows what it said. It reaches nothing
// and writes nothing.

import { readFileSync } from 'node:fs';

import { BACKUP_SECRET_FILES } from '../src/backup/destinations.js';
import { serverSettingsRefusals, settingsWithin } from '../src/server-settings.js';

// A file is checked where the settings name one, at the path the overlay then gives, and not the
// core's empty file, which it mounts where they do not.
const within = settingsWithin('/site', {
  KONZILO_SECRETS: '/secrets',
  KONZILO_FORGEJO_SMTP_PASSWORD_FILE: process.env.KONZILO_FORGEJO_SMTP_PASSWORD_FILE || null,
  ...Object.fromEntries(BACKUP_SECRET_FILES.map((setting) => [setting, process.env[setting] || null])),
});
const refusals = serverSettingsRefusals(process.env, { within, readAccess: (path) => readFileSync(path, 'utf8') });
if (refusals.length > 0) {
  console.error(`The server does not start: ${refusals.length === 1 ? 'a setting in server.env is' : `${refusals.length} settings in server.env are`} refused.`);
  for (const { setting, says } of refusals) console.error(`${setting}: ${says}`);
  process.exit(1);
}
console.log('The server\'s settings are in order.');
