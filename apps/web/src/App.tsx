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
      <h1>Hum</h1>
      <dl>
        <dt>Server</dt>
        <dd>{summary.server}</dd>
        <dt>Database</dt>
        <dd>{summary.database}</dd>
      </dl>
      <p>{summary.message}</p>
      <button
        type="button"
        onClick={check}
        disabled={state.status === "checking"}
      >
        Re-check
      </button>
    </main>
  );
}
