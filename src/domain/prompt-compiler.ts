import type {
  AnnotationDoc,
  CaptureSession,
  ConsoleIssue,
  FrameworkContext,
  NetworkFailure,
  PromptDocument,
  RedactionCounts,
  ReproStep,
  TrimSummary,
} from "@/contracts";
import { clampStepLimit } from "./collapse-steps";
import { sanitizeFrameworkContext } from "./framework-sanitize";
import {
  countRedactionTotal,
  mergeRedactionCounts,
  redactHeaders,
  redactJsonText,
  redactString,
  redactUrl,
  type RedactOptions,
} from "./redact";
import { estimateTokens } from "./token-budget";

export interface CompilePromptOptions {
  readonly budgetTokens?: number | undefined;
  readonly stepLimit?: number | undefined;
  readonly maskEmails?: boolean | undefined;
  readonly includeScreenshotNote?: boolean | undefined;
  readonly framework?: FrameworkContext | undefined;
  readonly annotations?: AnnotationDoc | undefined;
}

const FOOTER_ASK = [
  "## Ask",
  "Find the root cause and propose a fix based on the repro steps, failed requests, and console errors above.",
].join("\n");

function renderMarkdown(params: {
  url: string;
  title: string;
  session: CaptureSession;
  steps: readonly ReproStep[];
  network: readonly NetworkFailure[];
  consoleIssues: readonly ConsoleIssue[];
  includeScreenshotNote: boolean;
  selectedLabel?: string | undefined;
  framework?: FrameworkContext | undefined;
  annotations?: AnnotationDoc | undefined;
}): string {
  const { session, steps, network, consoleIssues, framework, annotations } = params;
  const lines: string[] = [
    `# Bug Report: ${params.title || params.url}`,
    "",
    "## Environment",
    `- URL: ${params.url}`,
    `- Title: ${params.title || "(untitled)"}`,
    `- Viewport: ${session.env.viewport.width}x${session.env.viewport.height} @ ${session.env.dpr}x`,
    `- User-Agent: ${session.env.userAgent}`,
    `- Locale/TZ: ${session.env.locale} / ${session.env.timezone}`,
    `- Color Scheme: ${session.env.colorScheme}`,
    `- Captured At: ${session.env.capturedAt}`,
    `- Iframes Captured: ${String(session.env.iframesCaptured)}`,
  ];

  if (params.selectedLabel) {
    lines.push(`- Highlighted Element: \`${params.selectedLabel}\``);
  }
  if (params.includeScreenshotNote && session.screenshot) {
    lines.push(
      `- Annotated Screenshot: attached (${session.screenshot.width}x${session.screenshot.height}, ${session.screenshot.mimeType})`,
    );
  }

  if (annotations) {
    const badges = annotations.ops.filter((op) => op.type === "badge");
    for (const badge of badges) {
      if (badge.linkedStepSeq !== undefined) {
        lines.push(`- Screenshot badge ${badge.number} = step #${badge.linkedStepSeq}`);
      } else {
        lines.push(`- Screenshot badge ${badge.number} = unlinked`);
      }
    }
  }

  if (
    framework &&
    (framework.framework !== "unknown" || framework.rootSelector || framework.nextjs)
  ) {
    lines.push("", "## Framework Context");
    lines.push(
      `- Framework: ${framework.framework}${framework.frameworkVersion ? ` (${framework.frameworkVersion})` : ""}`,
    );
    if (framework.componentChain.length > 0) {
      lines.push(`- Component Chain: ${framework.componentChain.join(" > ")}`);
    }
    if (framework.stateKeys.length > 0) {
      lines.push(`- State Keys: ${framework.stateKeys.join(", ")}`);
    }
    if (framework.nextjs) {
      lines.push(
        `- Next.js: ${framework.nextjs.router} router${framework.nextjs.route ? ` (${framework.nextjs.route})` : ""}${framework.nextjs.version ? ` v${framework.nextjs.version}` : ""}`,
      );
    }
    if (framework.rootSelector) {
      lines.push(`- Root: \`${framework.rootSelector}\``);
    }
  }

  lines.push("", `## Repro Steps (${steps.length})`);
  if (steps.length === 0) {
    lines.push("- (none captured)");
  } else {
    for (const step of steps) {
      const repeatSuffix = step.repeatCount > 1 ? ` (×${step.repeatCount})` : "";
      const detailSuffix = step.detail ? ` — ${step.detail}` : "";
      lines.push(
        `- #${step.seq} [${step.kind}] \`${step.target.primary}\`${repeatSuffix}${detailSuffix}`,
      );
    }
  }

  lines.push("", `## Network Failures (${network.length})`);
  if (network.length === 0) {
    lines.push("- (none captured)");
  } else {
    for (const req of network) {
      lines.push(
        `- **${req.method} ${req.url}** → \`${req.status}${req.statusText ? ` ${req.statusText}` : ""}\` (${Math.round(req.durationMs)} ms, ${req.source})`,
      );
      const corrEntries = Object.entries(req.correlation);
      if (corrEntries.length > 0) {
        lines.push(`  - headers: ${corrEntries.map(([k, v]) => `${k}=${v}`).join(", ")}`);
      }
      if (req.requestBody) {
        lines.push(`  - requestBody: \`${req.requestBody}\``);
      }
      if (req.responseBody) {
        lines.push(`  - responseBody: \`${req.responseBody}\``);
      } else if (req.bodyOmitted) {
        lines.push(`  - bodyOmitted: ${req.bodyOmitted}`);
      }
    }
  }

  lines.push("", `## Console Issues (${consoleIssues.length})`);
  if (consoleIssues.length === 0) {
    lines.push("- (none captured)");
  } else {
    for (const issue of consoleIssues) {
      if (issue.level === "rejection") {
        const prefix = issue.rejection?.nonError ? "rejection:non-error" : "rejection";
        const errName = issue.rejection?.name ? `${issue.rejection.name}: ` : "";
        lines.push(`- [${prefix}] (×${issue.count}) ${errName}${issue.message}`);
      } else {
        lines.push(`- [${issue.level}] (×${issue.count}) ${issue.message}`);
      }
      for (const frame of issue.topFrames) {
        lines.push(`  - ${frame}`);
      }
    }
  }

  lines.push("", FOOTER_ASK);
  return lines.join("\n");
}

