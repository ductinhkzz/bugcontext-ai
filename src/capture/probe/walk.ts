import { isProbeRecord, MAX_WALK_HOPS, type ProbeRecord } from "./types";

export function walkBoundedChain(
  startNode: unknown,
  nextKey: string,
  visit: (node: ProbeRecord, hop: number) => boolean | void,
  maxHops = MAX_WALK_HOPS,
): void {
  const visited = new WeakSet<object>();
  let curr: unknown = startNode;
  let hops = 0;

  while (isProbeRecord(curr) && hops < maxHops) {
    if (visited.has(curr)) {
      break;
    }
    visited.add(curr);
    const shouldContinue = visit(curr, hops);
    if (shouldContinue === false) {
      break;
    }
    curr = curr[nextKey];
    hops += 1;
  }
}
