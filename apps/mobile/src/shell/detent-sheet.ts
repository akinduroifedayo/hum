import { motion, spacing } from "@hum/tokens";

// #824 G1, DESIGN.md › Phone gestures: Close-out, Report a problem and
// Comments open as a sheet with a half and a full detent. The functions a
// gesture calls on the UI thread start with the "worklet" directive.

export type Detent = "half" | "full";

/** Where the sheet's top edge sits at each detent, and closed, from the window's top. */
export interface DetentTops {
  full: number;
  half: number;
  closed: number;
}

/** A drag decides between sheet and scroll past this. */
export const DRAG_LOCK = spacing.md;

/**
 * Full stops just under the status bar, as the Android sheet did (#145);
 * half shows the lower half of the window.
 */
export function detentTopsOf(height: number, topInset: number): DetentTops {
  const full = topInset + spacing.sm;
  return { full, half: Math.max(full, Math.round(height / 2)), closed: height };
}

/** The sheet opens at half; at the largest text sizes, at full. */
export function openDetentOf(large: boolean): Detent {
  return large ? "full" : "half";
}

/**
 * #824 G1 design ruling (issue #824, comment 7653206868): with no kept
 * draft, a sheet opens at half only when half shows its first field whole
 * above the pinned action, and at full otherwise. False goes back to opening
 * at half wherever the text size allows.
 */
export const HALF_SHOWS_FIRST_FIELD = true;

/**
 * How long a sheet waits out of sight for its first field to say where it
 * ends. Past this it opens as though it had none, so it always opens.
 */
export const FIRST_FIELD_WAIT_MS = 300;

/**
 * Where a sheet opens, decided before it shows. A kept draft opens it at
 * full. With a first field, `fieldBottom` is where the field ends below the
 * sheet's top edge and `barHeight` the docked pinned bar's height (0 with
 * none): half shows `tops.closed - tops.half`, and the field must end at or
 * above the bar. With no first field (`fieldBottom` null) it opens as
 * `openDetentOf` says.
 */
export function openingDetentOf(
  {
    large,
    kept,
    fieldBottom,
    barHeight,
    tops,
  }: {
    large: boolean;
    kept: boolean;
    fieldBottom: number | null;
    barHeight: number;
    tops: DetentTops;
  },
  halfShowsFirstField = HALF_SHOWS_FIRST_FIELD,
): Detent {
  if (kept) return "full";
  const opening = openDetentOf(large);
  if (opening === "full" || !halfShowsFirstField || fieldBottom === null)
    return opening;
  return fieldBottom <= tops.closed - tops.half - barHeight ? "half" : "full";
}

/**
 * What a drag `dx` across and `dy` down means so far: the sheet's (`sheet`),
 * the content's or a sideways control's (`other`), or too short to say.
 * At half the content doesn't scroll, so any upright drag moves the sheet;
 * at full only a drag down with the content at its top does.
 */
export function sheetDragOf({
  dx,
  dy,
  detent,
  atTop,
}: {
  dx: number;
  dy: number;
  detent: Detent;
  atTop: boolean;
}): "wait" | "sheet" | "other" {
  "worklet";
  const down = Math.abs(dy);
  if (Math.max(down, Math.abs(dx)) <= DRAG_LOCK) return "wait";
  if (down <= Math.abs(dx)) return "other";
  if (detent === "half") return "sheet";
  return atTop && dy > 0 ? "sheet" : "other";
}

/** The finger moves the sheet 1:1, never above full. */
export function sheetTopOf(top: number, tops: DetentTops): number {
  "worklet";
  return Math.min(tops.closed, Math.max(tops.full, top));
}

/**
 * Where a released drag lands: it closes past `45%` of the sheet's travel
 * below half or at `500px/s` down; otherwise a flick goes on to the detent
 * it points at, and a slow release lands on the nearest one.
 */