export function compilePrompt(
  session: CaptureSession,
  opts: CompilePromptOptions = {},
): PromptDocument {
  const budgetTokens = Math.max(250, Math.min(8000, Math.round(opts.budgetTokens ?? 2000)));
  const stepLimit = clampStepLimit(opts.stepLimit ?? 30);
  const redactOpts: RedactOptions = { maskEmails: opts.maskEmails ?? true };

  let sinkCounts: RedactionCounts = { ...session.health.redactionsByClass };
  const absorb = (next: RedactionCounts): void => {
    sinkCounts = mergeRedactionCounts(sinkCounts, next);
  };

  const urlRes = redactUrl(session.env.url, redactOpts);
  absorb(urlRes.counts);
  const titleRes = redactString(session.env.title, redactOpts);
  absorb(titleRes.counts);

  const selectedLabel = session.selectedElement
    ? redactString(session.selectedElement.primary, redactOpts)
    : undefined;
  if (selectedLabel) {
    absorb(selectedLabel.counts);
  }

  const sanitizedFramework = opts.framework
    ? sanitizeFrameworkContext(opts.framework, redactOpts)
    : undefined;

  const sanitizedSteps: ReproStep[] = session.steps.slice(-stepLimit).map((step) => {
    const pRes = redactString(step.target.primary, redactOpts);
    absorb(pRes.counts);
    const dRes = step.detail ? redactString(step.detail, redactOpts) : undefined;
    if (dRes) {
      absorb(dRes.counts);
    }
    return {
      ...step,
      target: {
        ...step.target,
        primary: pRes.text,
      },
      ...(dRes ? { detail: dRes.text } : {}),
    };
  });

  // Newest first, <= 10 failures
  const sanitizedNetwork: NetworkFailure[] = [...session.networkFailures]
    .sort((a, b) => b.at - a.at)
    .slice(0, 10)
    .map((req) => {
      const rUrl = redactUrl(req.url, redactOpts);
      absorb(rUrl.counts);
      const rReqBody = req.requestBody ? redactJsonText(req.requestBody, redactOpts) : undefined;
      if (rReqBody) absorb(rReqBody.counts);
      const rResBody = req.responseBody ? redactJsonText(req.responseBody, redactOpts) : undefined;
      if (rResBody) absorb(rResBody.counts);
      const rCorr = redactHeaders(req.correlation, redactOpts);
      absorb(rCorr.counts);

      return {
        ...req,
        url: rUrl.url,
        correlation: rCorr.headers,
        ...(rReqBody ? { requestBody: rReqBody.text } : {}),
        ...(rResBody ? { responseBody: rResBody.text } : {}),
      };
    });

  // Sorted by count * recency descending, <= 10 issues
  const baseTime = Math.max(1, session.lastActivityAt);
  const sanitizedConsole: ConsoleIssue[] = [...session.consoleIssues]
    .sort((a, b) => {
      const scoreA = a.count * (1 + a.lastAt / baseTime);
      const scoreB = b.count * (1 + b.lastAt / baseTime);
      return scoreB - scoreA;
    })
    .slice(0, 10)
    .map((issue) => {
      const mRes = redactString(issue.message, redactOpts);
      absorb(mRes.counts);
      const frames = issue.topFrames.map((f) => {
        const fRes = redactString(f, redactOpts);
        absorb(fRes.counts);
        return fRes.text;
      });
      return {
        ...issue,
        message: mRes.text,
        topFrames: frames,
      };
    });

  const mutableSteps = [...sanitizedSteps];
  const mutableConsole = sanitizedConsole.map((c) => ({ ...c, topFrames: [...c.topFrames] }));
  const mutableNetwork = sanitizedNetwork.map((n) => ({ ...n }));

  const trimmed: TrimSummary = {
    stepsDropped: 0,
    networkDropped: 0,
    networkBodiesTrimmed: 0,
    consoleDropped: 0,
    consoleFramesTrimmed: 0,
  };

  const buildCurrent = (): string =>
    renderMarkdown({
      url: urlRes.url,
      title: titleRes.text,
      session,
      steps: mutableSteps,
      network: mutableNetwork,
      consoleIssues: mutableConsole,
      includeScreenshotNote: opts.includeScreenshotNote ?? Boolean(session.screenshot),
      selectedLabel: selectedLabel?.text,
      framework: sanitizedFramework,
      annotations: opts.annotations,
    });

  let markdown = buildCurrent();

  // 1st to drop: oldest repro steps
  while (estimateTokens(markdown) > budgetTokens && mutableSteps.length > 0) {
    mutableSteps.shift();
    trimmed.stepsDropped += 1;
    markdown = buildCurrent();
  }

  // 2nd to drop: trim console topFrames (to <= 3, then 0)
  for (const maxFrames of [3, 0]) {
    if (estimateTokens(markdown) <= budgetTokens) break;
    for (const issue of mutableConsole) {
      if (issue.topFrames.length > maxFrames) {
        const diff = issue.topFrames.length - maxFrames;
        issue.topFrames = issue.topFrames.slice(0, maxFrames);
        trimmed.consoleFramesTrimmed += diff;
        markdown = buildCurrent();
        if (estimateTokens(markdown) <= budgetTokens) break;
      }
    }
  }

  // 3rd to drop: lowest priority console issues
  while (estimateTokens(markdown) > budgetTokens && mutableConsole.length > 0) {
    mutableConsole.pop();
    trimmed.consoleDropped += 1;
    markdown = buildCurrent();
  }

  // 4th to trim: network bodies
  for (const req of mutableNetwork) {
    if (estimateTokens(markdown) <= budgetTokens) break;
    if (req.requestBody !== undefined || req.responseBody !== undefined) {
      delete req.requestBody;
      delete req.responseBody;
      req.bodyOmitted = "too_large";
      trimmed.networkBodiesTrimmed += 1;
      markdown = buildCurrent();
    }
  }

  // 5th to drop: oldest network failures (tail of newest-first list)
  while (estimateTokens(markdown) > budgetTokens && mutableNetwork.length > 0) {
    mutableNetwork.pop();
    trimmed.networkDropped += 1;
    markdown = buildCurrent();
  }

  const estimatedTokens = estimateTokens(markdown);
  return {
    markdown,
    estimatedTokens,
    budgetTokens,
    overBudget: estimatedTokens > budgetTokens,
    truncated: trimmed,
    redaction: {
      totals: countRedactionTotal(sinkCounts),
      byClass: sinkCounts,
    },
  };
}
