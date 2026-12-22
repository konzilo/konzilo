#!/usr/bin/env node
// What the container `person` of a local copy runs (ADR 0011, compose/person.yaml), as the person,
// on Linux, of another user ID than the containers' user's, or whose Docker runs rootless: it
// brings the copy of the site's folder and of the local passwords, which the services mount in
// their place, up to what the person's folder now holds, and ends. Where it cannot read one, it
// says which, and exits 1, so that nothing starts on half a copy.
//
//   node konzilo-person.js

import { copyPasswords, copySite } from '../src/developer/person-copy.js';

try {
  copyPasswords({ given: '/run/secrets', folder: '/from/secrets', to: '/person/secrets' });
  copySite({ from: '/from/site', to: '/person/site' });
} catch (error) {
  console.error(`konzilo: ${error.message}`);
  process.exitCode = 1;
}
