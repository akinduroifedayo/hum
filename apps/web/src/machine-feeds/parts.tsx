import type { MachineResult } from "@hum/session";
import { iconSize } from "@hum/tokens";
import { Icon } from "../shell/Icon.tsx";

/** `✓ Accepted`, or `△ Held` over why. The words carry it; the icon and its colour only help. */
export function Result({
  result,
  word,
  reason,
}: {
  result: MachineResult;
  word: string;
  reason: string | null;
}) {
  const good = result === "accepted";
  return (
    <span className="dlog-outcome">
      <span className={`dlog-mark ${good ? "is-delivered" : "is-failed"}`}>
        <Icon id={good ? "check-circle" : "warning"} size={iconSize.small} />
      </span>
      <span className="dlog-outcome-text">
        <span className={`dlog-outcome-word ${good ? "mf-good" : "mf-amber"}`}>
          {word}
        </span>
        {reason ? <small className="mf-quiet">{reason}</small> : null}
      </span>
    </span>
  );
}
