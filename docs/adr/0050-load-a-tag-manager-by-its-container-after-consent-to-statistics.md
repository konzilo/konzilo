# ADR 0050: Load a tag manager by its container, after consent to statistics

**Date:** 2026-10-29, amended 2026-11-10 and 2026-12-01 · **Status:** Accepted. Settled by Thomas on 2026-10-29: a container ID instead of free code, Matomo Tag Manager only for now, and a setting that names the tag manager. The rest is a technical choice; Thomas may veto.

## Decision

- **The group `tagManager`:** `manager`, `None`, `Matomo Tag Manager` or `Matomo`, Matomo's own tracker; `address`, `https://` and a host; `container`, eight letters and digits, for the container; `site`, the site's ID in Matomo, and `cookieDomain` and `timeZone`, the site's time zone in Matomo by its IANA name, both optional, for the tracker; and who runs the instance, `name`, `country` and `privacyPolicy`. A site loads the container or the tracker, never both.
- **The container loads only on a release built for the launched customer's domain,** which the host says with `KONZILO_LAUNCHED=1` beside `KONZILO_ORIGIN`. It never loads at the pre-launch address, in the preview, behind share links or locally.
- **It loads after consent to statistics,** in the same page view. Loading before consent is only the declared departure (ADR 0049).
- **Konzilo pushes one documented event into `_mtm`,** `{ event: 'konzilo-consent', konziloConsent: { categories, services } }`, when the stored choice is read and at every change, so tags fire on triggers. The container starts from a script file of the site's own, since a static site has no nonce and inline tags cannot run.
- **The tracker loads under the container's rules:** on a release for the launched origin alone, and after consent to statistics, from the site's own script file with no inline code. It queues `setTrackerUrl` with the instance's `matomo.php`, `setSiteId`, `trackPageView` and `enableLinkTracking` into `_paq`, and loads the instance's `matomo.js`. With a cookie domain, for owners whose sites below one domain are counted as one, it also queues `setCookieDomain` and `setDomains` with `*.` and the domain; a domain the release's host is not at or below is left out, with a warning.
- **Under the departure `statisticsWithoutStorageBeforeConsent` (ADR 0049) the tracker loads at once** and counts as a web server's log would: nothing stored, and no property of the device read; besides what the browser sends with every request anyway, the script reads the page's address, the page it came from and the clock. It queues `requireCookieConsent`, `disableBrowserFeatureDetection` and `disablePerformanceTracking` first, and `setCustomRequestProcessing` with a function that puts each request's `h`, `m` and `s` in the site's time zone, from the clock alone: left out, Matomo would record UTC, and the visitor's own time would read the device's time zone. Without `timeZone` it is the site's own time zone, which the *Tag manager* settings show as the default of an empty *Time zone*, and UTC where the site declares none either, with a warning from the build ([ADR 0083](0083-let-a-site-declare-its-time-zone-and-show-and-take-every-date-and-time-in-it.md)). When the visitor allows statistics it queues `setCookieConsentGiven` and `enableBrowserFeatureDetection`, in the same page view, and the time of day is the visitor's own from the next request on, and on every later page view while the choice holds, load times too; Matomo has no call that turns them on again within a page view. At withdrawal it queues `forgetCookieConsentGiven` and `disableBrowserFeatureDetection`, before the page reloads.
- **An objection (ADR 0049) stops the tracker.** On a page where it holds the tracker does not load. Where the visitor objects in the page view it queues `requireConsent`, which holds back every later request and sets no cookie; `forgetConsentGiven` and its alias `optUserOut` would write one. A visitor who allows statistics in the same page view is counted again at once, by `setConsentGiven`; one who takes the objection back, from the next page view, since `setConsentGiven` reads the device's properties again. With `privacySignals: "stop"` a browser that sends Global Privacy Control (`navigator.globalPrivacyControl`) or Do Not Track (`navigator.doNotTrack` or `window.doNotTrack` of `1`) loads no tracker at all. The container has no such mode.
- **The tag manager and the tracker are a statistics service in the registry,** `matomo`, with Matomo's storage and the instance's host; the tracker's cookies are on its cookie domain where it has one. An instance run outside the EU and EEA is a transfer.

## Why

- The ePrivacy directive to the letter.
- One way into the policy and the declaration.

## Considered and rejected

- **Free code fields** (Thomas).
- **Container first, cookieless until consent, as the default.**
