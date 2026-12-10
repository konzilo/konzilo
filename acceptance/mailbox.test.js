// A local copy's mailbox (ADR 0003), in a site in Compose as new-site makes it: Mailpit starts with
// the copy, its page answers on the loopback and nowhere else, and its SMTP port is published
// nowhere. A form with a recipient, sent on the public site, shows its mail there within the mail
// duty's interval, with no mail settings saved at all, the settings the copy starts with at work;
// the *Mail* and *Users* pages link to the mailbox while mail goes there, and an Admin's own saved settings go before it and survive a
// restart. A copy whose `.env` leaves the mailbox out runs none, and its mail is off, as a server's
// that names no mail server.

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { mailsTo } from './lib/mailbox.js';
import { makeSite } from './lib/site.js';

const wait = (ms) => new Promise((go) => setTimeout(go, ms));

// Whether something answers a TCP connection at `host`:`port`.
const answers = (host, port) => new Promise((resolve) => {
  const socket = connect({ host, port, timeout: 3000 });
  socket.once('connect', () => {
    socket.destroy();
    resolve(true);
  });
  socket.once('timeout', () => {
    socket.destroy();
    resolve(false);
  });
  socket.once('error', () => resolve(false));
});

describe('a local copy\'s mailbox', () => {
  let site;
  let token;

  const until = async (what, look, within = 60_000) => {
    const deadline = Date.now() + within;
    for (;;) {
      const found = await look();
      if (found) return found;
      if (Date.now() > deadline) assert.fail(`no ${what} within ${within / 1000} s`);
      await wait(1000);
    }
  };
  const service = async (path, { method = 'GET', body } = {}) => {
    const answer = await fetch(`${site.origin.admin}${path}`, {
      method,
      headers: { authorization: `token ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: answer.status, body: await answer.json() };
  };
  // What `editors` does with the service's data, in its own container, by the core's own store.
  const inStore = (work) => JSON.parse(site.compose('exec', '-T', 'editors', 'node', '--input-type=module', '-e', `
    import { join } from 'node:path';
    import { openStore, STORE_FILE } from '/konzilo/src/service/store.js';
    const store = openStore(join('/service-data', STORE_FILE));
    process.stdout.write(JSON.stringify((${work})(store) ?? null));
  `));
  // The demo's contact form, sent as its page sends it.
  const sendForm = async (message) => {
    const fromThePage = { 'Sec-Fetch-Site': 'same-origin', Origin: site.origin.site, Accept: 'application/json' };
    const { token: formToken } = await (await fetch(`${site.origin.site}/_konzilo/forms/contact/token`, { headers: fromThePage })).json();
    await wait(3500);
    const sent = await fetch(`${site.origin.site}/_konzilo/forms/contact`, {
      method: 'POST',
      headers: { ...fromThePage, 'Content-Type': 'application/json' },
      body: JSON.stringify({ _page: '/pages/contact/', _website: '', _token: formToken, name: 'Ada Lovelace', email: 'ada@example.com', message, privacy: true }),
    });
    return { status: sent.status, ...(await sent.json()) };
  };

  before(async () => {
    site = await makeSite({ name: `accept-mailbox-${process.pid}` });
    site.up('--build');
    token = site.state('instance-token');
  });
  after(() => site?.remove());

  test('starts with the copy, its page on the loopback alone and its SMTP port published nowhere', async () => {
    assert.ok(site.compose('ps', '--status', 'running', '--services').split('\n').includes('mailbox'));
    const port = Number(new URL(site.origin.mail).port);
    const page = await fetch(site.origin.mail);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Mailpit/);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/v1/messages`)).status, 200);
    const outside = Object.values(networkInterfaces()).flat().filter(({ internal, family }) => !internal && family === 'IPv4').map(({ address }) => address);
    for (const address of outside) assert.equal(await answers(address, port), false, `not at ${address}`);
    // What Docker publishes of the mailbox: its page alone, on the loopback's two addresses.
    const [{ Publishers }] = site.compose('ps', '--format', 'json', 'mailbox').trim().split('\n').map((line) => JSON.parse(line));
    const published = Publishers.filter(({ PublishedPort }) => PublishedPort > 0);
    assert.deepEqual(published.map(({ URL: address, TargetPort, PublishedPort }) => `${address} ${TargetPort} ${PublishedPort}`).sort(), [`127.0.0.1 8025 ${port}`, `::1 8025 ${port}`].sort());
  });

  test('shows a form\'s mail within the mail duty\'s interval, with no mail settings saved at all, and the Mail page links to it', async () => {
    // The form's recipient alone, in the service's data, and no mail settings kept there: those the
    // copy starts with are at work.
    inStore("(store) => store.setFormSettings('contact', { recipients: ['office@example.com'] })");
    assert.equal(inStore("(store) => store.setting('mail')"), null, 'no mail settings kept');
    const start = await service('/_konzilo/mail');
    assert.equal(start.status, 200);
    assert.equal(start.body.mailbox, site.origin.mail);
    assert.deepEqual([start.body.adapter, start.body.smtp.host, start.body.smtp.port], ['smtp', 'mailbox', 1025]);
    assert.deepEqual(start.body.forms.find(({ name }) => name === 'contact')?.recipients, ['office@example.com']);

    assert.equal((await sendForm('A message for the local mailbox')).outcome, 'sent');
    const [mail] = await until('the form\'s mail in the mailbox', async () => {
      const found = await mailsTo(site.origin.mail, 'office@example.com');
      return found.length > 0 && found;
    }, 30_000);
    assert.match(mail.text, /A message for the local mailbox/);
    assert.equal(inStore("(store) => store.setting('mail')"), null, 'still none kept');

    const users = await service('/_konzilo/users');
    assert.equal(users.status, 200);
    assert.equal(users.body.mail, true);
    assert.equal(users.body.mailbox, site.origin.mail);
  });

  test('keeps an Admin\'s own mail settings through a restart, and links to no mailbox while mail goes elsewhere', async () => {
    const own = { adapter: 'smtp', smtp: { host: 'smtp.example.com', port: 587, security: 'starttls', username: '', password: '', sender: 'site@example.com' }, forms: {} };
    const saved = await service('/_konzilo/mail', { method: 'PUT', body: own });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.mailbox, null);
    site.compose('restart', 'editors');
    site.up();
    const after = await service('/_konzilo/mail');
    assert.deepEqual(after.body, saved.body);
  });

  test('a copy whose settings leave the mailbox out runs none, and sends no mail', async () => {
    site.compose('rm', '--stop', '--force', 'mailbox');
    const settings = join(site.directory, '.env');
    const kept = readFileSync(settings, 'utf8').split('\n').filter((line) => !/^(COMPOSE_PROFILES|KONZILO_PORT_MAIL|KONZILO_FORGEJO_MAIL|KONZILO_FORGEJO_MAIL_PROTOCOL|KONZILO_FORGEJO_SMTP_ADDR|KONZILO_FORGEJO_SMTP_PORT)=/.test(line));
    writeFileSync(settings, kept.join('\n'));
    delete site.env.KONZILO_PORT_MAIL;
    site.up();
    assert.ok(!site.compose('ps', '--all', '--services').split('\n').includes('mailbox'), 'no mailbox');
    const users = await service('/_konzilo/users');
    assert.deepEqual([users.body.mail, users.body.mailbox], [false, null], 'Forgejo sends no mail');
    assert.equal((await service('/_konzilo/mail')).body.mailbox, null);
  });
});
