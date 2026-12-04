import {
  drawLabel,
  type LabelFont,
  PRINT_INK,
  PRINT_PAPER,
  pinPath,
  qrPath,
} from "@hum/labels";
import {
  type LabelRecord,
  type LabelSize,
  type LabelStock,
  labelLink,
} from "@hum/session";
import Svg, { Line, Path, Rect, Text } from "react-native-svg";

const WEIGHT: Record<LabelFont, "600" | "700"> = {
  mono: "700",
  bold: "700",
  semibold: "600",
};

export function PhoneLabel({
  record,
  server,
  size,
  stock,
  width,
  monoFamily,
}: {
  record: LabelRecord;
  server: string;
  size: LabelSize;
  stock: LabelStock;
  width: number;
  monoFamily: string;
}) {
  const drawing = drawLabel(record, labelLink(server, record), size, stock);
  const height = (width * drawing.h) / drawing.w;
  return (
    <Svg
      width={width}
      height={height}
      viewBox={`0 0 ${drawing.w} ${drawing.h}`}
    >
      <Rect width={drawing.w} height={drawing.h} fill={PRINT_PAPER} />
      <Path d={qrPath(drawing)} fill={PRINT_INK} />
      {drawing.texts.map((t) => (
        <Text
          key={`${t.baseline}:${t.text}`}
          x={t.x}
          y={t.baseline}
          fontSize={t.size}
          fontWeight={WEIGHT[t.font]}
          fontFamily={t.font === "mono" ? monoFamily : undefined}
          fill={PRINT_INK}
        >
          {t.text}
        </Text>
      ))}
      {drawing.divider ? (
        <Line
          x1={drawing.divider.x1}
          x2={drawing.divider.x2}
          y1={drawing.divider.y}
          y2={drawing.divider.y}
          stroke={PRINT_INK}
          strokeWidth={1}
        />
      ) : null}
      {drawing.pin ? (
        <Path
          d={pinPath(drawing.pin)}
          fill="none"
          stroke={PRINT_INK}
          strokeWidth={1.1}
        />
      ) : null}
    </Svg>
  );
}
