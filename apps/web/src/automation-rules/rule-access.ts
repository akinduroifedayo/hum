import type { AutomationRulesView } from "@hum/session";
import { useCallback, useEffect, useRef, useState } from "react";
import { lostRuleAccess } from "../automation-rule-draft-model.ts";
import type { DraftRefused } from "../automation-rules-api.ts";

/**
 * Whether the person may still build rules here. The app's own access can be
 * behind, so an answer that refuses the role, or a list without the choices
 * only a builder is sent, counts at once, and `onRefused` has the app look again.
 */
export function useRuleAccess(builds: boolean, onRefused: () => void) {
  const [refused, setRefused] = useState<"role" | "list" | null>(null);
  const tell = useRef(onRefused);
  tell.current = onRefused;
  // The app knows by now, and says so when the role comes back.
  useEffect(() => {
    if (!builds) setRefused(null);
  }, [builds]);
  return {
    mayBuild: builds && !refused,
    refusal: useCallback((error: DraftRefused) => {
      if (error.error === "role_refused") setRefused("role");
      if (lostRuleAccess(error)) tell.current();
    }, []),
    /** The list as just read, which only a builder gets with its choices. */
    listed: useCallback(({ choices }: AutomationRulesView) => {
      // A list may have been sent before an explicit refusal.
      setRefused((was) => (was === "role" ? was : choices ? null : "list"));
      if (!choices) tell.current();
    }, []),
  };
}
