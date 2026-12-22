import { t } from "@hum/i18n/web";
import type { ReportCombination } from "@hum/session";
import { useCallback, useEffect, useState } from "react";
import "../builder/report-builder.css";
import "./combined.css";
import { CombinedResult } from "./CombinedResult.tsx";
import { type CombinedApi, createCombinedApi } from "./combined-api.ts";
import { combinationName } from "./combined-words.ts";
import { useCombinedAnswer } from "./useCombined.ts";

const ownApi = createCombinedApi();

interface SectionProps {
  site: string;
  timeZone: string;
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
  timeZone,
  item,
  api,
  refresh,
  selected,
  disabled,
  onGone,
  onEdit,
  onOpenOrder,
}: Omit<SectionProps, "items" | "api" | "refresh"> & {
  item: ReportCombination;
  api: CombinedApi;
  refresh: string;
  onGone: () => void;
}) {
  const { retry, ...now } = useCombinedAnswer(site, item, api, refresh);
  const gone = now.problem === "gone";
  useEffect(() => {
    if (gone) onGone();
  }, [gone, onGone]);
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
        timeZone={timeZone}
        onRetry={retry}
        onOpenOrder={onOpenOrder}
      />
    </article>
  );
}

/**
 * A report's combined records, each read with the viewer's own access. When
 * one finds that access has ended, every other one checks again.
 */
export function CombinedSection({
  site,
  items,
  api = ownApi,
  refresh = "",
  ...props
}: SectionProps) {
  const reading = `${site}:${refresh}`;
  const [goneAt, setGoneAt] = useState<string | null>(null);
  const onGone = useCallback(() => setGoneAt(reading), [reading]);
  if (items.length === 0) return null;
  return (
    <section
      className="rc-section"
      aria-label={t("web.report-combined.heading")}
    >
      <h2 className="hum-type-title-section">
        {t("web.report-combined.heading")}
      </h2>
      <p className="rb-note">{t("web.report-combined.independent")}</p>
      {items.map((item) => (
        <CombinedCard
          key={`${site}:${item.id}`}
          {...props}
          site={site}
          item={item}
          api={api}
          refresh={goneAt === reading ? `${reading}:gone` : reading}
          onGone={onGone}
        />
      ))}
    </section>
  );
}
