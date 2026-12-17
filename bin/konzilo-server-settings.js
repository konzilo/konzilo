#!/usr/bin/env node
// The checker of a server's settings (ADR 0002), which the server overlay runs before anything else
// of the server starts: it reads the settings Compose hands it from `server.env`, says each it
// refuses on a line of its own, starting with the setting, and fails, so that the server does not
// start; `docker compose logs settings` shows what it said. It reaches nothing and writes nothing.

import { serverSettingsRefusals } from '../src/server-settings.js';

const refusals = serverSettingsRefusals(process.env);
if (refusals.length > 0) {
  console.error(`The server does not start: ${refusals.length === 1 ? 'a setting in server.env is' : `${refusals.length} settings in server.env are`} refused.`);
  for (const { setting, says } of refusals) console.error(`${setting}: ${says}`);
  process.exit(1);
}
console.log('The server\'s settings are in order.');
