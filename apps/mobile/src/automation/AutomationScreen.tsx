import { t } from "@hum/i18n/mobile";
import {
  type AutomationRule,
  type AutomationRulesView,
  parseAutomationRules,
  parseRulePreview,
  type RulePreviewView,
  type Site,
  siteClock,
  spokenText,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { SkeletonRows } from "../asset-types/ui";
import { apiCaller } from "../auth/api.ts";
import { Quiet } from "../parts/facts";
import { ActionButton } from "../shell/action-button";
import { useBack } from "../shell/back-handler.ts";
import { sheet, tabLabels } from "../shell/copy.ts";
import { SheetScrollView } from "../shell/DetentSheet";
import { useBottomInset } from "../shell/frame";
import { largeTextScale, screenMargin } from "../shell/layout.ts";
import { MessageCard } from "../shell/PhoneShell";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, LargeTitle, useShell } from "../shell/ui";
import { ScreenBar } from "../sites/ui";
import { Panel, PanelRow } from "../work-orders/blocks";
import { WeekDialog } from "../work-orders/WeekParts";
import {
  listedRules,
  resumeReview,
  ruleFacts,
  ruleSentence,
  ruleState,
} from "./model.ts";

function errorCode(body: unknown) {
  return body &&
    typeof body === "object" &&
    "error" in body &&
    typeof body.error === "string"
    ? body.error
    : null;
}

function accessLost(error: string) {
  return (
    error === "role_refused" ||
    error === "signed_out" ||
    error === "session_ended"
  );
}

/** What a rule's state says, in amber when it asks for a look. */
function StateLine({ amber, text }: { amber: boolean; text: string }) {
  const { colors, type } = useShell();
  return (
    <HumText
      type="body"
      text={type.rowMeta}
      color={amber ? colors.amberText : colors.textSecondary}
    >
      {text}
    </HumText>
  );
}

function RuleFacts({ rule, zone }: { rule: AutomationRule; zone: string }) {
  const { fontScale, colors, type } = useShell();
  return (
    <Panel>
      {ruleFacts(rule, zone).map(({ label, value }) => (
        <PanelRow key={label}>
          <View
            accessible
            accessibilityLabel={spokenText(`${label}, ${value}`)}
            style={[styles.fact, fontScale >= largeTextScale && styles.stacked]}
          >
            <HumText
              type="body-large"
              text={type.fact}
              color={colors.textPrimary}
            >
              {label}
            </HumText>
            <Quiet>{value}</Quiet>
          </View>
        </PanelRow>
      ))}
    </Panel>
  );
}

