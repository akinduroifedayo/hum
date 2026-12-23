import type { RecordLayout } from "../record-page-model.ts";
import { useLoadingPhase } from "../shell/useLoadingPhase.ts";

export function RecordSkeleton({
  layout,
  label,
  atOnce,
}: {
  layout: RecordLayout;
  label: string;
  /** The record before this one already stayed up for the wait. */
  atOnce: boolean;
}) {
  const phase = useLoadingPhase();
  return (
    <div
      className="state-loading wo-record-skeleton"
      role="status"
      aria-busy="true"
    >
      <span className="sr-only">{label}</span>
      {phase === "frame" && !atOnce ? null : (
        <PanelSkeleton columns={layout.columns} />
      )}
    </div>
  );
}

/** The title and the line under it, while the page has no job to name yet. */
export function TitleSkeleton() {
  return (
    <div className="nq-record-title nq-skeleton-title" aria-hidden="true">
      <span className="hum-skeleton" />
      <span className="hum-skeleton" />
    </div>
  );
}

/** Panels with their final header and row heights, so nothing moves on arrival. */
function PanelSkeleton({ columns }: { columns: RecordLayout["columns"] }) {
  return (
    <div
      className={`wo-record wo-job${columns === 2 ? " is-two" : ""}`}
      aria-hidden="true"
    >
      <div className="wo-job-main">
        <div className="wo-record-body">
          <div className="wo-record-left">
            {[4, 2, 6, 3].map((rows) => (
              <div key={rows} className="nq-skeleton-panel">
                <SkeletonRows count={rows} />
              </div>
            ))}
          </div>
        </div>
      </div>
      {columns === 2 ? (
        <div className="wo-record-right nq-skeleton-facts">
          <SkeletonRows count={8} />
        </div>
      ) : null}
    </div>
  );
}

function SkeletonRows({ count }: { count: number }) {
  return [..."abcdefgh"].slice(0, count).map((row) => (
    <span key={row}>
      <span className="hum-skeleton" />
    </span>
  ));
}
