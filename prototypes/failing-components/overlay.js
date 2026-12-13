// PROTOTYPE, throwaway. In each page of the stand-in preview: a failing component drawn where it
// stands, blurred as it last looked, with a short word that it has a fault, and a component
// that was never drawn as an empty placeholder in its place. What the fault is, the editor tells:
// a click on the component goes to it there, as a click on any part of the page goes to its block.
// The editor's page says which. A
// real preview would find each block by its mark, `data-konzilo-block`; a built page has none, so
// this one goes by the design system's markup.

(() => {
  const TAG = 'konziloPrototype';
  const RED = '#c53030';
  const WITHIN = { list: '.kn-actions, .kn-logos, .kn-key-figures', small: '.kn-fine-print', cards: '.kn-cards, .kn-timeline, .kn-card-grid', 'post-list': '.kn-post-list', other: '.konzilo-table' };
  const TRIANGLE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5 15 14H1z" fill="#c53030"/><path d="M8 6v4M8 11.7v.3" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg>';

  const style = document.createElement('style');
  style.textContent = `
.konzilo-consent { display: none !important; }
.kp-layer { position: absolute; z-index: 20; box-sizing: border-box; display: grid; place-items: center; padding: calc(12px * var(--kp-k)); border: calc(2px * var(--kp-k)) dashed ${RED}; border-radius: calc(4px * var(--kp-k)); background: rgba(255, 255, 255, 0.3); -webkit-backdrop-filter: blur(calc(4px * var(--kp-k))) saturate(0.6); backdrop-filter: blur(calc(4px * var(--kp-k))) saturate(0.6); cursor: pointer; }
.kp-layer[data-active] { border-style: solid; border-width: calc(3px * var(--kp-k)); }
.kp-layer[data-state="new"] { -webkit-backdrop-filter: none; backdrop-filter: none; background: none; }
.kp-card { position: sticky; top: calc(16px * var(--kp-k)); bottom: calc(16px * var(--kp-k)); box-sizing: border-box; max-width: min(100%, calc(460px * var(--kp-k))); display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: calc(8px * var(--kp-k)); padding: calc(7px * var(--kp-k)) calc(14px * var(--kp-k)) calc(7px * var(--kp-k)) calc(10px * var(--kp-k)); border: calc(1px * var(--kp-k)) solid ${RED}; border-radius: calc(999px * var(--kp-k)); background: #fff; color: #1c1c1c; font: calc(14px * var(--kp-k))/1.45 system-ui, sans-serif; text-align: start; box-shadow: 0 calc(6px * var(--kp-k)) calc(24px * var(--kp-k)) rgba(0, 0, 0, 0.2); }
.kp-layer[data-small] { padding: 0; }
.kp-layer[data-small] .kp-card { position: absolute; top: calc(100% + 8px * var(--kp-k)); bottom: auto; left: 0; width: max-content; max-width: calc(460px * var(--kp-k)); }
.kp-card svg { display: block; width: 1.4em; height: 1.4em; }
.kp-card strong { display: block; font-weight: 600; color: #a12424; }
.kp-aiming, .kp-aiming * { cursor: crosshair !important; }
.kp-aim { position: absolute; z-index: 40; box-sizing: border-box; pointer-events: none; outline: calc(2px * var(--kp-k)) solid #6b3fd4; background: rgba(107, 63, 212, 0.12); }
.kp-pin { position: absolute; z-index: 41; width: calc(24px * var(--kp-k)); height: calc(24px * var(--kp-k)); margin: calc(-24px * var(--kp-k)) 0 0 0; padding: 0; border: calc(2px * var(--kp-k)) solid #fff; border-radius: 50% 50% 50% 0; background: #6b3fd4; color: #fff; font: 700 calc(12px * var(--kp-k))/1 system-ui, sans-serif; cursor: pointer; box-shadow: 0 calc(2px * var(--kp-k)) calc(6px * var(--kp-k)) rgba(0, 0, 0, 0.35); }
.kp-new { position: relative; box-sizing: border-box; min-height: calc(190px * var(--kp-k)); padding: calc(12px * var(--kp-k)) calc(16px * var(--kp-k)); background: repeating-linear-gradient(135deg, #f1f1f1 0 16px, #e7e7e7 16px 32px); color: #5a5a5a; font: 600 calc(11px * var(--kp-k))/1 system-ui, sans-serif; letter-spacing: 0.06em; text-transform: uppercase; }
`;
  document.head.append(style);

  let marks = [];
  // The mark of the component the field's selected block is, or is in: its line is whole.
  let active = null;
  const lit = () => {
    for (const { layer, key } of made) layer.toggleAttribute('data-active', key === active);
  };
  const k = () => Number(document.documentElement.style.getPropertyValue('--kp-k')) || 1;
  const made = [];

  const tops = () => [...document.querySelectorAll('main > section')];

  // The element a block was drawn as: a block at the top of the body is a band of the page, and
  // one within it the band's part that the design system drew it as.
  function drawnAs(place) {
    const band = tops()[place.top];
    if (!band || place.child === undefined) return band ?? null;
    const body = band.querySelector('.kn-section-body');
    if (body) {
      const parts = [...body.children];
      const part = parts[place.child - (place.of - parts.length)];
      if (part) return part;
    }
    return (WITHIN[place.name] && band.querySelector(WITHIN[place.name])) || band;
  }

  // A placeholder where a block that was never drawn would stand.
  function placeholderFor(mark) {
    const holder = document.createElement('div');
    holder.className = 'kp-new';
    holder.dataset.kpKey = `new-${mark.key}`;
    holder.textContent = mark.newLabel;
    const { place } = mark;
    if (place.top === undefined) {
      const bands = tops();
      const before = place.before === null ? null : bands[place.before];
      if (before) before.before(holder);
      else (bands.at(-1) ?? document.querySelector('main')).after(holder);
    } else {
      const band = tops()[place.top];
      (band?.querySelector('.kn-section-body') ?? band?.querySelector('.kn-band-content') ?? band ?? document.body).append(holder);
    }
    return holder;
  }

  function layerFor(mark, target) {
    const layer = document.createElement('div');
    layer.className = 'kp-layer';
    layer.dataset.state = mark.place.state;
    layer.dataset.kpKey = mark.key;
    const card = document.createElement('div');
    card.className = 'kp-card';
    card.setAttribute('role', 'alert');
    const title = document.createElement('strong');
    title.textContent = mark.title;
    const icon = document.createElement('span');
    icon.innerHTML = TRIANGLE;
    card.append(icon, title);
    layer.title = mark.hint;
    layer.append(card);
    layer.addEventListener('click', () => parent.postMessage({ [TAG]: true, type: 'pick', key: mark.key }, '*'));
    document.body.append(layer);
    return { layer, target };
  }

  // Each layer over its target. A placeholder is made tall enough for its words, and where a
  // drawn target is smaller than the words, they stand under it instead of on it.
  function lay() {
    const k = Number(document.documentElement.style.getPropertyValue('--kp-k')) || 1;
    for (const { layer, target } of made) {
      const card = layer.firstElementChild;
      layer.removeAttribute('data-small');
      const fresh = target.classList.contains('kp-new');
      if (fresh) target.style.minHeight = `${card.offsetHeight + 56 * k}px`;
      const box = target.getBoundingClientRect();
      const grow = fresh || target.matches('main > section') ? 0 : 10;
      layer.style.left = `${box.left + scrollX - grow}px`;
      layer.style.top = `${box.top + scrollY - grow}px`;
      layer.style.width = `${box.width + 2 * grow}px`;
      layer.style.height = `${box.height + 2 * grow}px`;
      layer.toggleAttribute('data-small', !fresh && card.offsetHeight + 24 * k > box.height + 2 * grow);
    }
    layPins();
  }

  function draw() {
    for (const { layer, target } of made.splice(0)) {
      layer.remove();
      if (target.classList.contains('kp-new')) target.remove();
    }
    for (const mark of marks) {
      const target = mark.place.state === 'new' ? placeholderFor(mark) : drawnAs(mark.place);
      if (target) made.push({ ...layerFor(mark, target), key: mark.key });
    }
    lit();
    lay();
  }

  // Comments on the prototype: with Option held, a click on anything here asks the editor's page
  // for a comment on it, and the comments made here before stand as numbered pins on their things.
  const OWN = '.kp-pin, .kp-aim';
  const short = (text) => (text ?? '').trim().replace(/\s+/g, ' ').slice(0, 140);
  const thing = (element) => {
    let at = element;
    while (at instanceof SVGElement) at = at.parentElement;
    return at;
  };
  const aimAt = document.createElement('div');
  aimAt.className = 'kp-aim';
  aimAt.hidden = true;
  document.body.append(aimAt);
  let pins = [];
  let over = null;

  // An element's place in the page, from the layer or placeholder it is in where it is in one,
  // since those come and go with the faults.
  function selectorOf(element) {
    const steps = [];
    for (let at = element; at && at !== document.body; at = at.parentElement) {
      if (at.dataset.kpKey) return [`[data-kp-key="${at.dataset.kpKey}"]`, ...steps].join(' > ');
      const same = [...at.parentElement.children].filter((one) => one.tagName === at.tagName);
      steps.unshift(at.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(at) + 1})` : ''));
    }
    return ['body', ...steps].join(' > ');
  }

  function targetOf(element, event) {
    const box = element.getBoundingClientRect();
    const target = { selector: selectorOf(element), trail: [], text: short(element.textContent || element.alt), fx: box.width ? (event.clientX - box.left) / box.width : 0.5, fy: box.height ? (event.clientY - box.top) / box.height : 0.5 };
    for (let at = element; at && at !== document.body && target.trail.length < 7; at = at.parentElement) target.trail.push(at.tagName.toLowerCase() + [...at.classList].map((name) => `.${name}`).join(''));
    const band = element.closest('main > section');
    if (band) target.band = tops().indexOf(band);
    const layer = element.closest('[data-kp-key]');
    if (layer) target.mark = layer.dataset.kpKey;
    return target;
  }

  const aim = (element) => {
    const aimed = element && !element.closest(OWN) && element !== document.body && element !== document.documentElement ? element : null;
    document.documentElement.classList.toggle('kp-aiming', Boolean(aimed));
    aimAt.hidden = !aimed;
    if (!aimed) return;
    const box = aimed.getBoundingClientRect();
    Object.assign(aimAt.style, { left: `${box.left + scrollX}px`, top: `${box.top + scrollY}px`, width: `${box.width}px`, height: `${box.height}px` });
  };
  addEventListener('mousemove', (event) => {
    over = thing(event.target);
    aim(event.altKey ? over : null);
  }, true);
  addEventListener('keydown', (event) => {
    if (event.key === 'Alt') aim(over);
  }, true);
  addEventListener('keyup', (event) => {
    if (event.key === 'Alt') aim(null);
  }, true);
  document.addEventListener('mouseleave', () => aim(null));
  for (const type of ['mousedown', 'mouseup', 'click']) {
    addEventListener(type, (event) => {
      if (!event.altKey || event.target.closest?.(OWN)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (type === 'click') {
        aim(null);
        parent.postMessage({ [TAG]: true, type: 'comment', target: targetOf(thing(event.target), event), x: event.clientX, y: event.clientY }, '*');
      }
    }, true);
  }

  // A click on a part of the page says which part it is, for the field to frame its block, as
  // the real pane's page says it by the block's mark. A link is kept from leaving the page.
  addEventListener('click', (event) => {
    if (event.altKey || event.target.closest?.('.kp-layer, .kp-pin, .kp-new')) return;
    const band = event.target.closest?.('main > section');
    if (!band) return;
    if (event.target.closest('a')) event.preventDefault();
    const parts = [...(band.querySelector('.kn-section-body')?.children ?? [])];
    parent.postMessage({ [TAG]: true, type: 'place', top: tops().indexOf(band), part: parts.findIndex((one) => one.contains(event.target)), parts: parts.length }, '*');
  });

  function layPins() {
    for (const stale of document.querySelectorAll('.kp-pin')) stale.remove();
    for (const pin of pins) {
      let element = null;
      try {
        element = document.querySelector(pin.target.selector);
      } catch {}
      const box = element?.getBoundingClientRect();
      if (!box || box.width === 0) continue;
      const made = document.createElement('button');
      made.type = 'button';
      made.className = 'kp-pin';
      made.dataset.id = pin.id;
      made.title = pin.comment;
      made.textContent = String(pin.number);
      made.style.left = `${box.left + scrollX + pin.target.fx * box.width}px`;
      made.style.top = `${box.top + scrollY + pin.target.fy * box.height}px`;
      made.addEventListener('click', (event) => {
        event.stopPropagation();
        parent.postMessage({ [TAG]: true, type: 'pin', id: pin.id, x: event.clientX, y: event.clientY }, '*');
      });
      document.body.append(made);
    }
  }

  addEventListener('message', ({ data }) => {
    if (!data?.[TAG]) return;
    if (data.type === 'pins') {
      pins = data.pins;
      layPins();
    }
    if (data.type === 'show-pin') document.querySelector(`.kp-pin[data-id="${data.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    if (data.type === 'marks') {
      document.documentElement.style.setProperty('--kp-k', String(1 / (data.scale || 1)));
      marks = data.marks;
      draw();
    }
    if (data.type === 'active') {
      active = data.key;
      lit();
    }
    if (data.type === 'show') {
      const mark = made.find((one) => one.key === data.key);
      const shown = mark?.target ?? (data.place ? drawnAs(data.place) : null);
      shown?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      // The frame gone to from the editor lights up for a moment, to draw the eye to it.
      if (data.glow && mark) mark.layer.animate([{ boxShadow: '0 0 0 0 rgba(197, 48, 48, 0)' }, { boxShadow: `0 0 ${24 * k()}px ${6 * k()}px rgba(197, 48, 48, 0.7)` }, { boxShadow: '0 0 0 0 rgba(197, 48, 48, 0)' }], { duration: 900, iterations: 2, delay: 250 });
    }
  });
  addEventListener('resize', lay);
  addEventListener('load', lay);
  new ResizeObserver(lay).observe(document.body);
  document.fonts?.ready.then(lay);
  parent.postMessage({ [TAG]: true, type: 'ready' }, '*');
})();
