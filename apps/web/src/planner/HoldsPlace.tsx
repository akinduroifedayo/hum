import { Component, type ReactNode, type RefObject } from "react";
import { HoldPlace, type Place } from "./hold-place.ts";

/**
 * Holds what the pointer or the focus is on while new answers redraw `page`
 * (#1704). `view` is what the person chose to see: changing it moves things on
 * purpose. A class, because only `getSnapshotBeforeUpdate` can measure the page
 * as it was, in the same update that changes it.
 */
export class HoldsPlace extends Component<{
  page: RefObject<HTMLElement | null>;
  view: string;
  answers: readonly unknown[];
  children: ReactNode;
}> {
  private readonly hold = new HoldPlace();
  private stop: (() => void) | undefined;
  override componentDidMount() {
    this.stop = this.hold.watch();
  }
  override componentWillUnmount() {
    this.stop?.();
  }
  override getSnapshotBeforeUpdate(was: HoldsPlace["props"]): Place | null {
    const { page, view, answers } = this.props;
    if (was.view !== view) this.hold.release();
    else if (page.current && answers.some((a, i) => a !== was.answers[i]))
      return this.hold.look(page.current);
    return null;
  }
  override componentDidUpdate(_: unknown, __: unknown, place: Place | null) {
    if (place) this.hold.keep(place);
  }
  override render() {
    return this.props.children;
  }
}
