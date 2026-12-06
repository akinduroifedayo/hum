import {
  approvePreview,
  rejectStarters,
  type SiteRequest,
  type TriageDecision,
  titleFromRequest,
  titleProblem,
  triageReasonProblem,
  type Urgency,
  urgencyLabels,
  type WorkType,
  workOrderStatusLabels,
  workTypeLabels,
  workTypes,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { InfoRow, Section, WideButton } from "../asset-types/ui";
import { timeText } from "../audit/model.ts";
import { newDeviceId } from "../auth/device-id.ts";
import { RowPill } from "../locations/LocationRow";
import { stateTag } from "../locations/view.ts";
import { Icon } from "../shell/icons";
import { screenMargin } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { Choice, Input, UrgencyList } from "../work-orders/WorkOrdersScreen";
import { requestsCopy as words } from "./copy.ts";
import {
  mayTakeBack,
  mergeChoices,
  queuedState,
  type RequestRow,
  type RequestsInbox,
  type TriageContext,
  type TriageOrder,
} from "./model.ts";

/** What the Inbox's Requests section needs from the signed-in phone. */
export interface PhoneRequests extends TriageContext {
  data: RequestsInbox;
  orders: readonly TriageOrder[];
  placeOf: (request: SiteRequest) => string;
  timeZone: string;
  /** Saves the decision on this phone; it goes to Hum when the phone syncs. */
  decide: (requestId: string, decision: TriageDecision) => void;
  takeBack: (changeId: string) => void;
}

/** The Inbox item id a request opens under. */
export const requestItemId = (id: string) => `request:${id}`;

const codeOf = (w: TriageOrder) => w.code ?? "WO-…";

export function RequestsSection({
  requests,
  now,
  onOpen,
}: {
  requests: PhoneRequests;
  now: number;
  onOpen: (itemId: string) => void;
}) {
  if (requests.data.rows.length === 0) return null;
  return (
    <Section title={words.section} count={requests.data.toDecide}>
      {requests.data.rows.map((row) => (
        <RequestRowView
          key={row.request.id}
          row={row}
          requests={requests}
          now={now}
          onOpen={() => onOpen(requestItemId(row.request.id))}
        />
      ))}
    </Section>
  );
}

function RequestRowView({
  row,
  requests,
  now,
  onOpen,
}: {
  row: RequestRow;
  requests: PhoneRequests;
  now: number;
  onOpen: () => void;
}) {
  const { colors, platform } = useShell();
  const { request, queued } = row;
  const open = mergeChoices(requests.orders, request).find(
    (w) => request.asset_id !== null && w.asset_id === request.asset_id,
  );
  const meta = queued
    ? words.queued[queued.decision.kind]
    : [
        words.sent(
          timeText(request.created_at, new Date(now), requests.timeZone),
        ),
        words.photos(request.photos.length),
        open ? words.openWork(codeOf(open)) : null,
      ]
        .filter(Boolean)
        .join(" · ");
  const pill = queued
    ? { ...stateTag(queuedState(queued.state)), reason: null }
    : null;
  return (
    <Press
      label={[requests.placeOf(request), request.description, meta, pill?.label]
        .filter(Boolean)
        .join(", ")}
      onPress={onOpen}
      style={[
        styles.row,
        { paddingHorizontal: platform === "ios" ? spacing.lg : screenMargin },
      ]}
    >
      <View style={styles.fill}>
        <HumText type="meta" mono color={colors.textMuted}>
          {requests.placeOf(request)}
        </HumText>
        <HumText
          type="body-large"
          color={colors.textPrimary}
          lines={{ normal: 2, large: "wrap" }}
        >
          {request.description}
        </HumText>
        <HumText type="meta" color={colors.textSecondary}>
          {meta}
        </HumText>
      </View>
      {pill ? <RowPill pill={pill} /> : null}
    </Press>
  );
}

type Panel = "approve" | "merge" | "reject" | null;

export function RequestSheet({
  row,
  requests,
  now,
  onDone,
}: {
  row: RequestRow;
  requests: PhoneRequests;
  now: number;
  onDone: () => void;
}) {
  const { colors } = useShell();
  const { request, queued } = row;
  const [panel, setPanel] = useState<Panel>(null);
  const [title, setTitle] = useState(() =>
    titleFromRequest(request.description),
  );
  const [workType, setWorkType] = useState<WorkType>("corrective");
  const [urgency, setUrgency] = useState<Urgency | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [workOrderId] = useState(() => newDeviceId());
  const choices = mergeChoices(requests.orders, request);
  const picked = choices.find((w) => w.id === target);

  const titleError = (() => {
    const p = tried ? titleProblem(title) : null;
    return p === "blank"
      ? words.titleBlank
      : p === "too_long"
        ? words.titleTooLong
        : null;
  })();
  const reasonError = (() => {
    const p = tried ? triageReasonProblem(reason) : null;
    return p === "blank"
      ? words.reasonBlank
      : p === "too_long"
        ? words.reasonTooLong
        : null;
  })();
  const preview = urgency
    ? approvePreview(
        requests.setting,
        requests.criticalityOf(request.asset_id),
        urgency,
        new Date(now),
      )
    : null;

  const decide = (decision: TriageDecision) => {
    requests.decide(request.id, decision);
    onDone();
  };
  const open = (next: Panel) => {
    setTried(false);
    setPanel(next);
  };

  return (
    <View style={styles.sheet}>
      <View style={styles.heading}>
        <HumText type="meta" mono color={colors.textMuted}>
          {requests.placeOf(request)}
        </HumText>
        <HumText
          type="title-section"
          color={colors.textPrimary}
          accessibilityRole="header"
        >
          {request.description}
        </HumText>
        <HumText type="body" color={colors.textSecondary}>
          {[
            words.sent(
              timeText(request.created_at, new Date(now), requests.timeZone),
            ),
            words.photos(request.photos.length),
          ].join(" · ")}
        </HumText>
        {request.photos.length > 0 ? (
          <HumText type="meta" color={colors.textMuted}>
            {words.photoNote}
          </HumText>
        ) : null}
      </View>

      {queued ? (
        <View style={styles.stack}>
          <RowPill
            pill={{ ...stateTag(queuedState(queued.state)), reason: null }}
          />
          <HumText type="body" color={colors.textSecondary}>
            {words.queued[queued.decision.kind]}
          </HumText>
          {mayTakeBack(queued) ? (
            <WideButton
              tone="text"
              label={words.takeBack}
              onPress={() => {
                requests.takeBack(queued.change_id);
                onDone();
              }}
            />
          ) : null}
        </View>
      ) : panel === null ? (
        <View style={styles.stack}>
          <WideButton label={words.approve} onPress={() => open("approve")} />
          <WideButton
            tone="text"
            label={words.merge}
            onPress={() => open("merge")}
          />
          <WideButton
            tone="text"
            label={words.reject}
            onPress={() => open("reject")}
          />
          <HumText type="meta" color={colors.textMuted}>
            {words.offlineNote}
          </HumText>
        </View>
      ) : panel === "approve" ? (
        <View style={styles.stack}>
          <Input
            label={words.title}
            help={words.titleHelp}
            error={titleError}
            value={title}
            onChange={setTitle}
          />
          <Choice
            label={words.workType}
            value={workType}
            options={workTypes.map((t) => ({
              value: t,
              label: workTypeLabels[t],
            }))}
            onChange={setWorkType}
          />
          <UrgencyList
            value={urgency}
            error={tried && !urgency ? words.urgencyRequired : null}
            onChange={setUrgency}
          />
          {preview && urgency ? (
            <HumText type="body" color={colors.textPrimary}>
              {words.priorityLine(
                preview.priority,
                preview.level,
                urgencyLabels[urgency],
              )}
            </HumText>
          ) : null}
          <HumText type="meta" color={colors.textMuted}>
            {words.startsApproved}
          </HumText>
          <WideButton
            label={words.approveAndCreate}
            onPress={() => {
              setTried(true);
              if (titleProblem(title) || !urgency) return;
              decide({
                kind: "approve",
                work_order_id: workOrderId,
                title,
                work_type: workType,
                urgency,
              });
            }}
          />
          <WideButton
            tone="text"
            label={words.cancel}
            onPress={() => open(null)}
          />
        </View>
      ) : panel === "merge" ? (
        <View style={styles.stack}>
          {choices.length === 0 ? (
            <HumText type="body" color={colors.textSecondary}>
              {words.noOpenWork}
            </HumText>
          ) : (
            <Section title={words.merge}>
              {choices.map((w) => (
                <InfoRow
                  key={w.id}
                  label={`${codeOf(w)} · ${w.title}`}
                  detail={`${workOrderStatusLabels[w.status]} · Priority ${w.priority}`}
                  trailing={
                    w.id === target ? (
                      <Icon name="check" size={16} color={colors.focus} />
                    ) : undefined
                  }
                  onPress={() => setTarget(w.id)}
                />
              ))}
            </Section>
          )}
          {tried && !target ? (
            <HumText type="body" color={colors.redlineText}>
              {words.pickTarget}
            </HumText>
          ) : null}
          {picked ? (
            <HumText type="body" color={colors.textSecondary}>
              {words.mergeNote(codeOf(picked), picked.priority)}
            </HumText>
          ) : null}
          <WideButton
            label={picked ? words.mergeInto(codeOf(picked)) : words.pickTarget}
            disabled={choices.length === 0}
            onPress={() => {
              setTried(true);
              if (!target) return;
              decide({ kind: "merge", work_order_id: target });
            }}
          />
          <WideButton
            tone="text"
            label={words.cancel}
            onPress={() => open(null)}
          />
        </View>
      ) : (
        <View style={styles.stack}>
          <Input
            label={words.reasonLabel}
            error={reasonError}
            value={reason}
            onChange={setReason}
            multiline
          />
          <View style={styles.chips}>
            {rejectStarters.map((s) => (
              <Press
                key={s}
                label={s}
                onPress={() =>
                  setReason(
                    reason.trim() === "" ? s : `${reason.trimEnd()} ${s}`,
                  )
                }
                style={[styles.chip, { borderColor: colors.hairline }]}
              >
                <HumText type="body" color={colors.textPrimary}>
                  {s}
                </HumText>
              </Press>
            ))}
          </View>
          <WideButton
            label={words.rejectRequest}
            onPress={() => {
              setTried(true);
              if (triageReasonProblem(reason)) return;
              decide({ kind: "reject", reason });
            }}
          />
          <WideButton
            tone="text"
            label={words.cancel}
            onPress={() => open(null)}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, gap: spacing.unit },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 56,
    paddingVertical: spacing.sm,
  },
  sheet: { gap: spacing.lg, paddingHorizontal: screenMargin },
  heading: { gap: spacing.sm },
  stack: { gap: spacing.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: {
    minHeight: 36,
    paddingHorizontal: spacing.md,
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
});
