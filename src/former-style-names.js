// The classes and the custom properties of Konzilo's, and of the design package a site could take its
// components from, by the names they had before each of Konzilo's began with `kz-` (ADR 0100). The list
// is closed: a name that is not here, however it begins, is a site's own.

const words = (text) => text.trim().split(/\s+/);

// Those whose name now differs in how it begins alone, by how it began.
const KEPT = {
  'konzilo-': words(`
    consent consent-always consent-banner consent-buttons consent-category consent-category-name consent-choice
    consent-close consent-confirmation consent-controls consent-count consent-description consent-dialog
    consent-facts consent-head consent-introduction consent-notice consent-objection consent-objection-link
    consent-objection-objected consent-objection-text consent-policies consent-row consent-secondary consent-service
    consent-service-name consent-services consent-switch consent-text consent-title declaration declaration-category
    declaration-choice declaration-consent declaration-departures declaration-no-script declaration-none
    declaration-revised declaration-service declaration-services embed embed-allow embed-no-script
    embed-printed-address embed-question embed-storage form form-acceptance form-checkbox form-checkboxes
    form-choice form-email form-field form-fields form-help form-invalid form-outcome form-preview form-problem
    form-radio form-refused form-required form-select form-send form-sent form-tel form-text form-textarea
    form-too-many form-trap form-unavailable gallery lightbox lightbox-next lightbox-open lightbox-place
    lightbox-previous lightbox-step lightbox-strip link-note link-notes link-notes-heading link-notes-item
    link-notes-number math modal modal-close pager pager-gap pager-next pager-previous preview-part printed-page
    search search-about search-box search-message search-pages search-preview search-result search-results
    search-snippet search-status search-type table table-figure
  `),
  'kn-': words(`
    accordion accordion-chevron accordion-content accordion-item accordion-label accordion-summary action
    action-label actions article-body article-byline article-category article-line article-meta article-opening
    article-topics aside-block band band-content band-picture body-text brand brand-logo brand-name breadcrumbs
    breadcrumbs-house breadcrumbs-label breadcrumbs-separator button button-arrow callout callout-content
    callout-heading callout-icon callout-title card card-arrow card-body card-contacts card-eyebrow card-grid
    card-heading card-link card-picture card-symbol card-text cards cards-intro cards-label cards-nav choice
    choice-answer choice-item choice-label choice-panel content-body content-document content-document-title
    content-documents content-file content-group content-heading content-item content-items content-link
    content-meta content-meta-item content-picture content-row content-rows content-text cta-band cta-band-actions
    cta-band-content cta-band-text description-list description-list-item fact-box fact-box-heading fact-box-label
    featured field field-control field-label figure figure-caption figure-media fine-print footer footer-band
    footer-box footer-cell footer-links footer-logo footer-muted footer-rule footer-social footer-vertical-rule form
    form-fields header header-bar header-beyond header-chevron header-control header-cta header-group
    header-hamburger header-icon-button header-identity header-inner header-language header-language-list
    header-link-menu header-menu-button header-menu-word header-moved header-moved-languages header-moved-search
    header-panel header-past header-row header-scrolled header-search-box header-search-close header-search-dismiss
    header-search-links header-search-overlay header-search-row header-search-trigger header-slogan heading-group
    heading-group-deck heading-group-eyebrow heading-group-heading heading-group-subheadline hero hero-content
    hero-logo hero-media hero-text icon key-figures key-figures-item key-figures-note key-figures-value logo logos
    logos-intro logos-label logos-list megamenu megamenu-above megamenu-below megamenu-column megamenu-columns
    megamenu-description megamenu-heading megamenu-inner megamenu-links megamenu-number one-color page page-edge
    page-main pill portrait post-list question reading-area reading-area-aside reading-area-flow reason
    reason-heading reasons search-field search-links search-row section section-badges section-body section-caption
    section-figure section-head section-media section-picture sidenote skip-link table-cue-end table-cue-start
    table-figure tabs tabs-intro tabs-item tabs-label tabs-panel tabs-parts tabs-tab tabs-text timeline
    timeline-heading timeline-item toc toc-label value-list value-list-item value-list-value video video-address
    video-poster visitor-filter-count visitor-filter-group visitor-filter-input visitor-filter-panel
    visitor-filter-search visitor-filter-submit visitor-filter-toggles visitor-filters
  `),
  '--konzilo-': words(`
    consent-accent consent-background consent-focus consent-font consent-muted consent-on-accent consent-radius
    consent-rule consent-space consent-target consent-text lightbox-control lightbox-overlay lightbox-text
  `),
  '--kn-': words(`
    accent accordion-rule-place accordion-rule-width action-direction background background-alt background-hover
    background-translucent border border-strong button-background button-background-hover button-direction
    button-text callout-mark card-grid-columns card-grid-four card-grid-minimum card-grid-two choice-columns
    disclosure-direction duration-feedback duration-movement easing-standard error field-max figure-caption-offset
    figure-content-size figure-inset focal-x focal-y focus footer-covered footer-covered-at footer-edge-end
    footer-edge-start footer-end-room footer-inner footer-padding-end footer-row-gap footer-row-space footer-same
    footer-separator footer-side form-mark frame-color frame-ring frame-width header-away-transition header-bar
    header-beyond header-beyond-at header-brand header-cap header-clear header-gone-cta header-gone-language
    header-gone-links header-gone-name header-gone-search header-gone-slogan header-gone-word header-height
    header-identity header-identity-scale header-logo header-logo-height header-menu-columns header-name header-past
    header-past-at header-same header-scrolled header-scrolled-at header-slogan header-slogan-gap header-under
    header-veil-blur header-visible-height hero-gap hero-half hero-heading hero-height hero-screen hero-window
    in-dark in-light info key-figures-four key-figures-minimum key-figures-two layout-aside-min layout-content-area
    layout-narrow layout-side-margin layout-wide link list-1 list-2 list-3 list-4 list-after list-before list-extra
    list-marker list-number list-room list-start list-style logo-height logos-colors mode one-color-corner
    one-color-none one-color-position one-color-shape one-color-whole page-band-line page-dark-opacity page-edge-end
    page-edge-line page-edge-shadow page-fill-dark page-fill-light page-light-opacity part-inline-end
    part-inline-start picture-image polarity radius-card radius-control reading-columns reading-content-size
    reading-edge-radius reading-flow-offset reading-inset reading-reach reading-sticky-inset reason-hang scrim
    scrim-below scrim-fade scrim-fade-direction scrim-fade-length scrim-header section-align section-deck-column
    section-deck-from section-deck-span section-half section-head-place section-heading-columns section-measure
    section-offer-size section-picture-columns section-picture-side section-text-columns section-text-gap
    section-text-margin select-stroke series-four series-gap series-middle series-minimum series-three series-two
    series-wide shadow-box shadow-box-lifted shadow-header shadow-header-panel shadow-page shadow-panel sign-line
    sign-size space-band space-column-gap space-component-gap space-plate success surface-kind table-columns
    table-cue-end table-cue-start table-shade tabs-line-gap tabs-mark-over tabs-rule-place text text-heading-1
    text-muted theme-base theme-primary type-base type-window typeface-display typeface-heading typeface-heading-1
    typeface-label typeface-main typeface-monospace video-ratio warning
  `),
};
// The parts of each text style, which a design gives by a custom property each.
const TEXT_STYLES = words('body display heading-1 heading-2 heading-3 heading-4 heading-5 heading-6 label lead mono small');
const PARTS = words('features letter-spacing line-height size stretch variation weight');

