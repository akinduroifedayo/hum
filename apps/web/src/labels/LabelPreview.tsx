import {
  drawLabel,
  type LabelFont,
  PREVIEW_DIE_CUT,
  PRINT_INK,
  PRINT_PAPER,
  pageLayout,
  pinPath,
  qrPath,
} from "@hum/labels";
import { type LabelOptions, type LabelRecord, labelLink } from "@hum/session";

const FONT_CLASS: Record<LabelFont, string> = {
  mono: "lbl-mono",
  bold: "lbl-bold",
  semibold: "lbl-semibold",
};

/** One label, drawn from the same layout the PDF uses, in its own points. */
function LabelArt({
  record,
  server,
  options,
  x,
  y,
}: {
  record: LabelRecord;
  server: string;
  options: LabelOptions;
  x: number;
  y: number;
}) {
  const drawing = drawLabel(
    record,
    labelLink(server, record),
    options.size,
    options.stock,
  );
  return (
    <g transform={`translate(${x} ${y})`}>
      <path d={qrPath(drawing)} fill={PRINT_INK} />
      {drawing.texts.map((t) => (
        <text
          key={`${t.baseline}:${t.text}`}
          x={t.x}
          y={t.baseline}
          fontSize={t.size}
          fill={PRINT_INK}
          className={FONT_CLASS[t.font]}
        >
          {t.text}
        </text>
      ))}
      {drawing.divider ? (
        <line
          x1={drawing.divider.x1}
          x2={drawing.divider.x2}
          y1={drawing.divider.y}
          y2={drawing.divider.y}
          stroke={PRINT_INK}
          strokeWidth={1}
        />
      ) : null}
      {drawing.pin ? (
        <path
          d={pinPath(drawing.pin)}
          fill="none"
          stroke={PRINT_INK}
          strokeWidth={1.1}
        />
      ) : null}
    </g>
  );
}

export function PagePreview({
  labels,
  options,
  server,
  title,
}: {
  labels: readonly LabelRecord[];
  options: LabelOptions;
  server: string;
  title: string;
}) {
  const page = pageLayout(options);
  const sheet = options.size === "sheet";
  return (
    <svg
      className={`lbl-page is-${options.size}`}
      viewBox={`0 0 ${page.w} ${page.h}`}
      role="img"
      aria-label={title}
    >
      <rect width={page.w} height={page.h} fill={PRINT_PAPER} />
      {sheet
        ? page.slots.map((s) => (
            <rect
              key={`${s.x}:${s.y}`}
              x={s.x}
              y={s.y}
              width={s.w}
              height={s.h}
              rx={4}
              fill="none"
              stroke={options.cut_guides ? PRINT_INK : PREVIEW_DIE_CUT}
              strokeWidth={0.5}
              strokeDasharray={options.cut_guides ? "3 2" : undefined}
            />
          ))
        : null}
      {labels.map((record, i) => {
        const slot = page.slots[i];
        return slot ? (
          <LabelArt
            key={`${slot.x}:${slot.y}`}
            record={record}
            server={server}
            options={options}
            x={slot.x}
            y={slot.y}
          />
        ) : null;
      })}
    </svg>
  );
}
