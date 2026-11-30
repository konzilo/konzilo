// The *Share links* field in a post's form (ADR 0032): beside the post's status, offered while the
// post is a draft or scheduled, it lists the post's links, each marked where its build failed,
// makes one, shown this once with a button that copies it, and revokes one; a legal page's links
// are an Admin's alone, and an Editor is told so in place of them. It is React, since that is what
// Sveltia takes, with its styles on its elements, and it writes nothing: it never calls its owner's
// `onChange`, so it leaves nothing in a post's file.

import { signedInCredential } from '../credential.js';
import { postValues } from '../groups/values.js';
import { say } from '../interface-language.js';
import { plain } from '../plain.js';
import { momentShown } from '../submissions/client.js';
import { makeShare, readShares, revokeShare, sharesHint, shareShown, sharedPaths, sharingOffered } from './client.js';

const TEXT = { margin: '4px 0', font: '14px/1.4 system-ui, sans-serif', overflowWrap: 'anywhere' };
const QUIET = { ...TEXT, color: '#6e7781' };
const LIST = { margin: '4px 0 8px', padding: 0, listStyle: 'none', font: '14px/1.4 system-ui, sans-serif' };
const ROW = { display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap', margin: '4px 0' };
const BUTTON = { font: '14px/1.4 system-ui, sans-serif', padding: '2px 10px', cursor: 'pointer' };
const MADE = { margin: '8px 0', padding: 8, border: '1px solid rgba(128, 128, 128, 0.5)', borderRadius: 4 };

const react = () => globalThis.__SVELTIA_CMS_REACT__;

const PROBLEMS = { adminOnly: 'shares.adminOnly', published: 'shares.publishedPost', failed: 'shares.failed' };

export function sharesField({ credential = signedInCredential } = {}) {
  return function KonziloShares({ entry, field, forID }) {
    const { createElement: h, useEffect, useState } = react();
    const id = entry?.get('slug');
    const collection = entry?.get('collection');
    const languages = plain(field?.get('languages')) ?? [];
    const { status = '' } = postValues(entry?.get('data'));
    const [shares, setShares] = useState(undefined);
    const [days, setDays] = useState(null);
    const [adminOnly, setAdminOnly] = useState(false);
    const [made, setMade] = useState(null);
    const [problem, setProblem] = useState(null);
    const [copied, setCopied] = useState(false);
    const [busy, setBusy] = useState(false);

    const answered = (answer) => {
      if (answer === null || answer.failed || answer.adminOnly || answer.published) {
        setProblem(PROBLEMS[Object.keys(answer ?? { failed: true }).find((key) => PROBLEMS[key])] ?? PROBLEMS.failed);
        return false;
      }
      setProblem(null);
      return true;
    };
    const load = async () => {
      const answer = await readShares({ credential, post: id });
      setAdminOnly(answer?.adminOnly === true);
      if (!answered(answer)) return;
      setShares(answer.shares);
      setDays(answer.days);
    };
    useEffect(() => {
      if (id) void load();
    }, [id]);

    if (!id) return h('p', { style: TEXT }, say('shares.notSaved'));
    if (!sharingOffered(status)) return h('p', { style: QUIET }, say('shares.publishedPost'));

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
      const answer = await makeShare({ credential, path });
      if (!answered(answer)) return;
      setMade({ link: answer.link, endsAt: answer.share.endsAt });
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
    return h('div', { className: 'konzilo-shares', id: forID },
      typeof days === 'number' ? h('p', { style: QUIET }, sharesHint(days)) : null,
      problem ? h('p', { role: 'alert', style: { ...TEXT, color: '#cf222e' } }, say(problem)) : null,
      made ? h('div', { style: MADE, 'data-share-made': '' },
        h('p', { style: TEXT }, say('shares.made', { ends: momentShown(made.endsAt) })),
        h('div', { style: ROW },
          h('input', { type: 'text', readOnly: true, value: made.link, 'aria-label': say('shares.linkLabel'), style: { flex: '1 1 20em', font: '13px/1.4 ui-monospace, monospace' }, onFocus: (event) => event.target.select() }),
          h('button', { type: 'button', style: BUTTON, onClick: copy }, copied ? say('shares.copied') : say('shares.copy')))) : null,
      shares === undefined ? null : shares.length === 0 ? h('p', { style: TEXT }, say('shares.none')) : h('ul', { style: LIST },
        shares.map((share) => h('li', { key: share.id, style: ROW, 'data-share': share.state },
          h('span', null, shareShown(share)),
          share.buildFailed ? h('span', { style: { color: '#cf222e' }, 'data-share-unbuilt': '' }, say('shares.notBuilt')) : null,
          share.state === 'open' ? h('button', { type: 'button', style: BUTTON, disabled: busy, onClick: () => revoke(share) }, say('shares.revoke')) : null))),
      h('div', { style: ROW }, paths.map(({ path, language }) => h('button', { key: path, type: 'button', style: BUTTON, disabled: busy, onClick: () => make(path) }, language ? say('shares.makeIn', { language }) : say('shares.make')))));
  };
}
