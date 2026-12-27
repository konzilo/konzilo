// What the container `forgejo-secrets` wrote as the site was last started, for whoever started it
// (ADR 0007): nobody reads the log of a container that did its work and ended, and it says there where
// the site keeps the key that is the same everywhere, and why, and whose second factor opens by none.
// It writes nothing at a start where there was nothing to do.

import { containersIn } from '../update/up.js';

// Each line of it, by `docker`, the site's project as dockerOf() gives it, or none where Docker does
// not say, or the release has no such container: the site is up all the same.
export function saidAtStart(docker) {
  try {
    const [container] = containersIn(docker.compose('ps', '--all', '--format', 'json', 'forgejo-secrets'));
    if (!container) return [];
    return docker.compose('logs', '--no-color', '--no-log-prefix', '--since', docker.startedAt(container.ID), 'forgejo-secrets').split('\n').map((line) => line.trim()).filter(Boolean);
  } catch {
    return [];
  }
}
