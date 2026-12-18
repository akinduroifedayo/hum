import { t } from "@hum/i18n/mobile";
import {
  type PurchaseApprovalDraft,
  type PurchaseApprovalSettings,
  parsePurchaseApprovalSettings,
  purchaseApprovalDraft,
  purchaseApprovalInput,
  purchaseApprovalSettingsPath,
  purchaseCopy as words,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, ScrollView, StyleSheet, Switch, View } from "react-native";
import { apiCaller } from "../auth/api.ts";
import { Field, PrimaryButton } from "../auth/ui";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset } from "../shell/frame";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { ScreenBar } from "../sites/ui";
import { PurchaseChoice } from "./PurchaseFixtureScreen.tsx";

export function PurchaseApprovalSettingsScreen({
  server,
  token,
  site,
  online,
  onClose,
}: {
  server: string;
  token: string;
  site: { id: string; name: string };
  online: boolean;
  onClose: () => void;
}) {
  const { colors, platform } = useShell();
  const bottom = useBottomInset();
  const call = useMemo(
    () =>
      apiCaller(server, (body) =>
        body &&
        typeof body === "object" &&
        "error" in body &&
        typeof body.error === "string"
          ? body.error
          : null,
      ),
    [server],
  );
  const path = purchaseApprovalSettingsPath(site.id);
  const [view, setView] = useState<PurchaseApprovalSettings>();
  const [draft, setDraft] = useState<PurchaseApprovalDraft>();
  const [attempt, retry] = useState(0);
  const [problem, setProblem] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const loadedAttempt = useRef<number | null>(null);
  const input = view && draft ? purchaseApprovalInput(view, draft) : null;
  const dirty = Boolean(
    view &&
      draft &&
      JSON.stringify(purchaseApprovalDraft(view)) !== JSON.stringify(draft),
  );
  const close = () => {
    if (busy) return;
    if (!dirty) onClose();
    else
      Alert.alert(t("mobile.purchase-approval.leave"), undefined, [
        { text: words.cancel, style: "cancel" },
        { text: words.discard, style: "destructive", onPress: onClose },
      ]);
  };
  useBack(close);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (!online || loadedAttempt.current === attempt) return;
    const request = new AbortController();
    void call(
      path,
      { method: "GET", token, secret: true, signal: request.signal },
      parsePurchaseApprovalSettings,
    ).then((answer) => {
      if (request.signal.aborted) return;
      if (answer.kind === "ok") {
        loadedAttempt.current = attempt;
        setView(answer.value);
        setDraft(purchaseApprovalDraft(answer.value));
        setProblem("");
      } else {
        if (
          answer.kind === "refused" &&
          ["signed_out", "role_refused", "not_found"].includes(answer.error)
        ) {
          setView(undefined);
          setDraft(undefined);
        }
        setProblem(answer.kind === "refused" ? answer.error : "no_connection");
      }
    });
    return () => request.abort();
  }, [attempt, call, online, path, token]);

  async function save() {
    if (!online || !input || pending.current || problem === "version_changed")
      return;
    const request = new AbortController();
    pending.current = request;
    setBusy(true);
    setSaved(false);
    const answer = await call(
      path,
      {
        method: "PUT",
        token,
        secret: true,
        signal: request.signal,
        body: input,
      },
      parsePurchaseApprovalSettings,
    );
    if (request.signal.aborted) return;
    pending.current = null;
    setBusy(false);
    if (answer.kind === "ok") {
      setView(answer.value);
      setDraft(purchaseApprovalDraft(answer.value));
      setSaved(true);
      setProblem("");
    } else {
      if (
        answer.kind === "refused" &&
        ["signed_out", "role_refused", "not_found"].includes(answer.error)
      ) {
        setView(undefined);
        setDraft(undefined);
      }
      setProblem(answer.kind === "refused" ? answer.error : "no_connection");
    }
  }

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.canvas }]}>
      <ScreenBar
        kind="screen"
        title={t("mobile.purchase-approval.section")}
        back={{ label: words.back, onPress: close }}
      />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: spacing.md,
          gap: spacing.md,
          paddingBottom: bottom + spacing.lg,
        }}
      >
        <HumText
          accessibilityRole="header"
          type="title-page"
          color={colors.textPrimary}
        >
          {t("mobile.purchase-approval.title")}
        </HumText>
        <HumText type="body" color={colors.textSecondary}>
          {[site.name, view?.currency].filter(Boolean).join(" · ")}
        </HumText>
        {!online && (
          <HumText type="body" color={colors.textPrimary}>
            {words.live}
          </HumText>
        )}
        {problem && (
          <HumText
            accessibilityRole="alert"
            type="body"
            color={colors.textPrimary}
          >
            {problem === "version_changed"
              ? t("mobile.purchase-approval.stale")
              : ["role_refused", "not_found", "signed_out"].includes(problem)
                ? words.denied
                : words.conflict}
          </HumText>
        )}
        {problem && (!view || problem === "version_changed") && (
          <PrimaryButton
            label={
              problem === "version_changed"
                ? t("mobile.purchase-approval.reload")
                : words.retry
            }
            tone="secondary"
            disabled={!online}
            onPress={() => retry(attempt + 1)}
          />
        )}
        {view && draft && (
          <>
            <Press
              role="switch"
              label={t("mobile.purchase-approval.limits")}
              state={{ checked: draft.enabled, disabled: busy || !online }}
              onPress={
                busy || !online
                  ? undefined
                  : () => {
                      setDraft((current) =>
                        current
                          ? { ...current, enabled: !current.enabled }
                          : current,
                      );
                    }
              }
              style={[
                styles.switchRow,
                { minHeight: touchTarget[platform].size },
              ]}
            >
              <HumText
                type="row-title"
                color={colors.textPrimary}
                style={styles.switchLabel}
              >
                {t("mobile.purchase-approval.limits")}
              </HumText>
              <View
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <Switch
                  value={draft.enabled}
                  disabled={busy || !online}
                  trackColor={{
                    true: colors.textPrimary,
                    false: colors.hairlineStrong,
                  }}
                  thumbColor={colors.surface}
                  ios_backgroundColor={colors.hairlineStrong}
                />
              </View>
            </Press>
            {draft.enabled &&
              view.managers.map(({ id, name }) => (
                <View key={id} style={{ gap: spacing.sm }}>
                  <HumText type="row-title" color={colors.textPrimary}>
                    {name}
                  </HumText>
                  {(["request", "order"] as const).map((kind) => (
                    <Field
                      key={kind}
                      label={
                        kind === "request"
                          ? t("mobile.purchase-approval.request")
                          : t("mobile.purchase-approval.order")
                      }
                      keyboardType="decimal-pad"
                      editable={!busy && online}
                      value={draft.limits[id]?.[kind] ?? ""}
                      onChangeText={(value) =>
                        setDraft({
                          ...draft,
                          limits: {
                            ...draft.limits,
                            [id]: {
                              request: "",
                              order: "",
                              ...draft.limits[id],
                              [kind]: value,
                            },
                          },
                        })
                      }
                    />
                  ))}
                </View>
              ))}
            <HumText type="row-title" color={colors.textPrimary}>
              {words.escalation}
            </HumText>
            {draft.escalation &&
              !view.managers.some(({ id }) => id === draft.escalation) && (
                <HumText type="body" color={colors.textSecondary}>
                  {words.denied}
                </HumText>
              )}
            {[
              { id: "", name: t("mobile.purchase-approval.no-escalation") },
              ...view.managers,
            ].map(({ id, name }) => (
              <PurchaseChoice
                key={id}
                label={name}
                selected={draft.escalation === id}
                disabled={busy || !online}
                choose={() => setDraft({ ...draft, escalation: id })}
              />
            ))}
            {dirty && !input && (
              <HumText
                accessibilityRole="alert"
                type="body"
                color={colors.textPrimary}
              >
                {t("mobile.purchase-approval.invalid")}
              </HumText>
            )}
            {saved && (
              <HumText
                accessibilityRole="alert"
                type="body"
                color={colors.textPrimary}
              >
                {words.saved}
              </HumText>
            )}
            <PrimaryButton
              label={words.discard}
              tone="secondary"
              disabled={!dirty || busy}
              onPress={() => setDraft(purchaseApprovalDraft(view))}
            />
            <PrimaryButton
              label={t("mobile.purchase-approval.save")}
              loading={busy}
              disabled={
                !dirty || !online || !input || problem === "version_changed"
              }
              onPress={() => void save()}
            />
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  switchLabel: { flex: 1 },
});
