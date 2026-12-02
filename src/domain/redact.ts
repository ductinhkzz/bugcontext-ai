import type { RedactionClass, RedactionCounts } from "@/contracts";
import { countRedactionTotal, mergeRedactionCounts } from "./redaction-counts";

export { countRedactionTotal, mergeRedactionCounts };

export interface RedactOptions {
  readonly maskEmails?: boolean | undefined;
}

export interface RedactionResult {
  readonly text: string;
  readonly counts: RedactionCounts;
  readonly total: number;
}

export interface RedactedHeadersResult {
  readonly headers: Record<string, string>;
  readonly counts: RedactionCounts;
  readonly total: number;
}

export interface RedactedUrlResult {
  readonly url: string;
  readonly counts: RedactionCounts;
  readonly total: number;
}

const AUTH_HEADER_NAMES = new Set([
  "authorization",
  "proxy-authorization",
  "x-api-key",
  "x-auth-token",
  "x-csrf-token",
  "x-xsrf-token",
]);

const COOKIE_HEADER_NAMES = new Set(["cookie", "set-cookie"]);

const SECRET_KEY_TOKENS = new Set([
  "token",
  "access",
  "refresh",
  "apikey",
  "key",
  "secret",
  "password",
  "passwd",
  "pwd",
  "session",
  "sid",
  "auth",
  "code",
  "signature",
  "sig",
  "otp",
  "ssn",
  "card",
  "cvv",
  "credential",
  "credentials",
]);

const SECRET_KEY_SUBSTRINGS = [
  "access_token",
  "refresh_token",
  "id_token",
  "api_key",
  "apikey",
  "client_secret",
  "password",
  "passwd",
  "secret",
  "signature",
  "private_key",
];

const NON_SECRET_CODE_KEYS = new Set(["statuscode", "errorcode", "zipcode", "countrycode"]);

function addCount(counts: RedactionCounts, cls: RedactionClass, delta = 1): void {
  if (delta <= 0) {
    return;
  }
  counts[cls] = (counts[cls] ?? 0) + delta;
}

export function isSecretKeyName(rawKey: string): boolean {
  const trimmed = rawKey.trim();
  const lower = trimmed.toLowerCase();
  if (!lower || NON_SECRET_CODE_KEYS.has(lower.replace(/[-_]/g, ""))) {
    return false;
  }
  for (const sub of SECRET_KEY_SUBSTRINGS) {
    if (lower.includes(sub)) {
      return true;
    }
  }
  const parts = trimmed
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  return parts.some((part) => SECRET_KEY_TOKENS.has(part));
}

function isLuhnValid(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) {
    return false;
  }
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    const code = digits.charCodeAt(i) - 48;
    if (code < 0 || code > 9) {
      return false;
    }
    let d = code;
    if (shouldDouble) {
      d *= 2;
      if (d > 9) {
        d -= 9;
      }
    }
    sum += d;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

function maskEmail(raw: string): string {
  const atIndex = raw.indexOf("@");
  if (atIndex <= 0) {
    return "[REDACTED:email]";
  }
  const local = raw.slice(0, atIndex);
  const domain = raw.slice(atIndex + 1);
  const dotIndex = domain.lastIndexOf(".");
  if (dotIndex <= 0) {
    return `${local.charAt(0)}***@${domain.charAt(0)}***`;
  }
  const host = domain.slice(0, dotIndex);
  const tld = domain.slice(dotIndex);
  return `${local.charAt(0)}***@${host.charAt(0)}***${tld}`;
}

interface PatternSpec {
  readonly cls: RedactionClass;
  readonly pattern: RegExp;
  readonly replace?: (match: string) => string;
}

