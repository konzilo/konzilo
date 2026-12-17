// Hetzner Cloud's adapter for making a server (server/lib/lab.js): its API, by the token
// HCLOUD_TOKEN gives, which reaches one project alone. A server is made from a system image, at a
// location and of a type the environment may name, with an SSH key made for it, each labelled with
// the labels the test gives, and removed again by its ID, its key too, or by its name where no ID
// is known.

const API = 'https://api.hetzner.cloud/v1';

// The adapter, from `environment`: HCLOUD_TOKEN; KONZILO_TEST_LOCATION, the locations to try in
// turn, apart by commas, `nbg1,fsn1,hel1` unless set; KONZILO_TEST_SERVER_TYPE, the types to try
// in turn at each, `cx33,cpx32` unless set, four processors and 8 GB, on which a site builds; and
// KONZILO_TEST_IMAGE, `ubuntu-26.04` unless set. A location with no room for a type is told by
// Hetzner's refusal to place the server, and the next is tried. A making that names its `type`
// takes that type alone, at each location in turn, as a run that measures the budgets does, which
// were set on one type (ADR 0005).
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
  // Removes `server` and its key, by their IDs, or by its name, `name`, where an ID is not known;
  // one already gone, or none of that name, is no failure.
  const remove = async ({ id = null, key = null, name = null }) => {
    const gone = (error) => /\b404\b/.test(error.message);
    const named = async (kind, field) => (name === null ? [] : (await call('GET', `/${kind}?name=${encodeURIComponent(name)}`))[field].map((one) => one.id));
    for (const server of id === null ? await named('servers', 'servers') : [id]) {
      await call('DELETE', `/servers/${server}`).catch((error) => { if (!gone(error)) throw error; });
    }
    for (const one of key === null ? await named('ssh_keys', 'ssh_keys') : [key]) {
      // A key in use by a server being deleted is refused for a moment.
      for (let tries = 0; ; tries += 1) {
        try {
          await call('DELETE', `/ssh_keys/${one}`);
          break;
        } catch (error) {
          if (gone(error)) break;
          if (tries >= 10) throw error;
          await new Promise((go) => setTimeout(go, 3000));
        }
      }
    }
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
    // project's primary addresses, and of the type `type` alone where it is given: { id, name, ipv4,
    // ipv6, key, type, location }, once it runs. `made` is told each
    // part, { key } and then { id, ipv4, ipv6 }, as soon as Hetzner has made it, so that what fails
    // later is still removed by its ID; where it fails, what it made is removed here, by its name
    // where Hetzner may have made a server it did not name.
    async make({ name, labels, publicKey, ipv6 = true, type: only = null }, { made: noted = () => {} } = {}) {
      const { ssh_key: key } = await call('POST', '/ssh_keys', { name, public_key: publicKey, labels });
      noted({ key: key.id });
      // The server made at the place being tried, if any.
      let made = null;
      // Whether a server may have been made that Hetzner's answer did not name.
      let uncertain = false;
      const refusals = [];
      try {
        for (const location of locations) {
          for (const type of only === null ? types : [only]) {
            made = null;
            try {
              made = await call('POST', '/servers', { name, server_type: type, image, location, ssh_keys: [key.id], labels, start_after_create: true, public_net: { enable_ipv4: true, enable_ipv6: ipv6 !== false } });
            } catch (error) {
              if (!/\b412\b|placement|unavailable|not available/i.test(error.message)) {
                uncertain = true;
                throw error;
              }
              refusals.push(`${type} at ${location}: ${error.message}`);
              continue;
            }
            const server = { id: made.server.id, name, key: key.id, ipv4: made.server.public_net.ipv4.ip, ipv6: made.server.public_net.ipv6?.ip ?? null, type, location };
            noted({ id: server.id, ipv4: server.ipv4, ipv6: server.ipv6 });
            if (await started(server.id)) return server;
            // A server Hetzner gave up on as it started is gone, and the next place is tried.
            refusals.push(`${type} at ${location}: the server was gone before it ran`);
            await call('DELETE', `/servers/${server.id}`).catch(() => {});
          }
        }
        // Each server made here was gone before it ran, and is deleted already.
        made = null;
        throw new Error(`Hetzner placed the server nowhere:\n${refusals.join('\n')}`);
      } catch (error) {
        await remove({ id: made?.server.id ?? null, key: key.id, name: uncertain ? name : null }).catch(() => {});
        throw error;
      }
    },
    remove,
  };
}
