import { costCopy as words } from "../cost-copy.ts";
import type { LedgerLine, LedgerView } from "../cost-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { COST_KIND_ICONS } from "./CostReadout.tsx";

const ROWS = [0, 1, 2];

/**
 * Cost lines oldest first under day headers, one amount each and no running
 * total (DESIGN.md "Labour and other cost", Work order ledger). The chip and
 * `All` above it clear the kind filter. `view` null shows static skeletons.
 */
export function CostLedger({
  view,
  onClearFilter,
}: {
  view: LedgerView | null;
  onClearFilter: () => void;
}) {
  if (!view)
    return (
      <ul className="cost-rows" aria-hidden="true">
        {ROWS.map((row) => (
          <li key={row} className="cost-row">
            <span className="skeleton cost-skel-row" />
          </li>
        ))}
      </ul>
    );
  return (
    <div className="cost-ledger">
      {view.chip ? (
        <CostFilter chip={view.chip} onClear={onClearFilter} />
      ) : null}
      {view.empty ? (
        <p className="cost-empty">{view.empty}</p>
      ) : (
        <ul className="cost-days" aria-label={words.ledger}>
          {view.days.map((day) => (
            <li key={day.day} className="cost-day">
              <h3 className="cost-day-head">{day.label}</h3>
              <ul className="cost-rows">
                {day.lines.map((line) => (
                  <CostRow key={`${line.kind}-${line.key}`} line={line} />
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The removable `Labour · 7 lines` chip and `All`; both clear the kind only. */
export function CostFilter({
  chip,
  onClear,
}: {
  chip: string;
  onClear: () => void;
}) {
  return (
    <div className="cost-filter">
      <button
        type="button"
        className="cost-chip"
        aria-label={words.removeFilter(chip)}
        onClick={onClear}
      >
        {chip}
        <Icon id="close" size={14} />
      </button>
      <button
        type="button"
        className="hum-btn hum-btn--secondary cost-all"
        onClick={onClear}
      >
        {words.all}
      </button>
    </div>
  );
}

export function CostRow({ line }: { line: LedgerLine }) {
  return (
    <li className="cost-row">
      <span className="cost-row-icon">
        <Icon id={COST_KIND_ICONS[line.kind]} size={16} />
      </span>
      <span className="cost-row-text">
        <span className="cost-row-title">
          {line.kind === "labour" ? line.person : line.description}
        </span>
        <span className="cost-row-meta">
          {line.kind === "labour" ? (
            <>
              {line.category ? (
                <span className="cost-category-chip">{line.category}</span>
              ) : null}
              <span className={line.running ? undefined : "wo-mono-reading"}>
                {line.hours}
              </span>
            </>
          ) : (
            <>
              <span>{line.category}</span>
              {line.receipt ? (
                <span
                  className="cost-receipt"
                  role="img"
                  aria-label={words.receipt}
                >
                  <Icon id="receipt" size={14} />
                </span>
              ) : null}
            </>
          )}
        </span>
      </span>
      <span className="cost-row-amount">
        {line.kind === "labour" && line.noRate ? (
          <span className="cost-no-rate">
            <Icon id="warning" size={14} />
            {words.noRate}
          </span>
        ) : line.amount === null ? (
          <span className="wo-mono-reading">
            <span aria-hidden="true">—</span>
            <span className="sr-only">{words.notCosted}</span>
          </span>
        ) : (
          <span className="wo-mono-reading">{line.amount}</span>
        )}
      </span>
    </li>
  );
}
