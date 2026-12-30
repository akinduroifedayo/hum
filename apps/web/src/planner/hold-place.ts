/**
 * Keeps what a person is aiming at where it is while the page around it
 * changes size (#1704). A refresh can add or end conflicts above it, so no room
 * set aside beforehand is ever right: the scroll moves by what changed instead.
 */

/** What can be aimed at. */
const TARGET = "button, a, input, select, textarea, [tabindex]";
/** The boxes that grow and shrink; room goes in front of the innermost. */
// i18n-ignore: a CSS selector.
const BLOCK = ".pw-conflicts > li, .pw-tile-set";

interface Spot {
  el: HTMLElement;
  top: number;
}
export interface Place {
  /** Where the target was, then its tile's button should the target go. */
  spots: Spot[];
  focus: HTMLElement | null;
  /** The tile's button, for the focus to land on when its own is gone. */
  home: HTMLElement | null;
  box: HTMLElement;
  /** A quick view sizes itself to its content, so its size is held too. */
  height: number | null;
}

const scrolls = (el: Element) =>
  /auto|scroll/.test(getComputedStyle(el).overflowY);
function scrollerOf(el: Element): HTMLElement | null {
  let at = el.parentElement;
  while (at && !scrolls(at)) at = at.parentElement;
  return at;
}
const topOf = (el: Element) => el.getBoundingClientRect().top;
const drawn = (el: HTMLElement) =>
  el.isConnected && el.getClientRects().length > 0;
function inView(el: Element, box: Element) {
  const a = el.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  return a.height > 0 && a.bottom > b.top && a.top < b.bottom;
}
const homeOf = (el: Element) =>
  el.closest(".pw-tile-set")?.querySelector<HTMLElement>(".pw-tile") ?? null;

