# BugContext AI (v1.1.0) — Chrome Web Store Privacy & Permission Justifications

> Canonical Privacy Policy URL: `https://bugcontext.dev/privacy`
> Target Package: `BugContext AI` v1.1.0 (`manifest_version: 3`)

---

## 1. Single Purpose Description

BugContext AI has one single purpose: to help developers capture, redact, and format browser bug context (semantic DOM reproduction steps, failed 4xx/5xx network summaries, deduplicated console errors and unhandled promise rejections, read-only framework component/state key hints, and locally annotated screenshots) strictly inside their own browser for 1-click clipboard copy or offline `.zip` / Playwright `.spec.ts` export.

---

## 2. Permission Justifications

### `activeTab`

Grants temporary, user-invoked access solely to the currently active browser tab when the user clicks the BugContext AI toolbar icon or presses `Alt+Shift+B` (to start recording) or `Alt+Shift+S` (to capture a visible-tab screenshot via `chrome.tabs.captureVisibleTab`). BugContext AI never accesses background tabs, browsing history, or sites the user has not explicitly armed.

### `scripting`

Injects the extension's packaged, self-contained local scripts into the user-armed active tab on demand: `capture-main.js` (MAIN-world hook that captures 4xx/5xx `fetch`/`XHR` failures, console errors, and unhandled promise rejections with at-source secret redaction), `capture-isolated.js` (ISOLATED-world semantic DOM step recorder and element picker overlay), and `framework-probe.js` (v1.1.0 read-only MAIN-world probe injected only on element pick when enabled to inspect React, Next.js, or Vue component chains and state key names only — never prop or state values). No remote scripts are ever downloaded or executed.

### `sidePanel`

Displays the BugContext AI Side Panel beside the active tab so developers can view live local capture counters, inspect redacted network/console/rejection entries, annotate screenshots locally (pen, rectangle highlights, numbered step badges, and burned-in pixel redaction), preview the token-budgeted Markdown prompt, and export locally without switching away from the page.

### `storage`

Stores active capture sessions (repro steps, redacted failure summaries, framework/state key hints, and in-memory screenshot and annotation buffers) exclusively in RAM-only `chrome.storage.session` (`TRUSTED_CONTEXTS`), which is automatically cleared when the session ends or the browser closes. Stores user preferences only (theme, step limit, token budget, email masking, screenshot default, clear-after-export, onboarding dismissal, and opt-in Playwright/framework toggles) in `chrome.storage.local` — never captured URLs, network payloads, console logs, or screenshots.

---

## 3. Host Permissions, CSP & Architecture Guarantees

- **Empty `host_permissions` (`[]`):** BugContext AI never requests `<all_urls>`, `optional_host_permissions`, static `content_scripts`, `web_accessible_resources`, `debugger`, `identity`, `downloads`, `tabs`, `webRequest`, `webNavigation`, `clipboardRead`, `offscreen`, or `cookies`. Screenshot annotation and pixel redaction use the browser's standard `OffscreenCanvas` Web API inside the Side Panel page — not the Chrome `offscreen` permission.
- **No Remote Code & No `unsafe-eval`:** Extension-pages Content Security Policy is pinned to `"script-src 'self'; object-src 'none'; connect-src 'self' data: blob:; img-src 'self' data: blob:; default-src 'self'"`. All code is bundled in the extension package.
- **Zero Data Collection & Zero Telemetry:** BugContext AI includes zero analytics SDKs, zero user accounts, zero ads, and makes zero extension-originated outbound network requests (`fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, and `navigator.sendBeacon` are prohibited outside pass-through page hooks and verified by static privacy scanning).

---

## 4. Chrome Web Store Privacy Practices Disclosure

- **Data Collection Declaration:** BugContext AI **does not collect, transmit, store remotely, or sell any user data**.
- **Categories (all "No / Not Collected"):** Personally identifiable information, health information, financial/payment information, authentication information, personal communications, location, web history, user activity, and website content are processed strictly locally in browser memory on user gesture and never leave the user's device unless the user manually pastes or exports them.
- **Burned-In Image Redaction (v1.1.0):** Any blur/pixelate redaction regions drawn in the Side Panel annotator are permanently flattened into the exported image pixels (solid opaque fill for regions smaller than 24 px; >= 12 px mosaic blocks otherwise), and the unredacted base screenshot is dropped from RAM after export or session clear.

---

## 5. Legal-Site Privacy Policy Parity

The disclosures in Sections 1–4 above match the canonical public privacy policy hosted at `https://bugcontext.dev/privacy` (`legal-site/privacy/index.html`) without ads, external fonts, or third-party trackers.
