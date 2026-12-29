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

/** The button that settles a send, first of the notice's own. */
const SETTLES = ".whlog-notice-actions button";

/** Brings the dock into view, then the control in it that has focus. */
function showInDock(dock: HTMLElement) {
  const at = document.activeElement;
  if (!at || !dock.contains(at)) return;
  dock.scrollIntoView({ block: "nearest" });
  at.scrollIntoView({ block: "nearest" });
}

/** Whether the page shows any of the control the person has in the dock. */
function inView(dock: HTMLElement) {
  const at = document.activeElement;
  // The dock holds focus for the button that settles the send.
  const control =
    at && at !== dock && dock.contains(at)
      ? at
      : (dock.querySelector(SETTLES) ?? dock);
  const page = dock.closest(".whlog-page")?.getBoundingClientRect();
  const { top, bottom } = control.getBoundingClientRect();
  return !page || (bottom > page.top && top < page.bottom);
}

/**
 * Whether the person is still in the dock, whatever became of the control they
 * used there. A send switches it off or takes it away, and the browser then
 * drops focus without an event. Focus or a press anywhere else ends it.
 *
 * Focus stays behind when the person scrolls away, so `shown` keeps apart
 * whether they last had that control in view. Using it counts as having it.
 */
export function watchDock(dock: () => HTMLElement | null) {
  let inside = false;
  const look = () => {
    const now = dock();
    if (inside && now) watch.shown = inView(now);
  };
  const follow = ({ target }: Event) => {
    inside = dock()?.contains(target as Node) ?? false;
    look();
  };
  const use = ({ target }: Event) => {
    if (dock()?.contains(target as Node)) watch.shown = true;
  };
  document.addEventListener("focusin", follow);
  document.addEventListener("pointerdown", follow, true);
  document.addEventListener("click", use, true);
  document.addEventListener("scroll", look, true);
  const watch = {
    shown: false,
    inside: () => inside,
    stop() {
      document.removeEventListener("focusin", follow);
      document.removeEventListener("pointerdown", follow, true);
      document.removeEventListener("click", use, true);
      document.removeEventListener("scroll", look, true);
    },
  };
  return watch;
}

type Watch = Pick<ReturnType<typeof watchDock>, "shown">;

/**
 * Gives focus a place in the dock when its control can't hold it any more: the
 * button that settles the send, or the dock itself. Never a `Send again`, which
 * a second press of Enter would start. A control just switched off still has
 * focus here; the browser drops it later. The page moves only for a person who
 * had the dock's control in view.
 */
export function returnToDock(dock: HTMLElement, watch: Watch) {
  const at = document.activeElement;
  if (
    at &&
    at !== document.body &&
    at !== dock &&
    !(dock.contains(at) && at.matches(":disabled"))
  )
    return;
  const settle = dock.querySelector<HTMLElement>(`${SETTLES}:enabled`);
  const to = settle ?? dock;
  if (to === at) return;
  const { shown } = watch;
  to.focus({ preventScroll: true });
  // The dock's new height is still to be measured, so keep what was in view.
  watch.shown = shown;
  if (shown && dock.classList.contains("is-in-flow")) showInDock(dock);
}

/**
 * The dock lies over the end of the list, and its height changes with what it
 * says. Its live height goes to the list's scroll margins, so the browser stops
 * each focused control above it. One that already has keyboard focus as the
 * dock comes or grows is brought out from under it. A dock that starts to scroll
 * with the page goes to the list's end, so focus inside it takes the page along,
 * unless the person had scrolled away from it.
 */
export function keepFocusAboveDock(
  page: HTMLElement,
  dock: HTMLElement,
  shown: () => boolean,
) {
  const measure = () => {
    const stays = dockStays(page.clientHeight, dock.offsetHeight);
    dock.classList.toggle("is-in-flow", !stays);
    page.style.setProperty(
      "--whlog-dock-height",
      `${stays ? dock.offsetHeight : 0}px`,
    );
    const at = document.activeElement;
    if (!stays) {
      if (shown()) showInDock(dock);
    } else if (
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
