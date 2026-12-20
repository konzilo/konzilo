// A press on Save in Sveltia's form, and its *Entry saved.* (ADR 0105). Sveltia keeps one notice,
// which it shows for five seconds after a save, and a save made while it shows shows nothing new:
// the notice of this save is the one that comes once the notice of the save before has gone.

// Presses Save on `page`, and settles once this save's notice shows, within `timeout` where given.
export async function saveSeen(page, { timeout } = {}) {
  const notice = page.getByText('Entry saved.');
  await notice.first().waitFor({ state: 'detached', timeout: 30_000 });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await notice.first().waitFor({ timeout });
}
