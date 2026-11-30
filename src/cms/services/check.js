// The Services form's check at Save (ADR 0049): the services as the file will hold them, each
// with its id, and declaredServices(), the check the intake runs, over them, with the admin host
// and the hosts visitors reach the site on, so that what the build would refuse stops the save.
// It loads at the save of the services alone, since the check holds the Public Suffix List and
// the core's facts of its services.

import { isObject } from '../../checks.js';
import { slugFrom } from '../../format/article-parts.js';
import { coreServiceIds } from '../../format/core-services.js';
import { declaredServices } from '../../format/declared-services.js';
import { reasonIn } from '../../refusals.js';
import { interfaceLanguage, say } from '../interface-language.js';

// A value as the file holds it, with Sveltia's `omit_empty_optional_fields`: an empty text, a
// `null`, an empty list and an empty object left out, within and all, and so a host left empty
// in its list. What is no service is kept as it is, for the check to name.
function kept(value) {
  if (Array.isArray(value)) {
    const items = value.map(kept).filter((item) => item !== undefined);
    return items.length === 0 ? undefined : items;
  }
  if (isObject(value)) {
    const entries = Object.entries(value).map(([key, one]) => [key, kept(one)]).filter(([, one]) => one !== undefined);
    return entries.length === 0 ? undefined : Object.fromEntries(entries);
  }
  return value === '' || value === null ? undefined : value;
}

// An id made from a service's name, as a slug is, starting with a letter, and one no other
// service has, the core's or one the site declares: `pixel`, else `pixel-2` and on.
function idFrom(name, taken) {
  const slug = slugFrom(name);
  const made = /^[a-z]/.test(slug) ? slug : slug === '' ? 'service' : `service-${slug}`;
  let id = made;
  for (let n = 2; taken.has(id); n += 1) id = `${made}-${n}`;
  taken.add(id);
  return id;
}

// The services as the file will hold them: each without what is left empty, and a service with
// no id given one from its name, first, as the form has it. An id once made is kept, whatever the
// name becomes, so that a departure can still name it. A service whose id an earlier one has, as
// Sveltia's *Duplicate* copies the hidden field, is a new one, given an id of its own.
function savedServices(given) {
  const services = (Array.isArray(given) ? given : []).map((one) => (isObject(one) ? kept(one) ?? {} : one));
  const owners = new Map();
  services.forEach((one, index) => {
    if (isObject(one) && typeof one.id === 'string' && one.id !== '' && !owners.has(one.id)) owners.set(one.id, index);
  });
  const taken = new Set([...coreServiceIds(), ...owners.keys()]);
  return services.map((one, index) => {
    if (!isObject(one) || owners.get(one.id) === index) return one;
    const { id: _none, ...rest } = one;
    return { id: idFrom(rest.name ?? '', taken), ...rest };
  });
}

// A field of the form by its path in a service, `storage.2.lifetime`, as the form labels it:
// `Stored item 2 › Lifetime`, each step by its label, an item of a list by the list's singular
// label and its place, and a part the form has no field for by its own name.
function fieldShown(path, fields) {
  const steps = [];
  let among = fields;
  const parts = path.split('.');
  for (let at = 0; at < parts.length; at += 1) {
    const field = among?.find((one) => one.name === parts[at]);
    if (!field) {
      steps.push(parts[at]);
      among = null;
      continue;
    }
    const numbered = /^\d+$/.test(parts[at + 1] ?? '');
    if (numbered) at += 1;
    const label = numbered ? `${field.label_singular ?? field.label} ${parts[at]}` : field.label;
    steps.push(label.charAt(0).toUpperCase() + label.slice(1));
    among = field.fields ?? null;
  }
  return steps.join(' › ');
}

/**
 * @param {object} data the services file as the form holds it, `{ services }`
 * @param {object} options
 * @param {string|null} options.adminHost the admin host, which no service may name
 * @param {string[]} options.publicHosts the hosts visitors reach the site on, which no service may
 *   name
 * @param {object[]} options.fields the fields of a service, as the generated configuration gives
 *   them
 * @returns {{ services: object[], refusal: string|null }} the services as the file will hold them,
 *   and what stops the save, each problem named, or null
 */
export function servicesAtSave(data, { adminHost = null, publicHosts = [], fields = [] }) {
  const services = savedServices(data?.services);
  const { problems } = declaredServices(services, { adminHost, publicHosts });
  if (problems.length === 0) return { services, refusal: null };
  const named = ({ name, number }) => (typeof name === 'string' && name.trim() !== '' ? name.trim() : say('serviceCheck.unnamed', { number }));
  const lines = problems.map(({ service, field, reason }) => {
    const words = reasonIn(interfaceLanguage(), reason);
    return field === null
      ? say('serviceCheck.problemOfService', { service: named(service), reason: words })
      : say('serviceCheck.problem', { service: named(service), field: fieldShown(field, fields), reason: words });
  });
  return { services, refusal: lines.join(' ') };
}
