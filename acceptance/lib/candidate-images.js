// A candidate's five images, built once in a run and shared by each site of the run that would
// build them alike (ADR 0105). The gate builds them in its reading, as a site's start would, keeps
// them under names of the run's own, `konzilo-<role>:candidate-<pid>`, and writes what they were
// built from, with their IDs, to a file that KONZILO_CANDIDATE_IMAGES names to every acceptance
// file it runs. A site whose Compose files build the five from the same definitions, context,
// Dockerfile and arguments, takes them under its own names, by their IDs, in place of a build; a
// site whose files build any of them otherwise builds its own, as every site does where no run
// names a candidate. An image holds no site's content, account or work: what a site writes lives
// in its containers and volumes, which are its own by its name.

import { readFileSync } from 'node:fs';

export const CANDIDATE_IMAGES = 'KONZILO_CANDIDATE_IMAGES';
export const ROLES = ['web', 'builder', 'service', 'typesense', 'backup'];

const repositoryOf = (image) => image?.replace(/:[^:/]*$/, '');

// `value` as JSON, each object's keys in order, so that one definition gives one text.
const canonical = (value) => JSON.stringify(value, (key, held) => (held && typeof held === 'object' && !Array.isArray(held) ? Object.fromEntries(Object.entries(held).sort(([one], [other]) => (one < other ? -1 : 1))) : held));

// What each of a site's five images is built from, by its Compose files' `config`, as
// `docker compose config --format json` gives it: { definition, images }, `definition` one text of
// each image's repository and its services' build, `images` each role's image as the site names
// it; or null where a service builds none of the five, two build one otherwise, or one of the five
// is built by no service.
export function buildsOf(config) {
  const builds = new Map();
  const images = {};
  for (const service of Object.values(config?.services ?? {})) {
    const role = ROLES.find((one) => repositoryOf(service.image) === `konzilo-${one}`);
    if (!service.build || !role) continue;
    const text = canonical(service.build);
    if ((builds.has(role) && builds.get(role) !== text) || (images[role] && images[role] !== service.image)) return null;
    builds.set(role, text);
    images[role] = service.image;
  }
  if (builds.size !== ROLES.length) return null;
  return { definition: ROLES.map((role) => `konzilo-${role} ${builds.get(role)}`).join('\n'), images };
}

// The candidate the run names in `env`, { definition, images, tags }, `images` each role's image
// ID, or null where it names none or its file cannot be read.
export function candidateOf(env = process.env) {
  if (!env[CANDIDATE_IMAGES]) return null;
  try {
    return JSON.parse(readFileSync(env[CANDIDATE_IMAGES], 'utf8'));
  } catch {
    return null;
  }
}

// The tags a site whose Compose files' `config` is given would take from `candidate`, each
// [image ID, the site's name for it], or null where the site builds any of the five otherwise.
export function sharedWith(candidate, config) {
  const builds = buildsOf(config);
  if (!candidate || builds === null || builds.definition !== candidate.definition) return null;
  if (ROLES.some((role) => typeof candidate.images?.[role] !== 'string')) return null;
  return ROLES.map((role) => [candidate.images[role], builds.images[role]]);
}

// Whether the site whose Compose files' `config` is given has taken `candidate`'s five images
// under its own names, each made by `tag(id, image)`, which says whether it made it: false where
// the site builds any of the five otherwise, or a name could not be made, and the site builds its
// own.
export function takenFrom(candidate, config, { tag }) {
  const shared = sharedWith(candidate, config);
  return shared !== null && shared.every(([id, image]) => tag(id, image));
}
