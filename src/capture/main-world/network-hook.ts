import type { MainBridgePayload, NetworkFailure, RedactionCounts } from "@/contracts";
import { CORRELATION_HEADER_KEYS, unknownToErrorMessage } from "@/contracts/constants";
import {
  countRedactionTotal,
  mergeRedactionCounts,
  redactHeaders,
  redactJsonText,
  redactString,
  redactUrl,
} from "@/domain/redact";
import {
  MAX_REQUEST_BODY_CHARS,
  MAX_RESPONSE_BODY_CHARS,
  MAX_TRACKED_REQUESTS,
  TEXT_CONTENT_TYPE_RE,
} from "./config";

interface FetchLikeWindow {
  fetch?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  XMLHttpRequest?: typeof XMLHttpRequest;
  performance?: Performance;
}

export interface NetworkHookOptions {
  readonly targetWindow: FetchLikeWindow;
  readonly emit: (payload: MainBridgePayload) => void;
  readonly maskEmails: boolean;
  readonly forceHookThrowForTest?: boolean | undefined;
}

export interface NetworkHookController {
  install: () => void;
  backfillResourceFailures: () => void;
  setMaskEmails: (maskEmails: boolean) => void;
}

interface RequestRecord {
  readonly id: string;
  readonly method: string;
  readonly rawUrl: string;
  readonly startedAt: number;
}

interface XhrMeta {
  method: string;
  url: string;
  headerNames: string[];
  startedAt: number;
  requestBody?: string | undefined;
  bodyOmitted?: NetworkFailure["bodyOmitted"] | undefined;
  aborted: boolean;
}

const CORRELATION_SET = new Set<string>(CORRELATION_HEADER_KEYS);

function nextId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function extractHeaderNames(headersInit?: HeadersInit): string[] {
  if (!headersInit) return [];
  const names: string[] = [];
  if (typeof Headers !== "undefined" && headersInit instanceof Headers) {
    headersInit.forEach((_v, k) => {
      if (names.length < 32) names.push(k.toLowerCase().slice(0, 64));
    });
    return names;
  }
  if (Array.isArray(headersInit)) {
    for (const pair of headersInit) {
      const k = pair[0];
      if (typeof k === "string" && names.length < 32) {
        names.push(k.toLowerCase().slice(0, 64));
      }
    }
    return names;
  }
  for (const k of Object.keys(headersInit)) {
    if (names.length < 32) {
      names.push(k.toLowerCase().slice(0, 64));
    }
  }
  return names;
}

function extractBodyPreview(
  body: unknown,
  maskEmails: boolean,
): {
  text?: string | undefined;
  bodyOmitted?: NetworkFailure["bodyOmitted"] | undefined;
  counts: RedactionCounts;
} {
  if (body === undefined || body === null) {
    return { counts: {} };
  }
  if (typeof body === "string") {
    const truncated = body.slice(0, MAX_REQUEST_BODY_CHARS);
    const res = redactJsonText(truncated, { maskEmails });
    return { text: res.text.slice(0, 2048), counts: res.counts };
  }
  if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) {
    const res = redactString(body.toString().slice(0, MAX_REQUEST_BODY_CHARS), { maskEmails });
    return { text: res.text.slice(0, 2048), counts: res.counts };
  }
  return { bodyOmitted: "binary", counts: {} };
}

function extractCorrelationFromHeaders(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of CORRELATION_HEADER_KEYS) {
    const val = headers.get(key);
    if (val) {
      out[key] = val.slice(0, 256);
    }
  }
  return out;
}

function parseXhrCorrelationHeaders(rawHeaders: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of rawHeaders.split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    if (CORRELATION_SET.has(key)) {
      out[key] = line
        .slice(idx + 1)
        .trim()
        .slice(0, 256);
    }
  }
  return out;
}

