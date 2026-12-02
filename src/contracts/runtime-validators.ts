import type {
  AnnotatedScreenshot,
  BgResponse,
  BoundingRect,
  CaptureErrorCode,
  CaptureSession,
  ConsoleIssue,
  ConsoleIssueLevel,
  ContentToBgMessage,
  DiagnosticsEntry,
  ElementRef,
  Environment,
  ExtensionSettings,
  NetworkFailure,
  PanelToBgMessage,
  RawCaptureResult,
  RawConsoleEvent,
  RedactionClass,
  RedactionCounts,
  ReproStep,
  ReproStepKind,
  SessionHealth,
  SessionState,
  ThemePreference,
  Viewport,
} from "./index";

export type RuntimeParseResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly message: string };

function fail<T>(field: string): RuntimeParseResult<T> {
  return { ok: false, message: `Invalid ${field}` };
}

function parseArray<T>(
  raw: unknown,
  itemParser: (v: unknown) => T | null,
  maxItems = Infinity,
): T[] | null {
  if (!Array.isArray(raw) || raw.length > maxItems) return null;
  const out: T[] = [];
  for (const item of raw) {
    const parsed = itemParser(item);
    if (!parsed) return null;
    out.push(parsed);
  }
  return out;
}

const mkSet = (csv: string): Set<string> => new Set(csv.split(","));

const SESSION_STATES = mkSet("ARMED,PAUSED_NEEDS_REARM,STOPPED");
const THEME_PREFS = mkSet("system,light,dark");
const REPRO_KINDS = mkSet("click,input,change,submit,key,navigate");
const NET_SOURCES = mkSet("live,backfill");
const NET_KINDS = mkSet("http_error,network_error,aborted");
const BODY_OMITTED = mkSet("binary,too_large,unreadable,backfill");
const CONSOLE_LEVELS = mkSet("error,warn,uncaught,rejection");
const COLOR_SCHEMES = mkSet("light,dark,no-preference");
const DIAG_CONTEXTS = mkSet("background,main-world,isolated,sidepanel,adapter");
const REDACTION_CLASSES = mkSet(
  "auth_header,cookie,jwt,bearer,basic_auth,aws_key,github_token,stripe_key,ai_api_key,slack_token,google_api_key,private_key,card_number,secret_field,email",
);
const CAPTURE_ERROR_CODES = mkSet(
  "RESTRICTED_PAGE,INJECTION_FAILED,CROSS_ORIGIN_REVOKED,CAPTURE_GRANT_LOST,CAPTURE_FAILED,QUOTA_EXCEEDED,INVALID_BRIDGE_MESSAGE,BRIDGE_RATE_LIMITED,HOOK_RUNTIME_ERROR,CLIPBOARD_REJECTED,EXPORT_FAILED,STORAGE_CORRUPT,NO_ACTIVE_TAB,ANNOTATION_UNAVAILABLE,ANNOTATION_FLATTEN_FAILED,PROBE_FAILED,SPEC_GENERATION_FAILED",
);

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function isIntInRange(v: unknown, min: number, max = Number.MAX_SAFE_INTEGER): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isFiniteNonNeg(v: unknown): v is number {
  return isFiniteNum(v) && v >= 0;
}

function isFinitePos(v: unknown): v is number {
  return isFiniteNum(v) && v > 0;
}

export function isStrLen(v: unknown, min: number, max: number): v is string {
  return typeof v === "string" && v.length >= min && v.length <= max;
}

function inSet(v: unknown, set: Set<string>): v is string {
  return typeof v === "string" && set.has(v);
}

export function optStr(v: unknown, max: number): string | undefined | null {
  if (v === undefined) return undefined;
  return isStrLen(v, 0, max) ? v : null;
}

export function isRedactionClass(v: unknown): v is RedactionClass {
  return typeof v === "string" && REDACTION_CLASSES.has(v);
}

