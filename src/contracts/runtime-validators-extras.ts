import {
  ANNOTATION_COLORS,
  MAX_ANNOTATION_OPS,
  MAX_ANNOTATION_RECORD_BYTES,
  MAX_BASE_DATA_URL_CHARS,
  MAX_PEN_POINTS_PER_OP,
  MAX_PEN_POINTS_TOTAL,
  MIN_REGION_CSS_PX,
} from "./constants";
import type {
  AnnotationColor,
  AnnotationDoc,
  AnnotationOp,
  AnnotationRecord,
  CssPoint,
  FrameworkContext,
  NextjsContext,
  ScreenshotBase,
} from "./index";
import {
  isIntInRange,
  isPlainObject,
  isStrLen,
  optStr,
  parseStringArray,
  type RuntimeParseResult,
} from "./runtime-validators";

const isFin = (v: unknown, min = -Infinity, max = Infinity): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;

const isMatch = (v: unknown, re: RegExp): v is string => typeof v === "string" && re.test(v);

/** SW-safe hand parser matching FrameworkContextSchema. */
export function parseFrameworkContext(
  raw: unknown,
  expectedSessionId: string,
): FrameworkContext | null {
  if (!isPlainObject(raw) || raw["version"] !== 1 || raw["sessionId"] !== expectedSessionId) {
    return null;
  }
  const fv = optStr(raw["frameworkVersion"], 32);
  const rs = optStr(raw["rootSelector"], 64);
  const chain =
    raw["componentChain"] === undefined ? [] : parseStringArray(raw["componentChain"], 8, 1, 64);
  const keys = raw["stateKeys"] === undefined ? [] : parseStringArray(raw["stateKeys"], 10, 1, 64);
  const redactions = raw["redactions"] ?? 0;
  if (
    !isStrLen(expectedSessionId, 1, 64) ||
    !isIntInRange(raw["probedAt"], 0) ||
    !isMatch(raw["status"], /^(detected|unknown|element_not_found|error)$/) ||
    !isMatch(raw["framework"], /^(react|vue|unknown)$/) ||
    fv === null ||
    rs === null ||
    !chain ||
    !keys ||
    !isIntInRange(redactions, 0)
  ) {
    return null;
  }

  let nextjs: NextjsContext | undefined;
  const rn = raw["nextjs"];
  if (rn !== undefined) {
    if (!isPlainObject(rn)) return null;
    const nv = optStr(rn["version"], 32);
    const nr = optStr(rn["route"], 200);
    if (
      !isMatch(rn["router"], /^(pages|app|unknown)$/) ||
      typeof rn["routeIsPattern"] !== "boolean" ||
      nv === null ||
      nr === null
    ) {
      return null;
    }
    nextjs = {
      router: rn["router"] as NextjsContext["router"],
      routeIsPattern: rn["routeIsPattern"],
      ...(nv !== undefined ? { version: nv } : {}),
      ...(nr !== undefined ? { route: nr } : {}),
    };
  }
  return {
    version: 1,
    sessionId: expectedSessionId,
    probedAt: raw["probedAt"],
    status: raw["status"] as FrameworkContext["status"],
    framework: raw["framework"] as FrameworkContext["framework"],
    componentChain: chain,
    stateKeys: keys,
    redactions,
    ...(fv !== undefined ? { frameworkVersion: fv } : {}),
    ...(rs !== undefined ? { rootSelector: rs } : {}),
    ...(nextjs ? { nextjs } : {}),
  };
}

const isAnnotationColor = (v: unknown): v is AnnotationColor =>
  typeof v === "string" && (ANNOTATION_COLORS as readonly string[]).includes(v);

function parsePoint(v: unknown): CssPoint | null {
  if (!isPlainObject(v) || !isFin(v["x"]) || !isFin(v["y"])) return null;
  return { x: v["x"], y: v["y"] };
}

function parseRegionRect(
  v: unknown,
): { x: number; y: number; width: number; height: number } | null {
  if (
    !isPlainObject(v) ||
    !isFin(v["x"]) ||
    !isFin(v["y"]) ||
    !isFin(v["width"], MIN_REGION_CSS_PX) ||
    !isFin(v["height"], MIN_REGION_CSS_PX)
  ) {
    return null;
  }
  return { x: v["x"], y: v["y"], width: v["width"], height: v["height"] };
}

function parseAnnotationOp(v: unknown): AnnotationOp | null {
  if (!isPlainObject(v) || !isStrLen(v["id"], 1, 32)) return null;
  const id = v["id"];
  switch (v["type"]) {
    case "pen": {
      if (
        !isAnnotationColor(v["color"]) ||
        !isFin(v["width"], 1, 16) ||
        !Array.isArray(v["points"]) ||
        v["points"].length < 2 ||
        v["points"].length > MAX_PEN_POINTS_PER_OP
      ) {
        return null;
      }
      const points: CssPoint[] = [];
      for (const pt of v["points"]) {
        const parsed = parsePoint(pt);
        if (!parsed) return null;
        points.push(parsed);
      }
      return { type: "pen", id, color: v["color"], width: v["width"], points };
    }
    case "rect": {
      const rect = parseRegionRect(v["rect"]);
      if (
        !rect ||
        !isAnnotationColor(v["color"]) ||
        !isFin(v["width"], 1, 16) ||
        (v["origin"] !== "picker" && v["origin"] !== "user") ||
        (v["label"] !== undefined && !isStrLen(v["label"], 1, 300))
      ) {
        return null;
      }
      return {
        type: "rect",
        id,
        color: v["color"],
        width: v["width"],
        rect,
        origin: v["origin"],
        ...(typeof v["label"] === "string" ? { label: v["label"] } : {}),
      };
    }
    case "redact": {
      const rect = parseRegionRect(v["rect"]);
      const blockSize = v["blockSize"] === undefined ? 12 : v["blockSize"];
      if (!rect || !isIntInRange(blockSize, 12, 48)) return null;
      return { type: "redact", id, rect, blockSize };
    }
    case "badge": {
      const at = parsePoint(v["at"]);
      const linked = v["linkedStepSeq"];
      if (
        !at ||
        !isIntInRange(v["number"], 1, 99) ||
        (linked !== undefined && !isIntInRange(linked, 1))
      ) {
        return null;
      }
      return {
        type: "badge",
        id,
        number: v["number"],
        at,
        ...(typeof linked === "number" ? { linkedStepSeq: linked } : {}),
      };
    }
    default:
      return null;
  }
}

