// How the site's backup stands (ADR 0099), in what the service for editors says of how publishing
// stands, which the Publishing page shows: to an Admin alone, and only where there is something to
// tell, that the site has no destination, or which backup failed, and why.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { buildControl } from '../src/build/record.js';
import { editorsService } from '../src/service/editors.js';

describe('how the site\'s backup stands, in how publishing stands', () => {
  const PEOPLE_NOW = { 'token anna': { login: 'anna', full_name: 'Anna Admin', admin: true }, 'token ebba': { login: 'ebba', full_name: 'Ebba Editor', admin: false } };
  let server;
  let origin;
  let state = null;
  let folder;
  before(async () => {
    const answerOf = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
    const get = async (url, { headers }) => {
      const { pathname } = new URL(url);
      const person = PEOPLE_NOW[headers.authorization];
      if (pathname === '/api/v1/user') return person ? answerOf({ login: person.login, full_name: person.full_name, is_admin: false }) : answerOf({}, 401);
      if (pathname === '/api/v1/repos/org/source') return person ? answerOf({ permissions: { push: true, pull: true } }) : answerOf({}, 404);
      if (pathname === '/api/v1/orgs/org/teams') return answerOf([{ id: 1, name: 'admins' }]);
      if (pathname === '/api/v1/teams/1/members') return answerOf(Object.values(PEOPLE_NOW).filter(({ admin }) => admin).map(({ login }) => ({ login })));
      if (pathname === '/api/v1/repos/org/source/git/trees/main') return answerOf({ tree: [], truncated: false });
      throw new Error(`nothing to say of ${pathname}`);
    };
    folder = mkdtempSync(join(tmpdir(), `konzilo-service-backup-${process.pid}-`));
    const service = editorsService({ forgejo: 'http://forgejo', repository: 'org/source', token: 'read-token', rolesToken: 'roles-token', control: buildControl(join(folder, 'control')), get, backup: () => state, warn: () => {} });
    server = createServer((incoming, outgoing) => service.request(incoming, outgoing));
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    origin = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    await new Promise((go) => {
      server.closeAllConnections();
      server.close(go);
    });
    rmSync(folder, { recursive: true, force: true });
  });
  const backupFor = async (who) => (await (await fetch(`${origin}/_konzilo/status`, { headers: { authorization: `token ${who}` } })).json()).backup;

  test('tells an Admin, and no one else, that the site has no destination, and which backup failed, and why', async () => {
    state = { at: '2026-12-17T03:00:00Z', destinations: [], refused: [] };
    assert.deepEqual(await backupFor('anna'), { none: true, failing: [], mended: [], refused: [] });
    assert.equal(await backupFor('ebba'), null, 'an Editor is told nothing');
    state = { at: '2026-12-17T03:01:00Z', destinations: [{ number: 1, destination: 'sftp:b@example.org:/a', level: 'basic', failing: { at: '2026-12-17T03:00:30Z', reason: 'unreachable', message: 'dial tcp: i/o timeout' } }, { number: 2, destination: 's3:s3.example.com/b', level: 'basic', failing: null }], refused: [] };
    assert.deepEqual(await backupFor('anna'), { none: false, failing: [{ setting: 'KONZILO_BACKUP_1', destination: 'sftp:b@example.org:/a', at: '2026-12-17T03:00:30Z', reason: 'unreachable', message: 'dial tcp: i/o timeout' }], mended: [], refused: [] });
    const at = new Date().toISOString();
    state = { at, destinations: [{ number: 1, destination: 'sftp:b@example.org:/a', level: 'basic', failing: null, mended: { at, key: '4f3a21bc', lost: 1, done: true } }], refused: [] };
    assert.deepEqual(await backupFor('anna'), { none: false, failing: [], mended: [{ setting: 'KONZILO_BACKUP_1', destination: 'sftp:b@example.org:/a', at, lost: 1 }], refused: [] });
    state = { at: '2026-12-17T03:02:00Z', destinations: [{ number: 1, destination: 'sftp:b@example.org:/a', level: 'basic', failing: null }], refused: [] };
    assert.equal(await backupFor('anna'), null, 'nothing to tell once each backup went through');
  });
});
