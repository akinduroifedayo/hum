import { View } from "react-native";
import { useAskHum, useAskPage, useCitedJob } from "../src/ask/AskHum";

type Args = Parameters<typeof useAskPage>;

export function AskPageProbe({
  ask,
  here,
  screen,
}: {
  ask: Args[0];
  here: Args[1];
  screen: Args[2];
}) {
  useAskPage(ask, here, screen);
  return <View />;
}

export function AskHumProbe({
  options,
  seen,
}: {
  options: Parameters<typeof useAskHum>[0];
  seen: (ask: ReturnType<typeof useAskHum>) => void;
}) {
  seen(useAskHum(options));
  return <View />;
}

export function CitedJobProbe({
  options,
  seen,
}: {
  options: Parameters<typeof useCitedJob>[0];
  seen: (cited: ReturnType<typeof useCitedJob>) => void;
}) {
  seen(useCitedJob(options));
  return <View />;
}
