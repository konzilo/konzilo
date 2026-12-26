// One of the core's Astro components rendered in Node, with no site built: compiled as Astro compiles it, and rendered by
// Astro's container. What only a build has is stood in for: getImage() gives a version of each width asked for, by the
// master's name, and an asset's address is `/_astro/` and its name.

import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';

// Astro's own compiler and bundler, as Astro has them installed.
const ofAstro = createRequire(import.meta.resolve('astro'));
const { rolldown } = await import(pathToFileURL(ofAstro.resolve('rolldown')).href);
const { transform } = await import(pathToFileURL(ofAstro.resolve('@astrojs/compiler-rs')).href);

const GET_IMAGE = `export const getImage = async ({ src, widths }) => ({
  src: \`/_astro/\${src.name}.webp\`,
  srcSet: { attribute: widths.map((width) => \`/_astro/\${src.name}_\${width}.webp \${width}w\`).join(', ') },
  attributes: { width: widths.at(-1), height: Math.round(widths.at(-1) * src.height / src.width) },
});`;

const compiled = new Map();

async function componentAt(entry) {
  const bundle = await rolldown({
    input: 'virtual:component',
    logLevel: 'silent',
    treeshake: { manualPureFunctions: ['$$createMetadata'] },
    plugins: [{
      name: 'konzilo-component',
      resolveId(id, importer) {
        if (id === 'virtual:component') return id;
        if (id === 'astro:assets' || id === 'astro:content') return `virtual:${id}`;
        if (/\?url\b/.test(id)) return `virtual:url:${id.split('?')[0].split('/').pop()}`;
        // The file itself, without what the address asks a bundler for, such as `?raw`.
        const path = () => fileURLToPath(id.startsWith('file:') ? id : new URL(id, pathToFileURL(importer)));
        if (id.endsWith('?raw')) return `virtual:raw:${path()}`;
        // The loader imports an address of a file's, which only a build resolves.
        if (id.endsWith('.astro') || id.endsWith('/scroll-markers-loader.js')) return path();
        return { id: id.startsWith('.') ? new URL(id, pathToFileURL(importer)).href : import.meta.resolve(id), external: true };
      },
      async load(id) {
        if (id === 'virtual:component') return `export { default } from ${JSON.stringify(entry.href)};`;
        if (id === 'virtual:astro:assets') return GET_IMAGE;
        if (id === 'virtual:astro:content') return 'export const getEntry = async () => undefined;';
        if (id.startsWith('virtual:raw:')) return `export default ${JSON.stringify(await readFile(id.slice('virtual:raw:'.length), 'utf8'))};`;
        if (id.startsWith('virtual:url:')) return `export default ${JSON.stringify(`/_astro/${id.slice('virtual:url:'.length)}`)};`;
        return id.endsWith('.astro') ? transform(await readFile(id, 'utf8'), { filename: id, internalURL: 'astro/compiler-runtime', resultScopedSlot: true }).code : null;
      },
    }],
  });
  try {
    const { output: [{ code }] } = await bundle.generate({ format: 'esm' });
    return (await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)).default;
  } finally {
    await bundle.close();
  }
}

/**
 * A component's HTML.
 * @param {string} name Its path below src/astro, without its extension: `components/Header`.
 * @param {object} [props]
 * @param {Record<string, string>} [slots] The HTML of each slot, by its name.
 * @param {{ locals?: object }} [page] `locals`: the page's Astro.locals.
 */
export async function render(name, props = {}, slots, { locals } = {}) {
  if (!compiled.has(name)) compiled.set(name, componentAt(new URL(`../../src/astro/${name}.astro`, import.meta.url)));
  const container = await AstroContainer.create();
  return container.renderToString(await compiled.get(name), { props, slots, ...(locals ? { locals } : {}) });
}
