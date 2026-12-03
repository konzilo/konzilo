// The Services form's check at Save (ADR 0049, ADR 0029): what it saves, each service's id made
// from its name once and kept, and nothing left empty; and each problem declaredServices() names,
// which stops the save, naming the service, the field as the form labels it, and the reason, in
// the interface language. The hosts visitors reach the site on, which only the generated
// configuration knows, are among them.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, describe, test } from 'node:test';

import { CATALOGUES } from '../src/catalogues.js';
import { cmsConfig } from '../src/cms/config.js';
import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { servicesAtSave } from '../src/cms/services/check.js';
import { siteDescription } from '../src/site-description.js';

const description = siteDescription(JSON.parse(readFileSync(new URL('../site-template/files/site-description.json', import.meta.url), 'utf8')));
const made = cmsConfig(description, { forgejo: 'https://git.example.com', repository: 'a/b', clientId: 'c', site: 'https://www.example.com' });
const { fields } = made.collections.find((one) => one.name === 'settings').files.find((one) => one.name === 'services').fields[0];
const { publicHosts } = made.konzilo.services;
const ADMIN = 'admin.example.com';
const check = (services, more = {}) => servicesAtSave({ services }, { adminHost: ADMIN, publicHosts, fields, ...more });

// A service as the form saves it, which the site can publish, but for what is changed.
const PROVIDER = Object.freeze({ name: 'P Inc', country: 'IE', privacyPolicy: 'https://p.example.com/privacy' });
const STORED = Object.freeze({ name: 'pixel-id', kind: 'cookie', lifetime: 'P1D', party: 'third' });
const service = (changes = {}) => ({ id: 'pixel', name: 'Pixel', category: 'marketing', provider: { ...PROVIDER }, purpose: 'Counts visits.', storage: [{ ...STORED }], hosts: { images: ['https://pixel.example.com'] }, transfers: [{ country: 'US', safeguards: ['scc'] }], ...changes });
const hosting = (host) => service({ hosts: { images: [host] } });

afterEach(() => useInterfaceLanguage('en'));

describe('the Services form at Save', () => {
  test('saves a service the site can publish as it is', () => {
    assert.deepEqual(check([service()]), { services: [service()], refusal: null });
  });

  test('makes a new service\'s id from its name, and keeps an id once made, whatever the name becomes', () => {
    const { services } = check([service({ id: undefined, name: 'Ad Pixel Ö' }), service({ id: 'chat', name: 'Live chat, renamed' })]);
    assert.deepEqual(services.map(({ id }) => id), ['ad-pixel-o', 'chat']);
    assert.equal(Object.keys(services[0])[0], 'id', 'first in the file, as the form has it');
  });

  test('makes an id no other service has, the core\'s among them, and one that starts with a letter', () => {
    const { services, refusal } = check([
      service({ id: 'pixel' }),
      service({ id: undefined, name: 'Pixel' }),
      service({ id: undefined, name: 'Pixel' }),
      service({ id: undefined, name: 'YouTube' }),
      service({ id: undefined, name: '24/7 Chat' }),
      service({ id: '', name: '!!!' }),
    ]);
    assert.equal(refusal, null);
    assert.deepEqual(services.map(({ id }) => id), ['pixel', 'pixel-2', 'pixel-3', 'youtube-2', 'service-24-7-chat', 'service']);
  });

  test('gives a duplicated service, whose hidden id repeats an earlier one\'s, an id of its own from its name', () => {
    const { services, refusal } = check([
      service({ id: 'pixel', name: 'Pixel' }),
      service({ id: 'pixel', name: 'Second pixel' }),
      service({ id: 'pixel', name: 'Pixel' }),
      service({ id: 'chat', name: 'Chat' }),
    ]);
    assert.equal(refusal, null);
    assert.deepEqual(services.map(({ id }) => id), ['pixel', 'second-pixel', 'pixel-2', 'chat']);
    assert.equal(Object.keys(services[1])[0], 'id', 'first in the file, as the form has it');
  });

  test('leaves out what is left empty, as the file would, a host left empty among it', () => {
    const { services, refusal } = check([service({ purpose: 'Counts visits.', storage: [], hosts: { scripts: [], frames: null, images: ['', 'https://pixel.example.com'], fonts: [''] }, transfers: null })]);
    assert.equal(refusal, null);
    assert.deepEqual(services, [{ id: 'pixel', name: 'Pixel', category: 'marketing', provider: { ...PROVIDER }, purpose: 'Counts visits.', hosts: { images: ['https://pixel.example.com'] } }]);
    assert.deepEqual(check([service({ hosts: null, storage: undefined })]).services[0].hosts, undefined);
  });

  test('takes a transfer for which the provider documents no safeguard', () => {
    const { services, refusal } = check([service({ transfers: [{ country: 'US' }] })]);
    assert.equal(refusal, null);
    assert.deepEqual(services[0].transfers, [{ country: 'US' }]);
  });

  test('names the service by its name, else by its place, the field as the form labels it, and the reason, every problem of every service', () => {
    const { refusal } = check([hosting('https://www.example.com'), service({ id: 'other', name: ' ', storage: [{ ...STORED, lifetime: 'forever' }] })]);
    assert.equal(refusal, [
      'Pixel, Hosts › Images 1: is a host visitors reach the site on, whose own pages need no service.',
      'Service 2, Name: the site cannot publish a service without its name.',
      'Service 2, Stored item 1 › Lifetime: ‘forever’ is no lifetime: session, persistent, or a duration of one unit, such as P3M or PT30M.',
    ].join(' '));
  });

  // The configuration in Swedish labels the fields in Swedish, as the editor fetches it.
  test('names the problems in the interface language', () => {
    useInterfaceLanguage('sv');
    const swedish = cmsConfig(description, { forgejo: 'https://git.example.com', repository: 'a/b', clientId: 'c', site: 'https://www.example.com', language: 'sv' });
    const own = swedish.collections.find((one) => one.name === 'settings').files.find((one) => one.name === 'services').fields[0].fields;
    const refused = (services) => check(services, { fields: own }).refusal;
    assert.equal(refused([service({ provider: { ...PROVIDER, country: 'Ireland' } })]), 'Pixel, Leverantör › Land: ”Ireland” är ingen landskod med två bokstäver, till exempel IE.');
    assert.equal(refused([service({ name: '', storage: [{ ...STORED, kind: 'flash' }] })]), [
      'Tjänst 1, Namn: webbplatsen kan inte publicera en tjänst utan dess namn.',
      'Tjänst 1, Lagrad uppgift 1 › Typ: ”flash” är ingen typ av lagring; typerna är ”cookie”, ”localStorage”, ”sessionStorage” och ”other”.',
    ].join(' '));
  });
});