const VALUE_PATTERNS: readonly PatternSpec[] = [
  {
    cls: "private_key",
    pattern:
      /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g,
  },
  {
    cls: "jwt",
    pattern: /\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\b/g,
  },
  {
    cls: "bearer",
    pattern: /\bBearer\s+(?!\[REDACTED:)[A-Za-z0-9._~+/-]{6,}=*/gi,
    replace: () => "Bearer [REDACTED:bearer]",
  },
  {
    cls: "basic_auth",
    pattern: /\bBasic\s+(?!\[REDACTED:)[A-Za-z0-9+/=]{6,}/gi,
    replace: () => "Basic [REDACTED:basic_auth]",
  },
  {
    cls: "aws_key",
    pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  },
  {
    cls: "github_token",
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9_]{20,255}|github_pat_[A-Za-z0-9_]{20,255})\b/g,
  },
  {
    cls: "stripe_key",
    pattern: /\b(?:sk|rk)_(?:live|test)_[0-9a-zA-Z]{16,}\b/g,
  },
  {
    cls: "ai_api_key",
    pattern: /\bsk-(?:ant-[A-Za-z0-9_-]{16,}|(?:proj-)?[A-Za-z0-9_-]{20,})\b/g,
  },
  {
    cls: "slack_token",
    pattern: /\bxox[abpr]-[0-9A-Za-z-]{10,}\b/g,
  },
  {
    cls: "google_api_key",
    pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g,
  },
];

const INLINE_HEADER_RE =
  /^(\s*(?:authorization|proxy-authorization|x-api-key|x-auth-token|x-csrf-token|x-xsrf-token|cookie|set-cookie)\s*:\s*)(.+)$/gim;

