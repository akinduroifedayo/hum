import type { AutomationRulesView } from "@hum/session";
import { useCallback, useEffect, useRef, useState } from "react";
import type { RulesRefused } from "../automation-rules-api.ts";

/**
 * Whether the person may still build rules here. The app's own access can be
 * behind, so an answer that refuses the role, or a list without the choices
 * only a builder is sent, counts at once, and `onRefused` has the app look again.
 */
export function useRuleAccess(builds: boolean, onRefused: () => void) {
  const [refused, setRefused] = useState(false);
  const tell = useRef(onRefused);
  tell.current = onRefused;
  // The app knows by now, and says so when the role comes back.
  useEffect(() => {
    if (!builds) setRefused(false);
  }, [builds]);
  return {
    mayBuild: builds && !refused,
    refusal: useCallback((error: RulesRefused) => {
      if (error.error === "role_refused") setRefused(true);
      if (
        error.error === "role_refused" ||
        (error.error === "server_error" && error.status === 401)
      )
        tell.current();
    }, []),
    /** The list as just read, which only a builder gets with its choices. */
    listed: useCallback(({ choices }: AutomationRulesView) => {
      setRefused(!choices);
      if (!choices) tell.current();
    }, []),
  };
}