export function isCaptureErrorCode(v: unknown): v is CaptureErrorCode {
  return typeof v === "string" && CAPTURE_ERROR_CODES.has(v);
}

export function parseStringArray(
  v: unknown,
  maxItems: number,
  minLen: number,
  maxLen: number,
): string[] | null {
  return parseArray(v, (item) => (isStrLen(item, minLen, maxLen) ? item : null), maxItems);
}

function parseRecord<T>(
  v: unknown,
  checkKey: (k: string) => boolean,
  checkVal: (val: unknown) => val is T,
): Record<string, T> | null {
  if (!isPlainObject(v)) return null;
  const out: Record<string, T> = {};
  for (const [k, val] of Object.entries(v)) {
    if (!checkKey(k) || !checkVal(val)) return null;
    if (k === "__proto__") {
      Object.defineProperty(out, k, {
        value: val,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    } else {
      out[k] = val;
    }
  }
  return out;
}

function parseRedactionCounts(v: unknown): RedactionCounts | null {
  return parseRecord(v, isRedactionClass, (val): val is number =>
    isIntInRange(val, 0),
  ) as RedactionCounts | null;
}

function parseNonNegIntRecord(v: unknown): Record<string, number> | null {
  return parseRecord(
    v,
    () => true,
    (val): val is number => isIntInRange(val, 0),
  );
}

function parseStringRecord(v: unknown, maxValLen: number): Record<string, string> | null {
  return parseRecord(
    v,
    () => true,
    (val): val is string => typeof val === "string" && val.length <= maxValLen,
  );
}

function parseBoundingRect(v: unknown): BoundingRect | null {
  if (
    !isPlainObject(v) ||
    !isFiniteNum(v["x"]) ||
    !isFiniteNum(v["y"]) ||
    !isFiniteNonNeg(v["width"]) ||
    !isFiniteNonNeg(v["height"])
  ) {
    return null;
  }
  return { x: v["x"], y: v["y"], width: v["width"], height: v["height"] };
}

function parseViewport(v: unknown): Viewport | null {
  if (!isPlainObject(v)) return null;
  if (!isIntInRange(v["width"], 1) || !isIntInRange(v["height"], 1)) return null;
  return { width: v["width"], height: v["height"] };
}

function parseElementRef(v: unknown): ElementRef | null {
  if (!isPlainObject(v)) return null;
  if (!isStrLen(v["primary"], 1, 300) || !isStrLen(v["tag"], 1, 32)) return null;
  const fallbacks = v["fallbacks"] === undefined ? [] : parseStringArray(v["fallbacks"], 2, 1, 300);
  const role = optStr(v["role"], 64);
  const accessibleName = optStr(v["accessibleName"], 120);
  if (!fallbacks || role === null || accessibleName === null) return null;
  let rect: BoundingRect | undefined;
  if (v["rect"] !== undefined) {
    const parsedRect = parseBoundingRect(v["rect"]);
    if (!parsedRect) return null;
    rect = parsedRect;
  }
  return {
    primary: v["primary"],
    fallbacks,
    tag: v["tag"],
    ...(role !== undefined ? { role } : {}),
    ...(accessibleName !== undefined ? { accessibleName } : {}),
    ...(rect ? { rect } : {}),
  };
}

function parseReproStepBase(
  v: unknown,
  requireSeq: boolean,
): (Omit<ReproStep, "seq"> & { readonly seq?: number }) | null {
  if (!isPlainObject(v)) return null;
  if (requireSeq && !isIntInRange(v["seq"], 1)) return null;
  if (!isIntInRange(v["at"], 0) || !inSet(v["kind"], REPRO_KINDS)) return null;
  const target = parseElementRef(v["target"]);
  const detail = optStr(v["detail"], 160);
  const repeatCount = v["repeatCount"] === undefined ? 1 : v["repeatCount"];
  if (!target || detail === null || !isIntInRange(repeatCount, 1)) return null;
  return {
    ...(requireSeq ? { seq: v["seq"] as number } : {}),
    at: v["at"],
    kind: v["kind"] as ReproStepKind,
    target,
    ...(detail !== undefined ? { detail } : {}),
    repeatCount,
  };
}

function parseNetworkFailure(v: unknown): NetworkFailure | null {
  if (!isPlainObject(v)) return null;
  const {
    id,
    at,
    source,
    method,
    url,
    status,
    durationMs,
    kind,
    statusText: rawStatusText,
    requestHeaderNames: rawReqHeaders,
    requestBody: rawReqBody,
    responseBody: rawResBody,
    correlation: rawCorr,
    bodyOmitted,
    redactions: rawRedactions,
  } = v;
  if (
    !isStrLen(id, 1, 64) ||
    !isIntInRange(at, 0) ||
    !inSet(source, NET_SOURCES) ||
    !isStrLen(method, 1, 16) ||
    !isStrLen(url, 1, 2048) ||
    !isIntInRange(status, 0, 599) ||
    !isFiniteNonNeg(durationMs) ||
    !inSet(kind, NET_KINDS)
  ) {
    return null;
  }
  const statusText = optStr(rawStatusText, 128);
  const requestHeaderNames =
    rawReqHeaders === undefined ? [] : parseStringArray(rawReqHeaders, 32, 0, 64);
  const requestBody = optStr(rawReqBody, 2048);
  const responseBody = optStr(rawResBody, 4096);
  const correlation = rawCorr === undefined ? {} : parseStringRecord(rawCorr, 256);
  const redactions = nonNegIntOrZero(rawRedactions);
  if (
    statusText === null ||
    !requestHeaderNames ||
    requestBody === null ||
    responseBody === null ||
    !correlation ||
    (bodyOmitted !== undefined && !inSet(bodyOmitted, BODY_OMITTED)) ||
    redactions === null
  ) {
    return null;
  }

  return {
    id,
    at,
    source: source as NetworkFailure["source"],
    method,
    url,
    status,
    ...(statusText !== undefined ? { statusText } : {}),
    durationMs,
    kind: kind as NetworkFailure["kind"],
    requestHeaderNames,
    ...(requestBody !== undefined ? { requestBody } : {}),
    ...(responseBody !== undefined ? { responseBody } : {}),
    correlation,
    ...(typeof bodyOmitted === "string"
      ? { bodyOmitted: bodyOmitted as NonNullable<NetworkFailure["bodyOmitted"]> }
      : {}),
    redactions,
  };
}

function parseRejectionMeta(
  raw: unknown,
  allowFingerprint: boolean,
): { name: string; nonError: boolean; fingerprint?: string } | null {
  if (
    !isPlainObject(raw) ||
    !isStrLen(raw["name"], 1, 64) ||
    typeof raw["nonError"] !== "boolean" ||
    (allowFingerprint && raw["fingerprint"] !== undefined && !isStrLen(raw["fingerprint"], 1, 256))
  ) {
    return null;
  }
  return {
    name: raw["name"],
    nonError: raw["nonError"],
    ...(allowFingerprint && typeof raw["fingerprint"] === "string"
      ? { fingerprint: raw["fingerprint"] }
      : {}),
  };
}

function parseConsoleIssue(v: unknown): ConsoleIssue | null {
  if (!isPlainObject(v)) return null;
  if (
    !isStrLen(v["fingerprint"], 1, 256) ||
    !inSet(v["level"], CONSOLE_LEVELS) ||
    !isStrLen(v["message"], 1, 2000) ||
    !isIntInRange(v["count"], 1) ||
    !isIntInRange(v["firstAt"], 0) ||
    !isIntInRange(v["lastAt"], 0)
  ) {
    return null;
  }
  const topFrames = v["topFrames"] === undefined ? [] : parseStringArray(v["topFrames"], 5, 0, 300);
  const redactions = nonNegIntOrZero(v["redactions"]);
  if (!topFrames || redactions === null) return null;
  const rejection =
    v["rejection"] === undefined ? undefined : parseRejectionMeta(v["rejection"], false);
  if (rejection === null) return null;
  return {
    fingerprint: v["fingerprint"],
    level: v["level"] as ConsoleIssueLevel,
    message: v["message"],
    topFrames,
    count: v["count"],
    firstAt: v["firstAt"],
    lastAt: v["lastAt"],
    redactions,
    ...(rejection ? { rejection } : {}),
  };
}

function parseRawConsoleEvent(v: unknown): RawConsoleEvent | null {
  if (!isPlainObject(v)) return null;
  if (
    !isIntInRange(v["at"], 0) ||
    !inSet(v["level"], CONSOLE_LEVELS) ||
    !isStrLen(v["message"], 1, 2000)
  ) {
    return null;
  }
  const stackFrames =
    v["stackFrames"] === undefined ? [] : parseStringArray(v["stackFrames"], 12, 0, 300);
  const redactionsByClass =
    v["redactionsByClass"] === undefined ? {} : parseNonNegIntRecord(v["redactionsByClass"]);
  if (!stackFrames || !redactionsByClass) return null;
  const rejection =
    v["rejection"] === undefined ? undefined : parseRejectionMeta(v["rejection"], true);
  if (rejection === null) return null;
  return {
    at: v["at"],
    level: v["level"] as ConsoleIssueLevel,
    message: v["message"],
    stackFrames,
    redactionsByClass,
    ...(rejection ? { rejection } : {}),
  };
}

function parseAnnotatedScreenshot(v: unknown): AnnotatedScreenshot | null {
  if (!isPlainObject(v)) return null;
  if (
    typeof v["pngDataUrl"] !== "string" ||
    !v["pngDataUrl"].startsWith("data:image/") ||
    (v["mimeType"] !== "image/png" && v["mimeType"] !== "image/webp") ||
    !isIntInRange(v["width"], 1) ||
    !isIntInRange(v["height"], 1) ||
    !isFinitePos(v["dpr"]) ||
    !isIntInRange(v["capturedAt"], 0)
  ) {
    return null;
  }
  let highlight: AnnotatedScreenshot["highlight"];
  if (v["highlight"] !== undefined) {
    if (!isPlainObject(v["highlight"])) return null;
    const rect = parseBoundingRect(v["highlight"]["rect"]);
    if (!rect || !isStrLen(v["highlight"]["label"], 1, 300)) return null;
    highlight = { rect, label: v["highlight"]["label"] };
  }
  return {
    pngDataUrl: v["pngDataUrl"],
    mimeType: v["mimeType"],
    width: v["width"],
    height: v["height"],
    dpr: v["dpr"],
    capturedAt: v["capturedAt"],
    ...(highlight ? { highlight } : {}),
  };
}

function parseEnvironment(v: unknown): Environment | null {
  if (!isPlainObject(v)) return null;
  const { url, title, userAgent, dpr, locale, timezone, colorScheme, capturedAt, iframesCaptured } =
    v;
  const viewport = parseViewport(v["viewport"]);
  if (
    !viewport ||
    !isStrLen(url, 1, 2048) ||
    !isStrLen(title, 0, 512) ||
    !isStrLen(userAgent, 0, 512) ||
    !isFinitePos(dpr) ||
    !isStrLen(locale, 0, 32) ||
    !isStrLen(timezone, 0, 64) ||
    !inSet(colorScheme, COLOR_SCHEMES) ||
    typeof capturedAt !== "string" ||
    capturedAt.length < 1 ||
    iframesCaptured !== false
  ) {
    return null;
  }
  return {
    url,
    title,
    userAgent,
    viewport,
    dpr,
    locale,
    timezone,
    colorScheme: colorScheme as Environment["colorScheme"],
    capturedAt,
    iframesCaptured: false,
  };
}

function parseDiagnosticsEntry(v: unknown): DiagnosticsEntry | null {
  if (!isPlainObject(v)) return null;
  if (
    !isIntInRange(v["at"], 0) ||
    !isCaptureErrorCode(v["code"]) ||
    !inSet(v["context"], DIAG_CONTEXTS) ||
    !isStrLen(v["message"], 1, 400) ||
    typeof v["recoverable"] !== "boolean"
  ) {
    return null;
  }
  return {
    at: v["at"],
    code: v["code"],
    context: v["context"] as DiagnosticsEntry["context"],
    message: v["message"],
    recoverable: v["recoverable"],
  };
}

function nonNegIntOrZero(v: unknown): number | null {
  const val = v === undefined ? 0 : v;
  return isIntInRange(val, 0) ? val : null;
}

function parseSessionHealth(v: unknown): SessionHealth | null {
  if (!isPlainObject(v)) return null;
  const counts: number[] = [];
  for (const k of [
    "eventsCaptured",
    "eventsDropped",
    "hookErrors",
    "invalidBridgeMessages",
    "injectionFailures",
    "quotaEvictions",
  ]) {
    const val = nonNegIntOrZero(v[k]);
    if (val === null) return null;
    counts.push(val);
  }

  const redactionsByClass =
    v["redactionsByClass"] === undefined ? {} : parseRedactionCounts(v["redactionsByClass"]);
  if (!redactionsByClass) return null;

  const recentErrorsRaw = v["recentErrors"] === undefined ? [] : v["recentErrors"];
  const recentErrors = parseArray(recentErrorsRaw, parseDiagnosticsEntry, 20);
  if (!recentErrors) return null;

  return {
    eventsCaptured: counts[0]!,
    eventsDropped: counts[1]!,
    hookErrors: counts[2]!,
    invalidBridgeMessages: counts[3]!,
    injectionFailures: counts[4]!,
    quotaEvictions: counts[5]!,
    redactionsByClass,
    recentErrors,
  };
}

export function parseExtensionSettings(raw: unknown): RuntimeParseResult<ExtensionSettings> {
  if (!isPlainObject(raw)) return fail("settings");
  const schemaVersion = raw["schemaVersion"] ?? 1;
  const theme = raw["theme"] ?? "system";
  const stepLimit = raw["stepLimit"] ?? 30;
  const tokenBudget = raw["tokenBudget"] ?? 2000;
  if (
    schemaVersion !== 1 ||
    !inSet(theme, THEME_PREFS) ||
    !isIntInRange(stepLimit, 10, 100) ||
    !isIntInRange(tokenBudget, 500, 8000)
  ) {
    return fail("settings");
  }
  const maskEmails = raw["maskEmails"] ?? true;
  const includeScreenshotDefault = raw["includeScreenshotDefault"] ?? true;
  const clearAfterExport = raw["clearAfterExport"] ?? false;
  const onboardingDismissed = raw["onboardingDismissed"] ?? false;
  const enablePlaywrightExport = raw["enablePlaywrightExport"] ?? false;
  const includeFrameworkContext = raw["includeFrameworkContext"] ?? true;
  if (
    typeof maskEmails !== "boolean" ||
    typeof includeScreenshotDefault !== "boolean" ||
    typeof clearAfterExport !== "boolean" ||
    typeof onboardingDismissed !== "boolean" ||
    typeof enablePlaywrightExport !== "boolean" ||
    typeof includeFrameworkContext !== "boolean"
  ) {
    return fail("settings");
  }
  return {
    ok: true,
    data: {
      schemaVersion: 1,
      theme: theme as ThemePreference,
      stepLimit,
      tokenBudget,
      maskEmails,
      includeScreenshotDefault,
      clearAfterExport,
      onboardingDismissed,
      enablePlaywrightExport,
      includeFrameworkContext,
    },
  };
}

export function parseCaptureSession(raw: unknown): RuntimeParseResult<CaptureSession> {
  const errSession = (): RuntimeParseResult<CaptureSession> => fail("CaptureSession");
  if (!isPlainObject(raw)) {
    return errSession();
  }
  const nextSeq = raw["nextSeq"] === undefined ? 1 : raw["nextSeq"];
  const env = parseEnvironment(raw["env"]);
  if (
    !isStrLen(raw["sessionId"], 1, 64) ||
    !isIntInRange(raw["tabId"], 0) ||
    !isStrLen(raw["origin"], 1, 512) ||
    !inSet(raw["state"], SESSION_STATES) ||
    !isIntInRange(raw["startedAt"], 0) ||
    !isIntInRange(raw["lastActivityAt"], 0) ||
    !isIntInRange(nextSeq, 1) ||
    !env
  ) {
    return errSession();
  }

  const selectedElement =
    raw["selectedElement"] === undefined ? undefined : parseElementRef(raw["selectedElement"]);
  if (selectedElement === null) return errSession();

  const steps = parseArray(raw["steps"], (s) => parseReproStepBase(s, true) as ReproStep | null);
  const networkFailures = parseArray(raw["networkFailures"], parseNetworkFailure);
  const consoleIssues = parseArray(raw["consoleIssues"], parseConsoleIssue);
  if (!steps || !networkFailures || !consoleIssues) return errSession();

  const screenshot =
    raw["screenshot"] === undefined ? undefined : parseAnnotatedScreenshot(raw["screenshot"]);
  if (screenshot === null) return errSession();

  const health = parseSessionHealth(raw["health"]);
  if (!health) return errSession();

  return {
    ok: true,
    data: {
      sessionId: raw["sessionId"],
      tabId: raw["tabId"],
      origin: raw["origin"],
      state: raw["state"] as SessionState,
      startedAt: raw["startedAt"],
      lastActivityAt: raw["lastActivityAt"],
      nextSeq,
      env,
      ...(selectedElement ? { selectedElement } : {}),
      steps,
      networkFailures,
      consoleIssues,
      ...(screenshot ? { screenshot } : {}),
      health,
    },
  };
}

export function parseContentToBgMessage(raw: unknown): ContentToBgMessage | null {
  if (!isPlainObject(raw) || typeof raw["type"] !== "string") {
    return null;
  }

  switch (raw["type"]) {
    case "INGEST_BATCH": {
      if (!isStrLen(raw["sessionId"], 1, 64)) return null;
      let tabEnv: Environment | undefined;
      if (raw["tabEnv"] !== undefined) {
        const parsedEnv = parseEnvironment(raw["tabEnv"]);
        if (!parsedEnv) return null;
        tabEnv = parsedEnv;
      }
      const steps = parseArray(
        raw["steps"],
        (s) => parseReproStepBase(s, false) as Omit<ReproStep, "seq"> | null,
        100,
      );
      const networkFailures = parseArray(raw["networkFailures"], parseNetworkFailure, 50);
      const consoleEvents = parseArray(raw["consoleEvents"], parseRawConsoleEvent, 100);
      if (!steps || !networkFailures || !consoleEvents) return null;
      const hookErrors = nonNegIntOrZero(raw["hookErrors"]);
      const invalidBridgeMessages = nonNegIntOrZero(raw["invalidBridgeMessages"]);
      const redactionsByClass =
        raw["redactionsByClass"] === undefined
          ? {}
          : parseNonNegIntRecord(raw["redactionsByClass"]);
      if (hookErrors === null || invalidBridgeMessages === null || !redactionsByClass) return null;

      return {
        type: "INGEST_BATCH",
        sessionId: raw["sessionId"],
        ...(tabEnv ? { tabEnv } : {}),
        steps,
        networkFailures,
        consoleEvents,
        hookErrors,
        invalidBridgeMessages,
        redactionsByClass,
      };
    }

    case "ELEMENT_PICKED": {
      if (!isStrLen(raw["sessionId"], 1, 64)) return null;
      const element = parseElementRef(raw["element"]);
      if (!element) return null;
      return {
        type: "ELEMENT_PICKED",
        sessionId: raw["sessionId"],
        element,
      };
    }

    case "PICKER_CANCELLED": {
      if (!isStrLen(raw["sessionId"], 1, 64)) return null;
      return {
        type: "PICKER_CANCELLED",
        sessionId: raw["sessionId"],
      };
    }

    default:
      return null;
  }
}

export function parsePanelToBgMessage(raw: unknown): PanelToBgMessage | null {
  if (!isPlainObject(raw) || typeof raw["type"] !== "string") {
    return null;
  }

  switch (raw["type"]) {
    case "GET_ACTIVE_TAB_STATUS":
      return { type: "GET_ACTIVE_TAB_STATUS" };

    case "START_ELEMENT_PICKER":
    case "CANCEL_ELEMENT_PICKER":
    case "CAPTURE_SCREENSHOT":
    case "STOP_SESSION":
    case "CLEAR_SESSION": {
      if (!isIntInRange(raw["tabId"], 0)) return null;
      return { type: raw["type"], tabId: raw["tabId"] };
    }

    case "SAVE_SCREENSHOT": {
      if (!isIntInRange(raw["tabId"], 0)) return null;
      const screenshot = parseAnnotatedScreenshot(raw["screenshot"]);
      if (!screenshot) return null;
      return {
        type: "SAVE_SCREENSHOT",
        tabId: raw["tabId"],
        screenshot,
      };
    }

    default:
      return null;
  }
}

function parseRawCaptureResult(v: unknown): RawCaptureResult | null {
  if (!isPlainObject(v)) return null;
  const viewport = parseViewport(v["viewport"]);
  if (
    typeof v["dataUrl"] !== "string" ||
    !v["dataUrl"].startsWith("data:image/") ||
    !viewport ||
    !isFinitePos(v["dpr"])
  ) {
    return null;
  }
  let selectedElement: ElementRef | undefined;
  if (v["selectedElement"] !== undefined) {
    const parsedEl = parseElementRef(v["selectedElement"]);
    if (!parsedEl) return null;
    selectedElement = parsedEl;
  }
  return {
    dataUrl: v["dataUrl"],
    viewport,
    dpr: v["dpr"],
    ...(selectedElement ? { selectedElement } : {}),
  };
}

export function parseBgResponse(raw: unknown): BgResponse | null {
  if (!isPlainObject(raw) || typeof raw["ok"] !== "boolean") {
    return null;
  }

  if (raw["ok"]) {
    if (raw["activeTabId"] !== undefined && !isIntInRange(raw["activeTabId"], 0)) return null;
    if (raw["restrictedReason"] !== undefined && !isCaptureErrorCode(raw["restrictedReason"])) {
      return null;
    }
    let capture: RawCaptureResult | undefined;
    if (raw["capture"] !== undefined) {
      const parsedCap = parseRawCaptureResult(raw["capture"]);
      if (!parsedCap) return null;
      capture = parsedCap;
    }
    return {
      ok: true,
      ...(typeof raw["activeTabId"] === "number" ? { activeTabId: raw["activeTabId"] } : {}),
      ...(typeof raw["restrictedReason"] === "string"
        ? { restrictedReason: raw["restrictedReason"] as CaptureErrorCode }
        : {}),
      ...(capture ? { capture } : {}),
    };
  }

  if (
    !isCaptureErrorCode(raw["code"]) ||
    typeof raw["message"] !== "string" ||
    raw["message"].length < 1
  ) {
    return null;
  }
  return {
    ok: false,
    code: raw["code"],
    message: raw["message"],
  };
}
