import { afterFrames } from "@hum/session";

/** What Element Timing reports for each drawing of a watched element. */
type Shown = PerformanceEntry & {
  identifier: string;
  element: Element | null;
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
  // Delivery can lag behind presentation. Keep every request for this
  // uninterrupted view of this review eligible, even after a retry.
  const eligible = new Set<string>();
  const caret = label.style.caretColor;
  // Replacing layout can discard a pending report. Changing the caret
  // color requests a repaint in Chromium without changing the appearance
  // of a read-only label. This can recover a first paint at zero opacity.
  function repaint() {
    if (stopped || document.hidden || (reports && !eligible.size)) return;
    label.style.caretColor =
      label.style.caretColor === caret ? "transparent" : caret;
  }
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
    label.style.caretColor = caret;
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
      if (stopped || document.hidden || !inView || drawing !== name) return;
      retries++;
      // The browser may already have buffered a report we didn't receive.
      painted?.observe({ type: "element", buffered: true });
      ask(false);
    }, 2000);
  }
  function ask(fresh = true) {
    if (stopped) return;
    callOff();
    missed = false;
    if (!reports) {
      // Empty frame callbacks can race ahead while the first review is
      // still being rasterized. Request a drawing on each frame so a busy
      // renderer can slow the callbacks. This is still no display receipt.
      let active = true;
      const cancel = afterFrames(
        () => shown(),
        (next) =>
          requestAnimationFrame(() => {
            if (!active || stopped || !inView) return;
            repaint();
            next();
          }),
      );
      callOff = () => {
        active = false;
        cancel();
        label.style.caretColor = caret;
      };
      return;
    }
    if (fresh) eligible.clear();
    name = `shown-${++asked}`;
    eligible.add(name);
    label.setAttribute("elementtiming", name);
    if (fresh) {
      // A reused label must be drawn for the new review or visibility period.
      label.style.display = "none";
      void label.offsetWidth;
      label.style.display = "";
    } else repaint();
    retryIfSilent();
  }
  const painted = reports
    ? new PerformanceObserver((list) => {
        if (stopped || document.hidden || label.isConnected === false) return;
        for (const entry of list.getEntries() as Shown[]) {
          if (entry.element !== label || !eligible.has(entry.identifier))
            continue;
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
      // A batch can include both leaving and re-entering the viewport.
      const wasVisible = inView;
      const left = list.some((entry) => entry.intersectionRatio < 0.01);
      inView = (list.at(-1)?.intersectionRatio ?? 0) >= 0.01;
      if (left) {
        eligible.clear();
        missed = true;
        clearTimeout(retry);
        if (!reports) callOff();
      }
      if (inView && (!wasVisible || left)) {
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
    if (!stopped && reports && (target as Element).contains(label)) repaint();
  };
  document.addEventListener("animationend", faded);
  if (reports) ask();
  view.observe(label);
  return stop;
}