export function createNetworkHook(opts: NetworkHookOptions): NetworkHookController {
  let installed = false;
  let maskEmails = opts.maskEmails;
  const ringBuffer: RequestRecord[] = [];
  const seenBackfill = new Set<string>();

  const pushRecord = (rec: RequestRecord): void => {
    if (ringBuffer.length >= MAX_TRACKED_REQUESTS) {
      ringBuffer.shift();
    }
    ringBuffer.push(rec);
  };

  const emitHookError = (error: unknown): void => {
    try {
      opts.emit({
        type: "HOOK_ERROR",
        at: Date.now(),
        message: unknownToErrorMessage(error).slice(0, 300),
      });
    } catch {
      // Never propagate postMessage errors into host page execution
    }
  };

  const emitFailure = (failure: NetworkFailure, counts: RedactionCounts): void => {
    opts.emit({
      type: "NETWORK_FAILURE",
      event: failure,
      redactionsByClass: counts,
    });
  };

  const installFetchHook = (): void => {
    const originalFetch = opts.targetWindow.fetch;
    if (typeof originalFetch !== "function") {
      return;
    }

    opts.targetWindow.fetch = function wrappedFetch(
      input: RequestInfo | URL,
      init?: RequestInit,
    ): Promise<Response> {
      let id = "";
      let method = "GET";
      let rawUrl = "";
      let headerNames: string[] = [];
      let reqBodyText: string | undefined;
      let reqOmitted: NetworkFailure["bodyOmitted"] | undefined;
      let reqCounts: RedactionCounts = {};
      const startedPerf = performance.now();
      const startedAt = Date.now();
      let hookReady = false;

      try {
        if (opts.forceHookThrowForTest) {
          throw new Error("Simulated hook failure");
        }
        id = nextId("f");
        rawUrl =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        method = (
          init?.method ??
          (typeof input !== "string" && !(input instanceof URL) ? input.method : undefined) ??
          "GET"
        ).toUpperCase();

        headerNames = extractHeaderNames(
          init?.headers ??
            (typeof input !== "string" && !(input instanceof URL) ? input.headers : undefined),
        );
        const bodyRes = extractBodyPreview(init?.body, maskEmails);
        reqBodyText = bodyRes.text;
        reqOmitted = bodyRes.bodyOmitted;
        reqCounts = bodyRes.counts;
        pushRecord({ id, method, rawUrl, startedAt });
        hookReady = true;
      } catch (err) {
        emitHookError(err);
      }

      const fetchPromise = originalFetch.call(this, input, init);
      if (!hookReady) {
        return fetchPromise;
      }

      return fetchPromise.then(
        async (response) => {
          try {
            if (response.status >= 400 || response.status === 0) {
              const durationMs = Math.max(0, performance.now() - startedPerf);
              const urlRes = redactUrl(rawUrl, { maskEmails });
              let counts = mergeRedactionCounts(reqCounts, urlRes.counts);

              const corrRaw = extractCorrelationFromHeaders(response.headers);
              const corrRes = redactHeaders(corrRaw, { maskEmails });
              counts = mergeRedactionCounts(counts, corrRes.counts);

              let responseBody: string | undefined;
              let bodyOmitted = reqOmitted;
              const contentType = response.headers.get("content-type") ?? "";
              if (TEXT_CONTENT_TYPE_RE.test(contentType) || !contentType) {
                try {
                  const text = await response.clone().text();
                  const snippet = text.slice(0, MAX_RESPONSE_BODY_CHARS);
                  if (snippet) {
                    const resRedacted = redactJsonText(snippet, { maskEmails });
                    responseBody = resRedacted.text.slice(0, 4096);
                    counts = mergeRedactionCounts(counts, resRedacted.counts);
                  }
                } catch {
                  bodyOmitted = "unreadable";
                }
              } else {
                bodyOmitted = "binary";
              }

              emitFailure(
                {
                  id,
                  at: startedAt,
                  source: "live",
                  method: method.slice(0, 16),
                  url: urlRes.url.slice(0, 2048),
                  status: response.status,
                  ...(response.statusText ? { statusText: response.statusText.slice(0, 128) } : {}),
                  durationMs,
                  kind: response.status === 0 ? "network_error" : "http_error",
                  requestHeaderNames: headerNames,
                  ...(reqBodyText !== undefined ? { requestBody: reqBodyText } : {}),
                  ...(responseBody !== undefined ? { responseBody } : {}),
                  correlation: corrRes.headers,
                  ...(bodyOmitted !== undefined ? { bodyOmitted } : {}),
                  redactions: countRedactionTotal(counts),
                },
                counts,
              );
            }
          } catch (err) {
            emitHookError(err);
          }
          return response;
        },
        (networkErr: unknown) => {
          try {
            const durationMs = Math.max(0, performance.now() - startedPerf);
            const urlRes = redactUrl(rawUrl, { maskEmails });
            const counts = mergeRedactionCounts(reqCounts, urlRes.counts);
            const isAbort = networkErr instanceof DOMException && networkErr.name === "AbortError";

            emitFailure(
              {
                id,
                at: startedAt,
                source: "live",
                method: method.slice(0, 16),
                url: urlRes.url.slice(0, 2048),
                status: 0,
                statusText: unknownToErrorMessage(networkErr).slice(0, 128),
                durationMs,
                kind: isAbort ? "aborted" : "network_error",
                requestHeaderNames: headerNames,
                ...(reqBodyText !== undefined ? { requestBody: reqBodyText } : {}),
                correlation: {},
                ...(reqOmitted !== undefined ? { bodyOmitted: reqOmitted } : {}),
                redactions: countRedactionTotal(counts),
              },
              counts,
            );
          } catch (err) {
            emitHookError(err);
          }
          throw networkErr;
        },
      );
    };
  };

  const installXhrHook = (): void => {
    const XhrCtor = opts.targetWindow.XMLHttpRequest;
    if (!XhrCtor?.prototype) {
      return;
    }

    const metaMap = new WeakMap<XMLHttpRequest, XhrMeta>();
    const origOpen = XhrCtor.prototype.open;
    const origSetHeader = XhrCtor.prototype.setRequestHeader;
    const origSend = XhrCtor.prototype.send;

    XhrCtor.prototype.open = function wrappedOpen(
      method: string,
      url: string | URL,
      async?: boolean,
      username?: string | null,
      password?: string | null,
    ): void {
      try {
        metaMap.set(this, {
          method: method.toUpperCase().slice(0, 16),
          url: typeof url === "string" ? url : url.toString(),
          headerNames: [],
          startedAt: Date.now(),
          aborted: false,
        });
      } catch (err) {
        emitHookError(err);
      }
      if (async === undefined) {
        origOpen.call(this, method, url, true);
      } else {
        origOpen.call(this, method, url, async, username ?? null, password ?? null);
      }
    };

    XhrCtor.prototype.setRequestHeader = function wrappedSetHeader(
      name: string,
      value: string,
    ): void {
      try {
        const meta = metaMap.get(this);
        if (meta && meta.headerNames.length < 32) {
          meta.headerNames.push(name.toLowerCase().slice(0, 64));
        }
      } catch (err) {
        emitHookError(err);
      }
      origSetHeader.call(this, name, value);
    };

    XhrCtor.prototype.send = function wrappedSend(
      body?: Document | XMLHttpRequestBodyInit | null,
    ): void {
      try {
        const meta = metaMap.get(this);
        if (meta) {
          const startedPerf = performance.now();
          meta.startedAt = Date.now();
          const bodyRes = extractBodyPreview(body, maskEmails);
          meta.requestBody = bodyRes.text;
          meta.bodyOmitted = bodyRes.bodyOmitted;

          const onAbort = (): void => {
            meta.aborted = true;
          };
          const onLoadEnd = (): void => {
            try {
              this.removeEventListener("abort", onAbort);
              this.removeEventListener("loadend", onLoadEnd);
              if (this.status >= 400 || this.status === 0 || meta.aborted) {
                const durationMs = Math.max(0, performance.now() - startedPerf);
                const urlRes = redactUrl(meta.url, { maskEmails });
                let counts = mergeRedactionCounts(bodyRes.counts, urlRes.counts);
                const corrRaw = parseXhrCorrelationHeaders(this.getAllResponseHeaders());
                const corrRes = redactHeaders(corrRaw, { maskEmails });
                counts = mergeRedactionCounts(counts, corrRes.counts);

                let responseBody: string | undefined;
                let bodyOmitted = meta.bodyOmitted;
                const ct = this.getResponseHeader("content-type") ?? "";
                if (
                  (this.responseType === "" || this.responseType === "text") &&
                  (TEXT_CONTENT_TYPE_RE.test(ct) || !ct)
                ) {
                  const rawText = typeof this.responseText === "string" ? this.responseText : "";
                  if (rawText) {
                    const resRedacted = redactJsonText(rawText.slice(0, MAX_RESPONSE_BODY_CHARS), {
                      maskEmails,
                    });
                    responseBody = resRedacted.text.slice(0, 4096);
                    counts = mergeRedactionCounts(counts, resRedacted.counts);
                  }
                } else if (this.responseType && this.responseType !== "text") {
                  bodyOmitted = "binary";
                }

                emitFailure(
                  {
                    id: nextId("x"),
                    at: meta.startedAt,
                    source: "live",
                    method: meta.method,
                    url: urlRes.url.slice(0, 2048),
                    status: this.status,
                    ...(this.statusText ? { statusText: this.statusText.slice(0, 128) } : {}),
                    durationMs,
                    kind: meta.aborted
                      ? "aborted"
                      : this.status === 0
                        ? "network_error"
                        : "http_error",
                    requestHeaderNames: meta.headerNames,
                    ...(meta.requestBody !== undefined ? { requestBody: meta.requestBody } : {}),
                    ...(responseBody !== undefined ? { responseBody } : {}),
                    correlation: corrRes.headers,
                    ...(bodyOmitted !== undefined ? { bodyOmitted } : {}),
                    redactions: countRedactionTotal(counts),
                  },
                  counts,
                );
              }
            } catch (err) {
              emitHookError(err);
            }
          };
          this.addEventListener("abort", onAbort);
          this.addEventListener("loadend", onLoadEnd);
        }
      } catch (err) {
        emitHookError(err);
      }
      origSend.call(this, body);
    };
  };

  const backfillResourceFailures = (): void => {
    try {
      const perf = opts.targetWindow.performance;
      if (!perf) return;
      if (typeof perf.setResourceTimingBufferSize === "function") {
        perf.setResourceTimingBufferSize(500);
      }
      const entries = perf.getEntriesByType("resource") as Array<
        PerformanceResourceTiming & { responseStatus?: number }
      >;
      for (const entry of entries) {
        const status = entry.responseStatus;
        if (typeof status !== "number" || status < 400) {
          continue;
        }
        const dedupeKey = `${entry.name}|${entry.startTime}`;
        if (seenBackfill.has(dedupeKey)) {
          continue;
        }
        seenBackfill.add(dedupeKey);
        const urlRes = redactUrl(entry.name, { maskEmails });
        emitFailure(
          {
            id: nextId("bf"),
            at: Math.round((perf.timeOrigin || Date.now()) + entry.startTime),
            source: "backfill",
            method: "GET",
            url: urlRes.url.slice(0, 2048),
            status,
            durationMs: Math.max(0, entry.duration),
            kind: "http_error",
            requestHeaderNames: [],
            correlation: {},
            bodyOmitted: "backfill",
            redactions: urlRes.total,
          },
          urlRes.counts,
        );
      }
    } catch (err) {
      emitHookError(err);
    }
  };

  return {
    install(): void {
      if (installed) return;
      installed = true;
      installFetchHook();
      installXhrHook();
    },
    backfillResourceFailures,
    setMaskEmails(nextMaskEmails: boolean): void {
      maskEmails = nextMaskEmails;
    },
  };
}