const INLINE_KV_SECRET_RE =
  /([?&])([^=&#\s]+)=([^&#\s]*)|(["'])([A-Za-z0-9_.-]{2,48})\4\s*:\s*(["'])([^"']*)\6/g;

const CARD_CANDIDATE_RE = /(?<![A-Za-z0-9_-])\d(?:[ -]?\d){12,18}(?![A-Za-z0-9_-])/g;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

function applyInlineHeaders(input: string, counts: RedactionCounts): string {
  return input.replace(INLINE_HEADER_RE, (_m, prefix: string, value: string) => {
    const trimmedVal = value.trim();
    if (trimmedVal.startsWith("[REDACTED:")) {
      return `${prefix}${value}`;
    }
    const headerName = prefix.split(":")[0]?.trim().toLowerCase() ?? "";
    const cls: RedactionClass = COOKIE_HEADER_NAMES.has(headerName) ? "cookie" : "auth_header";
    addCount(counts, cls);
    return `${prefix}[REDACTED:${cls}]`;
  });
}

function applyKeyValueSecrets(input: string, counts: RedactionCounts): string {
  return input.replace(
    INLINE_KV_SECRET_RE,
    (
      match,
      qSep: string | undefined,
      qKey: string | undefined,
      qVal: string | undefined,
      quote: string | undefined,
      jKey: string | undefined,
      valQuote: string | undefined,
      jVal: string | undefined,
    ) => {
      if (qSep !== undefined && qKey !== undefined && qVal !== undefined) {
        if (
          !isSecretKeyName(qKey) ||
          qVal.startsWith("[REDACTED:") ||
          qVal.startsWith("%5BREDACTED")
        ) {
          return match;
        }
        addCount(counts, "secret_field");
        return `${qSep}${qKey}=[REDACTED:secret_field]`;
      }
      if (
        quote !== undefined &&
        jKey !== undefined &&
        valQuote !== undefined &&
        jVal !== undefined
      ) {
        if (!isSecretKeyName(jKey) || jVal.startsWith("[REDACTED:")) {
          return match;
        }
        addCount(counts, "secret_field");
        return `${quote}${jKey}${quote}: ${valQuote}[REDACTED:secret_field]${valQuote}`;
      }
      return match;
    },
  );
}

export function redactString(input: string, opts: RedactOptions = {}): RedactionResult {
  if (!input) {
    return { text: input, counts: {}, total: 0 };
  }

  const counts: RedactionCounts = {};
  let text = applyInlineHeaders(input, counts);
  text = applyKeyValueSecrets(text, counts);

  for (const spec of VALUE_PATTERNS) {
    text = text.replace(spec.pattern, (match) => {
      addCount(counts, spec.cls);
      return spec.replace ? spec.replace(match) : `[REDACTED:${spec.cls}]`;
    });
  }

  text = text.replace(CARD_CANDIDATE_RE, (match) => {
    const digits = match.replace(/[^0-9]/g, "");
    if (!isLuhnValid(digits)) {
      return match;
    }
    addCount(counts, "card_number");
    return "[REDACTED:card_number]";
  });

  if (opts.maskEmails ?? true) {
    text = text.replace(EMAIL_RE, (match) => {
      addCount(counts, "email");
      return maskEmail(match);
    });
  }

  return {
    text,
    counts,
    total: countRedactionTotal(counts),
  };
}

export function redactHeaders(
  headers: Record<string, string>,
  opts: RedactOptions = {},
): RedactedHeadersResult {
  const out: Record<string, string> = {};
  let counts: RedactionCounts = {};

  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase();
    if (COOKIE_HEADER_NAMES.has(lower)) {
      out[name] = "[REDACTED:cookie]";
      addCount(counts, "cookie");
      continue;
    }
    if (AUTH_HEADER_NAMES.has(lower)) {
      out[name] = "[REDACTED:auth_header]";
      addCount(counts, "auth_header");
      continue;
    }
    const res = redactString(value, opts);
    out[name] = res.text;
    counts = mergeRedactionCounts(counts, res.counts);
  }

  return {
    headers: out,
    counts,
    total: countRedactionTotal(counts),
  };
}

export function redactUrl(rawUrl: string, opts: RedactOptions = {}): RedactedUrlResult {
  if (!rawUrl) {
    return { url: rawUrl, counts: {}, total: 0 };
  }

  let counts: RedactionCounts = {};

  try {
    const parsed = new URL(rawUrl);
    if (parsed.username || parsed.password) {
      parsed.username = "[REDACTED:basic_auth]";
      parsed.password = "";
      addCount(counts, "basic_auth");
    }

    const updatedParams = new URLSearchParams();
    for (const [key, val] of parsed.searchParams.entries()) {
      if (isSecretKeyName(key)) {
        updatedParams.append(key, "[REDACTED:secret_field]");
        addCount(counts, "secret_field");
      } else {
        const res = redactString(val, opts);
        updatedParams.append(key, res.text);
        counts = mergeRedactionCounts(counts, res.counts);
      }
    }
    parsed.search = updatedParams.toString();

    const finalRes = redactString(parsed.toString(), opts);
    counts = mergeRedactionCounts(counts, finalRes.counts);
    return {
      url: finalRes.text,
      counts,
      total: countRedactionTotal(counts),
    };
  } catch {
    const fallback = redactString(rawUrl, opts);
    return {
      url: fallback.text,
      counts: fallback.counts,
      total: fallback.total,
    };
  }
}

function redactJsonValue(value: unknown, opts: RedactOptions, counts: RedactionCounts): unknown {
  if (typeof value === "string") {
    const res = redactString(value, opts);
    for (const [k, v] of Object.entries(res.counts)) {
      if (typeof v === "number") {
        addCount(counts, k as RedactionClass, v);
      }
    }
    return res.text;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactJsonValue(item, opts, counts));
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (isSecretKeyName(k)) {
        out[k] = "[REDACTED:secret_field]";
        addCount(counts, "secret_field");
      } else {
        out[k] = redactJsonValue(v, opts, counts);
      }
    }
    return out;
  }
  return value;
}

export function redactJsonText(text: string, opts: RedactOptions = {}): RedactionResult {
  if (!text) {
    return { text, counts: {}, total: 0 };
  }

  try {
    const parsed: unknown = JSON.parse(text);
    const counts: RedactionCounts = {};
    const sanitized = redactJsonValue(parsed, opts, counts);
    return {
      text: JSON.stringify(sanitized),
      counts,
      total: countRedactionTotal(counts),
    };
  } catch {
    return redactString(text, opts);
  }
}
