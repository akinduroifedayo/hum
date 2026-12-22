import { t } from "@hum/i18n/web";
import type { ReportCombination } from "@hum/session";
import "../builder/report-builder.css";
import "./combined.css";
import { CombinedResult } from "./CombinedResult.tsx";
import { type CombinedApi, createCombinedApi } from "./combined-api.ts";
import { combinationName } from "./combined-words.ts";
import { useCombinedAnswer } from "./useCombined.ts";

const ownApi = createCombinedApi();

interface SectionProps {
  site: string;
  items: readonly ReportCombination[];
  api?: CombinedApi;
  /** Another value reads the records again. */
  refresh?: string;
  /** The one whose settings are open. */
  selected?: string | null;
  disabled?: boolean;
  onEdit?: (id: string) => void;
  onOpenOrder?: (id: string) => void;
}

function CombinedCard({
  site,
  item,
  api,
  refresh,
  selected,
  disabled,
  onEdit,
  onOpenOrder,
}: Omit<SectionProps, "items" | "api" | "refresh"> & {
  item: ReportCombination;
  api: CombinedApi;
  refresh: string;
}) {
  const { retry, ...now } = useCombinedAnswer(site, item, api, refresh);
  const name = combinationName(item, now.value?.words ?? null);
  return (
    <article
      className={`rc-card${selected === item.id ? " is-selected" : ""}`}
      aria-label={name}
    >
      <div className="rc-card-head">
        <h3 className="hum-type-row-title">{name}</h3>
        {onEdit ? (
          <button
            type="button"
            className="rb-text-btn"
            aria-label={t("web.report-combined.editNamed", { name })}
            aria-pressed={selected === item.id}
            disabled={disabled}
            onClick={() => onEdit(item.id)}
          >
            {t("web.report-combined.edit")}
          </button>
        ) : null}
      </div>
      <CombinedResult
        item={item}
        name={name}
        now={now}
        onRetry={retry}
        onOpenOrder={onOpenOrder}
      />
    </article>
  );
}

/** A report's combined records, each read with the viewer's own access. */
export function CombinedSection({
  site,
  items,
  api = ownApi,
  refresh = "",
  ...props
}: SectionProps) {
  if (items.length === 0) return null;
  return (
    <section
      className="rc-section"
      aria-label={t("web.report-combined.heading")}
    >
      <h2 className="hum-type-title-section">
        {t("web.report-combined.heading")}
      </h2>
      {items.map((item) => (
        <CombinedCard
          key={`${site}:${item.id}`}
          {...props}
          site={site}
          item={item}
          api={api}
          refresh={refresh}
        />
      ))}
    </section>
  );
}
