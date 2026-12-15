// The *Share links* field in a post's form (ADR 0032): beside the post's status, offered while the
// form shows the post a draft or scheduled (shown-status.js), it lists the post's links, each marked where its build failed, a
// personal link with its recipient and when each browser opened it, makes one of a kind the server
// allows, an open link shown this once with a button that copies it, or a personal link for one
// e-mail address, which the service mails there, where the site sends mail, and revokes one; a
// legal page's links are an Admin's alone, and an Editor is told so in place of them. Until it has
// read a saved post's links it stands as for a post with none yet, saying that it reads, with its
// controls switched off (reading.js), so that nothing under it in the form moves. In a coming
// version's form (ADR 0098) it is offered whatever the version's status, makes its links for the
// version's own files, and says that a link shows the version in its post's place until the
// version goes out, and, once it has, that it is shared by its post's address. It is React,
// since that is what Sveltia takes, with its styles on its elements, and it writes nothing: it
// never calls its owner's `onChange`, so it leaves nothing in a post's file.

import { isComingFolder } from '../../format/coming-version.js';
import { signedInCredential } from '../credential.js';
import { say } from '../interface-language.js';
import { plain } from '../plain.js';
import { useReadOnlyWhy } from '../lock/read-only.js';
import { useShownStatus } from '../shown-status.js';
import { busyWhile, keepRead, lastRead, readingLine, roomOf } from '../reading.js';
import { momentShown } from '../submissions/client.js';
import { kindsOffered, makeShare, openingsShown, readShares, revokeShare, sharesHint, shareShown, sharedPaths, sharingOffered, SHARE_KINDS, usualHint } from './client.js';
import { SHARES_WIDGET } from './widget.js';