// Each problem declaredServices() names, by the words' key, and where the form names it: what
// makes it, and the field. A problem the catalogues gain needs its case here.
const cases = {
  'service-shape': [['not a service'], 'Service 1: '],
  'service-id': [[service({ id: 'Not an id' })], 'Pixel, ID: '],
  'service-core': [[service({ id: 'vimeo' })], 'Pixel, ID: '],
  'service-name': [[service({ name: '' })], 'Service 1, Name: '],
  'service-necessary': [[service({ category: 'necessary' })], 'Pixel, Category: '],
  'service-category': [[service({ category: 'advertising' })], 'Pixel, Category: '],
  'service-missing': [[service({ category: undefined })], 'Pixel, Category: '],
  'service-provider': [[service({ provider: 'P Inc' })], 'Pixel, Provider: '],
  'service-provider-name': [[service({ provider: { ...PROVIDER, name: ' ' } })], 'Pixel, Provider › Legal name: '],
  'service-country': [[service({ provider: { ...PROVIDER, country: 'ie' } })], 'Pixel, Provider › Country: '],
  'service-privacy-policy': [[service({ provider: { ...PROVIDER, privacyPolicy: 'http://p.example.com/privacy' } })], 'Pixel, Provider › Privacy policy: '],
  'service-provider-part': [[service({ provider: { ...PROVIDER, email: 'p@example.com' } })], 'Pixel, Provider › email: '],
  'service-purpose': [[service({ purpose: ' ' })], 'Pixel, Purpose: '],
  'service-storage': [[service({ storage: 'a cookie' })], 'Pixel, Stored items: '],
  'service-storage-item': [[service({ storage: ['a cookie'] })], 'Pixel, Stored item 1: '],
  'service-storage-name': [[service({ storage: [{ ...STORED, name: ' ' }] })], 'Pixel, Stored item 1 › Name: '],
  'service-storage-kind': [[service({ storage: [{ ...STORED, kind: 'flash' }] })], 'Pixel, Stored item 1 › Kind: '],
  'service-storage-lifetime': [[service({ storage: [{ ...STORED, lifetime: 'forever' }] })], 'Pixel, Stored item 1 › Lifetime: '],
  'service-storage-party': [[service({ storage: [{ ...STORED, party: 'second' }] })], 'Pixel, Stored item 1 › Party: '],
  'service-storage-part': [[service({ storage: [{ ...STORED, domain: 'example.com' }] })], 'Pixel, Stored item 1 › domain: '],
  'service-transfers': [[service({ transfers: 'US' })], 'Pixel, Transfers outside the EU and EEA: '],
  'service-transfer': [[service({ transfers: ['US'] })], 'Pixel, Transfer 1: '],
  'service-safeguards': [[service({ transfers: [{ country: 'US', safeguards: ['trust'] }] })], 'Pixel, Transfer 1 › Safeguards: '],
  'service-transfer-part': [[service({ transfers: [{ country: 'US', safeguards: ['scc'], since: 2020 }] })], 'Pixel, Transfer 1 › since: '],
  'service-part': [[service({ colour: 'red' })], 'Pixel, colour: '],
  'service-hosts': [[service({ hosts: 'https://pixel.example.com' })], 'Pixel, Hosts: '],
  'service-hosts-kind': [[service({ hosts: { sockets: ['https://pixel.example.com'] } })], 'Pixel, Hosts › sockets: '],
  'service-hosts-list': [[service({ hosts: { images: 'https://pixel.example.com' } })], 'Pixel, Hosts › Images: '],
  'service-host-any': [[hosting('*')], 'Pixel, Hosts › Images 1: '],
  'service-host-http': [[hosting('http://pixel.example.com')], 'Pixel, Hosts › Images 1: '],
  'service-host-scheme': [[hosting('ftp://pixel.example.com')], 'Pixel, Hosts › Images 1: '],
  'service-host-https-alone': [[hosting('https://')], 'Pixel, Hosts › Images 1: '],
  'service-host-path': [[hosting('https://pixel.example.com/count')], 'Pixel, Hosts › Images 1: '],
  'service-host-query': [[hosting('https://pixel.example.com?count')], 'Pixel, Hosts › Images 1: '],
  'service-host-fragment': [[hosting('https://pixel.example.com#count')], 'Pixel, Hosts › Images 1: '],
  'service-host-user': [[hosting('https://someone@pixel.example.com')], 'Pixel, Hosts › Images 1: '],
  'service-host-port': [[hosting('https://pixel.example.com:8443')], 'Pixel, Hosts › Images 1: '],
  'service-host-letters': [[hosting('https://bücher.example')], 'Pixel, Hosts › Images 1: '],
  'service-host-wildcard': [[hosting('https://pixel.*.example.com')], 'Pixel, Hosts › Images 1: '],
  'service-host-name': [[hosting('https://localhost')], 'Pixel, Hosts › Images 1: '],
  'service-host-public': [[hosting('https://*.co.uk')], 'Pixel, Hosts › Images 1: '],
  'service-host-public-each': [[hosting('https://*.kawasaki.jp')], 'Pixel, Hosts › Images 1: '],
  'service-host-shared': [[hosting('https://*.github.io')], 'Pixel, Hosts › Images 1: '],
  'service-host-shared-each': [[hosting('https://*.compute.amazonaws.com')], 'Pixel, Hosts › Images 1: '],
  'service-host-admin': [[hosting('https://admin.example.com')], 'Pixel, Hosts › Images 1: '],
  'service-host-admin-under': [[hosting('https://*.example.com')], 'Pixel, Hosts › Images 1: '],
  'service-host-site': [[hosting('https://www.example.com')], 'Pixel, Hosts › Images 1: '],
  'service-host-site-under': [[hosting('https://*.example.com')], 'Pixel, Hosts › Images 1: ', { adminHost: null }],
};

// The problems the intake names that Save never meets, each with why: a repeated id is a
// duplicated service, which Save gives an id of its own.
const NOT_AT_SAVE = ['service-twice'];

test('every problem of a declared service the catalogues name has its case at Save', () => {
  const named = Object.keys(CATALOGUES.en).filter((name) => name.startsWith('refusal.service-')).map((name) => name.slice('refusal.'.length));
  assert.deepEqual(Object.keys(cases).sort(), named.filter((name) => !NOT_AT_SAVE.includes(name)).sort());
});

// The words of a refusal as a pattern, its values any text.
const asPattern = (words) => new RegExp(`^${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{\w+\\\}/g, '.+')}$`);

for (const [key, [services, place, options]] of Object.entries(cases)) {
  test(`stops the save, naming where: ${key}`, () => {
    const { refusal } = check(services, options);
    assert.ok(refusal?.startsWith(place), `${refusal} does not start with ${place}`);
    assert.match(refusal.slice(place.length), asPattern(`${CATALOGUES.en[`refusal.${key}`]}.`));
  });
}
