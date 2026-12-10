// A local copy's mailbox (ADR 0003), read as a developer's browser reads it, through the page
// Mailpit serves at the copy's mail port, by its API.

// Each mail in the mailbox at `origin` to `address`, oldest first, each { from, to, replyTo,
// subject, text }, the addresses alone, and its plain text as Mailpit gives it.
export async function mailsTo(origin, address) {
  const listed = await fetch(`${origin}/api/v1/messages?limit=500`);
  if (!listed.ok) throw new Error(`the mailbox answered ${listed.status}`);
  const { messages } = await listed.json();
  const wanted = address.toLowerCase();
  const to = messages.filter(({ To = [] }) => To.some(({ Address }) => Address.toLowerCase() === wanted)).reverse();
  return Promise.all(to.map(async ({ ID, Subject }) => {
    const message = await fetch(`${origin}/api/v1/message/${ID}`);
    if (!message.ok) throw new Error(`the mailbox answered ${message.status} for a mail`);
    const { From, To, ReplyTo, Text } = await message.json();
    const addresses = (list) => (list ?? []).map(({ Address }) => Address);
    return { from: From?.Address ?? null, to: addresses(To), replyTo: addresses(ReplyTo), subject: Subject, text: Text };
  }));
}
