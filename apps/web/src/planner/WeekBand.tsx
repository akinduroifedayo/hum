import type { WorkOrder } from "@hum/session";
import { Icon } from "../shell/Icon.tsx";
import { weekCopy as words } from "../week-copy.ts";
import { type WeekLoad, weekBandOf } from "../week-model.ts";

/**
 * The locked band (L2): Schedule compliance, Break-in work and Baseline for
 * the whole site week. A filter never changes it.
 */
export function WeekBand({
  load,
  orders,
  timeZone,
  online,
  onRetry,
}: {
  load: WeekLoad;
  orders: readonly WorkOrder[];
  timeZone: string;
  online: boolean;
  onRetry: () => void;
}) {
  if (load.kind === "loading")
    return online ? (
      <div className="wk-band" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="wk-readout">
            <span className="wk-skeleton wk-skeleton-label" />
            <span className="wk-skeleton wk-skeleton-value" />
          </div>
        ))}
      </div>
    ) : null;
  if (load.kind === "failed" && !load.view)
    return (
      <div className="wk-band-failed" role="status">
        <span>{words.bandFailed}</span>
        {online ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onRetry}
          >
            {words.tryAgain}
          </button>
        ) : null}
      </div>
    );
  const band = load.view ? weekBandOf(load.view, orders, timeZone) : null;
  if (!band) return null;
  return (
    <section className="wk-band" aria-label={words.bandLabel}>
      <div className="wk-readout">
        <span className="wk-readout-label">{words.compliance}</span>
        {band.compliance.kind === "ratio" ? (
          <span className="wk-readout-line">
            <span className="wk-readout-value">{band.compliance.value}</span>
            <span className="wk-readout-qualifier">
              {band.compliance.qualifier}
            </span>
          </span>
        ) : (
          <span className="wk-readout-line">
            <span className="wk-readout-qualifier">{band.compliance.text}</span>
          </span>
        )}
      </div>
      <div className="wk-readout">
        <span
          className={`wk-readout-label wk-breakin-label${band.breakIn.zero ? " is-zero" : ""}`}
        >
          <Icon id="break-in" size={20} />
          {words.breakInWork}
        </span>
        <span className="wk-readout-line">
          <span className="wk-readout-value">{band.breakIn.value}</span>
          <span className="wk-readout-qualifier">{words.breakInQualifier}</span>
        </span>
      </div>
      <div className="wk-readout">
        <span className="wk-readout-label">{words.baseline}</span>
        <span className="wk-readout-line">
          <span className="wk-readout-text">{band.baseline}</span>
        </span>
      </div>
    </section>
  );
}
