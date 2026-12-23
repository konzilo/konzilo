// A person who signs in for the first time by a first password, as `konzilo first-password` prints it:
// they choose their own at once, since Forgejo asks for it before anything else, and set up a second
// factor (ADR 0007).

import assert from 'node:assert/strict';

import { totp } from '../../src/totp.js';
import { usedCode } from './editor.js';

// Takes `login` through it in the browser of `session`, as openEditor() gives it, from the editor's
// own sign-in of `site`: with the password `first` they were given to `password`, their own. Gives
// the key of the second factor they set up.
export async function choosesOwn({ context, page }, site, { login, first, password }) {
  const shown = async (popup) => assert.fail(`at ${popup.url()}: ${(await popup.locator('body').innerText()).slice(0, 1500)}`);
  const button = page.getByRole('button', { name: /Forgejo/ });
  await button.waitFor();
  // Safari opened no popup for a click right after a load (ADR 0007).
  await page.waitForTimeout(1000);
  const [popup] = await Promise.all([context.waitForEvent('page'), button.click()]);
  await popup.locator('#user_name').waitFor();
  await popup.locator('#user_name').fill(login);
  await popup.locator('#password').fill(first);
  await popup.locator('#password').press('Enter');
  await popup.waitForURL(/change_password/, { timeout: 30_000 }).catch(() => shown(popup));
  await popup.locator('input[name=retype]').waitFor({ timeout: 30_000 }).catch(() => shown(popup));
  await popup.locator('input[name=password]').fill(password);
  await popup.locator('input[name=retype]').fill(password);
  await popup.locator('input[name=retype]').press('Enter');
  await popup.waitForURL((url) => !url.pathname.includes('change_password'), { timeout: 30_000 });
  await popup.goto(`${site.origin.git}/user/settings/security/two_factor/enroll`);
  const key = /Or enter the secret: ([A-Z2-7]+)/.exec(await popup.content())?.[1];
  assert.ok(key, `Forgejo shows the key to enrol with: ${(await popup.locator('body').innerText()).slice(0, 1500)}`);
  const code = totp(key);
  usedCode(login, code);
  await popup.locator('input[name=passcode]').fill(code);
  await popup.locator('input[name=passcode]').press('Enter');
  await popup.waitForURL(`${site.origin.git}/user/settings/security`, { timeout: 30_000 });
  return key;
}