export function AutomationScreen({
  server,
  site,
  admin,
  token,
  online,
  openRule,
  onClose,
  onLost,
}: {
  server: string;
  site: Site;
  admin: boolean;
  token: string;
  online: boolean;
  /** The rule a pause notice names: it opens first, and Back leaves for the Inbox. */
  openRule?: string | undefined;
  onClose: () => void;
  onLost: (error: "signed_out" | "session_ended") => void;
}) {
  const { colors, type } = useShell();
  const bottom = useBottomInset();
  const call = useMemo(() => apiCaller(server, errorCode), [server]);
  const path = `/api/sites/${encodeURIComponent(site.id)}/automation-rules`;
  const zone = site.time_zone;
  const now = new Date();
  const [view, setView] = useState<AutomationRulesView & { at: Date }>();
  const [selected, select] = useState(openRule);
  const [attempt, retry] = useState(0);
  const [problem, setProblem] = useState<"failed" | "denied">();
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<{ preview?: RulePreviewView }>();
  const [message, say] = useState<string>();
  const active = useRef<AbortController | null>(null);
  const rule = view?.rules.find((r) => r.id === selected);
  const fromNotice = rule !== undefined && rule.id === openRule;
  const rows = view ? listedRules(view) : [];
  const pause = rule?.state.kind === "on";
  const off = rule?.state.kind === "new" || rule?.state.kind === "restored";
  const back = () => {
    if (busy) return;
    if (review) setReview(undefined);
    else if (rule && !fromNotice) {
      select(undefined);
      say(undefined);
    } else onClose();
  };
  useBack(back);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => say(undefined), 4000);
    return () => clearTimeout(timer);
  }, [message]);

  function deny(error: string) {
    setView(undefined);
    select(undefined);
    say(undefined);
    setProblem("denied");
    if (error === "signed_out" || error === "session_ended") onLost(error);
  }

  useLayoutEffect(() => {
    setView(undefined);
    select(openRule);
    say(undefined);
  }, [token, call, path, openRule]);

  useLayoutEffect(() => {
    setReview(undefined);
    setBusy(false);
    if (!online) return;
    const request = new AbortController();
    active.current = request;
    setProblem(undefined);
    setView(undefined);
    void call(
      path,
      { method: "GET", secret: true, token, signal: request.signal },
      parseAutomationRules,
    ).then((answer) => {
      if (request.signal.aborted) return;
      if (answer.kind === "ok") {
        setView({ ...answer.value, at: new Date() });
      } else if (
        answer.kind === "refused" &&
        (answer.error === "not_found" || accessLost(answer.error))
      )
        deny(answer.error);
      else setProblem("failed");
    });
    return () => {
      request.abort();
      active.current = null;
    };
  }, [call, path, token, online, attempt]);

  // A tap or confirmation belongs only to this rendering of the rule.
  const ready = useRef<{ rule: AutomationRule; review: typeof review } | null>(
    null,
  );
  useLayoutEffect(() => {
    ready.current = online && !busy && rule && !off ? { rule, review } : null;
    return () => {
      ready.current = null;
    };
  }, [online, busy, rule, off, review]);

  async function act() {
    const signal = active.current?.signal;
    if (
      !rule ||
      ready.current?.rule !== rule ||
      ready.current.review !== review ||
      !signal ||
      signal.aborted
    )
      return;
    ready.current = null;
    say(undefined);
    const preview = !pause && rule.needs_preview && !review;
    if (!review && !preview && rule.state.kind === "paused_by_hum") {
      setReview({});
      return;
    }
    setBusy(true);
    setReview(undefined);
    const init = { method: "POST", secret: true, token, signal } as const;
    const answer = preview
      ? await call(
          `${path}/preview`,
          {
            ...init,
            // Its key stands for what the rule does too, not only its matches.
            body: {
              id: rule.id,
              event: rule.event,
              conditions: rule.conditions,
              actions: rule.actions,
            },
          },
          parseRulePreview,
        )
      : await call(
          `${path}/${encodeURIComponent(rule.id)}/${pause ? "pause" : "switch-on"}`,
          {
            ...init,
            body: {
              version: rule.version,
              ...(review?.preview ? { preview_key: review.preview.key } : {}),
            },
          },
          parseAutomationRules,
        );
    if (signal.aborted) return;
    setBusy(false);
    if (answer.kind === "ok") {
      if ("key" in answer.value) return setReview({ preview: answer.value });
      const updated = answer.value.rules.find((row) => row.id === rule.id);
      setView({ ...answer.value, at: new Date() });
      if (updated?.state.kind !== (pause ? "paused" : "on"))
        return say(t("mobile.automation.changed"));
      say(
        pause
          ? t("mobile.automation.paused", { name: rule.name })
          : t("mobile.automation.resumed", { name: rule.name }),
      );
      return;
    }
    if (answer.kind === "refused") {
      const error = answer.error;
      if (
        error === "not_found" ||
        error === "admin_only" ||
        error === "preview_needed" ||
        error === "automation_order_changed" ||
        error === "automation_rule_changed"
      ) {
        if (!fromNotice) select(undefined);
        say(t("mobile.automation.changed"));
        retry((n) => n + 1);
        return;
      }
      if (accessLost(error)) return deny(error);
    }
    say(
      pause
        ? t("mobile.automation.pauseFailed")
        : t("mobile.automation.resumeFailed"),
    );
  }

  // The notice's rule isn't one that opens: the list says why.
  const unreadable = view?.unavailable?.find((r) => r.id === openRule);
  const missed =
    !openRule || selected !== openRule || rule
      ? null
      : unreadable
        ? t("mobile.automation.unreadableRule", { name: unreadable.name })
        : t("mobile.automation.ruleGone");
  const button = rule && !off;
  const bar =
    button || message ? (
      <PinnedActionBar>
        {message ? (
          <MessageCard
            message={{ kind: "later", text: message, body: null }}
            onAction={() => say(undefined)}
          />
        ) : null}
        {button && !online ? (
          <Quiet>{t("mobile.automation.offline")}</Quiet>
        ) : null}
        {button ? (
          <ActionButton
            label={
              pause
                ? t("mobile.automation.pause")
                : t("mobile.automation.resume")
            }
            disabled={!online}
            busy={busy}
            onPress={act}
          />
        ) : null}
      </PinnedActionBar>
    ) : null;
  return (
    <View
      accessibilityViewIsModal
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.canvas }]}
    >
      <ScreenBar
        kind="screen"
        title={null}
        back={{
          label:
            rule && !fromNotice
              ? sheet.automation
              : openRule
                ? tabLabels.inbox
                : sheet.manageGroup,
          onPress: back,
        }}
      />
      <PinnedBarScope bar={bar}>
        {(clearance) => (
          <SheetScrollView
            key={rule?.id ?? "list"}
            obscured={clearance}
            contentContainerStyle={[
              styles.body,
              { paddingBottom: clearance ?? bottom + spacing["3xl"] },
            ]}
          >
            <LargeTitle kind="record" text={rule?.name ?? sheet.automation} />
            <Quiet>{site.name}</Quiet>
            {!online && view ? (
              <Quiet>
                {t("mobile.automation.asOf", {
                  time: siteClock(view.at, zone),
                })}
              </Quiet>
            ) : null}
            {rule ? (
              <>
                <StateLine
                  amber={rule.state.kind === "paused_by_hum"}
                  text={ruleState(rule, zone, now)}
                />
                <HumText type="body-large" color={colors.textPrimary}>
                  {ruleSentence(rule)}
                </HumText>
                <RuleFacts rule={rule} zone={zone} />
                {off ? (
                  <Quiet>
                    {rule.state.kind === "restored" && !admin
                      ? t("mobile.automation.admin")
                      : t("mobile.automation.switch")}
                  </Quiet>
                ) : null}
              </>
            ) : view ? (
              <>
                {missed ? <Quiet alert>{missed}</Quiet> : null}
                {rows.length ? (
                  <Panel>
                    {rows.map((row) => {
                      const unread = "position" in row;
                      const state = unread
                        ? t("mobile.automation.unreadable")
                        : ruleState(row, zone, now);
                      const read = `${row.name}, ${state}`;
                      return (
                        <PanelRow
                          key={row.id}
                          label={spokenText(read)}
                          onPress={unread ? undefined : () => select(row.id)}
                        >
                          <View
                            accessible={unread}
                            accessibilityLabel={spokenText(read)}
                            style={styles.words}
                          >
                            <HumText
                              type="body-large"
                              text={type.rowTitle}
                              color={colors.textPrimary}
                            >
                              {row.name}
                            </HumText>
                            <StateLine
                              amber={
                                unread || row.state.kind === "paused_by_hum"
                              }
                              text={state}
                            />
                          </View>
                        </PanelRow>
                      );
                    })}
                  </Panel>
                ) : (
                  <Quiet>{t("mobile.automation.empty")}</Quiet>
                )}
                <Quiet>{t("mobile.automation.computer")}</Quiet>
              </>
            ) : problem === "denied" ? (
              <Quiet alert>{t("mobile.automation.denied")}</Quiet>
            ) : !online ? (
              <Quiet>{t("mobile.automation.offline")}</Quiet>
            ) : problem ? (
              <>
                <Quiet alert>{t("mobile.automation.loadFailed")}</Quiet>
                <ActionButton
                  tone="secondary"
                  label={t("mobile.automation.retry")}
                  onPress={() => retry((n) => n + 1)}
                />
              </>
            ) : (
              <SkeletonRows label={t("mobile.automation.loading")} />
            )}
          </SheetScrollView>
        )}
      </PinnedBarScope>
      {rule && review && online ? (
        <WeekDialog
          title={t("mobile.automation.confirm", { name: rule.name })}
          titleScrolls
          primary={{
            label: t("mobile.automation.resume"),
            busyLabel: t("mobile.automation.resume"),
            onPress: act,
          }}
          secondary={t("mobile.automation.cancel")}
          busy={false}
          onClose={back}
        >
          <HumText type="body" color={colors.textPrimary}>
            {resumeReview(rule, zone, now, review.preview)}
          </HumText>
        </WeekDialog>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: screenMargin, gap: spacing.lg },
  words: { flex: 1, gap: spacing.unit },
  fact: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  // A column that wraps is as wide as its longest line, or starts a second one.
  stacked: { flexDirection: "column", flexWrap: "nowrap" },
});