// Those with another word now.
const RENAMED = {
  'kn-search-box': 'kz-search-panel',
  'kn-table-scroll': 'kz-table',
};

// Those of a part Konzilo draws no longer, or draws otherwise.
const GONE = {
  'kn-': words(`
    card-icon card-meta consent consent-actions consent-always consent-category consent-category-content
    consent-category-label consent-chevron consent-close consent-reopen consent-settings consent-settings-actions
    consent-settings-form consent-settings-header content-card content-cta content-cta-icon content-cta-label
    content-kind-icon content-loop content-loop-empty embed embed-consent embed-dialog embed-frame
    embed-gallery-note embed-notice embed-original embed-plate embed-play embed-poster embed-stage embed-thumbnail
    embed-title field-error field-help field-option field-options field-required field-select form-actions
    link-group pagination quotation quotation-attribution quotation-name quotation-text search-main switch
    switch-track table table-note text-image text-image-media text-image-text visitor-filter-select
  `),
  '--kn-': words(`
    consent-height space-1 space-2 space-3 space-4 space-5 space-6 space-7 space-8
  `),
};

const now = (prefix, rest) => `${prefix.startsWith('--') ? '--' : ''}kz-${rest}`;
const named = (lists, give) => Object.entries(lists).flatMap(([prefix, rests]) => rests.map((rest) => [`${prefix}${rest}`, give(prefix, rest)]));

// Each name, a custom property's with its two hyphens, by the name it has now, or null where nothing of
// Konzilo's has it any longer.
export const FORMER_STYLE_NAMES = new Map([
  ...named(KEPT, now),
  ...named({ '--kn-': TEXT_STYLES.flatMap((style) => PARTS.map((part) => `type-${style}-${part}`)) }, now),
  ...Object.entries(RENAMED),
  ...named(GONE, () => null),
]);
