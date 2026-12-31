/**
 * How long confirm stays off after a new review shows (#1704). Ife approved
 * exactly this for web and phones on 2026-12-30.
 */
export const REVIEW_HOLD_MS = 600;

/**
 * Frames to let begin before what was drawn is taken to be on screen. The next
 * one or two can begin while the first is still on its way there. It is a
 * count, not proof: a slow first frame can take longer.
 */
const FRAMES_TO_SHOW = 4;
/** When to stop asking `seen`, so a sheet can't wait for ever. */
const FRAMES_AT_MOST = 60;

/**
 * Calls `run` once what is drawn now is on screen, as far as can be told. The
 * answer calls it off. `seen` is for a platform that says when that was.
 */
export function onceShown(
  run: () => void,
  nextFrame: (started: () => void) => unknown,
  seen = () => true,
) {
  let begun = 0;
  let off = false;
  const started = () => {
    if (off) return;
    begun++;
    if (begun >= FRAMES_TO_SHOW && (seen() || begun >= FRAMES_AT_MOST)) run();
    else nextFrame(started);
  };
  nextFrame(started);
  return () => {
    off = true;
  };
}

/** What makes a press: a finger or mouse button, or a key. */
type PressBy = "pointer" | "key";

/**
 * Keeps a review's confirm button off until the review has been on screen for
 * `REVIEW_HOLD_MS`. Nothing in a press says which button it was meant for, so
 * only a press that begins after that counts. A dropped press is never kept.
 */
export class ReviewHold {
  private readonly changed: () => void;
  private review: object | null = null;
  private onAt = Number.POSITIVE_INFINITY;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly began = new Map<PressBy, { at: number }>();

  /** `changed` is called when the button comes on. */
  constructor(changed: () => void) {
    this.changed = changed;
  }
  /** This review is on screen now: its full wait starts. */
  show(review: object) {
    this.drop();
    this.review = review;
    const due = performance.now() + REVIEW_HOLD_MS;
    const wait = () => {
      const left = due - performance.now();
      // A timer may fire a little early.
      if (left > 0) this.timer = setTimeout(wait, Math.ceil(left));
      else {
        this.onAt = performance.now();
        this.changed();
      }
    };
    this.timer = setTimeout(wait, REVIEW_HOLD_MS);
  }
  /** The review left the screen, or another takes its place. */
  drop() {
    clearTimeout(this.timer);
    this.review = null;
    this.onAt = Number.POSITIVE_INFINITY;
  }
  isOn(review: object | null) {
    return !!review && this.review === review && performance.now() >= this.onAt;
  }
  /** It went down, at `at` on this same clock. */
  press(by: PressBy, at = performance.now()) {
    this.began.set(by, { at });
  }
  /** It came up or was taken away. The click it makes, if any, comes first. */
  lift(by: PressBy) {
    const began = this.began.get(by);
    setTimeout(() => {
      if (this.began.get(by) === began) this.began.delete(by);
    });
  }
  /** Its click has come. */
  done(by: PressBy) {
    this.began.delete(by);
  }
  /**
   * Whether the press now acting may confirm this review. A screen reader's
   * comes with no start of its own, so it counts from now.
   */
  takes(review: object | null, by: PressBy) {
    const at = this.began.get(by)?.at ?? performance.now();
    return this.isOn(review) && at >= this.onAt;
  }
}
