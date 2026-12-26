import { t } from "@hum/i18n/mobile";
import {
  notificationSettingsCopy,
  type PurchaseApprovalDraft,
  type PurchaseApprovalSettings,
  type PurchaseApprovalSettingsInput,
  parsePurchaseApprovalSettings,
  purchaseApprovalDraft,
  purchaseApprovalInput,
  purchaseApprovalSettingsPath,
  purchaseCopy as w,
} from "@hum/session";
import { phoneSizes, spacing } from "@hum/tokens";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, StyleSheet, Switch, View } from "react-native";
import { SkeletonRows } from "../asset-types/ui";
import { apiCaller } from "../auth/api.ts";
import { Field, FieldFrame, FieldPair, Note } from "../auth/ui";
import { switchLook } from "../primitives.ts";
import { ActionButton } from "../shell/action-button";
import { useBack } from "../shell/back-handler.ts";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { useLeaveForm } from "../sites/leave-form.ts";
import { ScreenBar } from "../sites/ui";
import { Panel } from "../work-orders/blocks";
import { PurchasePage } from "./PurchasePage.tsx";
import {
  PurchaseChoice,
  PurchaseLoadProblem,
  PurchaseWords,
} from "./PurchaseParts.tsx";
import { changeProblem } from "./purchase-look.ts";

/**
 * What stands in the way: the settings didn't load, this person may not see
 * them, they changed since, Hum refused them, nobody knows whether they were
 * saved, or they were read again and were not.
 */
