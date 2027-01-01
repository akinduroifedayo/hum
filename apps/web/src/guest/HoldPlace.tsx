import { Component, type RefObject } from "react";
import { scrollParent } from "../activity-return-dom.ts";

interface Props {
  /** From a lost reply until its check's result has settled. */
  holding: boolean;
  /** Set by the guest's own edit, the one change that may move the page. */
  edited: RefObject<boolean>;
  /** An action that must stay where it is on screen. */
  action: RefObject<HTMLElement | null>;
  region: RefObject<HTMLElement | null>;
  /** The ids of Check again and of the result that takes its place. */
  check: string;
  result: string;
  /** The check is in the proposal, which closes with the answer. */
  atProposal: boolean;
  shown: boolean;
  /** The space the page lacks to scroll back. */
  onShort: (height: number) => void;
}

interface Places {
  /** A page that gets short enough stops scrolling, and is still the page. */
  pane: Element;
  action: number;
  actionSeen: boolean;
  /** Check again or its result, unless the guest scrolled it out of view. */
  check: number | undefined;
  atProposal: boolean;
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

  override getSnapshotBeforeUpdate(last: Props): Places | null {
    const { edited } = this.props;
    const own = edited.current;
    edited.current = false;
    const button = last.action.current;
    if (!last.holding || own || !button) {
      this.owed = undefined;
      return null;
    }
    const check = spot(last);
    const pane = scrollParent(button);
    return (
      this.owed ?? {
        pane,
        action: topOf(button),
        actionSeen: inView(button, pane),
        check: check && inView(check, pane) ? topOf(check) : undefined,
        atProposal: last.atProposal,
      }
    );
  }

  override componentDidUpdate(_: Props, __: unknown, was: Places | null) {
    this.owed = undefined;
    const { action, region, onShort } = this.props;
    const button = action.current;
    if (!was || !button) return;
    const { pane } = was;
    if (!was.actionSeen && was.check !== undefined && was.atProposal) {
      const now = spot(this.props);
      if (now) pane.scrollTop += topOf(now) - was.check;
      // The result shows in the update after the one that closes the proposal.
      else this.owed = was;
      return;
    }
    // Nobody can press an action that was off screen and still is.
    if (!was.actionSeen && was.check === undefined && !inView(button, pane))
      return;
    const moved = () => topOf(button) - was.action;
    pane.scrollTop += moved();
    // The page's end or its start can stop the scroll. Space fills the rest.
    const row = button.parentElement;
    if (moved() > 1 && row?.style) {
      const has = Number.parseFloat(row.style.paddingBottom) || 0;
      row.style.paddingBottom = `${Math.ceil(has + moved())}px`;
      pane.scrollTop += moved();
    } else if (moved() < -1 && region.current) {
      this.owed = was;
      onShort(region.current.offsetHeight - moved());
    }
  }

  override render() {
    return null;
  }
}

const topOf = (element: Element) => element.getBoundingClientRect().top;

/** Check again, or the result in its place. */
const spot = ({ check, result, shown }: Props) =>
  document.getElementById?.(check) ??
  (shown ? document.getElementById?.(result) : null);

function inView(element: Element, pane: Element): boolean {
  const top =
    pane === document.scrollingElement ? 0 : pane.getBoundingClientRect().top;
  const box = element.getBoundingClientRect();
  return box.bottom > top && box.top < top + pane.clientHeight;
}
