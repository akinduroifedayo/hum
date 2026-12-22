import {
  BACKLOG_MEASURES,
  type BacklogLimits,
  type BacklogMeasure,
  backlogLimitProblemText,
  backlogLimitsCopy,
} from "@hum/session";
import { useEffect, useState } from "react";
import { Field, FieldGroup, Note, TextButton } from "../auth/ui";
import { loadError } from "../sites/copy.ts";
import type { BacklogLimitsApi } from "./api.ts";
import {
  limitEdits,
  limitShown,
  limitsFailure,
  type TypedLimits,
} from "./limits.ts";

type Lost = "signed_out" | "session_ended";

export function useSiteLimits(
  api: BacklogLimitsApi | undefined,
  connected: boolean,
) {
  const [saved, setSaved] = useState<BacklogLimits | null>(null);
  const [typed, setTyped] = useState<TypedLimits>({});
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    void attempt;
    if (!api || !connected || saved !== null) return;
    let live = true;
    setLoadFailed(false);
    api.read().then((answer) => {
      if (!live) return;
      if (answer.kind === "ok") setSaved(answer.value);
      else setLoadFailed(true);
    });
    return () => {
      live = false;
    };
  }, [api, connected, saved, attempt]);

  const edits = saved && limitEdits(typed, saved);

  const save = async (): Promise<"saved" | "failed" | Lost> => {
    if (!api || !edits?.valid) return "failed";
    setBusy(true);
    setFailure(null);
    const answer = await api.save(edits.changes);
    setBusy(false);
    if (answer.kind === "ok") {
      setSaved(answer.value);
      setTyped({});
      setAttempted(false);
      return "saved";
    }
    const failed = limitsFailure(answer);
    if (failed.kind === "lost") return failed.error;
    setFailure(failed.words);
    return "failed";
  };

  return {
    saved,
    busy,
    failure,
    loadFailed,
    dirty: edits?.dirty ?? false,
    valid: edits?.valid ?? true,
    shown: (measure: BacklogMeasure) =>
      saved ? limitShown(typed, saved, measure) : "",
    errorFor: (measure: BacklogMeasure) => {
      const problem = attempted ? edits?.problems[measure] : undefined;
      return problem && backlogLimitProblemText(measure, problem);
    },
    type: (measure: BacklogMeasure, value: string) => {
      setTyped((was) => ({ ...was, [measure]: value }));
      setFailure(null);
    },
    attempt: () => setAttempted(true),
    reload: () => setAttempt((n) => n + 1),
    save,
  };
}

export function SiteLimits({
  limits,
}: {
  limits: ReturnType<typeof useSiteLimits>;
}) {
  if (!limits.saved)
    return limits.loadFailed ? (
      <Note
        tone="redline"
        icon="alert"
        body={backlogLimitsCopy.loadFailed}
        action={
          <TextButton
            label={loadError.action}
            onPress={limits.reload}
            align="start"
          />
        }
      />
    ) : null;
  return (
    <>
      {limits.failure ? (
        <Note tone="redline" icon="alert" body={limits.failure} />
      ) : null}
      <FieldGroup>
        {BACKLOG_MEASURES.map((measure) => (
          <Field
            key={measure}
            label={backlogLimitsCopy.fields[measure].label}
            value={limits.shown(measure)}
            onChangeText={(value) => limits.type(measure, value)}
            keyboardType={measure === "count" ? "number-pad" : "decimal-pad"}
            editable={!limits.busy}
            error={limits.errorFor(measure)}
            help={backlogLimitsCopy.fields[measure].help}
          />
        ))}
      </FieldGroup>
    </>
  );
}
