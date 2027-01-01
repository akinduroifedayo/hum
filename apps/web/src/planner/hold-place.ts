import { pageHeading } from "../focus-return.ts";

/**
 * Keeps what a person is aiming at where it is while the page around it
 * changes size (#1704). A refresh can add or end conflicts above it, so no room
 * set aside beforehand is ever right: the scroll moves by what changed instead.
 * Where the scroll can't go that far, room makes up the rest, only while
 * something is aimed at. Nothing here knows which parts of the page can grow:
 * it measures what moved.
 */

/** What can be aimed at. */
const TARGET = "button, a, input, select, textarea, [tabindex]";
/** A focus ring and its offset, around a control. */
const RING = 4;
/** A pointer this long off every control isn't on its way to one. */
const REST_MS = 300;
/** Keys that use the control in focus, or do nothing alone. */
// i18n-ignore: key names.
const STAYS = new Set(["Enter", " ", "Shift", "Control", "Alt", "Meta"]);

interface Spot {
  el: HTMLElement;
  top: number;
}
export interface Place {
  /** What is held, then each part it sits in, with where they were. */
  chain: Spot[];
  /** A person is on it. What is only being read gets no room. */
  aimed: boolean;
  focus: HTMLElement | null;
  /** The focus was in sight, so what takes its place should be too. */
  seen: boolean;
  /** Its tile's or card's own button, for when its own control is gone. */
  own: HTMLElement | null;
  layer: HTMLElement;
  page: HTMLElement;
  /** What scrolls it. Null when nothing in view can be held. */
  box: HTMLElement | null;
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

/** The part of `box` over `el` that no sticky title, foot or bar covers. */
function clearOf(box: HTMLElement, el: Element) {
  const view = box.getBoundingClientRect();
  const at = el.getBoundingClientRect();
  const x = (at.left + at.right) / 2;
  const cover = (y: number) => {
    let over = document.elementFromPoint(x, y);
    while (over && over !== box && !over.contains(box)) {
      if (/sticky|fixed/.test(getComputedStyle(over).position))
        return over.getBoundingClientRect();
      over = over.parentElement;
    }
    return null;
  };
  const top = Math.max(view.top, 0);
  const bottom = Math.min(view.bottom, window.innerHeight);
  return {
    top: Math.max(top, cover(top + 2)?.bottom ?? top),
    bottom: Math.min(bottom, cover(bottom - 2)?.top ?? bottom),
  };
}
function inView(el: Element, box: HTMLElement) {
  const at = el.getBoundingClientRect();
  const view = clearOf(box, el);
  return at.height > 0 && at.bottom > view.top && at.top < view.bottom;
}
/** How far to scroll for `el` and its focus ring to be clear of any cover. */
function hiddenBy(el: Element, box: HTMLElement) {
  const at = el.getBoundingClientRect();
  const view = clearOf(box, el);
  const above = at.top - RING - view.top;
  const below = at.bottom + RING - view.bottom;
  // Taller than the view: its top, where its name is.
  return above < 0 ? above : below > 0 ? Math.min(below, above) : 0;
}

function ownOf(el: Element): HTMLElement | null {
  const own =
    el.closest(".pw-tile-set")?.querySelector<HTMLElement>(".pw-tile") ??
    el.closest(".is-card")?.querySelector<HTMLElement>(".pw-card-open");
  return own && own !== el ? own : null;
}

export class HoldPlace {
  /** The way the person last aimed. A finger lifted aims at nothing. */
  private by: "pointer" | "focus" = "focus";
  private x = -1;
  private y = -1;
  private page: HTMLElement | null = null;
  private held: {
    box: HTMLElement;
    /** The parts with room in front of them. */
    before: Set<HTMLElement>;
    /** Where this class last left the scroll: any other place is a person's. */
    at: number;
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
      if (this.left(event.target)) return;
      this.later(() => this.by === "pointer" && !this.under());
    };
    const lift = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") this.by = "focus";
    };
    const focus = (event: Event) => {
      this.by = "focus";
      this.left(event.target);
    };
    const key = (event: KeyboardEvent) => {
      this.by = "focus";
      // Before the key moves the focus or the scroll, so that starts from here.
      if (!STAYS.has(event.key)) this.settle();
    };
    const away = () => {
      this.by = "focus";
    };
    const wheel = (event: Event) => {
      const box = this.held?.box;
      if (box && event.target instanceof Node && box.contains(event.target))
        this.settle();
    };
    const scroll = (event: Event) => {
      const { held } = this;
      if (!held || event.target !== held.box) return;
      if (Math.abs(held.box.scrollTop - held.at) < 1) return;
      this.later(() => true);
    };
    const on = [
      ["pointermove", point],
      ["pointerdown", point],
      ["pointerup", lift],
      ["pointercancel", lift],
      ["focusin", focus],
      ["keydown", key],
      ["wheel", wheel],
      ["scroll", scroll],
    ] as [string, (event: Event) => void][];
    const how = { capture: true, passive: true };
    for (const [name, run] of on) document.addEventListener(name, run, how);
    document.documentElement.addEventListener("pointerleave", away);
    return () => {
      for (const [name, run] of on)
        document.removeEventListener(name, run, how);
      document.documentElement.removeEventListener("pointerleave", away);
      this.release();
    };
  }

  /** Where things are now, before the page changes. */
  look(page: HTMLElement): Place | null {
    this.page = page;
    // The open sheet or quick view is what a person can reach.
    const layer =
      page.querySelector<HTMLElement>("dialog[open]") ??
      page.querySelector<HTMLElement>(".quick-panel:popover-open") ??
      page;
    const active = document.activeElement;
    const focus =
      active instanceof HTMLElement && layer.contains(active) ? active : null;
    const pointed = this.by === "pointer" ? this.under() : null;
    // With nothing aimed at, what the pointer is over, or the first work in
    // view: what is being read.
    const read = () =>
      this.by === "pointer" ? document.elementFromPoint(this.x, this.y) : null;
    const first = () => {
      for (const el of layer.querySelectorAll<HTMLElement>(
        ".pw-tile, .pw-conflicts .pw-card-action",
      )) {
        const box = scrollerOf(el);
        if (box && topOf(el) >= clearOf(box, el).top && inView(el, box))
          return el;
      }
      return null;
    };
    const focusBox = focus && scrollerOf(focus);
    const lost = {
      focus,
      seen: !!focus && !!focusBox && inView(focus, focusBox),
      own: focus && ownOf(focus),
      layer,
      page,
      height: layer.matches(".quick-panel") ? layer.offsetHeight : null,
    };
    for (const find of [() => pointed, () => focus, read, first]) {
      const el = find();
      if (!(el instanceof HTMLElement) || !layer.contains(el)) continue;
      const box = scrollerOf(el);
      // A region that scrolls is held by nothing: it is what scrolls.
      if (!box || scrolls(el) || !page.contains(box) || !inView(el, box))
        continue;
      const chain: Spot[] = [];
      let at: HTMLElement | null = el;
      while (at && at !== box) {
        chain.push({ el: at, top: topOf(at) });
        at = at.parentElement;
      }
      return { ...lost, chain, box, aimed: el === pointed || el === focus };
    }
    return focus && { ...lost, chain: [], box: null, aimed: false };
  }

  /** Puts the focus and the target back where `look` found them. */
  keep(place: Place) {
    const { chain, box } = place;
    const to = this.refocus(place);
    const spot = chain.find(({ el }) => drawn(el));
    if (spot && box?.isConnected) {
      const off = () => topOf(spot.el) - spot.top;
      // From nothing each time, so room never adds up over many answers.
      const had = this.clear();
      if (had || Math.abs(off()) >= 0.5) {
        this.held = { box, before: new Set(), at: 0 };
        const aimed =
          place.aimed && spot === chain[0] && !(to && this.by === "focus");
        if (aimed && place.height !== null)
          box.style.height = `${place.height}px`;
        box.scrollTop += off();
        if (aimed && off() >= 0.5) {
          this.after(off());
          box.scrollTop += off();
        } else if (aimed && off() <= -0.5) this.before(place, spot, off);
        this.held.at = box.scrollTop;
        if (!aimed) this.held = null;
      }
    }
    // A keyboard's focus that had to move is shown whole, clear of any title.
    // A pointer's target stays put, and so does a page scrolled away from it.
    const view = to && scrollerOf(to);
    if (view && place.seen && this.by === "focus") {
      view.scrollTop += hiddenBy(to, view);
      if (this.held?.box === view) this.held.at = view.scrollTop;
    }
  }

  /** Takes all room away. */
  release() {
    clearTimeout(this.timer);
    this.clear();
  }

  /**
   * Takes all room away once the person moves on. What they see next to it
   * stays where it is as far as the scroll allows.
   */
  private settle() {
    clearTimeout(this.timer);
    const { held, page } = this;
    if (!held) return;
    const place = page && this.look(page);
    this.clear();
    const spot = place?.box === held.box ? place.chain[0] : undefined;
    if (spot && drawn(spot.el)) held.box.scrollTop += topOf(spot.el) - spot.top;
  }
  private later(when: () => boolean) {
    clearTimeout(this.timer);
    if (this.held)
      this.timer = setTimeout(() => {
        if (when()) this.settle();
      }, REST_MS);
  }
  private left(to: EventTarget | null) {
    const box = this.held?.box;
    if (!box || (to instanceof Node && box.contains(to))) return false;
    this.settle();
    return true;
  }

  /** The control under the pointer. A scrolling region isn't one. */
  private under(): HTMLElement | null {
    const el = document
      .elementFromPoint(this.x, this.y)
      ?.closest<HTMLElement>(TARGET);
    return el && !scrolls(el) ? el : null;
  }

  /** Gives a lost focus back, or finds the nearest place for it. */
  private refocus(place: Place): HTMLElement | null {
    const { focus, own, layer, page } = place;
    const active = document.activeElement;
    // Moving a link in its list drops its focus. Focus moved on purpose stays.
    if (!focus || (active && active !== document.body)) return null;
    const give = (el: HTMLElement) => {
      const { by } = this;
      // Not `focusin`'s news: the person didn't move.
      const { held } = this;
      this.held = null;
      el.focus({ preventScroll: true });
      this.held = held;
      this.by = by;
    };
    if (drawn(focus)) {
      give(focus);
      return null;
    }
    const shown = (el: HTMLElement) => {
      const box = scrollerOf(el);
      return !box || hiddenBy(el, box) === 0;
    };
    const near = own && drawn(own) ? own : null;
    const around =
      layer !== page && layer.isConnected
        ? layer.querySelector<HTMLElement>(
            ".wk-sheet-body, .quick-panel-title button",
          )
        : null;
    // The pointer's target can't move for it, so it goes where it can be seen.
    const to =
      near && (!around || this.by === "focus" || shown(near))
        ? near
        : (around ?? pageHeading());
    if (to) give(to);
    return to;
  }

  /** Room under the content, so the scroll can go `px` further. */
  private after(px: number) {
    const { box } = this.held ?? {};
    if (!box) return;
    const own = Number.parseFloat(getComputedStyle(box).paddingBottom) || 0;
    const view = box.clientHeight;
    const need = box.scrollTop + px + view;
    // Past any space left under content that fits, so the height is exact.
    box.style.paddingBottom = `${own + view}px`;
    const spare = box.scrollHeight - need;
    box.style.paddingBottom = `${own + view - spare}px`;
  }
  /**
   * Room where the scroll can't go back far enough: in front of the outermost
   * part that moved up, so what is above it stays put as well.
   */
  private before(place: Place, spot: Spot, off: () => number) {
    const parts = place.chain.slice(place.chain.indexOf(spot)).reverse();
    for (const part of parts) {
      const rest = -off();
      if (rest < 0.5) return;
      const up = part.top - topOf(part.el);
      const want = part === spot ? rest : Math.min(up, rest);
      if (want < 0.5 || !drawn(part.el)) continue;
      const own =
        Number.parseFloat(getComputedStyle(part.el).marginBlockStart) || 0;
      this.held?.before.add(part.el);
      const from = topOf(part.el);
      const set = (px: number) => {
        part.el.style.marginBlockStart = `${own + px}px`;
        return want - (topOf(part.el) - from);
      };
      // A margin can fold into the one before it: add what that took.
      const short = set(want);
      if (short >= 0.5) set(want + short);
    }
  }
  private clear(): boolean {
    const { held } = this;
    this.held = null;
    if (!held) return false;
    held.box.style.height = "";
    held.box.style.paddingBottom = "";
    for (const el of held.before) el.style.marginBlockStart = "";
    return true;
  }
}