export class HoldPlace {
  /** The way the person last aimed. A finger lifted aims at nothing. */
  private by: "pointer" | "focus" = "focus";
  private x = -1;
  private y = -1;
  private held: {
    box: HTMLElement;
    /** Room under the content, so the scroll can go far enough. */
    end: number;
    padding: number;
    /** Room in front of blocks, where the scroll can't go back far enough. */
    before: Map<HTMLElement, number>;
  } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** Follows the pointer and the focus until the returned call. */
  watch(): () => void {
    const point = (event: PointerEvent) => {
      // A browser repeats the last move when the page changes under it.
      if (
        event.type === "pointermove" &&
        event.clientX === this.x &&
        event.clientY === this.y
      )
        return;
      this.by = "pointer";
      this.x = event.clientX;
      this.y = event.clientY;
      this.left(event.target);
    };
    const lift = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") this.by = "focus";
    };
    const focus = (event: Event) => {
      this.by = "focus";
      this.left(event.target);
    };
    const away = () => {
      this.by = "focus";
    };
    const scroll = (event: Event) => {
      if (event.target !== this.held?.box) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.trim(), 150);
    };
    const on = [
      ["pointermove", point],
      ["pointerdown", point],
      ["pointerup", lift],
      ["pointercancel", lift],
      ["focusin", focus],
      ["keydown", focus],
      ["scroll", scroll],
    ] as [string, (event: Event) => void][];
    for (const [name, run] of on) document.addEventListener(name, run, true);
    document.documentElement.addEventListener("pointerleave", away);
    return () => {
      for (const [name, run] of on)
        document.removeEventListener(name, run, true);
      document.documentElement.removeEventListener("pointerleave", away);
      this.release();
    };
  }

  /** Where things are now, before the page changes. */
  look(page: HTMLElement): Place | null {
    // The open sheet or quick view is what a person can reach.
    const layer =
      page.querySelector<HTMLElement>("dialog[open]") ??
      page.querySelector<HTMLElement>(".quick-panel:popover-open") ??
      page;
    const active = document.activeElement;
    const focus =
      active instanceof HTMLElement && layer.contains(active) ? active : null;
    const under =
      this.by === "pointer"
        ? document
            .elementFromPoint(this.x, this.y)
            ?.closest<HTMLElement>(`${TARGET}, ${BLOCK}`)
        : null;
    // With nothing aimed at, the first work in view: what is being read.
    const first = () => {
      for (const el of layer.querySelectorAll<HTMLElement>(
        ".pw-tile, .pw-conflicts .pw-card-action",
      )) {
        const box = scrollerOf(el);
        if (box && topOf(el) >= topOf(box) && inView(el, box)) return el;
      }
      return null;
    };
    for (const el of [
      under && layer.contains(under) ? under : null,
      focus,
      first(),
    ]) {
      const box = el && scrollerOf(el);
      if (!el || !box || !inView(el, box)) continue;
      const home = homeOf(el);
      return {
        spots: [el, home]
          .filter((spot) => spot !== null)
          .map((spot) => ({ el: spot, top: topOf(spot) })),
        focus,
        home: focus && homeOf(focus),
        box,
        height: layer.matches(".quick-panel") ? layer.offsetHeight : null,
      };
    }
    return null;
  }

  /** Puts the focus and the target back where `look` found them. */
  keep(place: Place) {
    const { focus, home, box } = place;
    const spot = place.spots.find(({ el }) => drawn(el));
    let strayed = false;
    if (focus && document.activeElement !== focus) {
      // Moving a link in its list drops its focus. Focus moved on purpose stays.
      const lost =
        !document.activeElement || document.activeElement === document.body;
      const to = drawn(focus) ? focus : home && drawn(home) ? home : null;
      if (lost && to) {
        const { by } = this;
        to.focus({ preventScroll: true });
        this.by = by;
        strayed = to !== focus;
      }
    }
    if (!spot || !box.isConnected) return;
    const off = () => topOf(spot.el) - spot.top;
    if (Math.abs(off()) >= 0.5) {
      if (this.held?.box !== box) {
        this.release();
        const padding =
          Number.parseFloat(getComputedStyle(box).paddingBottom) || 0;
        this.held = { box, end: 0, padding, before: new Map() };
      }
      const { held } = this;
      if (!held) return;
      if (place.height !== null) box.style.height = `${place.height}px`;
      box.scrollTop += off();
      const rest = off();
      if (rest >= 0.5) {
        this.end(held.end + rest);
        box.scrollTop += off();
      } else if (rest <= -0.5) this.before(spot.el, -rest);
    }
    // A keyboard's focus that had to move is brought into view.
    if (strayed && this.by === "focus" && home && !inView(home, box))
      home.scrollIntoView({ block: "nearest" });
  }

  /** Gives back all the room, once nobody is aiming at anything beside it. */
  release() {
    clearTimeout(this.timer);
    const { held } = this;
    if (!held) return;
    this.held = null;
    held.box.style.height = "";
    held.box.style.paddingBottom = "";
    for (const el of held.before.keys()) el.style.marginBlockStart = "";
  }

  private left(to: EventTarget | null) {
    const box = this.held?.box;
    if (!box || (to instanceof Node && box.contains(to))) return;
    if (!box.contains(document.activeElement)) this.release();
  }
  private end(px: number) {
    const { held } = this;
    if (!held) return;
    held.end = Math.max(0, px);
    held.box.style.paddingBottom = held.end
      ? `${held.padding + held.end}px`
      : "";
  }
  private before(el: HTMLElement, px: number) {
    const block = el.closest<HTMLElement>(BLOCK);
    // A tile with nothing under it has no box of its own: its button takes it.
    const to =
      block && getComputedStyle(block).display === "contents" ? el : block;
    if (!to || !this.held) return;
    const all = (this.held.before.get(to) ?? 0) + px;
    this.held.before.set(to, all);
    to.style.marginBlockStart = `${all}px`;
  }
  /** After a scroll, gives back the room that is out of sight. Nothing moves. */
  private trim() {
    const { held } = this;
    if (!held) return;
    const { box } = held;
    const view = box.getBoundingClientRect();
    for (const [el, px] of held.before) {
      const top = topOf(el);
      if (drawn(el) && top > view.top && top - px < view.bottom) continue;
      const above = drawn(el) && top <= view.top;
      el.style.marginBlockStart = "";
      held.before.delete(el);
      if (above) box.scrollTop -= px;
    }
    const spare = box.scrollHeight - box.clientHeight - box.scrollTop;
    this.end(held.end - Math.min(held.end, spare));
  }
}
