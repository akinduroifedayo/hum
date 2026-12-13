import { pmPercent } from "@hum/session";
import { useEffect, useState } from "react";
import { Field, FieldGroup, Footnote, Note, TextButton } from "../auth/ui";
import type { PmsApi } from "./api.ts";
import { pmCopy } from "./copy.ts";
import { pmSaveFailure, siteToleranceEdit } from "./model.ts";

/**
 * The site's default PM tolerance in `Site settings` (#518). It saves on its
 * own, apart from the site's details. A site whose tolerance Hum doesn't
 * answer for (no PMs there, or no connection) shows nothing.
 */
export function SiteTolerance({
  api,
  connected,
  onDirty,
  onLost,
}: {
  api: PmsApi;
  connected: boolean;
  onDirty: (dirty: boolean) => void;
  onLost: (error: "signed_out" | "session_ended") => void;
}) {
  const [saved, setSaved] = useState<number | null>(null);
  const [typed, setTyped] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!connected || saved !== null) return;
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
  const dirty = edit?.changed ?? false;
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  if (!edit) return null;

  const save = async () => {
    setAttempted(true);
    if (edit.share === null || busy) return;
    setBusy(true);
    setFailure(null);
    const answer = await api.saveTolerance(edit.share);
    setBusy(false);
    if (answer.kind === "ok") {
      setSaved(answer.value);
      setTyped(String(pmPercent(answer.value)));
      setAttempted(false);
      setDone(true);
      return;
    }
    const failed = pmSaveFailure(answer);
    if (failed.kind === "signed_out" && answer.kind === "refused")
      return onLost(
        answer.error.error === "session_ended" ? "session_ended" : "signed_out",
      );
    setFailure(
      failed.kind === "field"
        ? pmCopy.problems.share_out_of_range
        : failed.kind === "not_allowed"
          ? pmCopy.siteToleranceRefused
          : failed.kind === "unreachable"
            ? pmCopy.siteToleranceUnreachable
            : pmCopy.siteToleranceFailed,
    );
  };

  return (
    <>
      <FieldGroup>
        <Field
          label={pmCopy.siteTolerance}
          value={typed}
          onChangeText={(value) => {
            setTyped(value);
            setDone(false);
          }}
          keyboardType="decimal-pad"
          editable={!busy}
          error={
            attempted && edit.share === null
              ? pmCopy.problems.share_out_of_range
              : undefined
          }
          help={pmCopy.siteToleranceHelp}
        />
      </FieldGroup>
      {failure ? <Note tone="redline" icon="alert" body={failure} /> : null}
      {done ? <Footnote>{pmCopy.siteToleranceSaved}</Footnote> : null}
      {dirty && connected ? (
        <TextButton
          label={pmCopy.siteToleranceSave}
          align="start"
          onPress={save}
        />
      ) : null}
    </>
  );
}
