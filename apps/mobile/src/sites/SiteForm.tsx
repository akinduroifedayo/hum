import type { SiteDetails, SiteField } from "@hum/session";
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
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  type TextInputInstance,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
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
import { useShell } from "../shell/ui";
import type { SitesApi } from "./api.ts";
import { refused, siteForm } from "./copy.ts";
import { reduceSiteForm, type SiteFormState, saveRequest } from "./form.ts";
import {
  BarButton,
  BarIcon,
  NoConnectionBanner,
  ScreenBar,
  useBack,
} from "./ui";

/**
 * New site and Edit site, full-screen (DESIGN.md "Site form"). Save sits in
 * the header and needs a connection (Foundation rule 6).
 */
export function SiteForm({
  start,
  api,
  connected,
  siteName,
  onDone,
  onRefused,
  onLost,
  onClose,
}: {
  start: SiteFormState;
  api: SitesApi;
  connected: boolean;
  /** The current site, for the refused message. */
  siteName: string;
  onDone: (site: SiteDetails | null) => void;
  /** After the plain message of Foundation rule 10: the list reloads. */
  onRefused: () => void;
  onLost: (error: "signed_out" | "session_ended") => void;
  onClose: () => void;
}) {
  const { platform } = useShell();
  const insets = useSafeAreaInsets();
  const background = useBackground();
  const ios = platform === "ios";
  const [state, dispatch] = useReducer(reduceSiteForm, start);
  const [picking, setPicking] = useState<"time_zone" | "currency" | null>(null);
  const codeRef = useRef<TextInputInstance>(null);
  const isNew = state.id === null;
  const { values, status, problem } = state;
  /** A save that got no answer shows the banner but may be tried again. */
  const banner = !connected || status.kind === "unreachable";
  const saving = status.kind === "saving";

  const timeZones = useMemo(
    () => choices("timeZone", values.time_zone),
    [values.time_zone],
  );
  const currencies = useMemo(
    () => choices("currency", values.currency),
    [values.currency],
  );

  const callbacks = useRef({ onDone, onLost, onRefused });
  callbacks.current = { onDone, onLost, onRefused };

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

  useBack(onClose);
  const save = useCallback(() => dispatch({ type: "save" }), []);
  const set = (field: SiteField) => (value: string) =>
    dispatch({ type: "typed", field, value });
  const errorFor = (field: SiteField) =>
    problem?.field === field ? problem.text : undefined;
  const title = isNew ? siteForm.newTitle : siteForm.editTitle;
  const saveButton = (
    <BarButton
      label={siteForm.save}
      strong
      align="end"
      disabled={!connected || saving}
      onPress={save}
    />
  );

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <ScreenBar
        title={title}
        leading={
          ios ? (
            <BarButton label={siteForm.cancel} onPress={onClose} />
          ) : (
            <BarIcon label={siteForm.close} icon="close" onPress={onClose} />
          )
        }
        trailing={saveButton}
      />
      {banner ? <NoConnectionBanner /> : null}
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <BusyForm value={saving}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[
              styles.body,
              {
                paddingHorizontal: spacing.lg,
                paddingBottom: insets.bottom + spacing["2xl"],
              },
            ]}
          >
            {status.kind === "failed" ? (
              <Note tone="redline" icon="alert" body={siteForm.failed} />
            ) : null}
            <FieldGroup>
              <Field
                label={siteForm.name}
                value={values.name}
                placeholder={
                  ios
                    ? siteForm.nameInlinePlaceholder
                    : siteForm.namePlaceholder
                }
                onChangeText={set("name")}
                error={errorFor("name")}
                autoCapitalize="words"
                autoFocus={isNew}
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => codeRef.current?.focus()}
              />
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
            </FieldGroup>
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
          </ScrollView>
        </BusyForm>
      </KeyboardAvoidingView>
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
  fill: { flex: 1 },
  body: { gap: spacing.xl, paddingTop: spacing.xl },
});
