// `konzilo design import`, `export` and `previous` (ADR 0100), run in the site's folder while the site
// runs: a design taken into the site, given back, and the one before brought back, by the functions the
// editor's page has (store.js). The work is done in a container of the seed's own, which reaches
// Forgejo and has the instance's token (step.js): the design's file goes there on its standard input,
// and an export comes back on its standard output. Every fault of a design is refused in the words
// the editor has for it, in British English.

import { constants } from 'node:fs';
import { access, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';

import { dockerOf, startOf } from '../archive/compose-project.js';
import { Refusal } from '../archive/refusal.js';
import { momentOf } from '../format/moment.js';
import { reasonIn } from '../refusals.js';
import { MOST_UNPACKED, TOO_LARGE } from './zip.js';

// A design that is not taken, given or brought back, said in plain words.
export class DesignRefusal extends Refusal {}

// The largest file that is read: what a design may unpack to, and a zip's own words about its files.
const MOST_READ = MOST_UNPACKED + 1_000_000;

// A text that may hold what a file from outside calls itself, without what a terminal acts on.
const plain = (text) => text.replace(/\p{C}/gu, '');
const refused = (head, refusals) => new DesignRefusal([`${head}:`, ...refusals.map((one) => `  ${plain(reasonIn('en', one))}`)].join('\n'));

const IMAGES = { logo: 'its logo', 'logo-dark': 'its logo for dark backgrounds', icon: 'its site icon' };
const LIST = new Intl.ListFormat('en-GB', { type: 'conjunction' });
const FROM_NOW = 'from its next build, which begins now';
const imagesIn = (images) => LIST.format(images.map((name) => IMAGES[name]));
const keptImages = (left, kept) => (left.length === 0 ? '' : `. The site keeps ${imagesIn(left)} as ${left.length === 1 ? 'it is, since the one from before is' : 'they are, since those from before are'} gone, from the site's history too${kept.length === 0 ? '' : `, and ${imagesIn(kept)} as it is, so that the two logos match`}`);
const withImages = (said, images) => (images.length === 0 ? said : `${said}, and with it ${imagesIn(images)}`);

/**
 * The design of the site in `folder`, as the command asks for it.
 * @param {object} options
 * @param {string} options.folder The site's folder.
 * @param {string} [options.by] The name of whoever asks, which the save's message has.
 * @param {string} [options.cwd] The folder a file given is named from.
 * @param {boolean} [options.server] Whether the site is a server's, which says how it is started.
 */
export function designOf({ folder, docker = dockerOf({ folder }), by, cwd = process.cwd(), server = false, now = new Date() }) {
  const step = (name, about, input) => {
    if (!docker.compose('ps', '--status', 'running', '--services').split('\n').includes('forgejo')) {
      throw new DesignRefusal(`Forgejo does not run, and it keeps the site's design: start the site with ${startOf(server)}, and ask again`);
    }
    const { volumes } = docker.project();
    const command = ['node', '/konzilo/src/archive/in-container.js', 'design', name, JSON.stringify(about)];
    // What tells that a purge, a backup or an update holds the saves, and who pushed what (step.js).
    const marks = ['build-control:/control', 'backup-control:/backup-control', 'site-work:/work'].map((one) => one.split(':')).map(([volume, at]) => `${volumes[volume]}:${at}:ro`);
    return JSON.parse(docker.runService('seed', command, { input, volumes: marks }).trim().split('\n').at(-1));
  };

  // Where an export goes: a file of its own, by the site's name and the moment in a folder.
  const targetOf = async (file) => {
    const named = () => `${docker.project().site}-design-${momentOf(now).replaceAll(/[-:]/g, '')}.zip`;
    const at = resolve(cwd, file ?? '.');
    const there = await stat(at).catch(() => null);
    const target = there?.isDirectory() ? resolve(at, named()) : at;
    if (!target.endsWith('.zip')) throw new DesignRefusal(`${file} is neither a file ending in .zip nor a folder that is there`);
    if (await stat(target).catch(() => null)) throw new DesignRefusal(`${target} exists already, and an export never writes over a file`);
    await access(dirname(target), constants.W_OK | constants.X_OK).catch((error) => {
      throw new DesignRefusal(error.code === 'ENOENT' ? `the design is to be written in ${dirname(target)}, and there is no such folder` : `this account cannot write in ${dirname(target)}, where the design is to go. Name a file in a folder of its own`);
    });
    return target;
  };

  return {
    /** Takes in the design in `file`, a zip or a design's own file: gives what is to be said of it. */
    async import(file) {
      const at = resolve(cwd, file);
      const name = plain(basename(at));
      const unreadable = (error) => new DesignRefusal(`${plain(file)} cannot be read: ${error.code === 'ENOENT' ? 'there is no such file' : error.message.replace(/\.$/, '')}`);
      const head = `${name} is not imported, and nothing is changed`;
      const there = await stat(at).catch((error) => {
        throw unreadable(error);
      });
      if (there.isDirectory()) throw new DesignRefusal(`${plain(file)} is a folder: name the design's zip, or its design.json`);
      if (there.size > MOST_READ) throw refused(head, [TOO_LARGE]);
      const bytes = await readFile(at).catch((error) => {
        throw unreadable(error);
      });
      const { saved, refusals } = step('import', { file: name, by }, bytes);
      if (refusals) throw refused(head, refusals);
      return [saved.commit === null ? `the site has the design ${name} already, so nothing is changed` : withImages(`the site has the design ${name} ${FROM_NOW}`, saved.images)];
    },

    /** Writes the site's design as a zip at `file`, or in a folder: gives the file it wrote. */
    async export(file) {
      const target = await targetOf(file);
      const { zip, refusals } = step('export', {});
      if (refusals) throw refused('the design is not exported', refusals);
      await writeFile(target, Buffer.from(zip, 'base64'), { flag: 'wx' });
      return target;
    },

    /** Brings back the design before the one the site has: gives what is to be said of it. */
    async previous() {
      const { saved, refusals } = step('previous', { by });
      if (refusals) throw refused('no design is brought back, and nothing is changed', refusals);
      const which = saved.standard ? 'Konzilo\'s default design ' : saved.file ? `the design before, ${plain(saved.file)}, ` : 'the design before ';
      return [`${withImages(`the site has ${which}${FROM_NOW}`, saved.images)}${keptImages(saved.left ?? [], saved.kept ?? [])}`];
    },
  };
}
