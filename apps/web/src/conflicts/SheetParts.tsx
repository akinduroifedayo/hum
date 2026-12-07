import { conflictsCopy as copy } from "../conflicts-copy.ts";
import { Icon } from "../shell/Icon.tsx";

export function SheetHead({
  crumbs,
  position,
  onMove,
}: {
  crumbs: readonly (string | null)[];
  position?: { at: number; total: number };
  onMove?: (step: number) => void;
}) {
  const shown = crumbs.filter((c): c is string => Boolean(c));
  return (
    <header className="inbox-sheet-head">
      <ol className="inbox-crumbs">
        {shown.map((crumb, at) => (
          <li
            key={crumb}
            aria-current={at === shown.length - 1 ? "page" : undefined}
          >
            {crumb}
          </li>
        ))}
      </ol>
      {position && onMove ? (
        <>
          <span className="inbox-position">
            {copy.of(position.at, position.total)}
          </span>
          <button
            type="button"
            className="hum-btn hum-btn--secondary inbox-step is-back"
            aria-label={copy.previous}
            onClick={() => onMove(-1)}
          >
            <Icon id="chevron-right" size={16} />
          </button>
          <button
            type="button"
            className="hum-btn hum-btn--secondary inbox-step"
            aria-label={copy.next}
            onClick={() => onMove(1)}
          >
            <Icon id="chevron-right" size={16} />
          </button>
        </>
      ) : null}
    </header>
  );
}

export function NeedsReviewPill({ className = "" }: { className?: string }) {
  return (
    <span className={`inbox-pill ${className}`.trim()}>
      <Icon id="alert" size={14} />
      {copy.needsReview}
    </span>
  );
}

export function LateChip({ className = "" }: { className?: string }) {
  return (
    <span className={`late-chip ${className}`.trim()}>
      <Icon id="timer" size={14} />
      {copy.lateEntry}
    </span>
  );
}

export function NoCode({ table }: { table: string }) {
  return table === "asset" || table === "location" ? (
    <span className="inbox-no-code">{copy.noCode}</span>
  ) : null;
}
