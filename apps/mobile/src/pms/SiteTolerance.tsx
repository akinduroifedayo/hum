import { pmPercent } from "@hum/session";
import { useEffect, useState } from "react";
import { Field, FieldGroup } from "../auth/ui";
import type { PmsApi } from "./api.ts";
import { pmCopy } from "./copy.ts";
import { pmSaveFailure, siteToleranceEdit } from "./model.ts";

type Lost = "signed_out" | "session_ended";

/**
 * The site's default PM tolerance in `Site settings` (#518). The site form's
 * header Save sends it with the site's details. A site whose tolerance Hum
 * doesn't answer for (no PMs there, or no connection) shows nothing.
 */
export function useSiteTolerance(api: PmsApi | undefined, connected: boolean) {
  const [saved, setSaved] = useState<number | null>(null);
  const [typed, setTyped] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (!api || !connected || saved !== null) return;
    let live = true;
    api.readTolerance().then((answer) => {
      if (!live || answer.kind !== "ok") return;
      setSaved(answer.value);
      setTyped(String(pmPercent(answer.value)));
    });
    return () => {
      live = false;
    };
  }, [api, connected, saved]);

  const edit = saved === null ? null : siteToleranceEdit(typed, saved);

  const save = async (share: number): Promise<"saved" | "failed" | Lost> => {
    if (!api) return "failed";
    setBusy(true);
    setFailure(null);
    const answer = await api.saveTolerance(share);
    setBusy(false);
    if (answer.kind === "ok") {
      setSaved(answer.value);
      setTyped(String(pmPercent(answer.value)));
      setAttempted(false);
      return "saved";
    }
    const failed = pmSaveFailure(answer);
    if (failed.kind === "signed_out" && answer.kind === "refused")
      return answer.error.error === "session_ended"
        ? "session_ended"
        : "signed_out";
    setFailure(
      failed.kind === "field"
        ? pmCopy.problems.share_out_of_range
        : failed.kind === "not_allowed"
          ? pmCopy.siteToleranceRefused
          : failed.kind === "unreachable"
            ? pmCopy.siteToleranceUnreachable
            : pmCopy.siteToleranceFailed,
    );
    return "failed";
  };

  return {
    edit,
    typed,
    busy,
    dirty: edit?.changed ?? false,
    error:
      failure ??
      (attempted && edit?.share === null
        ? pmCopy.problems.share_out_of_range
        : undefined),
    type: (value: string) => {
      setTyped(value);
      setFailure(null);
    },
    attempt: () => setAttempted(true),
    save,
  };
}

export function SiteTolerance({
  tolerance,
}: {
  tolerance: ReturnType<typeof useSiteTolerance>;
}) {
  if (!tolerance.edit) return null;
  return (
    <FieldGroup>
      <Field
        label={pmCopy.siteTolerance}
        value={tolerance.typed}
        onChangeText={tolerance.type}
        keyboardType="decimal-pad"
        editable={!tolerance.busy}
        error={tolerance.error}
        help={pmCopy.siteToleranceHelp}
      />
    </FieldGroup>
  );
}