type SettingsProblem =
  | "load"
  | "denied"
  | "stale"
  | "refused"
  | "unknown"
  | "notSaved";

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
  const { colors } = useShell();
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
  const [problem, setProblem] = useState<SettingsProblem | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const loadedAttempt = useRef<number | null>(null);
  // The save nobody knows the outcome of, until the settings are read again.
  const unsure = useRef<PurchaseApprovalSettingsInput | null>(null);
  const input = view && draft ? purchaseApprovalInput(view, draft) : null;
  const dirty = Boolean(
    view &&
      draft &&
      JSON.stringify(purchaseApprovalDraft(view)) !== JSON.stringify(draft),
  );
  // Its own Cancel asks in its own words; a pressed notification asks here.
  useLeaveForm(!busy && dirty, t("mobile.purchase-approval.title"));
  const close = () => {
    if (busy) return;
    if (!dirty) onClose();
    else
      Alert.alert(t("mobile.purchase-approval.leave"), undefined, [
        { text: w.cancel, style: "cancel" },
        { text: w.discard, style: "destructive", onPress: onClose },
      ]);
  };
  useBack(close);
  /** This person may not see or change them, so nothing of them stays. */
  const deny = () => {
    unsure.current = null;
    setView(undefined);
    setDraft(undefined);
    setProblem("denied");
  };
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
      if (answer.kind !== "ok") {
        if (denies(answer)) return deny();
        return setProblem(unsure.current ? "unknown" : "load");
      }
      loadedAttempt.current = attempt;
      const recorded = purchaseApprovalDraft(answer.value);
      const sent = unsure.current;
      unsure.current = null;
      if (sent) {
        const now = purchaseApprovalInput(answer.value, recorded);
        // As it was: the change was not saved, and what was typed is kept.
        if (answer.value.version === sent.version)
          return setProblem("notSaved");
        // Someone else's change. What was typed stays until it is discarded.
        if (!now || settingsSent(now) !== settingsSent(sent))
          return setProblem("stale");
        setSaved(true);
      }
      setView(answer.value);
      setDraft(recorded);
      setProblem(null);
    });
    return () => request.abort();
  }, [attempt, call, online, path, token]);

  // Nothing is sent on top of settings that have yet to be read again.
  const locked =
    busy ||
    !online ||
    problem === "stale" ||
    problem === "unknown" ||
    problem === "load";
  async function save() {
    if (locked || !input || pending.current) return;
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
      return setProblem(null);
    }
    if (denies(answer)) return deny();
    if (answer.kind === "refused")
      return setProblem(
        answer.error === "version_changed" ? "stale" : "refused",
      );
    unsure.current = input;
    setProblem("unknown");
  }

  const still = busy || !online || problem === "unknown";
  const note =
    problem === "stale"
      ? {
          body: t("mobile.purchase-approval.stale"),
          action: t("mobile.purchase-approval.reload"),
        }
      : problem === "unknown"
        ? { body: changeProblem("unreachable"), action: w.refresh }
        : problem === "refused"
          ? { body: t("mobile.purchases.draftRefused") }
          : problem === "notSaved"
            ? { body: t("mobile.purchases.notSaved") }
            : problem === "load"
              ? { body: t("mobile.purchases.settingsFailed"), action: w.retry }
              : null;
  return (
    <View style={StyleSheet.absoluteFill}>
      <PurchasePage
        top={
          <ScreenBar
            kind="screen"
            title={t("mobile.purchase-approval.section")}
            titleIsLabel
            back={{ label: notificationSettingsCopy.settings, onPress: close }}
          />
        }
        title={t("mobile.purchase-approval.title")}
        site={[site.name, view?.currency].filter(Boolean).join(" · ")}
        offline={online ? undefined : w.live}
        busy={busy}
        message={saved ? { text: w.saved } : null}
        notes={[dirty && !input ? t("mobile.purchase-approval.invalid") : null]}
        foot={
          view && note ? (
            <Note
              tone="redline"
              icon="alert"
              body={note.body}
              action={
                note.action ? (
                  <ActionButton
                    size="list"
                    label={note.action}
                    tone="secondary"
                    disabled={!online || busy}
                    onPress={() => retry(attempt + 1)}
                  />
                ) : undefined
              }
            />
          ) : null
        }
        actions={
          view
            ? [
                {
                  id: "discard",
                  label: w.discard,
                  disabled: !dirty || busy || problem === "unknown",
                  onPress: () => {
                    setDraft(purchaseApprovalDraft(view));
                    if (!locked) setProblem(null);
                  },
                },
                {
                  id: "save",
                  label: t("mobile.purchase-approval.save"),
                  filled: true,
                  disabled: !dirty || !input || locked,
                  busy,
                  onPress: () => void save(),
                },
              ]
            : []
        }
      >
        {view && draft ? (
          <>
            <Panel>
              <Press
                role="switch"
                label={t("mobile.purchase-approval.limits")}
                state={{ checked: draft.enabled, disabled: still }}
                onPress={
                  still
                    ? undefined
                    : () => setDraft({ ...draft, enabled: !draft.enabled })
                }
                style={styles.switchRow}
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
                    disabled={still}
                    {...switchLook(colors)}
                  />
                </View>
              </Press>
            </Panel>
            {draft.enabled &&
              view.managers.map(({ id, name }) => (
                <View key={id} style={styles.manager}>
                  <PurchaseWords strong>{name}</PurchaseWords>
                  <FieldPair>
                    {(["request", "order"] as const).map((kind) => {
                      const label =
                        kind === "request"
                          ? t("mobile.purchase-approval.request")
                          : t("mobile.purchase-approval.order");
                      return (
                        <Field
                          key={kind}
                          label={label}
                          spoken={`${name}, ${label}`}
                          keyboardType="decimal-pad"
                          editable={!still}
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
                      );
                    })}
                  </FieldPair>
                </View>
              ))}
            <FieldFrame label={w.escalation} named={false}>
              {draft.escalation &&
              !view.managers.some(({ id }) => id === draft.escalation) ? (
                <PurchaseWords>{w.denied}</PurchaseWords>
              ) : null}
              <Panel>
                {[
                  {
                    id: "",
                    name: t("mobile.purchase-approval.no-escalation"),
                  },
                  ...view.managers,
                ].map(({ id, name }) => (
                  <PurchaseChoice
                    key={id}
                    label={name}
                    selected={draft.escalation === id}
                    disabled={still}
                    choose={() => setDraft({ ...draft, escalation: id })}
                  />
                ))}
              </Panel>
            </FieldFrame>
          </>
        ) : !online ? null : problem ? (
          <PurchaseLoadProblem
            refused={problem === "denied"}
            title={t("mobile.purchases.settingsFailed")}
            retry={() => {
              setProblem(null);
              retry(attempt + 1);
            }}
          />
        ) : (
          <SkeletonRows
            rows={4}
            label={t("mobile.purchases.settingsLoading")}
          />
        )}
      </PurchasePage>
    </View>
  );
}

/** What a save sends, apart from the version it was made on. */
function settingsSent({ version: _, ...sent }: PurchaseApprovalSettingsInput) {
  return JSON.stringify(sent);
}

/** The errors that say this person has no access to the settings. */
function denies(answer: { kind: string; error?: string }): boolean {
  return (
    answer.kind === "refused" &&
    ["signed_out", "role_refused", "not_found"].includes(answer.error ?? "")
  );
}

const styles = StyleSheet.create({
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: touchTarget.android.size,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  switchLabel: { flex: 1 },
  manager: { gap: spacing.sm },
});
