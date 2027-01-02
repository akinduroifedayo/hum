import { Component, type RefObject } from "react";
import { scrollParent } from "../activity-return-dom.ts";

interface Props {
  /** From a lost reply through the pause after its result. */
  holding: boolean;
  /** Counts the guest's own edits, the one change that may move the page. */
  edits: number;
  /** An action that must stay where it is on screen. */
  action: RefObject<HTMLElement | null>;
  region: RefObject<HTMLElement | null>;
  /** The ids of Check again and of the result that takes its place. */
  check: string;
  result: string;
  /** The check is in the proposal, which closes with the answer. */
  atProposal: boolean;
  shown: boolean;
}

interface Places {
  /** A page that gets short enough stops scrolling, and is still the page. */
  pane: Element;
  action: number;
  actionSeen: boolean;
  /** Check again or its result, unless the guest scrolled it out of view. */
  check: number | undefined;
  atProposal: boolean;
  scroll: number;
  /** The page's height without the space made at its end. */
  height: number;
}

/**
 * Keeps the actions where they are on screen while a lost reply is checked,
 * so a tap meant for one thing can't land on another. Anything Hum or the
 * connection does can change the page's height, so this holds through every
 * change except the guest's own edits, and doesn't try to name them. React
 * calls it before and after each change to the page, which no hook does.
 *
 * Confirm all's check can be far above the actions. While they are off
 * screen, its result takes Check again's place instead.
 */
export class HoldPlace extends Component<Props> {
  /** Places a change couldn't keep yet: the next one finishes the job. */
  private owed: Places | undefined;

  /** The same owner that holds the buttons also follows a manual result
   * through late layout. Scrolling the pane ourselves (or browser anchoring)
   * says nothing about intent. Hand it back on input, even with focus intact. */
  follow(result: HTMLElement) {
    if (typeof ResizeObserver === "undefined") return;
    const pane = scrollParent(result);
    const target = pane === document.scrollingElement ? document : pane;
    const keys = [
      "ArrowUp",
      "ArrowDown",
      "PageUp",
      "PageDown",
      "Home",
      "End",
      " ",
    ];
    const key = (event: Event) => {
      if (keys.includes((event as KeyboardEvent).key)) stop();
    };
    const inputs = ["wheel", "touchmove", "pointerdown"];
    const stop = () => {
      observer.disconnect();
      for (const event of inputs) target.removeEventListener(event, stop, true);
      target.removeEventListener("keydown", key, true);
      result.removeEventListener("blur", stop);
    };
    const reveal = () => {
      if (document.activeElement !== result) return stop();
      const action = this.props.action.current;
      if (action && inView(action, pane)) return;
      const top = viewTop(pane);
      const box = result.getBoundingClientRect();
      if (box.top < top + 4 || box.bottom > top + pane.clientHeight - 4)
        result.scrollIntoView({ block: "nearest" });
    };
    const observer = new ResizeObserver(reveal);
    for (
      let node: Element | null = result;
      node && node !== pane;
      node = node.parentElement
    )
      observer.observe(node);
    for (const event of inputs)
      target.addEventListener(event, stop, { capture: true, passive: true });
    target.addEventListener("keydown", key, true);
    result.addEventListener("blur", stop);
    reveal();
    return stop;
  }

  override getSnapshotBeforeUpdate(last: Props): Places | null {
    const { owed } = this;
    this.owed = undefined;
    const button = last.action.current;
    // The press guard ends after 500 ms. Connection changes can still
    // move the actions while the result remains beside them.
    const keepingResult = last.shown && this.props.shown;
    if (
      (!last.holding && !keepingResult) ||
      last.edits !== this.props.edits ||
      !button
    )
      return null;
    // A guest who scrolled since has chosen a new place.
    if (owed && owed.scroll === owed.pane.scrollTop) return owed;
    const check = spot(last);
    const pane = scrollParent(button);
    return {
      pane,
      action: topOf(button),
      actionSeen: inView(button, pane),
      check: check && inView(check, pane) ? topOf(check) : undefined,
      atProposal: last.atProposal,
      scroll: pane.scrollTop,
      height: pane.scrollHeight - spaceIn(button.parentElement),
    };
  }

