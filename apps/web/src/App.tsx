import { t } from "@hum/i18n/web";
import { useCallback, useEffect, useState } from "react";
import { fetchHealth, type HealthState, summarizeHealth } from "./health.ts";

export function App() {
  const [state, setState] = useState<HealthState>({ status: "checking" });

  const check = useCallback(() => {
    setState({ status: "checking" });
    fetchHealth().then(setState);
  }, []);

  useEffect(check, [check]);

  const summary = summarizeHealth(state);

  return (
    <main
      style={{
        fontFamily: "system-ui, sans-serif",
        maxWidth: 480,
        margin: "4rem auto",
        padding: "0 1rem",
      }}
    >
      <h1>{t("web.App.App")}</h1>
      <dl>
        <dt>{t("web.App.App.2")}</dt>
        <dd>{summary.server}</dd>
        <dt>{t("web.App.App.3")}</dt>
        <dd>{summary.database}</dd>
      </dl>
      <p>{summary.message}</p>
      <button
        type="button"
        onClick={check}
        disabled={state.status === "checking"}
      >
        {t("web.App.App.4")}
      </button>
    </main>
  );
}
