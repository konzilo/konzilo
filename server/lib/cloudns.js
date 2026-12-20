// ClouDNS's adapter for setting DNS records (server/lib/lab.js): its API, as a sub-user whom
// CLOUDNS_SUB_AUTH_USER names, with CLOUDNS_AUTH_PASSWORD, or one whom CLOUDNS_SUB_AUTH_ID names,
// in the zone KONZILO_TEST_ZONE names. It sets a record by its name and removes it by its ID, lists
// those below a label, and tells when every one of the zone's servers answers with what was set.

const API = 'https://api.cloudns.net';

export function cloudnsNames(environment, { get = fetch } = {}) {
  const zone = environment.KONZILO_TEST_ZONE;
  const password = environment.CLOUDNS_AUTH_PASSWORD;
  const user = environment.CLOUDNS_SUB_AUTH_USER ? ['sub-auth-user', environment.CLOUDNS_SUB_AUTH_USER] : environment.CLOUDNS_SUB_AUTH_ID ? ['sub-auth-id', environment.CLOUDNS_SUB_AUTH_ID] : null;
  if (!zone || !password || !user) throw new Error('the ClouDNS adapter needs KONZILO_TEST_ZONE, CLOUDNS_AUTH_PASSWORD and CLOUDNS_SUB_AUTH_USER or CLOUDNS_SUB_AUTH_ID, a sub-user that reaches the zone');
  // Every answer is 200; a write that failed says so in its body.
  const call = async (method, parameters) => {
    const body = new URLSearchParams([user, ['auth-password', password], ['domain-name', zone], ...Object.entries(parameters)]);
    const answer = await get(`${API}/${method}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });
    if (!answer.ok) throw new Error(`ClouDNS answered ${method} with ${answer.status}`);
    const parsed = await answer.json();
    if (parsed?.status === 'Failed') throw new Error(`ClouDNS refused ${method}: ${parsed.statusDescription}`);
    return parsed;
  };
  // A name below the zone, as ClouDNS names its host: what comes before the zone.
  const hostOf = (name) => {
    if (!name.endsWith(`.${zone}`)) throw new Error(`${name} is not below the zone ${zone}`);
    return name.slice(0, -zone.length - 1);
  };

  return {
    zone,
    // An `A` or `AAAA` record of `name` with `value`, its time to live a minute: { id, name, type }.
    async set({ name, type, value }) {
      const { data } = await call('dns/add-record.json', { 'record-type': type, host: hostOf(name), record: value, ttl: '60' });
      return { id: String(data.id), name, type };
    },
    // Removes the record `id`; one already gone is no failure.
    async remove({ id }) {
      try {
        await call('dns/delete-record.json', { 'record-id': id });
      } catch (error) {
        if (!/not found|invalid record/i.test(error.message)) throw error;
      }
    },
    // The records at the label `label` below the zone and below it, each { id, name, type }.
    async below(label) {
      const listed = await call('dns/records.json', {});
      return Object.values(listed ?? {}).filter(({ host }) => host === label || host.endsWith(`.${label}`))
        .map(({ id, host, type }) => ({ id: String(id), name: `${host}.${zone}`, type }));
    },
    // Whether every one of the zone's servers answers with the zone as it now is.
    async served() {
      return (await call('dns/is-updated.json', {})) === true;
    },
  };
}
