export type Severity = 'P1' | 'P2' | 'P3';
/** A device platform a build screenshot belongs to. */
export type Platform = 'ios' | 'android';
/** The platform(s) a snag applies to. */
export type SnagPlatform = Platform | 'both';
export type Status = 'open' | 'resolved';
/** Compare view: design next to build, build over design, or the difference of the two. */
export type ViewMode = 'side' | 'overlay' | 'diff';
export const VIEW_MODES: readonly ViewMode[] = ['side', 'overlay', 'diff'];
export type StorageMode = 'local' | 'file';
export type SpecKind = 'text' | 'icon' | 'container' | 'image';

export interface ColorValue {
  hex: string; // #RRGGBB, upper case
  opacity?: number; // 0..1, omitted when 1
  style?: string; // paint style name
  variable?: string; // variable name
}

export interface TextSpec {
  kind: 'text';
  width: number;
  height: number;
  fontFamily: string;
  fontStyle: string;
  fontSize: number;
  lineHeight: string; // "auto" | "22" (px) | "120%"
  letterSpacing: string; // "0" | "0.5px" | "-2%"
  textCase: string; // Original | Upper | Lower | Title | Small caps
  color?: ColorValue;
  textStyle?: string;
  /** true when the text layer mixes styles; values are those of the first run. */
  mixed?: boolean;
}

export interface IconSpec {
  kind: 'icon';
  width: number;
  height: number;
  fill?: ColorValue;
  stroke?: ColorValue;
  strokeWidth?: number;
}

export interface ContainerSpec {
  kind: 'container';
  width: number;
  height: number;
  background?: ColorValue;
  cornerRadius?: string; // "12" or "12/12/0/0" (tl/tr/br/bl)
  border?: { color: ColorValue; width: string };
  autoLayout?: { direction: 'horizontal' | 'vertical'; padding: string; gap: string };
}

export interface ImageSpec {
  kind: 'image';
  width: number;
  height: number;
  cornerRadius?: string;
}

export type Spec = TextSpec | IconSpec | ContainerSpec | ImageSpec;

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ElementSnapshot {
  path: string; // names joined with " › ", screen first
  type: string; // Figma node type, e.g. TEXT, FRAME, INSTANCE
  nodeId: string;
  spec: Spec;
}

export interface Measured {
  hex: string;
  /** ΔE2000 between the measured colour and the element's colour, if it has one. */
  deltaE?: number;
  /** The element colour the measurement was compared with. */
  against?: string;
  /** Element is very small: the sample may include neighbouring pixels. */
  approx?: boolean;
}

export interface Snag {
  id: string; // SNAG-n
  screen: { name: string; nodeId: string };
  element: ElementSnapshot;
  text: string;
  severity: Severity;
  platform: SnagPlatform;
  expected?: string;
  measured?: Measured;
  /** Element box relative to the screen's top-left corner, in design px. */
  box: Box;
  author: string;
  createdAt: string; // ISO
  updatedAt: string; // ISO
  status: Status;
  /** Id of the Figma comment, when one was posted. */
  commentId?: string;
}

/** Fields the user provides when creating a snag. */
export type NewSnag = Omit<Snag, 'id' | 'author' | 'createdAt' | 'updatedAt' | 'status'>;

/** Fields that can change after creation. */
export type SnagPatch = Partial<Pick<Snag, 'text' | 'severity' | 'platform' | 'expected' | 'measured' | 'status' | 'commentId'>>;

/** How the build screenshot sits on top of the design, in design px. */
export interface Align {
  dx: number;
  dy: number;
  scale: number; // 1 = screenshot width fitted to the screen width
  skipStatusBar: boolean;
}

export const DEFAULT_ALIGN: Align = { dx: 0, dy: 0, scale: 1, skipStatusBar: false };

export const PLATFORM_LABEL: Record<SnagPlatform, string> = {
  ios: 'iOS',
  android: 'Android',
  both: 'iOS + Android',
};
