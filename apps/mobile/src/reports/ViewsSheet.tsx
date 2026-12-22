import {
  type BacklogView,
  backlogViewSettings,
  MAX_SAVED_VIEW_NAME,
  openSavedBacklogView,
  type SavedBacklogView,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import {
  FormSheet,
  InfoRow,
  Section,
  SkeletonRows,
  WideButton,
} from "../asset-types/ui";
import type { Answer } from "../auth/api.ts";
import { newDeviceId } from "../auth/device-id.ts";
import { Field, FieldGroup, Note } from "../auth/ui";
import type { BacklogError } from "../backlog/api.ts";
import type { BacklogViewsApi } from "../backlog/views-api.ts";
import { LoadFailed } from "../pm-compliance/PmComplianceScreens";
import { readStatus } from "../pms/contents.ts";
import { viewsCopy } from "./overview-copy.ts";

export function ViewsSheet({
  api,
  view,
  onOpen,
  onClose,
  onLost,
}: {
  api: BacklogViewsApi;
  view: BacklogView;
  onOpen: (view: BacklogView) => void;
  onClose: () => void;
  onLost: (error: "signed_out" | "session_ended") => void;
}) {
  const [views, setViews] = useState<SavedBacklogView[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingViewId, setPendingViewId] = useState(() => newDeviceId());
  const shown = useRef(true);
  const lost = useRef(onLost);
  lost.current = onLost;

  const ended = useCallback((answer: Answer<unknown, BacklogError>) => {
    if (answer.kind !== "refused" || readStatus(answer) !== "signed_out")
      return false;
    lost.current(
      answer.error.error === "session_ended" ? "session_ended" : "signed_out",
    );
    return true;
  }, []);
  const load = useCallback(async () => {
    if (!shown.current) return;
    setFailed(false);
    const answer = await api.list();
    if (!shown.current || ended(answer)) return;
    if (answer.kind === "ok") setViews(answer.value);
    else setFailed(true);
  }, [api, ended]);
  useEffect(() => {
    shown.current = true;
    void load();
    return () => {
      shown.current = false;
    };
  }, [load]);

  const save = async () => {
    if (!shown.current) return;
    const typed = name.trim();
    if (typed === "") {
      setNameError(viewsCopy.nameNeeded);
      return;
    }
    setBusy(true);
    setProblem(null);
    const answer = await api.save(pendingViewId, {
      revision: 0,
      name: typed,
      settings: backlogViewSettings(view),
    });
    if (!shown.current || ended(answer)) return;
    setBusy(false);
    if (answer.kind === "ok") {
      const saved = answer.value;
      setViews((was) =>
        was?.some(({ id }) => id === saved.id)
          ? was.map((each) => (each.id === saved.id ? saved : each))
          : [...(was ?? []), saved],
      );
      setName("");
      setPendingViewId(newDeviceId());
    } else if (
      answer.kind === "refused" &&
      answer.error.error === "backlog_view_name_taken"
    )
      setNameError(viewsCopy.nameTaken);
    else {
      setProblem(viewsCopy.saveFailed);
      void load();
    }
  };

  const remove = async ({ id }: SavedBacklogView) => {
    if (!shown.current) return;
    setProblem(null);
    const answer = await api.remove(id);
    if (!shown.current || ended(answer)) return;
    if (answer.kind === "ok")
      setViews((was) => was?.filter((each) => each.id !== id) ?? null);
    else setProblem(viewsCopy.deleteFailed);
  };
  const confirmRemove = (saved: SavedBacklogView) =>
    Alert.alert(viewsCopy.deleteTitle(saved.name), viewsCopy.deleteBody, [
      { text: viewsCopy.cancel, style: "cancel" },
      {
        text: viewsCopy.deleteConfirm,
        style: "destructive",
        onPress: () => void remove(saved),
      },
    ]);

  return (
    <FormSheet
      title={viewsCopy.title}
      dismiss={{ label: viewsCopy.close }}
      onClose={onClose}
      androidSystemInsets
    >
      {problem ? <Note tone="redline" icon="alert" body={problem} /> : null}
      {views ? (
        <Section foot={viewsCopy.scope} bare>
          {views.length === 0 ? (
            <InfoRow plain label={viewsCopy.none} />
          ) : (
            views.map((saved) => (
              <InfoRow
                key={saved.id}
                label={saved.name}
                onPress={() => {
                  onOpen(openSavedBacklogView(saved));
                  onClose();
                }}
                menu={{
                  label: viewsCopy.delete(saved.name),
                  onPress: () => confirmRemove(saved),
                }}
              />
            ))
          )}
        </Section>
      ) : failed ? (
        <LoadFailed
          title={viewsCopy.failed}
          body={viewsCopy.failedBody}
          onRetry={() => void load()}
        />
      ) : (
        <SkeletonRows rows={3} />
      )}
      {views ? (
        <View style={styles.save}>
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
              help={viewsCopy.saves}
              autoCapitalize="sentences"
              returnKeyType="done"
              stacked
            />
          </FieldGroup>
          <WideButton
            label={viewsCopy.save}
            busy={busy}
            onPress={() => void save()}
          />
        </View>
      ) : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  save: { gap: spacing.md },
});
