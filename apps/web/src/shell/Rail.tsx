import { useId, useState } from "react";
import { copy } from "../shell-model.ts";

type Tab = "details" | "activity";

export function Rail({ activityCount }: { activityCount: number }) {
  const [tab, setTab] = useState<Tab>("details");
  const panelId = useId();
  const tabs: { id: Tab; label: string }[] = [
    { id: "details", label: copy.details },
    { id: "activity", label: copy.activity(activityCount) },
  ];

  return (
    <aside className="shell-rail" aria-label={copy.railLabel}>
      <div className="rail-head">
        <fieldset
          className="hum-segmented rail-tabs"
          aria-label={copy.railTabs}
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={tab === t.id}
              aria-controls={panelId}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </fieldset>
      </div>
      <div className="rail-body" id={panelId}>
        {tab === "details" ? (
          <>
            <div className="rail-intro">
              <h2 className="rail-title">{copy.noAssetSelected}</h2>
              <p className="hum-type-body rail-help">
                {copy.noAssetSelectedHelp}
              </p>
            </div>
            <dl className="rail-rows">
              {copy.railRows.map((label) => (
                <div key={label} className="rail-row">
                  <dt>{label}</dt>
                  <dd>{copy.emptyValue}</dd>
                </div>
              ))}
            </dl>
          </>
        ) : (
          <p className="rail-title">{copy.noActivity}</p>
        )}
      </div>
    </aside>
  );
}
