import type { ResendState } from "./resend.ts";

/** Room the dock leaves for the list, or it scrolls with the page instead. */
const LEAST_ROOM = 112;
/** The focus ring, and a tick box standing past its hidden input. */
const RING = 8;

interface Span {
  top: number;
  bottom: number;
}

/** Whether the list still has room to show a row while the dock stays in view. */
export const dockStays = (page: number, dock: number) =>
  page - dock >= LEAST_ROOM;

/** On screen but under the dock. One scrolled out of view was left there by hand. */
export const underDock = (control: Span, dock: Span) =>
  control.bottom + RING > dock.top && control.top < dock.bottom;

/** A tick box's ring is on its label: a press after typing gives it none. */
const showsRing = (control: Element) =>
  control.matches("input")
    ? control.closest("[data-focus-visible]") !== null
    : control.matches(":focus-visible");

/**
 * Ref for a cell of the sticky column header, which text size makes taller. The
 * browser stops each focused control below its live height.
 */
export function shareHeadHeight(cell: HTMLElement | null) {
  const page = cell?.closest<HTMLElement>(".whlog-page");
  if (!cell || !page) return;
  const measure = () =>
    page.style.setProperty("--whlog-head-height", `${cell.offsetHeight}px`);
  measure();
  const resize = new ResizeObserver(measure);
  resize.observe(cell, { box: "border-box" });
  return () => {
    resize.disconnect();
    page.style.removeProperty("--whlog-head-height");
  };
}

/**
 * Sticks the dock while the list keeps room for a row, and gives the list's
 * scroll margins its live height. It scrolls nothing.
 */
function placeDock(page: HTMLElement, dock: HTMLElement) {
  const stays = dockStays(page.clientHeight, dock.offsetHeight);
  dock.classList.toggle("is-in-flow", !stays);
  page.style.setProperty(
    "--whlog-dock-height",
    `${stays ? dock.offsetHeight : 0}px`,
  );
  return stays;
}

/**
 * Brings a dock at the list's end into view, then the control in it that has
 * focus. Only for something the person did: they may have scrolled away to read,
 * and neither focus nor a dock that was in view says they want to leave.
 */
export function showDock(page: HTMLElement, dock: HTMLElement) {
  const at = document.activeElement;
  if (placeDock(page, dock) || !at || !dock.contains(at)) return;
  dock.scrollIntoView({ block: "nearest" });
  at.scrollIntoView({ block: "nearest" });
}

/**
 * Whether the person is still in the dock, whatever became of the control they
 * used there. A send switches it off or takes it away, and the browser then
 * drops focus without an event. Focus or a press anywhere else ends it.
 *
 * A lost reply while offline leaves focus parked on the dock. The press still
 * owns one reveal when recovery first becomes possible. Later connection or
 * layout changes have no press to follow.
 */
export function watchDock(dock: () => HTMLElement | null) {
  let inside = false;
  let awaited = false;
  const follow = ({ target }: Event) => {
    inside = dock()?.contains(target as Node) ?? false;
    if (!inside) awaited = false;
  };
  document.addEventListener("focusin", follow);
  document.addEventListener("pointerdown", follow, true);
  return {
    inside: () => inside,
    pressed() {
      awaited = true;
    },
    answered(kind: ResendState["kind"], online: boolean) {
      if (!awaited || kind === "sending" || (kind === "unknown" && !online))
        return false;
      awaited = false;
      return true;
    },
    stop() {
      document.removeEventListener("focusin", follow);
      document.removeEventListener("pointerdown", follow, true);
    },
  };
}

/**
 * Gives focus a place in the dock when its control can't hold it any more: the
 * button that settles the send, or the dock itself. Never a `Send again`, which
 * a second press of Enter would start. A control just switched off still has
 * focus here; the browser drops it later. The page stays where it is. Says
 * whether focus went to the button.
 */
export function returnToDock(dock: HTMLElement) {
  const at = document.activeElement;
  if (
    at &&
    at !== document.body &&
    at !== dock &&
    !(dock.contains(at) && at.matches(":disabled"))
  )
    return false;
  const settle = dock.querySelector<HTMLElement>(
    ".whlog-notice-actions button:enabled",
  );
  const to = settle ?? dock;
  if (to !== at) to.focus({ preventScroll: true });
  return settle !== null;
}

/**
 * The dock lies over the end of the list, and its height changes with what it
 * says. Its live height goes to the list's scroll margins, so the browser stops
 * each focused control above it. One in the list that already has keyboard focus
 * as the dock comes or grows is brought out from under it. A dock that starts to
 * scroll with the page goes to the list's end, and the page doesn't follow it.
 */
export function keepFocusAboveDock(page: HTMLElement, dock: HTMLElement) {
  const measure = () => {
    const stays = placeDock(page, dock);
    const at = document.activeElement;
    if (
      stays &&
      at &&
      page.contains(at) &&
      !dock.contains(at) &&
      showsRing(at) &&
      underDock(at.getBoundingClientRect(), dock.getBoundingClientRect())
    )
      at.scrollIntoView({ block: "nearest" });
  };
  measure();
  const resize = new ResizeObserver(measure);
  resize.observe(page);
  resize.observe(dock);
  return () => {
    resize.disconnect();
    page.style.removeProperty("--whlog-dock-height");
  };
}
