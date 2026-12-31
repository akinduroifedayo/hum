import { afterFrames } from "@hum/session";

/** What Element Timing reports for each drawing of a watched element. */
type Shown = PerformanceEntry & {
  identifier: string;
  /** When the frame was presented. Older Chromium doesn't say. */
  presentationTime?: number | null;
  intersectionRect: DOMRectReadOnly;
};
let asked = 0;

/**
 * Calls `run` once the person can see `label`, with the time it came on screen;
 * the answer calls it off.
 *
 * Chromium reports a drawing after its frame was presented, and says when that
 * was, so there nothing else starts `run`. If a frame can't be presented it is
 * reported all the same, and nothing says that something covers the label.
 *
 * Safari and Firefox report nothing of the kind. There the label is in view and
 * a few more frames have begun, which doesn't prove that it was shown.
 */
export function whenShown(label: HTMLElement, run: (at: number) => void) {
  const reports =
    typeof PerformanceObserver !== "undefined" &&
    PerformanceObserver.supportedEntryTypes?.includes("element");
  let stopped = false;
  let name = "";
  let retries = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let inView = false;
  /** This drawing was out of view, so coming into view needs another. */
  let missed = false;
  let callOff = () => {};
  // disconnect() doesn't revoke callbacks the browser already queued. The
  // same label may now belong to a different review.
  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(retry);
    callOff();
    painted?.disconnect();
    view.disconnect();
    document.removeEventListener("animationend", faded);
  }
  const shown = (at = performance.now()) => {
    if (stopped) return;
    stop();
    run(at);
  };
  // A visible drawing can go unreported. Request up to two more while in
  // view. Only a matching Element Timing entry can start the hold, even
  // after the last retry. Leave that observation open for a slow display.
  function retryIfSilent() {
    clearTimeout(retry);
    if (stopped || !reports || !inView || retries >= 2) return;
    const drawing = name;
    retry = setTimeout(() => {
      if (stopped || !inView || drawing !== name) return;
      retries++;
      ask();
    }, 2000);
  }
  function ask() {
    if (stopped) return;
    callOff();
    missed = false;
    if (!reports) {
      callOff = afterFrames(() => shown(), requestAnimationFrame);
      return;
    }
    // Each drawing is reported once, so have it drawn anew under a new name. A
    // late report of an earlier one then has another name.
    name = `shown-${++asked}`;
    label.setAttribute("elementtiming", name);
    label.style.display = "none";
    void label.offsetWidth;
    label.style.display = "";
    retryIfSilent();
  }
  const painted = reports
    ? new PerformanceObserver((list) => {
        if (stopped) return;
        for (const entry of list.getEntries() as Shown[]) {
          if (entry.identifier !== name) continue;
          const { width, height } = entry.intersectionRect;
          if (width > 0 && height > 0)
            return shown(entry.presentationTime || undefined);
          // Drawn where it can't be seen: scrolled away, say.
          missed = true;
          if (inView) retryIfSilent();
        }
      })
    : null;
  painted?.observe({ type: "element" });
  const view = new IntersectionObserver(
    (list) => {
      if (stopped) return;
      const wasVisible = inView;
      inView = (list.at(-1)?.intersectionRatio ?? 0) >= 0.01;
      if (!inView) {
        missed = true;
        clearTimeout(retry);
        if (!reports) callOff();
      } else if (!wasVisible) {
        retries = 0;
        if (missed || !reports) ask();
        else retryIfSilent();
      }
    },
    { threshold: 0.01 },
  );
  // What fades in from nothing is drawn before it can be seen, and isn't
  // reported then or later.
  const faded = ({ target }: Event) => {
    if (!stopped && reports && (target as Element).contains(label)) ask();
  };
  document.addEventListener("animationend", faded);
  if (reports) ask();
  view.observe(label);
  return stop;
}
