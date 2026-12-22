import { t } from "@hum/i18n/web";
import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Icon } from "../shell/Icon.tsx";
import {
  fitPlace,
  movePlace,
  openingPlace,
  otherSide,
  type PanelPlace,
  type PanelRoom,
  resizePlace,
  sheetRelease,
  toggleExpanded,
} from "./ask-model.ts";

interface Drag {
  pointer: number;
  x: number;
  y: number;
  from: PanelPlace;
  height: number;
  at: number;
  active: boolean;
}

const SLOP = 4;

function keyMove(event: KeyboardEvent): readonly [number, number] | null {
  const step = event.shiftKey ? 64 : 16;
  switch (event.key) {
    case "ArrowLeft":
      return [-step, 0];
    case "ArrowRight":
      return [step, 0];
    case "ArrowUp":
      return [0, -step];
    case "ArrowDown":
      return [0, step];
    default:
      return null;
  }
}

/** The floating window on wide screens and the bottom sheet on narrow ones. */
export function AskWindow({
  id,
  sheet,
  full,
  onFull,
  place: kept,
  opener,
  input,
  heading,
  actions,
  children,
  onAway,
  onEnd,
}: {
  id: string;
  sheet: boolean;
  /** Whether the sheet is at its full height. */
  full: boolean;
  onFull: (full: boolean) => void;
  /** Where the window was left, kept while it is minimized or closed. */
  place: RefObject<PanelPlace>;
  opener: RefObject<HTMLElement | null>;
  input: RefObject<HTMLTextAreaElement | null>;
  heading: ReactNode;
  actions: ReactNode;
  children: ReactNode;
  onAway: () => void;
  onEnd: () => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [place, setPlace] = useState(kept.current);
  const drag = useRef<Drag | null>(null);
  const dragged = useRef(false);
  const titleId = useId();
  const moveId = useId();
  const resizeId = useId();

  const put = (change: (place: PanelPlace, room: PanelRoom) => PanelPlace) => {
    const el = frame.current;
    if (!el) return;
    kept.current = change(kept.current, {
      width: el.clientWidth,
      height: el.clientHeight,
    });
    setPlace(kept.current);
  };

  const opensAsSheet = useRef(sheet);
  useEffect(() => {
    const { activeElement, body } = document;
    if (activeElement instanceof HTMLElement && activeElement !== body)
      opener.current = activeElement;
    const target = opensAsSheet.current ? panel.current : input.current;
    (target ?? panel.current)?.focus({ preventScroll: true });
  }, [input, opener]);

  useEffect(() => {
    const el = frame.current;
    if (!el || sheet) return;
    const watch = new ResizeObserver(() => {
      kept.current = fitPlace(kept.current, {
        width: el.clientWidth,
        height: el.clientHeight,
      });
      setPlace(kept.current);
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [kept, sheet]);

  useEffect(() => {
    const view = window.visualViewport;
    if (!sheet || !view) return;
    const lift = () => {
      const covered =
        view.scale === 1
          ? Math.max(0, window.innerHeight - view.height - view.offsetTop)
          : 0;
      panel.current?.style.setProperty("--ask-keyboard", `${covered}px`);
    };
    lift();
    view.addEventListener("resize", lift);
    view.addEventListener("scroll", lift);
    return () => {
      view.removeEventListener("resize", lift);
      view.removeEventListener("scroll", lift);
    };
  }, [sheet]);

  const glide = (on: boolean) => {
    if (on) panel.current?.setAttribute("data-glide", "");
    else panel.current?.removeAttribute("data-glide");
  };

  const grab = (event: PointerEvent<HTMLElement>) => {
    const el = panel.current;
    const button = (event.target as Element).closest("button");
    if (
      !el ||
      drag.current ||
      event.button !== 0 ||
      (button && !button.hasAttribute("data-handle"))
    )
      return;
    dragged.current = false;
    drag.current = {
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      from: kept.current,
      height: el.offsetHeight,
      at: event.timeStamp,
      active: false,
    };
  };
  const pull = (event: PointerEvent<HTMLElement>, resize: boolean) => {
    const from = drag.current;
    const el = panel.current;
    if (!from || !el || from.pointer !== event.pointerId) return;
    const dx = event.clientX - from.x;
    const dy = event.clientY - from.y;
    if (!from.active) {
      if (Math.hypot(dx, dy) < SLOP) return;
      from.active = true;
      dragged.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      glide(false);
      el.setAttribute("data-dragging", "");
    }
    const change = resize ? resizePlace : movePlace;
    if (sheet) el.style.height = `${Math.max(120, from.height - dy)}px`;
    else put((_, room) => change(from.from, dx, dy, room));
  };
  const release = (event: PointerEvent<HTMLElement>) => {
    const from = drag.current;
    const el = panel.current;
    if (!from || !el || from.pointer !== event.pointerId) return;
    drag.current = null;
    if (!from.active) return;
    el.removeAttribute("data-dragging");
    if (!sheet) return;
    el.style.height = "";
    if (event.type === "pointercancel") return;
    const settled = sheetRelease({
      dy: event.clientY - from.y,
      ms: event.timeStamp - from.at,
      height: from.height,
      full,
    });
    if (settled === "away") onAway();
    else onFull(settled === "full");
  };

  const byKey = (event: KeyboardEvent, resize: boolean) => {
    const move = keyMove(event);
    if (!move && event.key !== "Home") return;
    event.preventDefault();
    glide(false);
    put((now, room) => {
      if (move) return (resize ? resizePlace : movePlace)(now, ...move, room);
      const { x, y, width, height } = openingPlace.rect;
      return fitPlace(
        resize
          ? { rect: { ...now.rect, width, height }, before: null }
          : { ...now, rect: { ...now.rect, x, y } },
        room,
      );
    });
  };
  const switchSide = (event: MouseEvent) => {
    if (event.detail > 0 && dragged.current) return;
    glide(event.detail > 0);
    put(otherSide);
  };

  const larger = sheet ? full : place.before !== null;
  const { x, y, width, height } = place.rect;
  return (
    <div ref={frame} className={`ask-frame${sheet ? " is-sheet" : ""}`}>
      <section
        ref={panel}
        id={id}
        className={`ask-panel${sheet ? " is-sheet" : ""}${sheet && full ? " is-full" : ""}`}
        aria-labelledby={titleId}
        tabIndex={-1}
        style={
          sheet ? undefined : { width, height, translate: `${-x}px ${-y}px` }
        }
        onKeyDown={(event) => {
          if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
          event.stopPropagation();
          onAway();
        }}
      >
        <header
          className="ask-head"
          onPointerDown={grab}
          onPointerMove={(event) => pull(event, false)}
          onPointerUp={release}
          onPointerCancel={release}
        >
          {sheet ? null : (
            <button
              type="button"
              data-handle=""
              className="ask-icon ask-grip"
              aria-label={t("web.ask.move")}
              aria-describedby={moveId}
              onClick={switchSide}
              onKeyDown={(event) => byKey(event, false)}
            >
              <Icon id="grip" size={18} />
            </button>
          )}
          <span id={moveId} hidden>
            {t("web.ask.moveHelp")}
          </span>
          <div className="ask-heading">
            <h2 id={titleId}>{t("web.ask.title")}</h2>
            {heading}
          </div>
          {actions}
          <button
            type="button"
            className="ask-icon"
            aria-label={larger ? t("web.ask.smaller") : t("web.ask.larger")}
            title={larger ? t("web.ask.smaller") : t("web.ask.larger")}
            onClick={() => {
              if (sheet) onFull(!full);
              else {
                glide(false);
                put(toggleExpanded);
              }
            }}
          >
            <Icon id={larger ? "shrink" : "expand"} size={16} />
          </button>
          <button
            type="button"
            className="ask-icon"
            aria-label={t("web.ask.close")}
            title={t("web.ask.close")}
            onClick={onEnd}
          >
            <Icon id="close" size={18} />
          </button>
        </header>
        {children}
        {sheet ? null : (
          <button
            type="button"
            data-handle=""
            className="ask-resize"
            aria-label={t("web.ask.resize")}
            aria-describedby={resizeId}
            onPointerDown={grab}
            onPointerMove={(event) => pull(event, true)}
            onPointerUp={release}
            onPointerCancel={release}
            onKeyDown={(event) => byKey(event, true)}
          />
        )}
        <span id={resizeId} hidden>
          {t("web.ask.resizeHelp")}
        </span>
      </section>
    </div>
  );
}
