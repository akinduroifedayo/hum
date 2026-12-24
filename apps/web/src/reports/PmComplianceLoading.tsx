import { t } from "@hum/i18n/web";

/** One skeleton piece: a panel on the ground, at its final place. */
export function LoadingPiece({
  kind,
  bars,
  plain = false,
}: {
  kind: string;
  bars: readonly string[];
  /** Under 768px How this is counted is plain text, not a card. */
  plain?: boolean;
}) {
  return (
    <div
      className={
        plain ? `pmc-skeleton ${kind}` : `pmc-skeleton wash-card ${kind}`
      }
      aria-hidden="true"
    >
      {Array.from(bars, (width, row) => (
        <span key={row} className="hum-skeleton" style={{ width }} />
      ))}
    </div>
  );
}

/** The report's first load: a static skeleton in its shape and grid. */
export function PmComplianceLoading({
  wide,
  narrow,
}: {
  wide: boolean;
  narrow: boolean;
}) {
  return (
    <div
      className={`pmc-grid${wide ? " is-wide" : ""}`}
      role="status"
      aria-busy="true"
    >
      <span className="sr-only">{t("web.pm-compliance.loading")}</span>
      <LoadingPiece kind="is-card" bars={["40%", "28%", "56%"]} />
      <LoadingPiece
        kind="is-how"
        bars={["36%", "92%", "84%", "60%"]}
        plain={narrow}
      />
      <LoadingPiece
        kind="is-list"
        bars={["24%", "100%", "100%", "100%", "100%", "100%", "24%", "100%"]}
      />
      {wide ? <div className="pmc-off-slot" /> : null}
      <LoadingPiece
        kind="is-table"
        bars={["16%", "100%", "100%", "100%", "100%", "100%"]}
      />
    </div>
  );
}
