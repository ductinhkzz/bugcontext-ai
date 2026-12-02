const MAX_DEPTH = 3;
const MAX_ARG_CHARS = 500;
const MAX_KEYS = 16;

function truncateArg(str: string): string {
  if (str.length <= MAX_ARG_CHARS) {
    return str;
  }
  return `${str.slice(0, MAX_ARG_CHARS - 1)}…`;
}

function serializeInner(value: unknown, depth: number, seen: WeakSet<object>): string {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  if (typeof value === "symbol") return value.toString();
  if (typeof value === "function") return `[Function ${value.name || "anonymous"}]`;

  if (typeof value !== "object") {
    return String(value);
  }

  if (seen.has(value)) {
    return "[Circular]";
  }
  if (depth >= MAX_DEPTH) {
    return "[MaxDepth]";
  }
  seen.add(value);

  if (value instanceof Error) {
    const stackPreview = value.stack ? ` ${value.stack.split("\n").slice(0, 3).join(" | ")}` : "";
    return `${value.name}: ${value.message}${stackPreview}`;
  }

  if (typeof Element !== "undefined" && value instanceof Element) {
    const idPart = value.id ? `#${value.id}` : "";
    const cls =
      typeof value.className === "string" && value.className.trim()
        ? `.${value.className.trim().split(/\s+/).slice(0, 2).join(".")}`
        : "";
    return `<${value.tagName.toLowerCase()}${idPart}${cls}>`;
  }

  if (Array.isArray(value)) {
    const parts = value.slice(0, 10).map((item) => serializeInner(item, depth + 1, seen));
    const suffix = value.length > 10 ? `, …+${value.length - 10}` : "";
    return `[${parts.join(", ")}${suffix}]`;
  }

  const entries = Object.entries(value as Record<string, unknown>);
  const parts = entries
    .slice(0, MAX_KEYS)
    .map(([k, v]) => `${k}: ${serializeInner(v, depth + 1, seen)}`);
  const suffix = entries.length > MAX_KEYS ? `, …+${entries.length - MAX_KEYS}` : "";
  return `{${parts.join(", ")}${suffix}}`;
}

export function safeSerializeArg(value: unknown): string {
  try {
    return truncateArg(serializeInner(value, 0, new WeakSet<object>()));
  } catch {
    return "[Unserializable]";
  }
}

export function serializeConsoleArgs(args: readonly unknown[]): string {
  const joined = args.map((arg) => safeSerializeArg(arg)).join(" ");
  return truncateArg(joined);
}
