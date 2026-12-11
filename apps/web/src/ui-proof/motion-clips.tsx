import { t } from "@hum/i18n/web-ui";
import {
  AnimatePresence,
  animate,
  domMax,
  LazyMotion,
  m,
  type PanInfo,
  useMotionValue,
} from "motion/react";
import {
  type PointerEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Button } from "../ui/button.tsx";
import { ToastStill } from "../ui/toast.tsx";

/*
 * The two Motion uses DESIGN.md proposes (Component sources › Motion (the
 * library)), each beside a plain CSS version, for Ife's call (#881). Neither
 * is approved for a shipped screen. Both keep Settle timing: the durations
 * and curves are read from the tokens at release, so the page's reduced
 * motion switch (and the system setting) apply. No spring, no overshoot, and
 * a new drag takes over from a running release.
 */

const root = () => getComputedStyle(document.documentElement);

/** A Settle duration in seconds; 0 when reduced motion zeroes it. */
function seconds(name: string): number {
  const value = root().getPropertyValue(name).trim();
  return value.endsWith("ms")
    ? Number.parseFloat(value) / 1000
    : Number.parseFloat(value) || 0;
}

/** A Settle curve as Motion's four numbers. */
function curve(name: string): [number, number, number, number] {
  const numbers = root()
    .getPropertyValue(name)
    .match(/-?\d*\.?\d+/g)
    ?.map(Number);
  return numbers?.length === 4
    ? [numbers[0] ?? 0, numbers[1] ?? 0, numbers[2] ?? 0, numbers[3] ?? 0]
    : [0.23, 1, 0.32, 1];
}

