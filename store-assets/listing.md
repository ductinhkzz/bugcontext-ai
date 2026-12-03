# BugContext AI (v1.2.0) — Chrome Web Store Listing Copy

## Store Metadata

- **Title (matches `manifest.json` `name`):** `BugContext AI — Local Bug Context for Cursor & Claude`
- **Short Name:** `BugContext AI`
- **Version:** `1.2.0`
- **Category:** `Developer Tools`
- **Language:** `English`
- **Website / Homepage:** `https://bugcontext.dev/`
- **Privacy Policy URL:** `https://bugcontext.dev/privacy`
- **Support URL:** `https://bugcontext.dev/contact`
- **Support Email:** `support@bugcontext.dev`
- **Issue Tracker:** `https://github.com/bugcontext-ai/bugcontext-ai/issues`
- **About & Terms:** `https://bugcontext.dev/about` · `https://bugcontext.dev/terms`

---

## Short Summary (121 / 132 characters max)

```text
100% local bug context for Cursor & Claude: repro steps, redacted 4xx/5xx, console/rejections, and annotated screenshots.
```

---

## Detailed Description

**Capture clean, redacted bug context for Cursor, Claude Code, ChatGPT, and GitHub Issues — 100% locally in your browser.**

Debugging frontend issues on localhost or staging shouldn't require uploading sensitive DOM trees and API payloads to a third-party cloud, creating an account, or living with Chrome's yellow `chrome.debugger` warning banner.

**BugContext AI (v1.2.0)** runs entirely inside your Chrome browser with zero backend servers, zero telemetry, and minimal permissions (`activeTab`, `scripting`, `sidePanel`, `storage` — never `<all_urls>`).

### Why developers use BugContext AI

- **Zero account, 100% local-first:** No login, no cloud sync, and zero outbound network requests from the extension. Captured data lives strictly in RAM (`chrome.storage.session`) for your current session and is cleared when you close or reset.
- **No `chrome.debugger` banner & no `<all_urls>`:** Click the toolbar icon or press `Alt+Shift+B` to arm only the active tab you choose.
- **Automatic secret redaction at source:** Scrubs `Authorization` / `Cookie` headers, Bearer/Basic tokens, JWTs, cloud/SaaS API keys, PEM private keys, Luhn-valid card numbers, and (optionally) email addresses before data ever leaves the page hook. Password, hidden, and payment fields are never recorded.
- **Semantic DOM repro steps:** Builds resilient selectors in priority order (`data-testid` → `aria-label` + role → stable `id` → `name` → visible text → CSS path) and collapses repetitive noise.
- **4xx/5xx network failures & deduplicated console/rejections:** Captures failing `fetch`/`XHR` calls and groups repeated console errors and normalized `unhandledrejection` stack traces into single entries with repeat counts.
- **Interactive screenshot annotator with burned-in redaction:** Pick an element (`Alt+P`), capture (`Alt+Shift+S`), and draw freehand notes, rectangle highlights, numbered step badges linked to your repro steps, or **permanent burned-in pixel redaction** over sensitive regions before export.
- **On-demand framework & state key context:** When enabled, a read-only probe inspects React, Next.js, or Vue component chains and state **key names only** (never prop or state values) on element pick — and degrades cleanly to `unknown` on minified production builds.
- **Compact dark-first Side Panel & 1-click handoff (v1.2.0):**
  - **Zero-CLS Dark Tonal UI:** `184px` compact chrome with bundled local Inter & JetBrains Mono fonts, segmented tabs, and a 2-row action dock.
  - **Copy AI Prompt (`Mod+Enter`):** Token-budgeted `bug-prompt.md` (+ annotated screenshot where supported) formatted for Cursor, Claude Code, and issue trackers.
  - **Export `.zip` (`Mod+Shift+E`):** Offline archive containing `bug-prompt.md`, `annotated-screenshot.png`, `bug-bundle.json` (schema v1.1), and optionally `repro.spec.ts`.
  - **Copy Playwright `.spec.ts`:** Generates a locator-ranked Playwright test via the split menu using placeholder inputs (`<value>` / `<redacted>`) with no credentials or raw payloads.

_(Note: BugContext AI formats structured context locally for your external AI coding tools or issue trackers — it does not send prompts to any cloud model or perform remote AI analysis.)_

### Quick Keyboard Shortcuts

- `Alt+Shift+B` — Open Side Panel & start recording the active tab
- `Alt+Shift+S` — Capture annotated screenshot
- `Alt+P` — Toggle element picker
- `Alt+A` — Open screenshot annotator (Preview tab)
- `Mod+Enter` — Copy AI Prompt
- `Mod+Shift+E` — Export offline `.zip`

### Support & Privacy

- Privacy Policy: https://bugcontext.dev/privacy
- Documentation & About: https://bugcontext.dev/about
- Terms of Use: https://bugcontext.dev/terms
- Support & Security Reports: https://bugcontext.dev/contact · support@bugcontext.dev
