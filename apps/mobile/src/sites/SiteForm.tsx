import { type SiteDetails, type SiteField, siteProblem } from "@hum/session";
import { spacing } from "@hum/tokens";
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Alert,
  Keyboard,
  StyleSheet,
  type TextInputInstance,
  View,
} from "react-native";
import { firstRun } from "../auth/copy.ts";
import { choices, timeZoneLabel } from "../auth/first-run.ts";
import { Picker } from "../auth/Picker";
import {
  BusyForm,
  ChoiceField,
  Field,
  FieldGroup,
  Footnote,
  Note,
  useBackground,
} from "../auth/ui";
import type { BacklogLimitsApi } from "../backlog/api.ts";
import { SiteLimits, useSiteLimits } from "../backlog/SiteLimits";
import type { PmsApi } from "../pms/api.ts";
import { siteSaveSteps } from "../pms/model.ts";
import { SiteTolerance, useSiteTolerance } from "../pms/SiteTolerance";
import { useBack } from "../shell/back-handler.ts";
import { SheetScrollView } from "../shell/DetentSheet";
import { useBottomInset } from "../shell/frame";
import { KeyboardRoom } from "../shell/keyboard-room";
import { screenMargin } from "../shell/layout.ts";
import { useShell } from "../shell/ui";
import type { SitesApi } from "./api.ts";
import { showDiscardSheet } from "./ask-discard";
import { discard, refused, siteForm } from "./copy.ts";
import {
  closeAction,
  reduceSiteForm,
  type SiteFormState,
  saveRequest,
} from "./form.ts";
import { BarButton, NoConnectionBanner, ScreenBar } from "./ui";

