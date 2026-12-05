// The core's fetch, as a data source's module is handed it (ADR 0044): it reaches public addresses
// alone, every address a redirect leads to too, unless a setting names the host, and counts what
// its answers hold towards the run's limit.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { sourceFetch } from '../src/sources/fetch.js';

const HOSTS = {
  'prices.example.com': ['93.184.215.14'],
  'internal.example.com': ['10.0.0.7'],
  'stand-in': ['172.18.0.5'],
};
const lookup = async (host) => {
  if (!Object.hasOwn(HOSTS, host)) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND' });
  return HOSTS[host].map((address) => ({ address, family: 4 }));
};
const moved = (to, status = 302) => () => new Response(null, { status, headers: { location: to } });

// What `served` answers each address with, and each address asked, with how.
function serving(served) {
  const asked = [];
  const get = async (url, init) => {
    asked.push({ url, method: init.method ?? 'GET', redirect: init.redirect });
    if (!Object.hasOwn(served, url)) throw new TypeError('fetch failed');
    const answer = served[url];
    return typeof answer === 'function' ? answer(init) : new Response(answer, { headers: { 'content-type': 'application/json' } });
  };
  return { asked, get };
}

describe('the core\'s fetch for a data source', () => {
  test('reaches a public address, and gives its answer as fetch does', async () => {
    const { asked, get } = serving({ 'https://prices.example.com/close': '{"close":118.25}' });
    const fetch = sourceFetch({ get, lookup });
    const answer = await fetch('https://prices.example.com/close', { headers: { authorization: 'Bearer key' } });
    assert.equal(answer.status, 200);
    assert.equal(answer.url, 'https://prices.example.com/close');
    assert.equal(answer.headers.get('content-type'), 'application/json');
    assert.deepEqual(await answer.json(), { close: 118.25 });
    assert.deepEqual(asked, [{ url: 'https://prices.example.com/close', method: 'GET', redirect: 'manual' }]);
  });

  test('refuses a private address, by name or written out, and asks nothing', async () => {
    const { asked, get } = serving({});
    const fetch = sourceFetch({ get, lookup });
    for (const address of ['http://internal.example.com/', 'http://127.0.0.1:3000/api/v1/version', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data/']) {
      await assert.rejects(fetch(address), (error) => error instanceof TypeError && /private network/.test(error.message) && error.message.includes(new URL(address).host), address);
    }
    assert.deepEqual(asked, []);
  });

  test('refuses a public address that redirects to a private one, and follows one to a public one', async () => {
    const { asked, get } = serving({
      'https://prices.example.com/inward': moved('http://internal.example.com/secret'),
      'https://prices.example.com/old': moved('/new', 301),
      'https://prices.example.com/new': '{"moved":true}',
    });
    const fetch = sourceFetch({ get, lookup });
    await assert.rejects(fetch('https://prices.example.com/inward'), /private network/);
    assert.ok(!asked.some(({ url }) => url.includes('internal.example.com')));
    const answer = await fetch('https://prices.example.com/old');
    assert.deepEqual(await answer.json(), { moved: true });
    assert.equal(answer.url, 'https://prices.example.com/new');
    assert.equal(answer.redirected, true);
  });

  test('turns a POST into a GET where a redirect says so, as fetch does', async () => {
    const { asked, get } = serving({ 'https://prices.example.com/ask': moved('/answer', 303), 'https://prices.example.com/answer': '{}' });
    await sourceFetch({ get, lookup })('https://prices.example.com/ask', { method: 'POST', body: '{"q":1}' });
    assert.deepEqual(asked.map(({ method }) => method), ['POST', 'GET']);
  });

  test('drops the credentials a request carries where a redirect leads to another origin, as fetch does, and keeps them on its own', async () => {
    const heard = [];
    const kept = (init) => {
      heard.push(['authorization', 'proxy-authorization', 'cookie', 'accept'].map((name) => init.headers.get(name)));
      return new Response('{}');
    };
    const { get } = serving({
      'https://prices.example.com/away': moved('https://elsewhere.example.com/close'),
      'https://prices.example.com/here': moved('/close'),
      'https://prices.example.com/port': moved('https://prices.example.com:8443/close'),
      'https://elsewhere.example.com/close': kept,
      'https://prices.example.com/close': kept,
      'https://prices.example.com:8443/close': kept,
    });
    HOSTS['elsewhere.example.com'] = ['93.184.215.15'];
    const fetch = sourceFetch({ get, lookup });
    const headers = { authorization: 'Bearer key', 'proxy-authorization': 'Basic proxy', cookie: 'session=1', accept: 'application/json' };
    for (const from of ['away', 'here', 'port']) await fetch(`https://prices.example.com/${from}`, { headers });
    assert.deepEqual(heard, [
      [null, null, null, 'application/json'],
      ['Bearer key', 'Basic proxy', 'session=1', 'application/json'],
      [null, null, null, 'application/json'],
    ]);
  });

  test('reaches a host the setting names despite its private address, and a redirect to it', async () => {
    const { get } = serving({ 'http://stand-in:8080/close': '{"close":1}', 'https://prices.example.com/inward': moved('http://stand-in:8080/close') });
    const fetch = sourceFetch({ get, lookup, privateHosts: ['stand-in'] });
    assert.deepEqual(await (await fetch('http://stand-in:8080/close')).json(), { close: 1 });
    assert.deepEqual(await (await fetch('https://prices.example.com/inward')).json(), { close: 1 });
  });

  test('follows at most five redirects', async () => {
    const hops = Object.fromEntries(Array.from({ length: 7 }, (_, at) => [`https://prices.example.com/${at}`, moved(`/${at + 1}`)]));
    const five = serving({ ...hops, 'https://prices.example.com/5': '{}' });
    assert.equal((await sourceFetch({ get: five.get, lookup })('https://prices.example.com/0')).status, 200);
    const six = serving({ ...hops, 'https://prices.example.com/6': '{}' });
    await assert.rejects(sourceFetch({ get: six.get, lookup })('https://prices.example.com/0'), /redirects/);
  });

  test('counts what every answer holds towards the limit, and says so once it is passed', async () => {
    const { get } = serving({ 'https://prices.example.com/a': 'x'.repeat(60), 'https://prices.example.com/b': 'y'.repeat(60) });
    const passed = [];
    const fetch = sourceFetch({ get, lookup, most: 100, tooLarge: () => passed.push('too large') });
    assert.equal((await (await fetch('https://prices.example.com/a')).text()).length, 60);
    assert.deepEqual(passed, []);
    await assert.rejects((await fetch('https://prices.example.com/b')).text(), /limit/);
    assert.deepEqual(passed, ['too large']);
  });

  test('refuses a scheme other than http and https', async () => {
    const fetch = sourceFetch({ get: serving({}).get, lookup });
    await assert.rejects(fetch('file:///etc/passwd'), TypeError);
  });
});
