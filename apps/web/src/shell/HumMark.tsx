import { humMarkAt } from "@hum/session";

/**
 * The real Hum mark (DESIGN.md "Hum mark: files and sizes"), filled in
 * currentColor: white on the violet tile, the neutral text colour as the
 * audit trail's `Hum` source. Decorative: the tile or label around it names it.
 */
export function HumMark({ height }: { height: number }) {
  const { file, width } = humMarkAt(height);
  return (
    <svg
      className="hum-mark"
      width={width}
      height={height}
      viewBox={file.viewBox}
      shapeRendering={file.crisp ? "crispEdges" : undefined}
      aria-hidden="true"
      focusable="false"
    >
      <path fillRule="evenodd" fill="currentColor" d={file.d} />
    </svg>
  );
}
