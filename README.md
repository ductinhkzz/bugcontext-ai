# BugContext AI

[![Chrome Web Store](https://img.shields.io/badge/Chrome_Web_Store-Install-4285F4?logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/bugcontext-ai-%E2%80%94-local-bug/nohpjfjoiinpegfchpejlnchimelldpn)
[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest_V3-16A34A)](https://ductinhkzz.github.io/bugcontext-ai/)
[![100% Local-First](https://img.shields.io/badge/Privacy-100%25_Local--First-0F172A)](https://ductinhkzz.github.io/bugcontext-ai/privacy/)
[![Live Docs](https://img.shields.io/badge/Docs-Website-2563EB)](https://ductinhkzz.github.io/bugcontext-ai/)

**100% local-first browser bug context for any AI coding agent.** Zero accounts, zero cloud uploads — capture clean, redacted repro reports directly in Chrome and hand them straight to Claude Code, Cursor, ChatGPT, Gemini, Windsurf, Copilot, or Cline.

![BugContext AI Demo](./demo.gif)

## Links

- **Website & Documentation:** [ductinhkzz.github.io/bugcontext-ai](https://ductinhkzz.github.io/bugcontext-ai/)
- **Install Extension:** [Chrome Web Store](https://chromewebstore.google.com/detail/bugcontext-ai-%E2%80%94-local-bug/nohpjfjoiinpegfchpejlnchimelldpn)
- **Privacy Policy:** [ductinhkzz.github.io/bugcontext-ai/privacy](https://ductinhkzz.github.io/bugcontext-ai/privacy/)

## Key Features

- **DOM / Shadow-DOM & Text-Input Repro Capture:** Records clicks, navigation, and form inputs into clear human-readable reproduction steps.
- **Automatic Secret Redaction:** Strips JWTs, Bearer tokens, API keys, and sensitive fields locally before export.
- **4xx/5xx Network Logs Across Reloads:** Captures failing HTTP requests and headers even across full-page navigations.
- **Console & Unhandled Promise Rejections:** Collects stack traces and runtime errors alongside every failing flow.
- **Annotated Screenshots:** Capture and mark up visual context directly in the browser without external servers.
- **Playwright Export (`repro.spec.ts`):** Turn recorded browser interactions into runnable Playwright reproduction tests.
- **1-Click Agent Prompts:** Formats structured prompts ready for Claude, Cursor, ChatGPT, Gemini, Windsurf, Copilot, Cline, or GitHub Issues.

> **Repository Note:** This repository hosts the public website, guides, documentation, and demo assets for BugContext AI.
