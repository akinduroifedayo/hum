import {
  MAX_SAVED_VIEW_NAME,
  type PmComplianceViewSettings,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { FormSheet } from "../asset-types/ui";
import { newDeviceId } from "../auth/device-id.ts";
import { Field, FieldGroup, Note } from "../auth/ui";
import { readStatus } from "../pms/contents.ts";
import { viewsCopy } from "../reports/overview-copy.ts";
import { useLeaveForm, useSentDraft } from "../sites/leave-form.ts";
import { complianceCopy } from "./copy.ts";
import type { ComplianceViewsApi } from "./views-api.ts";

export interface SaveViewSheetProps {
  views: {
    api: Pick<ComplianceViewsApi, "save">;
    onSaved: (name: string) => void;
    onLost: (error: "signed_out" | "session_ended") => void;
  };
  settings: PmComplianceViewSettings;
  onClose: () => void;
}

export function SaveViewSheet({
  views,
  settings,
  onClose,
}: SaveViewSheetProps) {
  const [name, setName] = useState("");
  const { changed, sent, setSent } = useSentDraft(name);
  const [nameError, setNameError] = useState<string | undefined>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  // A save whose answer was lost keeps its id, so trying again can't add two.
  const id = useRef<string | null>(null);
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);

  const save = async () => {
    const typed = name.trim();
    if (typed === "") {
      setNameError(viewsCopy.nameNeeded);
      return;
    }
    id.current ??= newDeviceId();
    setBusy(true);
    setFailed(false);
    const answer = await views.api.save(id.current, {
      revision: 0,
      name: typed,
      settings,
    });
    if (answer.kind === "ok") views.onSaved(answer.value.name);
    if (!shown.current) return;
    if (answer.kind === "ok") {
      onClose();
      return;
    }
    if (answer.kind === "refused" && readStatus(answer) === "signed_out") {
      views.onLost(
        answer.error.error === "session_ended" ? "session_ended" : "signed_out",
      );
      return;
    }
    setBusy(false);
    if (
      answer.kind === "refused" &&
      answer.error.error === "pm_compliance_view_name_taken"
    ) {
      setNameError(viewsCopy.nameTaken);
      return;
    }
    if (answer.kind === "refused") id.current = null;
    else setSent(name);
    setFailed(true);
  };

  const leaveForm = useLeaveForm(!busy && changed, sent);
  const close = () => leaveForm(onClose);

  return (
    <FormSheet
      title={complianceCopy.saveView}
      confirm={{
        label: complianceCopy.save,
        disabled: false,
        busy,
        onPress: () => void save(),
      }}
      onClose={close}
    >
      {failed ? (
        <Note tone="redline" icon="alert" body={viewsCopy.saveFailed} />
      ) : null}
      <FieldGroup>
        <Field
          label={viewsCopy.name}
          value={name}
          onChangeText={(text) => {
            setName(text);
            setNameError(undefined);
          }}
          maxLength={MAX_SAVED_VIEW_NAME}
          error={nameError}
          help={[viewsCopy.scope, complianceCopy.saves].join(" ")}
          autoCapitalize="sentences"
          returnKeyType="done"
        />
      </FieldGroup>
    </FormSheet>
  );
}
