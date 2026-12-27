import { t } from "@hum/i18n/mobile";
import { siteClock } from "@hum/session";
import { AccessibilityInfo, Alert } from "react-native";
import type { Connection } from "../shell/sync.ts";
import { approvalStopOf } from "./approval.ts";
import { workOrderCopy as words } from "./copy.ts";
import { codeOf } from "./model.ts";
import { startAlertOf } from "./readiness.ts";
import type { StartResult } from "./today.ts";
import type { PhoneWorkOrders } from "./WorkOrdersScreen";

export const todayStartChanged = t(
  "mobile.work-orders.TodayStart.todayStartChanged",
);

export function promptTodayStart(
  source: NonNullable<PhoneWorkOrders["today"]>,
  id: string,
  timeZone: string,
  connection: Connection,
  onResult: (result: StartResult) => void,
): void {
  const now = new Date();
  const { sections } = source.read(now);
  const row = Object.values(sections)
    .flat()
    .find(({ order }) => order.id === id);
  if (!row?.start) {
    onResult({ ok: false, problem: "not_startable" });
    return;
  }
  const approvalStop =
    row.start === "start_work"
      ? approvalStopOf(row.order, {
          timeZone,
          now,
          offline: connection === "offline",
        })
      : null;
  if (approvalStop) {
    Alert.alert(words.startHeldTitle(codeOf(row.order)), approvalStop, [
      { text: words.ok, style: "cancel" },
    ]);
    return;
  }
  const runningElsewhere = sections.active.find(
    (other) => other.order.id !== id && other.timer.state === "running",
  );
  const warning =
    row.start === "start_work"
      ? startAlertOf(row.order, codeOf(row.order))
      : null;
  const apply = () => {
    const result = source.start(
      id,
      row.readiness.kind === "warn" ? row.readiness.unmet : undefined,
    );
    if (result.ok) {
      AccessibilityInfo.announceForAccessibility(
        result.paused.length
          ? t("mobile.work-orders.TodayStart.promptTodayStart.apply")
          : t("mobile.work-orders.TodayStart.promptTodayStart.apply.2"),
      );
    }
    onResult(result);
  };
  if (!warning && !runningElsewhere) {
    apply();
    return;
  }
  const switching =
    runningElsewhere && warning?.kind !== "held"
      ? t("mobile.work-orders.TodayStart.promptTodayStart.switching", {
          codeOf: codeOf(runningElsewhere.order),
        })
      : null;
  const saved =
    warning && connection === "offline"
      ? source.lastSyncedAt
        ? t("mobile.work-orders.TodayStart.promptTodayStart.saved", {
            siteClock: siteClock(new Date(source.lastSyncedAt), timeZone),
          })
        : t("mobile.work-orders.TodayStart.promptTodayStart.saved.2")
      : null;
  Alert.alert(
    warning?.title ?? t("mobile.work-orders.TodayStart.promptTodayStart"),
    [warning?.body, saved, switching].filter(Boolean).join("\n\n"),
    warning?.kind === "held"
      ? [{ text: words.ok, style: "cancel" }]
      : [
          { text: words.dontStart, style: "cancel" },
          {
            text: warning
              ? words.startAnyway
              : row.start === "start_work"
                ? t("mobile.work-orders.TodayStart.promptTodayStart.text")
                : t("mobile.work-orders.TodayStart.promptTodayStart.text.2"),
            onPress: apply,
          },
        ],
  );
}
