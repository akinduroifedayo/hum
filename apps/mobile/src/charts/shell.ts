import { nextPhoneColors, nextPhoneType } from "@hum/tokens";
import { useShell } from "../shell/ui";

/**
 * The shell with the chart colours and text styles.
 * TODO(#1350): use `useShell()` once the phone theme carries them itself.
 */
export function useChartShell() {
  const shell = useShell();
  return {
    ...shell,
    colors: nextPhoneColors(shell.scheme),
    type: nextPhoneType[shell.platform],
  };
}
