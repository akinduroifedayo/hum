/**
 * A screen that shows each frame `behind` ms after the page drew it, on the
 * held clock. Frame callbacks keep their own pace whatever it does. It answers
 * as Chromium's Element Timing does: a drawing of a watched label is reported
 * once, when it was shown, with the name it had when drawn and the area of it
 * that was in view.
 */
type Label = { name: string; drawn: boolean };
type Report = {
  element: unknown;
  identifier: string;
  intersectionRect: { width: number; height: number };
  presentationTime?: number;
};
const FRAME = 16;

/** An `IntersectionObserver` to which everything is in view, at once. */
export const InView = class {
  say: (list: { intersectionRatio: number }[]) => void;
  constructor(say: (list: { intersectionRatio: number }[]) => void) {
    this.say = say;
  }
  observe() {
    this.say([{ intersectionRatio: 1 }]);
  }
  disconnect() {}
} as unknown as typeof IntersectionObserver;

/** `dated`: a report says when it was shown, as from Chromium 145 on. */
export function laggingScreen(behind: number, reports = true, dated = true) {
  const labels = new Map<unknown, Label>();
  const watchers = new Set<(list: { getEntries(): Report[] }) => void>();
  const views = new Set<(list: { intersectionRatio: number }[]) => void>();
  let frames: ((at: number) => void)[] = [];
  let hidden = false;
  let inView = true;
  let painted = true;
  let silent = false;
  let deliveryDelay = 0;
  let firstOnly = false;
  const names: string[] = [];
  let drawings = 0;
  let layouts = 0;
  let next: ReturnType<typeof setTimeout>;
  /** When the newest drawing was really on the screen. */
  let shownAt = Number.NaN;
  class PerformanceObserver {
    static supportedEntryTypes = reports ? ["element"] : ["paint"];
    say: (list: { getEntries(): Report[] }) => void;
    constructor(say: PerformanceObserver["say"]) {
      this.say = say;
    }
    observe() {
      watchers.add(this.say);
    }
    disconnect() {
      watchers.delete(this.say);
    }
  }
  class IntersectionObserver {
    say: (list: { intersectionRatio: number }[]) => void;
    constructor(say: IntersectionObserver["say"]) {
      this.say = say;
    }
    observe() {
      views.add(this.say);
      // The first answer comes with the next frame.
      frames.push(() => this.tell());
    }
    tell() {
      if (views.has(this.say))
        this.say([{ intersectionRatio: inView ? 1 : 0 }]);
    }
    disconnect() {
      views.delete(this.say);
    }
  }
  const frame = () => {
    if (!hidden) {
      const due = frames;
      frames = [];
      for (const run of due) run(performance.now());
      for (const [element, label] of labels) {
        if (label.drawn || !painted) continue;
        label.drawn = true;
        const size = inView ? 40 : 0;
        const report = {
          element,
          identifier: label.name,
          intersectionRect: { width: size, height: size },
          ...(dated && { presentationTime: performance.now() + behind }),
        };
        const drawing = drawings;
        setTimeout(() => {
          if (size && drawing === drawings)
            shownAt = report.presentationTime ?? performance.now();
          if (silent || (firstOnly && report.identifier !== names[0])) return;
          const deliver = () => {
            for (const say of watchers) say({ getEntries: () => [report] });
          };
          if (deliveryDelay) setTimeout(deliver, deliveryDelay);
          else deliver();
        }, behind);
      }
    }
    next = setTimeout(frame, FRAME);
  };
  const real = {
    PerformanceObserver: globalThis.PerformanceObserver,
    IntersectionObserver: globalThis.IntersectionObserver,
    requestAnimationFrame: globalThis.requestAnimationFrame,
  };
  Object.assign(globalThis, {
    PerformanceObserver,
    IntersectionObserver,
    requestAnimationFrame: (run: (at: number) => void) => frames.push(run),
  });
  frame();
  const redraw = (element: unknown) => {
    const label = labels.get(element);
    if (label) label.drawn = false;
    drawings++;
    shownAt = Number.NaN;
  };
  return {
    /** `setAttribute` and `style` for a drawn element. */
    node: (element: object) =>
      Object.assign(element, {
        offsetWidth: 40,
        setAttribute: (name: string, value: string) => {
          if (name !== "elementtiming") return;
          names.push(value);
          labels.set(element, { name: value, drawn: false });
          redraw(element);
        },
        style: {
          set display(value: string) {
            if (value === "none") {
              layouts++;
              redraw(element);
            }
          },
        },
      }),
    names,
    layouts: () => layouts,
    delayReports(ms: number, onlyFirst: boolean) {
      deliveryDelay = ms;
      firstOnly = onlyFirst;
    },
    // A delivered entry can already be queued when its observer disconnects.
    queuedPaint() {
      const pending = [...watchers];
      const identifier = names.at(-1) ?? "";
      const [element] = labels.keys();
      return () => {
        const entry = {
          identifier,
          element,
          intersectionRect: { width: 40, height: 16 },
        };
        for (const say of pending) say({ getEntries: () => [entry] });
      };
    },
    // A browser without Element Timing still presents the next frame.
    presentNext() {
      frames.push(() => {
        setTimeout(() => {
          shownAt = performance.now();
        }, behind);
      });
    },
    set silent(value: boolean) {
      silent = value;
    },
    // Disconnect cannot recall a notification already queued by the browser.
    queued() {
      const pending = [...views];
      return (visible: boolean) => {
        for (const say of pending)
          say([{ intersectionRatio: visible ? 1 : 0 }]);
      };
    },
    shownAt: () => shownAt,
    set behind(ms: number) {
      behind = ms;
    },
    /** Whether a drawing leaves anything to report: not at opacity 0. */
    set painted(is: boolean) {
      painted = is;
    },
    scroll(into: boolean) {
      inView = into;
      frames.push(() => {
        for (const say of views) say([{ intersectionRatio: into ? 1 : 0 }]);
      });
    },
    hide(is: boolean) {
      hidden = is;
    },
    watching: () => watchers.size + views.size,
    stop() {
      clearTimeout(next);
      Object.assign(globalThis, real);
    },
  };
}
