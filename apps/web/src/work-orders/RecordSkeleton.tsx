import type { RecordLayout } from "../record-page-model.ts";
import { LongWaitLoader } from "../shell/States.tsx";
import { useLoadingPhase } from "../shell/useLoadingPhase.ts";

export function RecordSkeleton({
  layout,
  label,
}: {
  layout: RecordLayout;
  label: string;
}) {
  const phase = useLoadingPhase();
  return (
    <div
      className="state-loading wo-record-skeleton"
      role="status"
      aria-busy="true"
    >
      <span className="sr-only">{label}</span>
      {phase !== "frame" ? (
        <div
          className={`wo-record${layout.columns === 2 ? " is-two" : ""}`}
          aria-hidden="true"
        >
          <div className="wo-record-head">
            <div className="wo-title-block">
              <span className="wo-meta">
                <span className="hum-skeleton wo-skel-id" />
                <span className="hum-skeleton wo-skel-pill" />
              </span>
              <span className="hum-skeleton wo-skel-title" />
              <span className="hum-skeleton wo-skel-meta" />
            </div>
            <span className="hum-skeleton wo-skel-lead" />
          </div>
          <div className="wo-skel-strip">
            {["a", "b", "c", "d"].map((cell) => (
              <span key={cell} className="hum-skeleton wo-skel-cell" />
            ))}
          </div>
          <div className="wo-record-body">
            <div className="wo-record-left">
              <span className="hum-skeleton wo-skel-block" />
              <span className="hum-skeleton wo-skel-block" />
            </div>
            {layout.columns === 2 ? (
              <div className="wo-record-right">
                <span className="hum-skeleton wo-skel-block" />
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
      {phase === "long-wait" ? <LongWaitLoader /> : null}
    </div>
  );
}
