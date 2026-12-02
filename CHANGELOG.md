# Changelog

All notable changes to **BugContext AI** (`bugcontext-ai`) are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2026-12-02

### Added

- **Local-First Visual Screenshot Annotator (`src/sidepanel/annotator/`)**:
  - Lazy-loaded canvas annotator with rectangle highlights, pixelate/redact masks, and step-linked numbered badges (`>=48x48 px` accessible toolbar hitboxes, Zero-CLS layout).
  - Unified flatten-or-omit screenshot egress (`src/adapters/annotation-flatten.ts`, `src/domain/pixelate.ts`, `src/domain/annotation-render.ts`) ensuring burned-in redactions and preventing unredacted base screenshots from leaking on copy or `.zip` export.
- **Framework Context Probe (`src/capture/probe/`)**:
  - Local-only dev-mode component chain detection for React 18/19, Next.js 15/16, and Vue 2/3 with strict sanitization (zero prop/state value leakage) and graceful `"unknown"` degradation in production builds.
- **Unhandled Promise Rejection Capture & Deduplication (`src/capture/main-world/rejection.ts`, `src/domain/dedupe-core.ts`)**:
  - Captures and deduplicates both `Error` and non-`Error` `unhandledrejection` events with normalized stack traces.
- **Playwright Repro Spec Export (`src/domain/playwright-spec.ts`)**:
  - Lazy-loaded generator exporting self-contained TypeScript `repro.spec.ts` files from captured semantic steps with zero secrets.
- **Chrome Web Store Listing & Verification Tooling (`store-assets/`, `scripts/verify-cws-zip.ts`)**:
  - Added CWS `listing.md`, `privacy-justifications.md` synced with `legal-site/privacy/index.html`, `marquee-1280x800.png`, `small-tile-440x280.png`, 5× `1280x800` screenshots, and `bun run verify:cws-zip` byte-for-byte archive parity verification.

### Changed

- Bumped extension version from `1.0.1` to `1.1.0` and `BugBundle` schema version to `1.1` across `package.json`, `public/manifest.json`, and `src/contracts/version.ts`.
- Enforced lazy-chunk initial-graph exclusion and MV3 bundle gzip budgets in `scripts/check-budgets.ts`.
- Preserved minimal Manifest V3 permissions (`activeTab`, `scripting`, `sidePanel`, `storage`), empty `host_permissions`, and zero-telemetry `$0/month` architecture.

## [1.0.1] - 2026-12-02

### Added

- **M1 Local-First MV3 Chrome Extension Release (`dist/` & `dist-cws.zip`)**:
  - Minimal Manifest V3 permissions (`activeTab`, `scripting`, `sidePanel`, `storage`), empty `host_permissions`, and strict extension-pages CSP (`connect-src 'self' data: blob:`).
  - MAIN-world capture hooks (`src/capture/main-world/`) for failed/4xx/5xx `fetch`/`XHR` requests, deduplicated console errors, and uncaught exceptions with at-source secret redaction.
  - ISOLATED-world DOM step recorder and closed Shadow DOM element picker (`src/capture/isolated/`) producing semantic selectors (`data-testid` > `aria-label`+role > `id` > `name` > text > CSS path) while excluding password and payment inputs.
  - Pure domain modules (`src/domain/`) with Zod v4 contracts (`src/contracts/`) for redaction, deduplication, step collapsing, token-budgeted AI prompt compilation, and `BugBundle` construction.
  - Zero-CLS Side Panel UI (`src/sidepanel/`, React 19 + Tailwind CSS) with live counters, annotated screenshot capture (`captureVisibleTab` + `OffscreenCanvas` highlight), 1-click **Copy AI Prompt**, and offline `.zip` export (`bug-prompt.md`, `annotated-screenshot.png`, `bug-bundle.json`) via `fflate`.
  - RAM-only capture storage (`chrome.storage.session`) with `chrome.storage.local` reserved strictly for user preferences.
  - Ad-free static legal & support routes (`legal-site/`: `/`, `/about`, `/privacy`, `/terms`, `/contact`) with canonical and Open Graph metadata.

### Changed

- Bumped package, Chrome MV3 manifest (`public/manifest.json`), and `BugBundle` generator version from `1.0.0` to `1.0.1` for Gate 2 approved M1 release packaging.
- Rebuilt `dist/` and regenerated `dist-cws.zip` with byte-for-byte archive parity.
