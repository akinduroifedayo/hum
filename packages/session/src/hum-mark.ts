// The Hum mark (#296, DESIGN.md "Hum mark: files and sizes"): the path data
// of `brand/logo/hum-mark-*.svg` and `hum-mark-16-*.svg`, copied as they are.
// `hum-mark.test.ts` fails when either drifts from its file.

/** One approved mark file: its view box, its size there and its one even-odd path. */
export interface HumMarkFile {
  viewBox: string;
  width: number;
  height: number;
  d: string;
  /** The pixel-snapped file asks for crisp edges. */
  crisp: boolean;
}

/** `hum-mark-*.svg`: every size but exactly 16. */
export const HUM_MARK: HumMarkFile = {
  viewBox: "4 0 24 32",
  width: 24,
  height: 32,
  d: "M8 0h16a4 4 0 0 1 4 4v24a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V4a4 4 0 0 1 4-4ZM16 3a2 2 0 1 0 0 4a2 2 0 1 0 0-4ZM8 10h4v4h12v12h-4v-8h-8v8h-4Z",
  crisp: false,
};

/** `hum-mark-16-*.svg`: only when the mark is exactly 16 high. */
export const HUM_MARK_16: HumMarkFile = {
  viewBox: "0 0 16 16",
  width: 16,
  height: 16,
  d: "M4 0h8a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2ZM7 1h2v2h-2ZM4 5h2v2h6v6h-2v-4h-4v4h-2Z",
  crisp: true,
};

/**
 * The file to draw at `height` and the size to draw it, keeping the file's
 * own aspect ratio (the full mark is taller than wide).
 */
export function humMarkAt(height: number): {
  file: HumMarkFile;
  width: number;
  height: number;
} {
  const file = height === 16 ? HUM_MARK_16 : HUM_MARK;
  return { file, width: (height * file.width) / file.height, height };
}

/** DESIGN.md "Hum mark: files and sizes": tile side, corner radius and mark height. */
export const humMarkTiles = {
  /** Web sidebar and narrow top bar, signed in and signed out. */
  web: { tile: 32, radius: 9, mark: 20 },
  /** The phone root nav bar, iOS and Android. */
  rootBar: { tile: 28, radius: 8, mark: 18 },
  /** Phone sign-in, forgot password and first run. */
  auth: {
    ios: { tile: 44, radius: 12, mark: 28 },
    android: { tile: 48, radius: 12, mark: 30 },
  },
  /** The automated `Hum` source in the audit trail: monochrome, no violet. */
  source: { mark: 16 },
} as const;
