const RE = /^SNAG-(\d+)$/;

export function snagNumber(id: string): number {
  const m = RE.exec(id);
  return m ? Number(m[1]) : 0;
}

/**
 * Next id for a file. `counter` is the highest number ever handed out, so deleting
 * SNAG-3 never makes SNAG-3 come back; existing ids guard against a lost counter.
 */
export function nextSnagId(existingIds: readonly string[], counter: number): { id: string; counter: number } {
  const n = Math.max(counter, ...existingIds.map(snagNumber), 0) + 1;
  return { id: `SNAG-${n}`, counter: n };
}

export function compareSnagIds(a: string, b: string): number {
  return snagNumber(a) - snagNumber(b);
}
