// The core's helper for a site's own tests of its migration steps (ADR 0091), which the package
// exports as `@kntnt/konzilo/migrations`: it runs the site's steps, as the builder does, over its
// demo content as the source repository holds it once seeded, or over source files a test gives,
// and the intake over what they give, as a developer's checkout runs it, holding no one to a role.
//
//   import { runSteps } from '@kntnt/konzilo/migrations';
//   const { failed, changed, refusals } = await runSteps();
//
// A step runs over a file already in the new shape too, as one saved after the code changed, so a
// test of the demo content, which is in the shape of the code that holds it, proves that the steps
// leave such a file as it is, or bring it no harm.

import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { demoContentOf } from '../demo-content.js';
import { demoSource } from '../demo-source.js';
import { ORIGINAL_FOLDERS } from '../format/documents.js';
import { readSiteDescription, SITE_DESCRIPTION_FILE } from '../site-description.js';
import { stepRunner } from './steps.js';

const run = promisify(execFile);
const INTAKE = fileURLToPath(new URL('../../bin/konzilo-intake.js', import.meta.url));

const isOriginal = (path) => ORIGINAL_FOLDERS.some((folder) => path.startsWith(`${folder}/`));

// `site`: the site's folder, the working folder by default. `files`: the source files to run the
// steps over, each { path, text }, else the site's demo content as source files, its own or the
// core's. `from`: the step the files have been brought through, 0 by default. `now`: the moment the
// demo content is read and the intake runs at.
//
// Gives { failed: { step, file, message } } where a step throws or gives back what no file of its
// kind holds; else { changed, files, refusals }: each file a step changed, { path, by }, `by` the
// steps that changed it; every source file's text after the steps, { path, text }, an original's
// left out; and what the intake refuses of them, each as the build reports a refusal, with its
// `file` and its `message` in British English.
export async function runSteps({ site = process.cwd(), files = null, from = 0, now = new Date() } = {}) {
  const siteFolder = resolve(site);
  const description = readSiteDescription(join(siteFolder, SITE_DESCRIPTION_FILE));
  const source = files === null
    ? demoSource(description, demoContentOf(siteFolder), { now }).map(({ path, content }) => ({ path, content }))
    : files.map(({ path, text }) => ({ path, content: text }));
  const texts = source.filter(({ path, content }) => !isOriginal(path) && typeof content === 'string');
  const brought = await stepRunner({ siteFolder }).forward(texts.map(({ path, content }) => ({ path, text: content, from })), description);
  if (brought.failed) return { failed: brought.failed };
  const changedText = new Map(brought.changed.map(({ path, text }) => [path, text]));
  const after = source.map(({ path, content }) => ({ path, content: changedText.get(path) ?? content }));

  const folder = mkdtempSync(join(tmpdir(), 'konzilo-steps-'));
  try {
    const checkout = join(folder, 'source');
    for (const { path, content } of after) {
      mkdirSync(dirname(join(checkout, path)), { recursive: true });
      writeFileSync(join(checkout, path), content);
    }
    mkdirSync(checkout, { recursive: true });
    const { stdout } = await run(process.execPath, [INTAKE, checkout, '--no-roles', '--site', siteFolder, '--content', join(folder, 'content'), '--now', now.toISOString()], {
      env: { ...process.env, KONZILO_VIDEO_SERVICES: 'off' },
      maxBuffer: 1024 * 1024 * 256,
    });
    return {
      changed: brought.changed.map(({ path, by }) => ({ path, by })),
      files: after.filter(({ path, content }) => !isOriginal(path) && typeof content === 'string').map(({ path, content }) => ({ path, text: content })),
      refusals: JSON.parse(stdout).refusals ?? [],
    };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