  override componentDidUpdate(_: Props, __: unknown, was: Places | null) {
    const button = this.props.action.current;
    if (!was || !button) return;
    const { pane } = was;
    if (!was.actionSeen && was.check !== undefined && was.atProposal) {
      const now = spot(this.props);
      if (now) pane.scrollTop += topOf(now) - was.check;
      // The result shows in the update after the one that closes the proposal.
      else this.owed = { ...was, scroll: pane.scrollTop };
    } else if (was.actionSeen || was.check !== undefined) {
      this.hold(button, was);
    } else if (inView(button, pane)) {
      // The comparison closed below the guest's reading position. Leave
      // enough room to keep Save out of a second tap, without scrolling
      // back to put it at its old offscreen position. The shorter page
      // may already have clamped the scroll at its new end.
      const region = this.props.region.current;
      const bottom = viewTop(pane) + pane.clientHeight;
      if (region && was.action >= bottom) {
        const at = topOf(button) + pane.scrollTop - was.scroll;
        if (at < bottom)
          reserve(region, region.offsetHeight + Math.ceil(bottom - at));
        if (pane.scrollTop !== was.scroll) pane.scrollTop = was.scroll;
      }
    }
    giveBack(button.parentElement, was);
  }

  /** The page's start or its end can stop the scroll. Space fills the rest. */
  private hold(button: HTMLElement, { pane, action }: Places) {
    const region = this.props.region.current;
    const row = button.parentElement;
    const moved = () => topOf(button) - action;
    const scroll = () => {
      paneNow(button, pane).scrollTop += moved();
    };
    if (region && "reserved" in region.dataset && moved() > 0)
      reserve(region, region.offsetHeight - moved());
    scroll();
    if (moved() < -1 && region) {
      // The space brings the page's own gap with it, so measure after.
      reserve(region, region.offsetHeight + 1);
      if (moved() < 0) reserve(region, region.offsetHeight - moved());
      scroll();
    }
    // On a page that doesn't fill the screen, the empty part fills up first.
    for (let i = 0; i < 50 && moved() > 1 && row?.style; i++) {
      row.style.paddingBottom = `${Math.ceil(spaceIn(row) + moved())}px`;
      scroll();
    }
  }

  override render() {
    return null;
  }
}

/** Takes away the space that {@link HoldPlace} made. */
export function clearSpace(
  row: HTMLElement | null,
  region: HTMLElement | null,
) {
  if (row?.style) row.style.paddingBottom = "";
  if (region?.style) reserve(region, 0);
}

function reserve(region: HTMLElement, height: number) {
  region.style.minHeight = "";
  if (height > region.offsetHeight) {
    region.dataset.reserved = "";
    region.style.minHeight = `${height}px`;
  } else delete region.dataset.reserved;
}

/** Space can make a page scroll that was too short to before. */
function paneNow(element: Element, pane: Element) {
  const now = scrollParent(element);
  return now === document.scrollingElement ? pane : now;
}

const spaceIn = (row: HTMLElement | null) =>
  Number.parseFloat(row?.style?.paddingBottom ?? "") || 0;

/** Content that came back takes the space it left, or each lost connection
 * would add more. Only space below the screen goes, so nothing moves. */
function giveBack(row: HTMLElement | null, { pane, height }: Places) {
  const space = spaceIn(row);
  if (!row || !space) return;
  const area = paneNow(row, pane);
  const grown = area.scrollHeight - space - height;
  const below = area.scrollHeight - area.clientHeight - area.scrollTop;
  const spare = Math.floor(Math.min(space, grown, below));
  if (spare > 0) row.style.paddingBottom = `${space - spare}px`;
}

const topOf = (element: Element) => element.getBoundingClientRect().top;

/** Check again, or the result in its place. */
const spot = ({ check, result, shown }: Props) =>
  document.getElementById?.(check) ??
  (shown ? document.getElementById?.(result) : null);

function viewTop(pane: Element): number {
  return pane === document.scrollingElement ? 0 : topOf(pane);
}

function inView(element: Element, pane: Element): boolean {
  const top = viewTop(pane);
  const box = element.getBoundingClientRect();
  return box.bottom > top && box.top < top + pane.clientHeight;
}
