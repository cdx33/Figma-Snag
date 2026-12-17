import type { Severity } from './types';

export type SeverityTone = 'red' | 'amber' | 'blue';

/** Plain-word severity. P1/P2/P3 stay the stored values; the words are what people see. */
export const SEVERITY: Record<Severity, { word: string; tone: SeverityTone; hint: string }> = {
  P1: { word: 'Broken', tone: 'red', hint: 'Doesn’t work or shows the wrong content' },
  P2: { word: 'Off-design', tone: 'amber', hint: 'Visibly different from Figma' },
  P3: { word: 'Polish', tone: 'blue', hint: 'Small detail' },
};

export const SEVERITIES: readonly Severity[] = ['P1', 'P2', 'P3'];

/** "Broken (P1)" — used in comments and exports. */
export function severityLabel(s: Severity): string {
  return `${SEVERITY[s].word} (${s})`;
}

const ALIASES: Record<string, Severity> = {
  p1: 'P1', broken: 'P1', high: 'P1', critical: 'P1', blocker: 'P1', '1': 'P1',
  p2: 'P2', 'off-design': 'P2', offdesign: 'P2', 'off design': 'P2', medium: 'P2', '2': 'P2',
  p3: 'P3', polish: 'P3', low: 'P3', minor: 'P3', '3': 'P3',
};

/** Accepts stored ids, words or old aliases; anything unknown becomes Off-design (P2). */
export function normalizeSeverity(raw: unknown): Severity {
  if (typeof raw !== 'string' && typeof raw !== 'number') return 'P2';
  const k = String(raw).trim().toLowerCase().replace(/\s*\(p[123]\)$/, '');
  return ALIASES[k] ?? 'P2';
}
