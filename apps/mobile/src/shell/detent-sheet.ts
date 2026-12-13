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

/** A sheet's first field, as it measures with the content at its top. */
export interface FirstField {
  /** Where the field ends below the sheet's top edge. */
  fieldBottom: number;
  /** The docked pinned bar's height, 0 with none. */
  barHeight: number;
}

/** The most of the window half shows. */
const HALF_MOST = 0.7;

/** What half must show for the field to end `spacing.md` above the bar. */
const heightFor = ({ fieldBottom, barHeight }: FirstField) =>
  fieldBottom + spacing.md + barHeight;

/**
 * Full stops just under the status bar, as the Android sheet did (#145).
 * Half shows the lower half of the window, or more where its first field
 * needs it to show whole above the pinned action, up to `HALF_MOST`.
 */
export function detentTopsOf(
  height: number,
  topInset: number,
  first: FirstField | null = null,
): DetentTops {
  const full = topInset + spacing.sm;
  const middle = Math.round(height / 2);
  const half = first
    ? Math.max(
        height - Math.floor(height * HALF_MOST),
        Math.min(middle, Math.floor(height - heightFor(first))),
      )
    : middle;
  return { full, half: Math.max(full, half), closed: height };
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
 * none): half shows `tops.closed - tops.half`, and the field must end
 * `spacing.md` above the bar. With no first field (`fieldBottom` null) it opens
 * as `openDetentOf` says.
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
  return heightFor({ fieldBottom, barHeight }) <= tops.closed - tops.half
    ? "half"
    : "full";
}

/**
 * What a drag `dx` across and `dy` down means so far: the sheet's (`sheet`),
 * the content's or a sideways control's (`other`), or too short to say.
 * At half the content doesn't scroll, so any upright drag moves the sheet;
 * at full a drag down moves it when it started on the grabber, the sheet's
 * handle, whatever the scroll (#824 G1, design ruling 7654506274), or on the
 * content with the content at its top.
 */
export function sheetDragOf({
  dx,
  dy,
  detent,
  atTop,
  grabber = false,
}: {
  dx: number;
  dy: number;
  detent: Detent;
  atTop: boolean;
  /** The drag started on the grabber button's touch area. */
  grabber?: boolean;
}): "wait" | "sheet" | "other" {
  "worklet";
  const down = Math.abs(dy);
  if (Math.max(down, Math.abs(dx)) <= DRAG_LOCK) return "wait";
  if (down <= Math.abs(dx)) return "other";
  if (detent === "half") return "sheet";
  return (grabber || atTop) && dy > 0 ? "sheet" : "other";
}

/** The grabber button's frame in the sheet, from its layout. */
export interface GrabberBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Whether a touch at `x`, `y` in the sheet is on the grabber button: its
 * frame grown by its hit slop, the touch area it already has. Nothing is,
 * before it has laid out.
 */
export function onGrabberOf(
  x: number,
  y: number,
  box: GrabberBox | null,
  slop: number,
): boolean {
  "worklet";
  if (!box) return false;
  return (
    x >= box.x - slop &&
    x <= box.x + box.width + slop &&
    y >= box.y - slop &&
    y <= box.y + box.height + slop
  );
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
 * design lead's rulings 7653433865 and 7654506274): while the keyboard is up,
 * on iOS and Android alike.
 */
export function dragLeavesKeyboard(inset: number): boolean {
  "worklet";
  return inset > 0;
}

/**
 * While the keyboard leaves, the sheet holds its padding at the keyboard's
 * height and lets it go with an ease-in over this many times the keyboard's
 * own duration, so the padding never drops faster than the keyboard does.
 */
export const KEYBOARD_LEAVE_HOLD = 2;

/** If no keyboard-will-hide arrives, the held padding goes after this. */
export const KEYBOARD_GONE_MS = 500;

/**
 * What tells the sheet a dismissed keyboard is going: iOS sends will-hide as
 * its motion starts; Android sends only did-hide, once it has gone, so it
 * waits longer before giving up on it.
 */
export function keyboardLeaveOf(ios: boolean): {
  event: "keyboardWillHide" | "keyboardDidHide";
  goneMs: number;
} {
  return ios
    ? { event: "keyboardWillHide", goneMs: KEYBOARD_GONE_MS }
    : { event: "keyboardDidHide", goneMs: 2 * KEYBOARD_GONE_MS };
}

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
