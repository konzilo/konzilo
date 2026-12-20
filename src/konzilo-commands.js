// The `konzilo` command's subcommands, the table its dispatcher, bin/konzilo.js, takes a command by,
// refusing any other as unknown, so that none is dispatched without being listed: a site's, which
// src/archive/command.js asks, and a developer's, which src/developer/commands.js asks. Konzilo's
// public API lists each (docs/public-api.md), and a test holds the list to this table.

import { SITE_COMMANDS } from './archive/command.js';
import { DEVELOPER_COMMANDS } from './developer/commands.js';

export const KONZILO_COMMANDS = Object.freeze([...SITE_COMMANDS, ...DEVELOPER_COMMANDS]);
