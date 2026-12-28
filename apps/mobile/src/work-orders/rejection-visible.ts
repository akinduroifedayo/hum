/** Coordinates in the same native window. Wait for the real first line and bar. */
export function rejectionVisible(view: {
  active: boolean;
  focused: boolean;
  topPage: boolean;
  covered: boolean;
  shown: boolean;
  started: boolean;
  viewportTop: number;
  height: number;
  clearance: number | null;
  headingTop: number;
  reasonTop: number;
  firstLine: number;
}): boolean {
  return (
    view.active &&
    view.focused &&
    view.topPage &&
    !view.covered &&
    view.shown &&
    !view.started &&
    view.clearance !== null &&
    view.headingTop >= view.viewportTop &&
    view.reasonTop > view.headingTop &&
    view.firstLine > 0 &&
    view.reasonTop + view.firstLine <=
      view.viewportTop + view.height - view.clearance
  );
}