export function SiteForm({
  start,
  api,
  connected,
  onUnreachable,
  siteName,
  onDone,
  onRefused,
  onLost,
  onClose,
  tolerance,
  backlogLimits,
  onSettingSaved,
}: {
  start: SiteFormState;
  api: SitesApi;
  connected: boolean;
  /** A save found no connection; the screen asks again until one returns. */
  onUnreachable: () => void;
  siteName: string;
  onDone: (site: SiteDetails | null) => void;
  onRefused: () => void;
  onLost: (error: "signed_out" | "session_ended") => void;
  onClose: () => void;
  /** The site's PM tolerance, for an existing site. */
  tolerance?: PmsApi;
  backlogLimits?: BacklogLimitsApi;
  /** The tolerance or the limits saved, before the site's details do. */
  onSettingSaved?: () => void;
}) {
  const { platform } = useShell();
  const bottomInset = useBottomInset();
  const background = useBackground();
  const ios = platform === "ios";
  const [state, dispatch] = useReducer(reduceSiteForm, start);
  const [picking, setPicking] = useState<"time_zone" | "currency" | null>(null);
  /** The tolerance or the limits saved while this form stayed open. */
  const [settingsSaved, setSettingsSaved] = useState(false);
  const codeRef = useRef<TextInputInstance>(null);
  const isNew = state.id === null;
  const { values, status, problem } = state;
  const siteTolerance = useSiteTolerance(
    isNew ? undefined : tolerance,
    connected,
  );
  const siteLimits = useSiteLimits(
    isNew ? undefined : backlogLimits,
    connected,
  );
  const saving =
    status.kind === "saving" || siteTolerance.busy || siteLimits.busy;

  const timeZones = useMemo(
    () => choices("timeZone", values.time_zone),
    [values.time_zone],
  );
  const currencies = useMemo(
    () => choices("currency", values.currency),
    [values.currency],
  );

  const callbacks = useRef({ onDone, onLost, onRefused, onUnreachable });
  callbacks.current = { onDone, onLost, onRefused, onUnreachable };

  useEffect(() => {
    if (status.kind !== "saving") return;
    const request = saveRequest(state);
    (request.kind === "create"
      ? api.create(request.site)
      : api.update(request.id, request.changes)
    ).then((answer) => dispatch({ type: "answered", answer }));
  }, [status.kind, api, state]);

  useEffect(() => {
    const on = callbacks.current;
    switch (status.kind) {
      case "done":
        return on.onDone(status.site);
      case "ended":
        return on.onLost(status.error);
      case "unreachable":
        return on.onUnreachable();
      case "refused":
        Alert.alert(
          refused.title,
          refused.body(siteName, isNew ? refused.addSites : refused.editSite),
          [{ text: refused.ok, onPress: () => callbacks.current.onRefused() }],
          { cancelable: false },
        );
    }
  }, [status, siteName, isNew]);

  useEffect(() => {
    if (problem) AccessibilityInfo.announceForAccessibility(problem.text);
  }, [problem]);

  const action = closeAction(state);
  const discardMessage = discard.body(isNew ? null : state.initial.name);
  const settingsDirty = siteTolerance.dirty || siteLimits.dirty;
  const partlySaved =
    settingsSaved && !saving && (action === "ask" || settingsDirty);
  const close = useCallback(() => {
    if (action === "wait" || saving) return;
    if (action === "close" && !settingsDirty) return onClose();
    Keyboard.dismiss();
    showDiscardSheet(discardMessage, onClose);
  }, [action, saving, settingsDirty, discardMessage, onClose]);
  useBack(close);
  const save = async () => {
    if (saving) return;
    const siteValid = siteProblem(values) === null;
    const steps = siteSaveSteps(siteValid, siteTolerance.edit);
    if (steps.kind === "invalid" || !siteLimits.valid) {
      siteTolerance.attempt();
      siteLimits.attempt();
      if (!siteValid) dispatch({ type: "save" });
      return;
    }
    if (steps.share !== null) {
      const result = await siteTolerance.save(steps.share);
      if (result === "failed") return;
      if (result !== "saved") return onLost(result);
      setSettingsSaved(true);
      onSettingSaved?.();
    }
    if (siteLimits.dirty) {
      const result = await siteLimits.save();
      if (result === "failed") return;
      if (result !== "saved") return onLost(result);
      setSettingsSaved(true);
      onSettingSaved?.();
    }
    dispatch({ type: "save" });
  };
  const set = (field: SiteField) => (value: string) =>
    dispatch({ type: "typed", field, value });
  const errorFor = (field: SiteField) =>
    problem?.field === field ? problem.text : undefined;
  const title = isNew ? siteForm.newTitle : siteForm.editTitle;
  const saveButton = (
    <BarButton
      label={siteForm.save}
      strong
      link
      align="end"
      disabled={!connected || saving}
      onPress={save}
    />
  );

  const nameField = (
    <Field
      label={siteForm.name}
      value={values.name}
      placeholder={
        ios ? siteForm.nameInlinePlaceholder : siteForm.namePlaceholder
      }
      onChangeText={set("name")}
      error={errorFor("name")}
      autoCapitalize="words"
      autoFocus={isNew}
      returnKeyType="next"
      submitBehavior="submit"
      onSubmitEditing={() => codeRef.current?.focus()}
    />
  );
  const codeField = (
    <Field
      ref={codeRef}
      label={siteForm.code}
      value={values.code}
      placeholder={siteForm.codePlaceholder}
      onChangeText={set("code")}
      error={errorFor("code")}
      help={siteForm.codeHelp}
      mono
      autoCapitalize="characters"
      autoCorrect={false}
      maxLength={4}
      returnKeyType="done"
    />
  );

  return (
    <View
      accessibilityViewIsModal
      onAccessibilityEscape={close}
      style={[StyleSheet.absoluteFill, { backgroundColor: background }]}
    >
      <ScreenBar
        kind="sheet"
        title={title}
        dismiss={{
          cancel: siteForm.cancel,
          close: siteForm.close,
          onPress: close,
        }}
        trailing={saveButton}
      />
      {connected ? null : <NoConnectionBanner />}
      <KeyboardRoom>
        <BusyForm value={saving}>
          <SheetScrollView
            keyboardDismissMode={ios ? "interactive" : "on-drag"}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[
              styles.body,
              { paddingBottom: bottomInset + spacing["2xl"] },
            ]}
          >
            {status.kind === "failed" ? (
              <Note tone="redline" icon="alert" body={siteForm.failed} />
            ) : null}
            {partlySaved ? (
              <Note tone="neutral" icon="info" body={siteForm.partlySaved} />
            ) : null}
            {ios ? (
              <>
                <FieldGroup>{nameField}</FieldGroup>
                <FieldGroup>{codeField}</FieldGroup>
              </>
            ) : (
              <FieldGroup>
                {nameField}
                {codeField}
              </FieldGroup>
            )}
            <FieldGroup>
              <ChoiceField
                label={siteForm.timeZone}
                value={
                  values.time_zone
                    ? timeZoneLabel(values.time_zone)
                    : firstRun.choose
                }
                error={errorFor("time_zone")}
                onPress={() => setPicking("time_zone")}
              />
              <ChoiceField
                label={siteForm.currency}
                value={
                  values.currency
                    ? firstRun.currencyValue(values.currency)
                    : firstRun.choose
                }
                error={errorFor("currency")}
                onPress={() => setPicking("currency")}
              />
            </FieldGroup>
            {isNew ? <Footnote>{siteForm.adminNote}</Footnote> : null}
            <SiteTolerance tolerance={siteTolerance} />
            <SiteLimits limits={siteLimits} />
          </SheetScrollView>
        </BusyForm>
      </KeyboardRoom>
      <Picker
        visible={picking !== null}
        title={picking === "currency" ? siteForm.currency : siteForm.timeZone}
        options={picking === "currency" ? currencies : timeZones}
        selected={picking === "currency" ? values.currency : values.time_zone}
        labelOf={
          picking === "currency" ? firstRun.currencyValue : timeZoneLabel
        }
        onPick={(value) => {
          if (picking === "currency") set("currency")(value.toUpperCase());
          else set("time_zone")(value);
          setPicking(null);
        }}
        onClose={() => setPicking(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: spacing.xl,
    paddingTop: spacing.xl,
    paddingHorizontal: screenMargin,
  },
});
