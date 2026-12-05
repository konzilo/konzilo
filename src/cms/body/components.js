// The site's own components, as the editor's configuration gives them (config.js): the
// directives a body may hold beside the core's elements, which the field's reading and
// its early check take as the intake does. Set once, as the editor starts, before any
// field opens; this module holds no rule data, so that it loads with the first paint.

let declared = {};

export function useComponents(components) {
  declared = components ?? {};
}

export const siteComponents = () => declared;

// The datasets the site declares, by name, as the configuration gives them to each attribute of
// the type `dataset` as its values (config.js): none where no component names one.
export const siteDatasets = () => [...new Set(Object.values(declared).flatMap((component) => Object.values(component.attributes ?? {}).filter((setting) => setting.type === 'dataset').flatMap((setting) => setting.values ?? [])))];
