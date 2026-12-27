// By which key a site's Forgejo keeps people's second factors locked (ADR 0007), as its settings and its
// database have it, whatever release made them: { hasOwnKey, people, openToAll, shut }, whether it has a
// key of the site's own; the accounts with a second factor, the machine accounts' among them; those whose
// second factor the key opens that Forgejo's source holds for anyone to read, which it goes by where it
// has none of its own; and those whose the key it goes by does not open, who cannot sign in.
//
// `project`: the site's Compose project, whose backup runs. `shell(script)` runs a script where the
// site's Docker is and gives what it wrote, the key among it, so it notes that nowhere.

import { opened, PUBLIC_KEY } from '../../src/forgejo-secrets/sealed.js';

// Run in the image the site's backup runs from, which has Node with SQLite in every release.
const READ = `
const { readFileSync } = require("node:fs");
const { DatabaseSync } = require("node:sqlite");
const key = /^SECRET_KEY *= *(.*)$/m.exec(readFileSync("/v/custom/conf/app.ini", "utf8"));
const rows = new DatabaseSync("/v/data/gitea.db").prepare("SELECT two_factor.id, user.lower_name AS login, two_factor.secret FROM two_factor JOIN user ON user.id = two_factor.uid ORDER BY login").all();
process.stdout.write(JSON.stringify({ key: key ? key[1].trim() : "", rows: rows.map((row) => ({ ...row, secret: Buffer.from(row.secret).toString("hex") })) }));
`;

const opens = (key) => ({ id, secret }) => {
  const bound = Buffer.concat([Buffer.from('secret:'), Buffer.alloc(8)]);
  bound.writeBigUInt64BE(BigInt(id), bound.length - 8);
  return opened(Buffer.from(secret, 'hex'), { key, context: 'totp', bound }) !== null;
};

export async function lockedIn(project, shell) {
  const backup = `$(docker inspect --format '{{.Image}}' $(docker ps --quiet --filter label=com.docker.compose.project=${project} --filter label=com.docker.compose.service=backup --filter label=com.docker.compose.oneoff=False))`;
  const { key, rows } = JSON.parse(await shell(`docker run --rm --network none --user 1000:1000 --volume ${project}_forgejo-data:/v ${backup} node --eval '${READ}'`));
  const names = (some) => some.map(({ login }) => login);
  return {
    hasOwnKey: key !== '' && key !== PUBLIC_KEY,
    people: names(rows),
    openToAll: names(rows.filter(opens(PUBLIC_KEY))),
    shut: names(rows.filter((row) => !opens(key || PUBLIC_KEY)(row))),
  };
}
