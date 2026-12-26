// Footer.astro's markup for a page that changes its footer while open, as the design tool's preview does.
// A test holds the two together, so a change to the component shows up here.
export const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const attributes = (pairs) => Object.entries(pairs).map(([name, value]) => (value === undefined || value === false || value === null ? '' : ` ${name}="${escapeHtml(value)}"`)).join('');

function cell(cell) {
  const level = cell.level ?? 2;
  const list = cell.links?.length ? `<ul class="kz-footer-links">${cell.links.map((link) => `<li><a${attributes({ href: link.href, 'data-konzilo-consent-open': link.consentOpen || undefined, 'aria-current': link.current ? 'page' : undefined })}>${escapeHtml(link.label)}</a></li>`).join('')}</ul>` : '';
  return `<div class="kz-footer-cell"${attributes({ 'data-konzilo-cell': cell.name, 'data-konzilo-column': cell.column, 'data-konzilo-columns': cell.columns, 'data-konzilo-row': cell.row })}><div class="kz-footer-box">${
    cell.heading ? `<h${level} data-konzilo-type="heading-5">${escapeHtml(cell.heading)}</h${level}>` : ''
  }${cell.text ? `<p class="kz-footer-muted">${escapeHtml(cell.text)}</p>` : ''}${list}${cell.content ?? ''}</div></div>`;
}
function band(band) {
  return `<div class="kz-footer-band"${attributes({ 'data-konzilo-band': band.name, 'data-konzilo-surface': band.surface, 'data-konzilo-rows': band.rows, 'data-konzilo-joined': band.joined || undefined })}>${
    band.join ? '<div class="kz-footer-rule" aria-hidden="true" data-konzilo-join="true"></div>' : ''
  }${band.horizontal ? `<div class="kz-footer-rule" aria-hidden="true"${attributes({ 'data-konzilo-only': band.horizontal })}></div>` : ''}${
    band.vertical ? `<div class="kz-footer-vertical-rule" aria-hidden="true"${attributes({ 'data-konzilo-row': band.vertical })}></div>` : ''
  }${band.cells.map(cell).join('')}</div>`;
}
export function footerHtml(layout, { attachment = 'flow', rules = 'content', bAlign = 'start' } = {}) {
  if (!layout.bands.length) return '';
  return `<footer class="kz-footer"${attributes({ 'data-konzilo-attachment': attachment, 'data-konzilo-rules': rules, 'data-konzilo-b-align': bAlign === 'end' ? 'end' : undefined })}>${layout.bands.map(band).join('')}</footer>`;
}
