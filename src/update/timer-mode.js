// What `konzilo auto-update` does (ADR 0013): says what the update timer does on a server, sets it, or
// runs one tick of it (update-timer.js). The mode stands in server.env alone, whether a person writes
// it there or the command does, and a unit of systemd's that the install line sets up
// (compose/konzilo-install.sh), which runs as that file changes, starts and stops the timer after it,
// since the account that owns the site may start and stop no unit.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { HOLDS_SITE } from '../launcher/main.js';
import { UpdateRefusal } from './refusals.js';
import { setMode, timerSettings } from './timer-settings.js';
import { behind, nodeBehind, unitsBehind } from './timer-units.js';
import { tick, timerOn } from './update-timer.js';
import { serverSettings } from './update.js';

const TIMER = 'konzilo-auto-update.timer';
const SERVICE = 'konzilo-auto-update.service';

// How long the server's timer is given to follow the mode, in ms: the unit that has it do so runs this
// command itself, which takes a while on a small server that has much else to do.
const WITHIN = 60_000;

// What systemd says of whether the server starts the timer, or undefined where the machine has no
// systemd; and by it whether the server does, or null where it has no timer.
const timerSaid = () => {
  const { error, stdout } = spawnSync('systemctl', ['is-enabled', TIMER], { encoding: 'utf8' });
  return error ? undefined : stdout.trim();
};
const timerRuns = () => ({ enabled: true, disabled: false })[timerSaid()] ?? null;

// Said where a server has no timer, as one the install line set up before there was any.
const NO_TIMER = 'this server has no update timer, which takes Konzilo\'s new versions by itself: run the install line again, which sets one up and leaves the site as it is';

// What `konzilo update` and `konzilo start` end with in the site's folder `folder`, whose server may
// have no timer though the version in use would run by it: NO_TIMER, or null where there is one, where
// server.env has it off or in no mode it knows, where the folder is no server's, and where the
// install line runs the command, `env` being its environment, since it sets the timer up itself.
export function noTimerSaid(folder, { env = process.env } = {}) {
  if (!existsSync(join(folder, 'server.env')) || env[HOLDS_SITE]) return null;
  if (!['', 'not-found'].includes(timerSaid())) return null;
  try {
    return timerSettings(serverSettings(folder)).mode === 'off' ? null : NO_TIMER;
  } catch {
    return null;
  }
}

// The form of the timer's units on this server, as they say it to the runs they start.
const formOfUnits = () => /\bKONZILO_TIMER_UNITS=(\d+)/.exec(spawnSync('systemctl', ['show', '--property=Environment', '--value', SERVICE], { encoding: 'utf8' }).stdout ?? '')?.[1];

const time = (minute) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

// What the timer does in the mode `mode`, `window` as timerSettings() gives it.
const meaning = ({ mode, window }) => ({
  take: `the update timer takes a later patch at once, and a new minor between ${time(window.from)} and ${time(window.to)}, the server's time, each once it has passed its trial, and tells the site's Admins by mail`,
  tell: 'the update timer tells the site\'s Admins by mail of each new version, and takes none: konzilo update takes one',
  off: 'the update timer is off: nothing asks for a new version, and nobody is told of one. konzilo update takes the newest',
}[mode]);

// Does what `request`, as autoUpdateRequest() gives it (src/archive/command.js), asks, in the site's
// folder `folder`, saying by `log` what it does and by `say` the mode alone: the exit status. An
// UpdateRefusal where the folder is no server's, or its timer does not follow the mode in `within` ms.
export async function autoUpdate({ mode = null, run = false }, { folder, log, say, within = WITHIN }) {
  if (!existsSync(join(folder, 'server.env'))) throw new UpdateRefusal('this folder holds no server.env: konzilo auto-update runs on a server, in the site\'s folder');
  if (run) return tick(timerOn({ folder, log }), { log });
  if (mode) setMode(folder, mode);
  const settings = timerSettings(serverSettings(folder));
  log(meaning(settings));
  if (!mode) say(`${settings.mode}\n`);
  const wanted = settings.mode !== 'off';
  const runs = timerRuns();
  if (runs === null) {
    if (wanted) log(NO_TIMER);
    return 0;
  }
  if (!mode) {
    const { units, node } = behind({ ...process.env, KONZILO_TIMER_UNITS: formOfUnits() });
    const release = process.env.KONZILO_RELEASE;
    if (units) log(unitsBehind(release));
    if (node) log(nodeBehind(release, node));
    return 0;
  }
  for (const until = Date.now() + within; timerRuns() !== wanted;) {
    if (Date.now() >= until) throw new UpdateRefusal(`server.env now has KONZILO_AUTO_UPDATE=${mode}, but the server's timer does not follow it yet: see why by\n  sudo systemctl status konzilo-auto-update-mode`);
    await new Promise((go) => setTimeout(go, 200));
  }
  return 0;
}
