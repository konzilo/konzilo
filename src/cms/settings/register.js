// The core's field for a setting with a default (ADR 0033): Sveltia's own field for the setting,
// a switch, a number, a choice or a text, drawn through `CMS.getFieldType`, which shows the
// setting's default while the settings file holds no value, and leaves the file with none when the
// default is chosen again (value.js).
//
// Sveltia gives a field's default to an existing file only where the file holds the setting's
// group, and then writes it into the file at the next save; where the file lacks the group, it shows
// a switch off and a number empty. So the setting is given no default of its own in the
// configuration (config.js), and its field's settings are:
//   field: {...}   Sveltia's field for the setting, as it would be declared, with its `default`
// A setting nobody touches keeps no value, so a save leaves it out of the file, and a closed bar
// with nothing else in it stays closed.

import { coreSettings } from '../../migrations/core-settings.js';
import { plain } from '../plain.js';
import { keptValue, sameValue, shownValue } from './value.js';
import { SETTING_WIDGET } from './widget.js';

const SETTINGS_FILE = 'settings.json';

export function registerSettings(CMS) {
  const React = globalThis.__SVELTIA_CMS_REACT__;
  const h = React.createElement;

  CMS.registerFieldType(SETTING_WIDGET, function KonziloSetting(props) {
    const { value, onChange, field } = props;
    const shown = field.get('field');
    const { widget, default: preset } = plain(shown);
    const control = CMS.getFieldType(widget)?.control;
    const held = plain(value);
    // What the field shows once it is changed here, as `{ value }`: a number or a text being
    // typed shows what is typed, also where the setting then holds no value, the default typed
    // again or the field emptied on the way to another value.
    const [chosen, setChosen] = React.useState(null);
    const written = React.useRef(held);
    // A value from elsewhere, Sveltia's menu of the field among them, shows as it is, with the
    // default where it is none.
    React.useEffect(() => {
      if (!sameValue(held, written.current)) {
        written.current = held;
        setChosen(null);
      }
    }, [held]);
    if (!control) return null;
    return h(control, {
      ...props,
      field: shown,
      value: chosen ? chosen.value : shownValue(held, preset),
      onChange: (next) => {
        const given = plain(next);
        setChosen({ value: given });
        written.current = keptValue(given, preset);
        onChange(written.current);
      },
    });
  });
}

// At Save of the site settings, what they hold is brought through the core's own migration steps
// (migrations/core-settings.js), as a build brings the source's settings through them, so that a
// form opened over settings in an older shape, or given a revision of them from before, saves them
// in the code's: a publisher's country written in each language is saved as its code, or left
// empty where the step cannot tell which country it is, which the build then warns of. The steps
// need no record, and tell by the settings themselves whether there is anything to do, so the page
// runs them itself and never asks the service, nor refuses a save, for them. `languages`: the
// site's, each { locale, tag }, as the editor's configuration names them.
export function registerCoreSteps(CMS, languages) {
  CMS.registerEventListener({
    name: 'preSave',
    handler: ({ entry }) => {
      if (entry.get('path') !== SETTINGS_FILE) return undefined;
      const brought = coreSettings(plain(entry.get('data')), { languages });
      if (brought.by.length === 0) return undefined;
      return entry.set('data', entry.get('data').clear().merge(brought.value));
    },
  });
}
