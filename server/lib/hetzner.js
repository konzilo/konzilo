// Hetzner Cloud's adapter for making a server (server/lib/lab.js): its API, by the token
// HCLOUD_TOKEN gives, which reaches one project alone. A server is made from a system image, at a
// location and of a type the environment may name, with an SSH key made for it, each labelled with
// the labels the test gives, and removed again by its ID, its key too.

const API = 'https://api.hetzner.cloud/v1';

// The adapter, from `environment`: HCLOUD_TOKEN; KONZILO_TEST_LOCATION, the locations to try in
// turn, apart by commas, `nbg1,fsn1,hel1` unless set; KONZILO_TEST_SERVER_TYPE, the types to try
// in turn at each, `cx33,cpx32` unless set, four processors and 8 GB, on which a site builds; and
// KONZILO_TEST_IMAGE, `ubuntu-26.04` unless set. A location with no room for a type is told by
// Hetzner's refusal to place the server, and the next is tried.
export function hetznerServers(environment, { get = fetch } = {}) {
  const token = environment.HCLOUD_TOKEN;
  if (!token) throw new Error('the Hetzner adapter needs HCLOUD_TOKEN, a token of the project the test may make servers in');
  const listOf = (value, fallback) => (value || fallback).split(',').map((one) => one.trim()).filter(Boolean);
  const locations = listOf(environment.KONZILO_TEST_LOCATION, 'nbg1,fsn1,hel1');
  const types = listOf(environment.KONZILO_TEST_SERVER_TYPE, 'cx33,cpx32');
  const image = environment.KONZILO_TEST_IMAGE || 'ubuntu-26.04';
  const call = async (method, path, body) => {
    const answer = await get(`${API}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await answer.text();
    const parsed = text ? JSON.parse(text) : null;
    if (!answer.ok) throw new Error(`Hetzner answered ${method} ${path} with ${answer.status}: ${parsed?.error?.message ?? text}`);
    return parsed;
  };
  const selector = (labels) => Object.entries(labels).map(([key, value]) => `${key}=${value}`).join(',');
  // Whether the server `id` runs, waiting three minutes at most for it: false where it is gone
  // before it runs, as one Hetzner gave up on as it started is.
  const started = async (id) => {
    for (let tries = 0; tries < 60; tries += 1) {
      try {
        const { server: now } = await call('GET', `/servers/${id}`);
        if (now.status === 'running') return true;
      } catch (error) {
        if (/\b404\b/.test(error.message)) return false;
        throw error;
      }
      await new Promise((go) => setTimeout(go, 3000));
    }
    return true;
  };

  return {
    where: `${types.join(' or ')} at ${locations.join(' or ')}, ${image}`,
    // The servers with every one of `labels`, each { id, name }.
    async list(labels) {
      const { servers } = await call('GET', `/servers?label_selector=${encodeURIComponent(selector(labels))}&per_page=50`);
      return servers.map(({ id, name }) => ({ id, name }));
    },
    // A server named `name`, with `labels`, that the public key `publicKey` signs in to as root,
    // with an IPv6 address unless `ipv6` is false, as one that needs none, which spares the
    // project's primary addresses: { id, name, ipv4, ipv6, key }, once it runs.
    async make({ name, labels, publicKey, ipv6 = true }) {
      const { ssh_key: key } = await call('POST', '/ssh_keys', { name, public_key: publicKey, labels });
      const refusals = [];
      try {
        for (const location of locations) {
          for (const type of types) {
            let made;
            try {
              made = await call('POST', '/servers', { name, server_type: type, image, location, ssh_keys: [key.id], labels, start_after_create: true, public_net: { enable_ipv4: true, enable_ipv6: ipv6 !== false } });
            } catch (error) {
              if (!/\b412\b|placement|unavailable|not available/i.test(error.message)) throw error;
              refusals.push(`${type} at ${location}: ${error.message}`);
              continue;
            }
            const server = { id: made.server.id, name, key: key.id, ipv4: made.server.public_net.ipv4.ip, ipv6: made.server.public_net.ipv6?.ip ?? null };
            if (await started(server.id)) return server;
            // A server Hetzner gave up on as it started is gone, and the next place is tried.
            refusals.push(`${type} at ${location}: the server was gone before it ran`);
            await call('DELETE', `/servers/${server.id}`).catch(() => {});
          }
        }
        throw new Error(`Hetzner placed the server nowhere:\n${refusals.join('\n')}`);
      } catch (error) {
        await call('DELETE', `/ssh_keys/${key.id}`).catch(() => {});
        throw error;
      }
    },
    // Removes `server` and its key, by their IDs; one already gone is no failure.
    async remove({ id, key }) {
      const gone = (error) => /\b404\b/.test(error.message);
      if (id) await call('DELETE', `/servers/${id}`).catch((error) => { if (!gone(error)) throw error; });
      if (key) {
        // A key in use by a server being deleted is refused for a moment.
        for (let tries = 0; ; tries += 1) {
          try {
            await call('DELETE', `/ssh_keys/${key}`);
            break;
          } catch (error) {
            if (gone(error)) break;
            if (tries >= 10) throw error;
            await new Promise((go) => setTimeout(go, 3000));
          }
        }
      }
    },
  };
}