const TEXT = { margin: '4px 0', font: '14px/1.4 system-ui, sans-serif', overflowWrap: 'anywhere' };
const QUIET = { ...TEXT, color: '#6e7781' };
const LIST = { margin: '4px 0 8px', padding: 0, listStyle: 'none', font: '14px/1.4 system-ui, sans-serif' };
const ROW = { display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap', margin: '4px 0' };
const BUTTON = { font: '14px/1.4 system-ui, sans-serif', padding: '2px 10px', cursor: 'pointer' };
const MADE = { margin: '8px 0', padding: 8, border: '1px solid rgba(128, 128, 128, 0.5)', borderRadius: 4 };

const react = () => globalThis.__SVELTIA_CMS_REACT__;

const OPENINGS = { margin: '0 0 0 1em', padding: 0, listStyle: 'none', flexBasis: '100%', color: '#6e7781' };
const KINDS = { border: 0, margin: '4px 0', padding: 0, display: 'flex', gap: 12, flexWrap: 'wrap', font: '14px/1.4 system-ui, sans-serif' };

// The kind of link the form is set to make: the one chosen while it can be made, else the first
// that can.
const kindAmong = (chosen, kinds, personal) => {
  const offered = kindsOffered(kinds, personal);
  return offered.includes(chosen) ? chosen : offered[0] ?? chosen;
};

const PROBLEMS = { adminOnly: 'shares.adminOnly', published: 'shares.publishedPost', kindOff: 'shares.kindOff', notEmail: 'shares.notEmail', mailOff: 'shares.noMail', mailFailed: 'shares.mailFailed', failed: 'shares.failed' };
// Why no link was made in a coming version's form, where the reason is its own: the version has
// gone out, its post is not published, or its post is not there.
const VERSION_PROBLEMS = { ...PROBLEMS, published: 'shares.versionOut', postUnpublished: 'shares.postUnpublished', noPost: 'shares.noPost' };

export function sharesField({ credential = signedInCredential } = {}) {
  return function KonziloShares({ entry, field, forID }) {
    const { createElement: h, useEffect, useState } = react();
    const id = entry?.get('slug');
    const collection = entry?.get('collection');
    const languages = plain(field?.get('languages')) ?? [];
    // The status the form shows, which a post that went out at its moment is shown by too.
    const { status } = useShownStatus(react(), entry);
    // A coming version's form, by the collection it is in.
    const version = isComingFolder(collection);
    // A coming version that has gone out is its post, as the form's lock says (lock/keeper.js).
    const wentOut = useReadOnlyWhy(react()) === 'wentOut';
    const problems = version ? VERSION_PROBLEMS : PROBLEMS;
    // What the post's form last read, which one drawn anew shows at once (reading.js): the service's
    // answer, or that a legal page's links are an Admin's alone.
    const kept = `${SHARES_WIDGET} ${collection}/${id}`;
    const last = id ? lastRead(credential, kept) : undefined;
    const [shares, setShares] = useState(last?.shares);
    const [days, setDays] = useState(last?.days ?? null);
    const [personal, setPersonal] = useState(last?.personal ?? false);
    const [kinds, setKinds] = useState(last?.kinds ?? SHARE_KINDS);
    const [kind, setKind] = useState(kindAmong('open', last?.kinds ?? [], last?.personal ?? false));
    const [address, setAddress] = useState('');
    const [adminOnly, setAdminOnly] = useState(last?.adminOnly === true);
    const [made, setMade] = useState(null);
    const [problem, setProblem] = useState(null);
    const [copied, setCopied] = useState(false);
    const [busy, setBusy] = useState(false);
    // Until it has read the post's links, it stands as it most often does once it has: as a post
    // with no links yet, with room for its hint.
    const [reading, setReading] = useState(last === undefined);

    const answered = (answer) => {
      const why = Object.keys(answer ?? { failed: true }).find((key) => answer?.[key] === true && problems[key]);
      if (answer === null || why !== undefined) {
        setProblem(problems[why] ?? problems.failed);
        return false;
      }
      setProblem(null);
      return true;
    };
    const load = async () => {
      const answer = await readShares({ credential, post: id });
      setReading(false);
      setAdminOnly(answer?.adminOnly === true);
      if (answer?.adminOnly === true) keepRead(credential, kept, { adminOnly: true });
      if (!answered(answer)) return;
      keepRead(credential, kept, answer);
      setShares(answer.shares);
      setDays(answer.days);
      setPersonal(answer.personal);
      setKinds(answer.kinds);
      setKind((chosen) => kindAmong(chosen, answer.kinds, answer.personal));
    };
    useEffect(() => {
      if (id) void load();
    }, [id]);

    if (!id) return h('p', { style: TEXT }, version ? say('shares.versionNotSaved') : say('shares.notSaved'));
    if (!sharingOffered(status, collection)) return h('p', { style: QUIET }, say('shares.publishedPost'));
    if (version && wentOut) return h('p', { style: QUIET }, say('shares.versionOut'));

    const act = async (work) => {
      setBusy(true);
      try {
        await work();
      } finally {
        setBusy(false);
      }
    };
    const make = (path) => act(async () => {
      setCopied(false);
      const answer = await makeShare({ credential, path, kind, address });
      if (!answered(answer)) return;
      setMade({ link: answer.link ?? null, address: answer.share.address ?? null, endsAt: answer.share.endsAt });
      if (kind === 'personal') setAddress('');
      await load();
    });
    const revoke = (share) => act(async () => {
      if (answered(await revokeShare({ credential, id: share.id }))) await load();
    });
    const copy = async () => {
      try {
        await globalThis.navigator.clipboard.writeText(made.link);
        setCopied(true);
      } catch {
        setCopied(false);
      }
    };

    if (adminOnly) return h('p', { role: 'alert', style: QUIET }, say('shares.adminOnly'));
    const paths = sharedPaths(collection, id, languages);
    // Nothing can be made where the server allows personal links alone and the site sends no mail.
    const makes = kindsOffered(kinds, personal).length > 0;
    return h('div', { className: 'konzilo-shares', id: forID, ...busyWhile(reading) },
      reading ? readingLine(say('shares.reading'), { style: QUIET, room: usualHint({ version }) }) : typeof days === 'number' ? h('p', { style: QUIET }, sharesHint(days, { version })) : null,
      problem ? h('p', { role: 'alert', style: { ...TEXT, color: '#cf222e' } }, say(problem)) : null,
      made?.address ? h('div', { style: MADE, 'data-share-made': '', role: 'status' },
        h('p', { style: TEXT }, say('shares.mailed', { address: made.address, ends: momentShown(made.endsAt) }))) : null,
      made?.link ? h('div', { style: MADE, 'data-share-made': '' },
        h('p', { style: TEXT }, version ? say('shares.versionMade', { ends: momentShown(made.endsAt) }) : say('shares.made', { ends: momentShown(made.endsAt) })),
        h('div', { style: ROW },
          h('input', { type: 'text', readOnly: true, value: made.link, 'aria-label': say('shares.linkLabel'), style: { flex: '1 1 20em', font: '13px/1.4 ui-monospace, monospace' }, onFocus: (event) => event.target.select() }),
          h('button', { type: 'button', style: BUTTON, onClick: copy }, copied ? say('shares.copied') : say('shares.copy')))) : null,
      reading ? roomOf(say('shares.none'), TEXT) : shares === undefined ? null : shares.length === 0 ? h('p', { style: TEXT }, say('shares.none')) : h('ul', { style: LIST },
        shares.map((share) => h('li', { key: share.id, style: ROW, 'data-share': share.state },
          h('span', null, shareShown(share)),
          share.buildFailed ? h('span', { style: { color: '#cf222e' }, 'data-share-unbuilt': '' }, version ? say('shares.versionNotBuilt') : say('shares.notBuilt')) : null,
          share.state === 'open' ? h('button', { type: 'button', style: BUTTON, disabled: busy, onClick: () => revoke(share) }, say('shares.revoke')) : null,
          share.kind === 'personal' ? h('ul', { style: OPENINGS }, openingsShown(share).map((words, at) => h('li', { key: at, 'data-share-opening': '' }, words))) : null))),
      // A choice of kind only where the server allows both.
      kinds.length > 1 ? h('fieldset', { style: KINDS },
        h('legend', { style: { padding: 0, marginBottom: 4 } }, say('shares.kind')),
        ...[['open', 'shares.kindOpen'], ['personal', 'shares.kindPersonal']].filter(([value]) => kinds.includes(value)).map(([value, words]) => h('label', { key: value, style: { display: 'flex', gap: 4, alignItems: 'baseline' } },
          h('input', { type: 'radio', name: `${forID ?? 'konzilo-shares'}-kind`, value, checked: kind === value, disabled: reading || busy || (value === 'personal' && !personal), onChange: () => setKind(value) }),
          say(words)))) : null,
      shares !== undefined && kinds.includes('personal') && !personal ? h('p', { style: QUIET }, say('shares.noMail')) : null,
      makes && kind === 'personal' ? h('div', { style: ROW },
        h('input', { type: 'email', value: address, 'aria-label': say('shares.address'), placeholder: say('shares.address'), autoComplete: 'off', style: { flex: '1 1 20em', font: '14px/1.4 system-ui, sans-serif' }, onChange: (event) => setAddress(event.target.value) })) : null,
      makes ? h('div', { style: ROW }, paths.map(({ path, language }) => h('button', { key: path, type: 'button', style: BUTTON, disabled: reading || busy, onClick: () => make(path) }, kind === 'personal'
        ? (language ? say('shares.makePersonalIn', { language }) : say('shares.makePersonal'))
        : (language ? say('shares.makeIn', { language }) : say('shares.make'))))) : null);
  };
}
