import { Component, type RefObject } from "react";
import { scrollParent } from "../activity-return-dom.ts";

interface Props {
  /** A check is out, or its answer is being shown. */
  checking: boolean;
  /** What an answer changes. Typing changes none of these, so it never scrolls. */
  answer: readonly unknown[];
  /** An action that must stay where it is on screen. */
  action: RefObject<HTMLElement | null>;
  region: RefObject<HTMLElement | null>;
  /** The ids of Check again and of the result that takes its place. */
  check: string;
  result: string;
  /** The check is in the proposal, which closes with the answer. */
  atProposal: boolean;
  shown: boolean;
  /** The result's space, when the page is too short to scroll back. */
  onShort: (height: number) => void;
}

const topOf = (element: Element | null | undefined) =>
  element?.getBoundingClientRect().top;

/**
 * Keeps the actions where they are on screen while a check's answer changes
 * the page above or below them, so a second tap on Check again can't land on
 * Complete. React calls it before and after each change to the page, which no
 * hook does. Confirm all's answer closes the proposal above the actions, so
 * there the result takes Check again's place instead.
 */
export class HoldPlace extends Component<Props> {
  private checkTop: number | undefined;

  override getSnapshotBeforeUpdate(last: Props): number | null {
    if (
      !last.checking ||
      last.answer.every((v, i) => v === this.props.answer[i])
    )
      return null;
    if (last.atProposal) {
      const button = document.getElementById?.(last.check);
      if (button) this.checkTop = visibleTop(button);
      return null;
    }
    return topOf(last.action.current) ?? null;
  }

  override componentDidUpdate(_: Props, __: unknown, top: number | null) {
    const { action, region, shown, result, onShort } = this.props;
    if (shown && this.checkTop !== undefined) {
      const status = document.getElementById?.(result);
      if (status)
        scrollParent(status).scrollTop += (topOf(status) ?? 0) - this.checkTop;
      this.checkTop = undefined;
    }
    const button = action.current;
    if (top === null || !button) return;
    const pane = scrollParent(button);
    const moved = () => button.getBoundingClientRect().top - top;
    pane.scrollTop += moved();
    // The page's end or its start can stop the scroll. Space fills the rest.
    const row = button.parentElement;
    if (moved() > 1 && row?.style) {
      row.style.paddingBottom = `${Math.ceil(moved())}px`;
      pane.scrollTop += moved();
    } else if (moved() < -1 && region.current)
      onShort(region.current.offsetHeight - moved());
  }

  override render() {
    return null;
  }
}

/** Where Check again is, unless the guest scrolled it out of view. */
function visibleTop(button: Element): number | undefined {
  const pane = scrollParent(button);
  const top =
    pane === document.scrollingElement ? 0 : pane.getBoundingClientRect().top;
  const box = button.getBoundingClientRect();
  return box.bottom > top && box.top < top + pane.clientHeight
    ? box.top
    : undefined;
}
