import { normalizeSeverity } from './severity';
import type { Platform, Severity, SnagPlatform } from './types';

export type DefaultPlatform = SnagPlatform | 'last';
export type AfterSave = 'stay' | 'close';

/** Global defaults (clientStorage key `defaults`), so people don't re-pick every time. */
export interface Defaults {
  v: 2;
  /** Post every new snag as a Figma comment. */
  postComments: boolean;
  platform: DefaultPlatform;
  severity: Severity;
  /** Attach the design spec as "Expected" on new snags. */
  attachExpected: boolean;
  /** stay = keep the Add sheet open (cleared) for another snag on the same element. */
  afterSave: AfterSave;
  /** Last platform used in the form; used when platform is 'last'. */
  lastPlatform?: SnagPlatform;
}

export const DEFAULTS_KEY = 'defaults';
/** v1 remembered the comment checkbox here. */
export const LEGACY_POST_COMMENT_KEY = 'post-comment';

export const DEFAULT_DEFAULTS: Defaults = {
  v: 2,
  postComments: false,
  platform: 'last',
  severity: 'P2',
  attachExpected: false,
  afterSave: 'close',
};

const PLATFORMS: readonly DefaultPlatform[] = ['ios', 'android', 'both', 'last'];
const isSnagPlatform = (p: unknown): p is SnagPlatform => p === 'ios' || p === 'android' || p === 'both';

/**
 * Fills gaps and drops bad values. When no defaults were saved yet, v1's remembered
 * comment checkbox (`post-comment: true`) turns "Post every snag" on.
 */
export function normalizeDefaults(raw: unknown, legacy: { postComment?: unknown } = {}): Defaults {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const hasSaved = raw !== undefined && raw !== null && typeof raw === 'object';
  const out: Defaults = { ...DEFAULT_DEFAULTS };
  if (typeof r.postComments === 'boolean') out.postComments = r.postComments;
  else if (!hasSaved && legacy.postComment === true) out.postComments = true;
  if (PLATFORMS.includes(r.platform as DefaultPlatform)) out.platform = r.platform as DefaultPlatform;
  if (r.severity !== undefined) out.severity = normalizeSeverity(r.severity);
  if (typeof r.attachExpected === 'boolean') out.attachExpected = r.attachExpected;
  if (r.afterSave === 'stay' || r.afterSave === 'close') out.afterSave = r.afterSave;
  if (isSnagPlatform(r.lastPlatform)) out.lastPlatform = r.lastPlatform;
  return out;
}

export interface FormPreset {
  severity: Severity;
  platform: SnagPlatform;
  /** The spec line, when "Attach expected" is on. */
  expected?: string;
  comment: boolean;
}

/**
 * Initial values for a new snag. 'last' uses the last platform picked in the form,
 * else the platform of the screenshot being compared.
 */
export function formPreset(d: Defaults, screenshotPlatform: Platform, specLine: string): FormPreset {
  const platform: SnagPlatform = d.platform === 'last' ? d.lastPlatform ?? screenshotPlatform : d.platform;
  return {
    severity: d.severity,
    platform,
    expected: d.attachExpected ? specLine : undefined,
    comment: d.postComments,
  };
}