function reduced(): boolean {
  return (
    document.documentElement.dataset.motion === "reduce" ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

// A release past a third of the sheet, or a flick, dismisses.
const dismissed = (distance: number, size: number, velocity: number) =>
  distance > size / 3 || velocity > 500;

/* ------------------------------------------------------------ drag to dismiss */

function MotionSheet() {
  const y = useMotionValue(0);
  const opacity = useMotionValue(1);
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(true);

  const release = (_: unknown, info: PanInfo) => {
    const height = ref.current?.offsetHeight ?? 0;
    const settle = {
      duration: seconds("--duration-drawer-exit"),
      ease: curve("--ease-drawer"),
    };
    if (!dismissed(info.offset.y, height, info.velocity.y)) {
      animate(y, 0, settle);
      return;
    }
    const done = () => setOpen(false);
    if (reduced())
      animate(opacity, 0, { duration: 0.2, ease: "linear" }).then(done);
    else animate(y, height, settle).then(done);
  };

  const show = () => {
    const height = ref.current?.offsetHeight ?? 0;
    setOpen(true);
    if (reduced()) {
      y.set(0);
      opacity.set(0);
      animate(opacity, 1, { duration: 0.2, ease: "linear" });
    } else {
      opacity.set(1);
      y.set(height);
      animate(y, 0, {
        duration: seconds("--duration-drawer"),
        ease: curve("--ease-drawer"),
      });
    }
  };

  return (
    <div className="proof-stage proof-clip">
      {open ? null : (
        <Button variant="secondary" onPress={show}>
          {t("web-ui.motion.showAgain")}
        </Button>
      )}
      <m.div
        ref={ref}
        className="proof-clip-sheet"
        hidden={!open}
        drag="y"
        dragConstraints={{ top: 0 }}
        dragElastic={{ top: 0, bottom: 1 }}
        dragMomentum={false}
        onDragEnd={release}
        style={{ y, opacity }}
      >
        <span className="proof-clip-handle" aria-hidden="true" />
        <p className="hum-type-row-title">{t("web-ui.motion.sheetTitle")}</p>
        <p className="proof-note">{t("web-ui.motion.dragDown")}</p>
      </m.div>
    </div>
  );
}

/** The CSS version: pointer events move it, a transition releases it. */
function CssSheet() {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ start: number; last: number; at: number; v: number }>(
    null,
  );
  const leaving = useRef(false);
  const [open, setOpen] = useState(true);

  const set = (transform: string, transition: string, opacity = "") => {
    const sheet = ref.current;
    if (!sheet) return;
    sheet.style.transition = transition;
    sheet.style.transform = transform;
    sheet.style.opacity = opacity;
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const now = performance.now();
    // A new drag starts from wherever a running release has got to.
    const from = new DOMMatrix(getComputedStyle(e.currentTarget).transform).f;
    drag.current = { start: e.clientY - from, last: e.clientY, at: now, v: 0 };
    leaving.current = false;
    set(`translateY(${from}px)`, "none");
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const now = performance.now();
    d.v = ((e.clientY - d.last) / Math.max(now - d.at, 1)) * 1000;
    d.last = e.clientY;
    d.at = now;
    set(`translateY(${Math.max(0, e.clientY - d.start)}px)`, "none");
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const height = e.currentTarget.offsetHeight;
    const distance = Math.max(0, e.clientY - d.start);
    const settle = "transform var(--duration-drawer-exit) var(--ease-drawer)";
    if (!dismissed(distance, height, d.v)) return set("", settle);
    leaving.current = true;
    if (reduced())
      set(`translateY(${distance}px)`, "opacity 200ms linear", "0");
    else set(`translateY(${height}px)`, settle);
  };
  const ended = () => {
    if (!leaving.current) return;
    leaving.current = false;
    setOpen(false);
  };
  const show = () => {
    setOpen(true);
    requestAnimationFrame(() => {
      const sheet = ref.current;
      if (!sheet) return;
      if (reduced()) {
        set("", "none", "0");
        requestAnimationFrame(() => set("", "opacity 200ms linear", "1"));
      } else {
        set(`translateY(${sheet.offsetHeight}px)`, "none");
        requestAnimationFrame(() =>
          set("", "transform var(--duration-drawer) var(--ease-drawer)"),
        );
      }
    });
  };

  return (
    <div className="proof-stage proof-clip">
      {open ? null : (
        <Button variant="secondary" onPress={show}>
          {t("web-ui.motion.showAgain")}
        </Button>
      )}
      <div
        ref={ref}
        className="proof-clip-sheet"
        hidden={!open}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onTransitionEnd={ended}
      >
        <span className="proof-clip-handle" aria-hidden="true" />
        <p className="hum-type-row-title">{t("web-ui.motion.sheetTitle")}</p>
        <p className="proof-note">{t("web-ui.motion.dragDown")}</p>
      </div>
    </div>
  );
}

/* ----------------------------------------------------- swipe away and reflow */

const TOASTS = () => [
  { id: 1, text: t("web-ui.motion.toastExport") },
  { id: 2, text: t("web-ui.motion.toastHold") },
  { id: 3, text: t("web-ui.motion.toastReading") },
];

// The exit reads the swipe's direction when it starts, through
// AnimatePresence's `custom`.
const toastVariants = {
  gone: (direction: number) =>
    reduced()
      ? { opacity: 0, transition: { duration: 0.15, ease: "linear" as const } }
      : {
          opacity: 0,
          x: direction < 0 ? "-100%" : "100%",
          transition: {
            duration: seconds("--duration-morph-exit"),
            ease: curve("--ease-out"),
          },
        },
};

function MotionToast({
  text,
  onGone,
}: {
  text: string;
  onGone: (direction: number) => void;
}) {
  const x = useMotionValue(0);
  const release = (e: unknown, info: PanInfo) => {
    const width = (e as { target?: HTMLElement }).target?.offsetWidth ?? 320;
    if (dismissed(Math.abs(info.offset.x), width, Math.abs(info.velocity.x)))
      onGone(Math.sign(info.offset.x) || 1);
    else
      animate(x, 0, {
        duration: seconds("--duration-morph"),
        ease: curve("--ease-out"),
      });
  };
  return (
    <m.li
      layout="position"
      drag="x"
      dragMomentum={false}
      onDragEnd={release}
      style={{ x }}
      className="proof-clip-toast"
      variants={toastVariants}
      exit="gone"
      transition={{
        layout: {
          duration: reduced() ? 0 : seconds("--duration-morph"),
          ease: curve("--ease-out"),
        },
      }}
    >
      <ToastStill text={text} />
    </m.li>
  );
}

function MotionToasts() {
  const [toasts, setToasts] = useState(TOASTS);
  const [direction, setDirection] = useState(1);
  return (
    <div className="proof-stage proof-clip">
      <ul className="proof-clip-toasts">
        <AnimatePresence initial={false} custom={direction}>
          {toasts.map((item) => (
            <MotionToast
              key={item.id}
              text={item.text}
              onGone={(next) => {
                setDirection(next);
                setToasts((list) => list.filter((x) => x.id !== item.id));
              }}
            />
          ))}
        </AnimatePresence>
      </ul>
      <Button variant="secondary" onPress={() => setToasts(TOASTS())}>
        {t("web-ui.motion.reset")}
      </Button>
    </div>
  );
}

/**
 * The CSS version: pointer events move a toast, a transition sends it off,
 * and the ones below slide up by hand (measure, offset, then transition the
 * offset away).
 */
function CssToasts() {
  const [toasts, setToasts] = useState(TOASTS);
  const list = useRef<HTMLUListElement>(null);
  const tops = useRef(new Map<number, number>());
  const drag = useRef<{
    id: number;
    start: number;
    last: number;
    at: number;
    v: number;
  }>(null);

  const measure = () => {
    tops.current = new Map();
    for (const li of list.current?.children ?? [])
      tops.current.set(
        Number((li as HTMLElement).dataset.id),
        li.getBoundingClientRect().top,
      );
  };
  useLayoutEffect(() => {
    if (reduced() || tops.current.size === 0) return;
    for (const li of list.current?.children ?? []) {
      const el = li as HTMLElement;
      const before = tops.current.get(Number(el.dataset.id));
      if (before === undefined) continue;
      const shift = before - el.getBoundingClientRect().top;
      if (!shift) continue;
      el.style.transition = "none";
      el.style.transform = `translateY(${shift}px)`;
      requestAnimationFrame(() => {
        el.style.transition = "transform var(--duration-morph) var(--ease-out)";
        el.style.transform = "";
      });
    }
    tops.current = new Map();
  });

  const remove = (id: number) => {
    measure();
    setToasts((all) => all.filter((x) => x.id !== id));
  };
  const down = (id: number) => (e: PointerEvent<HTMLLIElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const from = new DOMMatrix(getComputedStyle(e.currentTarget).transform).e;
    drag.current = {
      id,
      start: e.clientX - from,
      last: e.clientX,
      at: performance.now(),
      v: 0,
    };
    e.currentTarget.style.transition = "none";
  };
  const move = (e: PointerEvent<HTMLLIElement>) => {
    const d = drag.current;
    if (!d) return;
    const now = performance.now();
    d.v = ((e.clientX - d.last) / Math.max(now - d.at, 1)) * 1000;
    d.last = e.clientX;
    d.at = now;
    e.currentTarget.style.transform = `translateX(${e.clientX - d.start}px)`;
  };
  const up = (e: PointerEvent<HTMLLIElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const el = e.currentTarget;
    const offset = e.clientX - d.start;
    if (!dismissed(Math.abs(offset), el.offsetWidth, Math.abs(d.v))) {
      el.style.transition = "transform var(--duration-morph) var(--ease-out)";
      el.style.transform = "";
      return;
    }
    const gone = () => remove(d.id);
    el.addEventListener("transitionend", gone, { once: true });
    if (reduced()) {
      el.style.transition = "opacity 150ms linear";
    } else {
      el.style.transition =
        "transform var(--duration-morph-exit) var(--ease-out), opacity var(--duration-morph-exit) var(--ease-out)";
      // i18n-ignore: a CSS transform, not words
      el.style.transform =
        offset < 0 ? "translateX(-100%)" : "translateX(100%)";
    }
    el.style.opacity = "0";
  };

  return (
    <div className="proof-stage proof-clip">
      <ul ref={list} className="proof-clip-toasts">
        {toasts.map((item) => (
          <li
            key={item.id}
            data-id={item.id}
            className="proof-clip-toast"
            onPointerDown={down(item.id)}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
          >
            <ToastStill text={item.text} />
          </li>
        ))}
      </ul>
      <Button variant="secondary" onPress={() => setToasts(TOASTS())}>
        {t("web-ui.motion.reset")}
      </Button>
    </div>
  );
}

/**
 * One clip pair: the CSS version Hum uses today, then the Motion version,
 * marked as a proposal (the design lead's #881 targets, section 3).
 */
function ClipPair({
  title,
  motion,
  css,
}: {
  title: string;
  motion: ReactNode;
  css: ReactNode;
}) {
  return (
    <>
      <h3 className="hum-type-row-title">{title}</h3>
      <div className="proof-pair">
        <div>
          <span className="proof-side">{t("web-ui.motion.cssVersion")}</span>
          {css}
        </div>
        <div data-proposal>
          <span className="proof-side proof-proposal">
            {t("web-ui.motion.motionProposal")}
          </span>
          {motion}
        </div>
      </div>
    </>
  );
}

export function MotionClips() {
  return (
    <LazyMotion features={domMax} strict>
      <ClipPair
        title={t("web-ui.motion.dragTitle")}
        motion={<MotionSheet />}
        css={<CssSheet />}
      />
      <ClipPair
        title={t("web-ui.motion.swipeTitle")}
        motion={<MotionToasts />}
        css={<CssToasts />}
      />
    </LazyMotion>
  );
}
