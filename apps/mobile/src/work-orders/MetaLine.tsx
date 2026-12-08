import { spokenParts } from "@hum/session";
import type { NativeTypeRole } from "@hum/tokens";
import { useState } from "react";
import type { StyleProp, TextStyle } from "react-native";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
import { metaLine, metaStacks } from "./model.ts";

/**
 * Meta items on one line joined by ` · `, or one per line when that line
 * would wrap or the text is large (#502). The screen reader hears each item
 * as its own value.
 */
export function MetaLine({
  parts,
  type,
  color,
  style,
}: {
  parts: readonly string[];
  type: NativeTypeRole;
  color: string;
  style?: StyleProp<TextStyle>;
}) {
  const { fontScale } = useShell();
  const joined = metaLine(parts, false);
  // Lines the joined text took, for this text only; a new text measures again.
  const [measured, setMeasured] = useState<{ text: string; lines: number }>();
  const lines = measured?.text === joined ? measured.lines : null;
  const stacked = metaStacks(fontScale >= largeTextScale, lines);
  return (
    <HumText
      type={type}
      color={color}
      style={style}
      accessibilityLabel={spokenParts(parts)}
      onTextLayout={
        stacked
          ? undefined
          : ({ nativeEvent }) =>
              setMeasured({ text: joined, lines: nativeEvent.lines.length })
      }
    >
      {metaLine(parts, stacked)}
    </HumText>
  );
}