function parseAnnotationDoc(v: unknown): AnnotationDoc | null {
  if (
    !isPlainObject(v) ||
    v["version"] !== 1 ||
    !isPlainObject(v["base"]) ||
    !Array.isArray(v["ops"])
  ) {
    return null;
  }
  const base = v["base"];
  if (
    !isIntInRange(base["width"], 1, 16384) ||
    !isIntInRange(base["height"], 1, 16384) ||
    !isFin(base["dpr"]) ||
    base["dpr"] <= 0 ||
    base["dpr"] > 8
  ) {
    return null;
  }
  if (v["ops"].length > MAX_ANNOTATION_OPS) return null;
  const ops: AnnotationOp[] = [];
  const ids = new Set<string>();
  const badgeNumbers = new Set<number>();
  let penPoints = 0;
  for (const rawOp of v["ops"]) {
    const op = parseAnnotationOp(rawOp);
    if (!op || ids.has(op.id)) return null;
    ids.add(op.id);
    if (op.type === "badge") {
      if (badgeNumbers.has(op.number)) return null;
      badgeNumbers.add(op.number);
    }
    if (op.type === "pen") {
      penPoints += op.points.length;
      if (penPoints > MAX_PEN_POINTS_TOTAL) return null;
    }
    ops.push(op);
  }
  return {
    version: 1,
    base: { width: base["width"], height: base["height"], dpr: base["dpr"] },
    ops,
  };
}

export function parseAnnotationRecord(raw: unknown): RuntimeParseResult<AnnotationRecord> {
  if (!isPlainObject(raw)) return { ok: false, message: "Invalid AnnotationRecord" };
  try {
    if (JSON.stringify(raw).length > MAX_ANNOTATION_RECORD_BYTES) {
      return { ok: false, message: "AnnotationRecord exceeds byte cap" };
    }
  } catch {
    return { ok: false, message: "AnnotationRecord is not serializable" };
  }
  if (!isStrLen(raw["sessionId"], 1, 64) || !isIntInRange(raw["updatedAt"], 0)) {
    return { ok: false, message: "Invalid AnnotationRecord header" };
  }
  const flattenedHash = raw["flattenedHash"];
  if (flattenedHash !== null && !isStrLen(flattenedHash, 1, 32)) {
    return { ok: false, message: "Invalid AnnotationRecord flattenedHash" };
  }
  const locked = raw["locked"] === undefined ? false : raw["locked"];
  if (typeof locked !== "boolean") {
    return { ok: false, message: "Invalid AnnotationRecord locked flag" };
  }
  const doc = parseAnnotationDoc(raw["doc"]);
  if (!doc) {
    return { ok: false, message: "Invalid AnnotationDoc" };
  }
  return {
    ok: true,
    data: {
      sessionId: raw["sessionId"],
      doc,
      flattenedHash,
      locked,
      updatedAt: raw["updatedAt"],
    },
  };
}

export function parseScreenshotBase(raw: unknown): RuntimeParseResult<ScreenshotBase> {
  if (!isPlainObject(raw)) return { ok: false, message: "Invalid ScreenshotBase" };
  if (
    !isStrLen(raw["sessionId"], 1, 64) ||
    typeof raw["dataUrl"] !== "string" ||
    !raw["dataUrl"].startsWith("data:image/") ||
    raw["dataUrl"].length > MAX_BASE_DATA_URL_CHARS ||
    (raw["mimeType"] !== "image/png" && raw["mimeType"] !== "image/webp") ||
    !isIntInRange(raw["width"], 1, 1920) ||
    !isIntInRange(raw["height"], 1, 16384) ||
    !isIntInRange(raw["cssWidth"], 1) ||
    !isIntInRange(raw["cssHeight"], 1) ||
    !isFin(raw["dpr"]) ||
    raw["dpr"] <= 0 ||
    !isIntInRange(raw["capturedAt"], 0)
  ) {
    return { ok: false, message: "Invalid ScreenshotBase fields" };
  }
  return {
    ok: true,
    data: {
      sessionId: raw["sessionId"],
      dataUrl: raw["dataUrl"],
      mimeType: raw["mimeType"],
      width: raw["width"],
      height: raw["height"],
      cssWidth: raw["cssWidth"],
      cssHeight: raw["cssHeight"],
      dpr: raw["dpr"],
      capturedAt: raw["capturedAt"],
    },
  };
}
