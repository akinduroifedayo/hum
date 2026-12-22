import ArrowUp from "lucide-react-native/icons/arrow-up";
import Sparkles from "lucide-react-native/icons/sparkles";
import SquarePen from "lucide-react-native/icons/square-pen";
import { View } from "react-native";

const icons = { ask: Sparkles, send: ArrowUp, new: SquarePen };

export function AskIcon({
  name,
  color,
  size = 22,
}: {
  name: keyof typeof icons;
  color: string;
  size?: number;
}) {
  const Drawn = icons[name];
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
    >
      <Drawn size={size} color={color} strokeWidth={1.8} />
    </View>
  );
}
