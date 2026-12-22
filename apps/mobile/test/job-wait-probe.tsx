import { View } from "react-native";
import { useJobWait } from "../src/shell/use-job-wait.ts";

type Options = Parameters<typeof useJobWait<{ id: string }>>[0];

export function JobWaitProbe({
  options,
  seen,
}: {
  options: Options;
  seen: (wait: ReturnType<typeof useJobWait<{ id: string }>>) => void;
}) {
  seen(useJobWait(options));
  return <View />;
}
