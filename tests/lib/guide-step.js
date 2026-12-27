// The migration steps the guide gives as examples, site-template/README.md, each as a developer who
// follows the guide writes it.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const guide = readFileSync(fileURLToPath(new URL('../../site-template/README.md', import.meta.url)), 'utf8');

// The text of the guide's step `name`, such as `0001-rename-summary`, without the line that names its file.
export const guideStep = (name) => new RegExp(`\`\`\`js\\n {3}// migrations/${name}\\.js\\n([\\s\\S]*?) {3}\`\`\``).exec(guide)[1].replace(/^ {3}/gm, '');
