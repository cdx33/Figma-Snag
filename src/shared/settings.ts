import { COMMENT_DETAILS, type CommentDetail } from './comment';
import { PLACEMENTS, type Offset, type Placement, type PlacementOnOpen } from './placement';
import { normalizeSeverity } from './severity';
import { VIEW_MODES, type Platform, type Severity, type SnagPlatform, type ViewMode } from './types';

export type DefaultPlatform = SnagPlatform | 'last';
export type AfterSave = 'stay' | 'close';

/** Global defaults (clientStorage key `defaults`), so people don't re-pick every time. */
export interface Defaults {
  v: 2;
  /** Post every new snag as a Figma comment. */
  postComments: boolean;
  /** Details in comments: full spec, short (severity, element, colour) or none. */
  commentDetail: CommentDetail;
  platform: DefaultPlatform;
  severity: Severity;
  /** Attach the design spec as "Expected" on new snags. */
  attachExpected: boolean;
  /** stay = keep the Add sheet open (cleared) for another snag on the same element. */
  afterSave: AfterSave;
  /** Last platform used in the form; used when platform is 'last'. */
  lastPlatform?: SnagPlatform;
  /** Window placement when the plugin opens. */
  placementOnOpen: PlacementOnOpen;
  /** The placement chosen last (used when placementOnOpen is 'last'). */
  lastPlacement: Placement;
  /** One-time Snap fine-tune for this machine's plugin-window chrome, in px. */
  snapOffset: Offset;
  /** Compare view last used in each placement (Snap's decides whether there's a build pane). */
  compareModes: Record<Placement, ViewMode>;
}

export const DEFAULTS_KEY = 'defaults';
/** v1 remembered the comment checkbox here. */
export const LEGACY_POST_COMMENT_KEY = 'post-comment';

export const DEFAULT_DEFAULTS: Defaults = {
  v: 2,
  postComments: false,
  commentDetail: 'full',
  platform: 'last',
  severity: 'P2',
  attachExpected: false,
  afterSave: 'close',
  placementOnOpen: 'last',
  lastPlacement: 'float',
  snapOffset: { dx: 0, dy: 0 },
  compareModes: { float: 'side', dock: 'side', snap: 'side' },
};

const PLATFORMS: readonly DefaultPlatform[] = ['ios', 'android', 'both', 'last'];
const isSnagPlatform = (p: unknown): p is SnagPlatform => p === 'ios' || p === 'android' || p === 'both';

/**
 * Fills gaps and drops bad values. When no defaults were saved yet, v1's remembered
 * comment checkbox (`post-comment: true`) turns "Post every snag" on.
 */
export function normalizeDefaults(raw: unknown, legacy: { postComment?: unknown; docked?: unknown } = {}): Defaults {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const hasSaved = raw !== undefined && raw !== null && typeof raw === 'object';
  const out: Defaults = { ...DEFAULT_DEFAULTS, snapOffset: { ...DEFAULT_DEFAULTS.snapOffset }, compareModes: { ...DEFAULT_DEFAULTS.compareModes } };
  if (typeof r.postComments === 'boolean') out.postComments = r.postComments;
  else if (!hasSaved && legacy.postComment === true) out.postComments = true;
  if (COMMENT_DETAILS.includes(r.commentDetail as CommentDetail)) out.commentDetail = r.commentDetail as CommentDetail;
  if (PLATFORMS.includes(r.platform as DefaultPlatform)) out.platform = r.platform as DefaultPlatform;
  if (r.severity !== undefined) out.severity = normalizeSeverity(r.severity);
  if (typeof r.attachExpected === 'boolean') out.attachExpected = r.attachExpected;
  if (r.afterSave === 'stay' || r.afterSave === 'close') out.afterSave = r.afterSave;
  if (isSnagPlatform(r.lastPlatform)) out.lastPlatform = r.lastPlatform;
  if (r.placementOnOpen === 'last' || PLACEMENTS.includes(r.placementOnOpen as Placement)) out.placementOnOpen = r.placementOnOpen as PlacementOnOpen;
  if (PLACEMENTS.includes(r.lastPlacement as Placement)) out.lastPlacement = r.lastPlacement as Placement;
  else if (legacy.docked === true) out.lastPlacement = 'dock'; // v2's Dock button state
  const o = r.snapOffset as Partial<Offset> | undefined;
  if (o && Number.isFinite(o.dx) && Number.isFinite(o.dy)) {
    const c = (n: number) => Math.max(-60, Math.min(60, Math.round(n)));
    out.snapOffset = { dx: c(o.dx!), dy: c(o.dy!) };
  }
  const m = r.compareModes as Record<string, unknown> | undefined;
  if (m && typeof m === 'object') {
    for (const p of PLACEMENTS) if (VIEW_MODES.includes(m[p] as ViewMode)) out.compareModes[p] = m[p] as ViewMode;
  }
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
