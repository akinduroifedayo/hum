import { View } from "react-native";
import { useAskPage } from "../src/ask/AskHum";

type Args = Parameters<typeof useAskPage>;

export function AskPageProbe({ ask, here }: { ask: Args[0]; here: Args[1] }) {
  useAskPage(ask, here);
  return <View />;
}
