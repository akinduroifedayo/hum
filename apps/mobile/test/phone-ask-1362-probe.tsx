import { View } from "react-native";
import {
  AskHumPanel,
  AskHumRestore,
  AskHumTrigger,
  useAskHum,
} from "../src/ask/AskHum";

type Panel = Parameters<typeof AskHumPanel>[0];

/** A page's Ask Hum, whole: its button, its strip and its sheet. */
export function AskOnPhone({
  options,
  seen,
  crowded,
  ...panel
}: Omit<Panel, "ask"> & {
  options: Parameters<typeof useAskHum>[0];
  seen: (ask: NonNullable<ReturnType<typeof useAskHum>>) => void;
  crowded: boolean;
}) {
  const ask = useAskHum(options);
  if (ask === null) return <View />;
  seen(ask);
  return (
    <View>
      <AskHumTrigger ask={ask} here={panel.here} crowded={crowded} />
      <AskHumRestore ask={ask} />
      <AskHumPanel ask={ask} {...panel} />
    </View>
  );
}
