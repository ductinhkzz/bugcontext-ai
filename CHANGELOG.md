# Changelog

All notable changes to **BugContext AI** (`bugcontext-ai`) are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
