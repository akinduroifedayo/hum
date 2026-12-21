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
  d: "M9 0H20L28 8V27Q28 32 23 32H9Q4 32 4 27V5Q4 0 9 0ZM12 4a2.25 2.25 0 1 0 0 4.5A2.25 2.25 0 1 0 12 4ZM9.5 10.5H14V15Q15.5 13.5 18 13.5Q23 13.5 23 19V26.5H18.5V19.75Q18.5 17.5 16.5 17.5Q14 17.5 14 20.5V26.5H9.5Z",
  crisp: false,
};

/** `hum-mark-16-*.svg`: only when the mark is exactly 16 high. */
export const HUM_MARK_16: HumMarkFile = {
  viewBox: "0 0 16 16",
  width: 16,
  height: 16,
  d: "M4 0H10L14 4V14Q14 16 12 16H4Q2 16 2 14V2Q2 0 4 0ZM5 2H7V4H5ZM5 5H7V7H9Q11 7 11 9V13H9V9H7V13H5Z",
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
