import { t } from "@hum/i18n/web";
import type { WorkOrderDetail } from "@hum/session";
import { Fragment, useId } from "react";
import { type ImportedRow, importedView } from "../imported-work-model.ts";

function Rows({ rows }: { rows: ImportedRow[] }) {
  return (
    <dl className="co-read">
      {rows.map((row) => (
        <div key={row.label}>
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What the old system said of imported work (#1489), read as a close-out is. */
export function ImportedRecord({ detail }: { detail: WorkOrderDetail }) {
  const headingId = useId();
  const view = importedView(detail);
  if (!view) return null;
  return (
    <section className="co-section" aria-labelledby={headingId}>
      <div className="co-head">
        <h2 id={headingId} className="hum-type-title-section">
          {t("web.imported.heading")}
        </h2>
        <p className="co-needs">{t("web.imported.kept")}</p>
      </div>
      {view.rows.length > 0 ? <Rows rows={view.rows} /> : null}
      {view.lines.map((line, i) => (
        <Fragment key={i}>
          {line.title ? <p className="co-count">{line.title}</p> : null}
          <Rows rows={line.rows} />
        </Fragment>
      ))}
    </section>
  );
}
