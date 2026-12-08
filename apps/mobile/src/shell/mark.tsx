import { humMarkAt, spokenText } from "@hum/session";
import { View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useShell } from "./ui";

/**
 * The real Hum mark (DESIGN.md "Hum mark: files and sizes"): the checked-in
 * file's path in its own view box, the 16 file only at exactly 16. Hidden from
 * accessibility: the tile or the label beside it names it.
 */
export function HumMark({ height, color }: { height: number; color: string }) {
  const { file, width } = humMarkAt(height);
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
    >
      {/* react-native-svg has no shape-rendering; the 16 file's integer grid lands on device pixels. */}
      <Svg width={width} height={height} viewBox={file.viewBox}>
        <Path fillRule="evenodd" fill={color} d={file.d} />
      </Svg>
    </View>
  );
}

/** The white mark centred on the brand violet tile, light and dark. */
export function HumMarkTile({
  size,
  radius,
  mark,
  label,
}: {
  size: number;
  radius: number;
  mark: number;
  /** `Hum` where the tile is the only thing naming it; none when decorative. */
  label?: string;
}) {
  const { colors } = useShell();
  return (
    <View
      accessible={label !== undefined}
      accessibilityRole={label !== undefined ? "image" : undefined}
      accessibilityLabel={spokenText(label)}
      importantForAccessibility={label !== undefined ? "yes" : "no"}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        backgroundColor: colors.brandViolet,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <HumMark height={mark} color={colors.textOnFill} />
    </View>
  );
}