export function sheetReleaseOf({
  top,
  velocityY,
  tops,
}: {
  top: number;
  velocityY: number;
  tops: DetentTops;
}): Detent | "close" {
  "worklet";
  const { dismissOffset, dismissVelocityPxPerS } = motion.springs.sheet;
  if (top >= tops.half) {
    const travel = (top - tops.half) / Math.max(1, tops.closed - tops.half);
    if (travel >= dismissOffset || velocityY >= dismissVelocityPxPerS)
      return "close";
  }
  if (velocityY >= dismissVelocityPxPerS) return "half";
  if (velocityY <= -dismissVelocityPxPerS) return "full";
  return top - tops.full < tops.half - top ? "full" : "half";
}

/** How far the scrim shows: none closed, all at half and above. */
export function scrimOf(top: number, tops: DetentTops): number {
  "worklet";
  const span = tops.closed - tops.half;
  if (span <= 0) return 1;
  return Math.min(1, Math.max(0, (tops.closed - top) / span));
}

/**
 * How much of the keyboard's height the sheet pads its content by: none at
 * half, all of it at full, in step as it rises (#824). Padding the half
 * sheet by the whole keyboard shrank its scroll view to nothing, and
 * Android took focus off the field the tap had just focused.
 */
export function sheetKeyboardInsetOf(
  top: number,
  tops: DetentTops,
  inset: number,
): number {
  "worklet";
  const span = tops.half - tops.full;
  if (span <= 0) return inset;
  return inset * Math.min(1, Math.max(0, (tops.half - top) / span));
}

/**
 * Whether a sheet drag past the drag lock lets the keyboard go (#824, the
 * design lead's ruling 7653433865): on iOS, while the keyboard is up. Android
 * already lets it go on its own.
 */
export function dragLeavesKeyboard(ios: boolean, inset: number): boolean {
  "worklet";
  return ios && inset > 0;
}

/**
 * While the keyboard leaves, the sheet holds its padding at the keyboard's
 * height and lets it go with an ease-in over this many times the keyboard's
 * own duration, so the padding never drops faster than the keyboard does.
 */
export const KEYBOARD_LEAVE_HOLD = 2;

/** If no keyboard-will-hide arrives, the held padding goes after this. */
export const KEYBOARD_GONE_MS = 500;

/** The held padding, `elapsed` ms after a keyboard of `duration` ms leaves. */
export function leavingInsetOf(
  from: number,
  elapsed: number,
  duration: number,
): number {
  "worklet";
  const span = duration * KEYBOARD_LEAVE_HOLD;
  if (span <= 0) return 0;
  const t = Math.min(1, Math.max(0, elapsed / span));
  return from * (1 - t * t);
}

/** The sheet's bottom padding: its keyboard inset, or the held one if more. */
export function sheetPaddingOf(
  top: number,
  tops: DetentTops,
  inset: number,
  held: number,
): number {
  "worklet";
  return Math.max(sheetKeyboardInsetOf(top, tops, inset), held);
}

/**
 * What a sheet's typed text is kept in when it closes (#824 G1): one entry
 * per place it was typed, for as long as the app runs. Sending drops it.
 */
export interface SheetDrafts<T> {
  get(key: string): T | undefined;
  keep(key: string, draft: T): void;
  drop(key: string): void;
}

export function sheetDrafts<T>(): SheetDrafts<T> {
  const kept = new Map<string, T>();
  return {
    get: (key) => kept.get(key),
    keep: (key, draft) => {
      kept.set(key, draft);
    },
    drop: (key) => {
      kept.delete(key);
    },
  };
}

// RED STUBS (replaced in the fix commit).
export interface GrabberBox {
  x: number;
  y: number;
  width: number;
  height: number;
}
export function onGrabberOf(
  _x: number,
  _y: number,
  _box: GrabberBox | null,
  _slop: number,
): boolean {
  "worklet";
  return false;
}
export function keyboardLeaveOf(_ios: boolean) {
  return { event: "keyboardWillHide", goneMs: KEYBOARD_GONE_MS };
}
