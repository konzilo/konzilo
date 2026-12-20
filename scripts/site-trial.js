#!/usr/bin/env node
// A focused trial of what a site's start and removal leave behind (ADR 0101): a site of the
// acceptance suite, made, started, its site description replaced twice as Git replaces a file,
// and removed, `--repeats` times one after another, with the machine sampled throughout into a
// report of its own in the gate's report folder. Each repeat says how long the site took to make,
// start and remove; how long a watcher in its `editors` container took to hear of the replaced
// file, which reaches the container through Docker's file sharing and macOS's file events; the
// memory of Docker's machine, fseventsd and swap before and after; and what of the site is left:
// containers, volumes, networks and images by its name, and its folder. It starts Compose, so it
// runs alone on the machine, as the gate does. Its sampler sums the machine up as it ends. The
// first repeat also says what a sample costs, with the site's containers running.
//
//   node scripts/site-trial.js [--repeats 3]

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { makeSite } from '../acceptance/lib/site.js';
import { siteCompose } from '../src/site-compose.js';
import { readHost, sampleOf } from './gate-host.js';
import { startSampler } from './gate-sampler.js';

const { values } = parseArgs({ options: { repeats: { type: 'string', default: '3' } } });
const repeats = Number(values.repeats);

const seconds = (since) => Math.round((Date.now() - since) / 100) / 10;
const docker = (...args) => spawnSync('docker', args, { encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean);

// The machine's memory, as a sample has it.
const memory = () => {
  const { record } = sampleOf({ at: new Date(), ...readHost(), containers: { missing: 'not asked' } });
  const { processes } = record.gauges;
  return { dockerVmMiB: processes?.['docker-vm']?.rssMiB ?? null, fseventsdMiB: processes?.fseventsd?.rssMiB ?? null, swapUsedMiB: record.gauges.swapUsedMiB, compressorMiB: record.gauges.compressorMiB, freeMiB: record.gauges.freeMiB };
};

// What of the site `name` is left once it is removed.
const leftOf = (name, folder) => ({
  containers: docker('ps', '--all', '--quiet', '--filter', `label=com.docker.compose.project=${name}`).length,
  volumes: docker('volume', 'ls', '--quiet', '--filter', `label=com.docker.compose.project=${name}`).length,
  networks: docker('network', 'ls', '--quiet', '--filter', `label=com.docker.compose.project=${name}`).length,
  images: docker('images', '--quiet', '--filter', `reference=konzilo-*:${name}`).length,
  folder: existsSync(folder),
});

// How long a watcher in `editors` takes to hear that the site description was replaced.
const heard = (site) => new Promise((resolve) => {
  const watcher = "const fs = require('node:fs'); fs.watch('/site', (kind, name) => { if (name === 'site-description.json') { console.log('heard'); process.exit(0); } }); console.log('watching'); setTimeout(() => process.exit(1), 120000);";
  const child = spawn('docker', siteCompose(site.directory, ['exec', '-T', 'editors', 'node', '-e', watcher]), { cwd: site.directory, env: site.env });
  let replaced = null;
  child.stdout.on('data', (chunk) => {
    const said = String(chunk);
    if (said.includes('watching') && replaced === null) {
      const file = join(site.directory, 'site-description.json');
      const held = readFileSync(file, 'utf8');
      replaced = Date.now();
      writeFileSync(`${file}.next`, held.replace(/\n?$/, '\n'));
      renameSync(`${file}.next`, file);
    }
    if (said.includes('heard')) resolve(seconds(replaced));
  });
  child.on('close', () => resolve(null));
});

// What twenty samples cost, the commands they run included, with a site's containers running:
// processor and wall seconds a sample, by `time`.
const cost = (count) => {
  const host = new URL('./gate-host.js', import.meta.url).href;
  const code = `import { dockerSocket, readContainers, readHost } from '${host}'; const socket = dockerSocket(); for (let at = 0; at < ${count}; at += 1) { readHost(); await readContainers(socket); }`;
  const timed = spawnSync('/usr/bin/time', ['-p', process.execPath, '--input-type=module', '-e', code], { encoding: 'utf8' });
  const of = (name) => Number(new RegExp(`^${name} ([\\d.]+)`, 'm').exec(timed.stderr)?.[1]);
  return { samples: count, processorSecondsEach: Math.round(((of('user') + of('sys')) / count) * 1000) / 1000, wallSecondsEach: Math.round((of('real') / count) * 1000) / 1000 };
};

// The sampler in a process of its own, as the gate's, which a start that holds this one up
// does not hold up; the site's marks name its containers.
const { run, env } = startSampler({ label: 'site-trial', commit: spawnSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).stdout.trim() });
process.env.KONZILO_GATE_RUN = env.KONZILO_GATE_RUN;

const rows = [];
for (let repeat = 1; repeat <= repeats; repeat += 1) {
  const row = { repeat, before: memory() };
  run.mark({ mark: 'phase', name: `repeat ${repeat}: make` });
  let began = Date.now();
  const site = await makeSite({ name: `t323-trial-${process.pid}-${repeat}` });
  row.makeSeconds = seconds(began);
  run.mark({ mark: 'phase', name: `repeat ${repeat}: start` });
  began = Date.now();
  site.up('--build');
  row.startSeconds = seconds(began);
  run.mark({ mark: 'phase', name: `repeat ${repeat}: replaced files` });
  row.heardSeconds = [await heard(site), await heard(site)];
  row.running = memory();
  if (repeat === 1) row.samplingCost = cost(20);
  run.mark({ mark: 'phase', name: `repeat ${repeat}: remove` });
  began = Date.now();
  const folder = join(site.directory, '..');
  site.remove();
  row.removeSeconds = seconds(began);
  row.left = leftOf(site.name, folder);
  // A moment for Docker's machine to give back what the site held.
  await new Promise((go) => setTimeout(go, 30_000));
  row.after = memory();
  rows.push(row);
  run.write('trial.json', rows);
  console.log(JSON.stringify(row));
}

console.log(`site trial: ${join(run.path, 'trial.json')}`);
