import { t } from "@hum/i18n/web";
import { type ReactNode, useState } from "react";

/** charts.css hides the rows after these until they are asked for. */
const NEWEST = 12;

/** A chart's exact figures: the first 12 rows, and a button for the rest. */
export function ChartFigures({
  caption,
  head,
  rows,
  kept,
}: {
  caption: string;
  /** Column headings. */
  head: ReactNode;
  /** One `tr` each, newest first when they are dates. */
  rows: ReactNode[];
  /** Whether every row shows, for a page that keeps it. */
  kept?: readonly [all: boolean, setAll: (all: boolean) => void];
}) {
  const own = useState(false);
  const [all, setAll] = kept ?? own;
  return (
    <div className={all ? "chart-figures-box is-all" : "chart-figures-box"}>
      <table className="chart-figures">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>{head}</tr>
        </thead>
        <tbody>{rows}</tbody>
      </table>
      {rows.length > NEWEST ? (
        <button
          type="button"
          className="chart-figures-all"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all
            ? t("web.home.showFewer")
            : t("web.home.showAll", { count: rows.length })}
        </button>
      ) : null}
    </div>
  );
}
