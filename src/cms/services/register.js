// The Services form in Sveltia (ADR 0049, ADR 0029): the core's own field that keeps a service's
// id out of sight, and the check at Save, which gives each new service its id from its name,
// leaves out what is left empty, and stops a service the build would refuse, naming the service,
// the field and the reason. The intake checks again, and refuses a change to the file by anyone
// but an Admin (ADR 0008).

import { plain } from '../plain.js';
import { refuseAtSave } from '../refusals.js';
import { say } from '../interface-language.js';
import { SERVICE_ID_WIDGET } from './widget.js';

// `services`: the generated configuration's `konzilo.services`, the file and every public host the
// site answers on.
export function registerServices(CMS, config, services) {
  // A service's id draws nothing, and its section is hidden (form.css): the check at Save writes it.
  CMS.registerFieldType(SERVICE_ID_WIDGET, function KonziloServiceId() {
    return null;
  });
  if (!services) return;
  const file = (config.collections ?? []).flatMap((one) => one.files ?? []).find((one) => one.file === services.file);
  const fields = file?.fields?.[0]?.fields ?? [];
  // The host the editor is on, unless the site's address has the same name, as on a local copy,
  // where they differ only by port.
  const here = globalThis.location.hostname;
  const adminHost = new URL(config.site_url).hostname === here ? null : here;
  CMS.registerEventListener({
    name: 'preSave',
    handler: async ({ entry }) => {
      if (entry.get('path') !== services.file) return undefined;
      const { servicesAtSave } = await import('./check.js');
      const { services: saved, refusal } = servicesAtSave(plain(entry.get('data')), { adminHost, publicHosts: services.publicHosts, fields });
      if (refusal !== null) refuseAtSave(refusal, say('serviceCheck.refused'));
      // Sveltia writes the data given back from here (ADR 0029).
      return entry.get('data').set('services', saved);
    },
  });
}
