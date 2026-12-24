import { t } from "@hum/i18n/mobile";
import {
  approvePreview,
  bySuggestedUrgency,
  type RequestSuggestion,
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
import { type ReactNode, useState } from "react";
import { StyleSheet, View } from "react-native";
import { triageCopy } from "../agent-proposals/copy.ts";
import { InfoRow, Section } from "../asset-types/ui";
import { AssetPicture } from "../assets/picture";
import { timeText } from "../audit/model.ts";
import {
  ActivityPanel,
  type AuditAccess,
  activityTabLabel,
  useRecordActivity,
} from "../audit/ui";
import { newDeviceId } from "../auth/device-id.ts";
import { TextButton } from "../auth/ui";
import { RowPill } from "../locations/LocationRow";
import { stateTag } from "../locations/view.ts";
import { ActionButton } from "../shell/action-button";
import { Icon } from "../shell/icons";
import { screenMargin } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { StepInput } from "../work-orders/step-blocks";
import { Choice, UrgencyList } from "../work-orders/WorkOrdersScreen";
import { AiMark } from "./AiMark";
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
import { type PhotoSource, RequestPhotos } from "./RequestPhotos";

/** What the Inbox's Requests section needs from the signed-in phone. */
export interface PhoneRequests extends TriageContext {
  data: RequestsInbox;
  content?: PhotoSource;
  online?: boolean;
  audit?: AuditAccess | null;
  suggestions: Readonly<Record<string, RequestSuggestion | undefined>>;
  orders: readonly TriageOrder[];
  placeOf: (request: SiteRequest) => string;
  pictureOf?: (
    request: SiteRequest,
  ) => Omit<Parameters<typeof AssetPicture>[0], "slot"> | null;
  timeZone: string;
  /** Saves the decision on this phone; it goes to Hum when the phone syncs. */
  decide: (requestId: string, decision: TriageDecision) => void;
  takeBack: (changeId: string) => void;
}

/** The Inbox item id a request opens under. */
export const requestItemId = (id: string) => `request:${id}`;

const codeOf = (w: TriageOrder) =>
  w.code ?? t("mobile.requests.RequestsSection.codeOf");

export function RequestsSection({
  requests,
  now,
  waiting,
  onOpen,
}: {
  requests: PhoneRequests;
  now: number;
  /** Requests with an agent's triage proposal waiting (#575). */
  waiting?: ReadonlySet<string>;
  onOpen: (itemId: string) => void;
}) {
  if (requests.data.rows.length === 0) return null;
  const rows = bySuggestedUrgency(
    requests.data.rows.map((row) => ({ ...row, id: row.request.id })),
    Object.fromEntries(
      requests.data.rows
        .filter(({ queued }) => !queued)
        .map(({ request }) => [request.id, requests.suggestions[request.id]]),
    ),
  );
  return (
    <Section title={words.section} count={requests.data.toDecide}>
      {rows.map((row) => (
        <RequestRowView
          key={row.request.id}
          row={row}
          requests={requests}
          now={now}
          proposal={waiting?.has(row.request.id) ?? false}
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
  proposal,
  onOpen,
}: {
  row: RequestRow;
  requests: PhoneRequests;
  now: number;
  proposal: boolean;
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
  const suggestion = queued ? null : requests.suggestions[request.id];
  const match = mergeChoices(requests.orders, request).find(
    (w) => w.id === suggestion?.duplicate?.work_order_id,
  );
  const urgency = suggestion?.urgency
    ? words.aiUrgency(urgencyLabels[suggestion.urgency.value])
    : null;
  const likely = match ? words.likely(codeOf(match)) : null;
  const pill = queued
    ? { ...stateTag(queuedState(queued.state)), reason: null }
    : null;
  const picture = requests.pictureOf?.(request) ?? null;
  return (
    <Press
      label={[
        requests.placeOf(request),
        request.description,
        meta,
        proposal ? triageCopy.waiting : null,
        urgency,
        likely,
        pill?.label,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onOpen}
      style={[
        styles.row,
        { paddingHorizontal: platform === "ios" ? spacing.lg : screenMargin },
      ]}
    >
      {picture ? <AssetPicture {...picture} slot="row" /> : null}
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
        {proposal ? (
          <View style={styles.waiting}>
            <Icon name="source-agent" size={12} color={colors.textSecondary} />
            <HumText type="meta" color={colors.textSecondary}>
              {triageCopy.waiting}
            </HumText>
          </View>
        ) : null}
        {urgency || likely ? (
          <HumText type="meta" color={colors.focus}>
            {[urgency, likely].filter(Boolean).join(" · ")}
          </HumText>
        ) : null}
      </View>
      {pill ? (
        <RowPill pill={pill} />
      ) : (
        <Icon name="chevron-right" size={16} color={colors.textMuted} />
      )}
    </Press>
  );
}

type Panel = "approve" | "merge" | "reject" | null;

export function RequestSheet({
  row,
  requests,
  now,
  agent,
  onDone,
  onOpenOrder,
}: {
  row: RequestRow;
  requests: PhoneRequests;
  now: number;
  /** An agent's triage proposals, under the request text (#575). */
  agent?: ReactNode;
  onDone: () => void;
  onOpenOrder: (order: TriageOrder) => void;
}) {
  const { colors } = useShell();
  const { request, queued } = row;
  const [showActivity, setShowActivity] = useState(false);
  const activity = useRecordActivity(
    requests.audit ?? null,
    "request",
    request.id,
  );
  const [panel, setPanel] = useState<Panel>(null);
  const [title, setTitle] = useState(() =>
    titleFromRequest(request.description),
  );
  const [workType, setWorkType] = useState<WorkType>("corrective");
  const [ownUrgency, setUrgency] = useState<Urgency | null>(null);
  const [ownTarget, setTarget] = useState<string | null>(null);
  const [includeRelated, setIncludeRelated] = useState(false);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [workOrderId] = useState(() => newDeviceId());
  const suggestion = queued ? null : requests.suggestions[request.id];
  const openChoices = mergeChoices(requests.orders, request);
  const match = openChoices.find(
    (w) => w.id === suggestion?.duplicate?.work_order_id,
  );
  const choices = match
    ? [match, ...openChoices.filter((w) => w.id !== match.id)]
    : openChoices;
  const urgency = ownUrgency ?? suggestion?.urgency?.value ?? null;
  const target = ownTarget ?? match?.id ?? null;
  const picked = choices.find((w) => w.id === target);
  const related =
    match && picked?.id === match.id
      ? requests.data.rows.find(
          (r) => !r.queued && r.request.id === suggestion?.related_request_id,
        )?.request
      : null;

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
    requests.decide(request.id, {
      ...decision,
      ...(suggestion ? { suggestion_id: suggestion.id } : {}),
    });
    onDone();
  };
  const open = (next: Panel) => {
    setTried(false);
    setPanel(next);
  };

  if (showActivity)
    return (
      <View style={styles.sheet}>
        <TextButton
          align="stretch"
          label={t("mobile.comments.details")}
          onPress={() => setShowActivity(false)}
        />
        <ActivityPanel
          flush
          activity={activity}
          access={requests.audit ?? null}
          name={requests.placeOf(request)}
        />
      </View>
    );

  const picture = requests.pictureOf?.(request) ?? null;
  return (
    <View style={styles.sheet}>
      <View style={styles.heading}>
        {picture ? <AssetPicture {...picture} slot="work" openable /> : null}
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
        {requests.content &&
        request.photos.some((photo) => photo.verified_at) ? (
          <RequestPhotos
            key={request.id}
            ids={request.photos
              .filter((photo) => photo.verified_at)
              .map((photo) => photo.id)}
            content={requests.content}
            online={!!requests.online}
          />
        ) : request.photos.length > 0 ? (
          <HumText type="meta" color={colors.textMuted}>
            {requests.content
              ? t("mobile.requests.evidence.waiting")
              : words.photoNote}
          </HumText>
        ) : null}
      </View>
      {queued ? null : agent}

      {activity.thread ? (
        <TextButton
          align="stretch"
          label={activityTabLabel(activity)}
          onPress={() => setShowActivity(true)}
        />
      ) : null}

      {!queued && (suggestion?.urgency || match) ? (
        <View style={[styles.suggestion, { borderColor: colors.hairline }]}>
          <HumText
            type="title-section"
            color={colors.textPrimary}
            accessibilityRole="header"
          >
            {words.suggestion}
          </HumText>
          <HumText type="meta" color={colors.textSecondary}>
            {words.suggestionHelp}
          </HumText>
          {suggestion?.urgency ? (
            <>
              <AiMark value={urgencyLabels[suggestion.urgency.value]} />
              <HumText type="body" color={colors.textSecondary}>
                {suggestion.urgency.reason}
              </HumText>
              <HumText type="meta" color={colors.textMuted}>
                {words.sources(requests.placeOf(request))}
              </HumText>
            </>
          ) : null}
          {match && suggestion?.duplicate ? (
            <>
              <InfoRow
                label={`${codeOf(match)} · ${match.title}`}
                detail={words.humsMatch}
                onPress={() => onOpenOrder(match)}
              />
              <HumText type="body" color={colors.textSecondary}>
                {suggestion.duplicate.reason}
              </HumText>
            </>
          ) : null}
        </View>
      ) : null}
      {queued ? (
        <View style={styles.stack}>
          <RowPill
            pill={{ ...stateTag(queuedState(queued.state)), reason: null }}
          />
          <HumText type="body" color={colors.textSecondary}>
            {words.queued[queued.decision.kind]}
          </HumText>
          {mayTakeBack(queued) ? (
            <TextButton
              align="stretch"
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
          <ActionButton label={words.approve} onPress={() => open("approve")} />
          <TextButton
            align="stretch"
            label={words.merge}
            onPress={() => open("merge")}
          />
          <TextButton
            align="stretch"
            label={words.reject}
            onPress={() => open("reject")}
          />
          <HumText type="meta" color={colors.textMuted}>
            {words.offlineNote}
          </HumText>
        </View>
      ) : panel === "approve" ? (
        <View style={styles.stack}>
          <StepInput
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
          <ActionButton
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
          <TextButton
            align="stretch"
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
                  detail={[
                    workOrderStatusLabels[w.status],
                    t("mobile.requests.RequestsSection.RequestSheet.detail", {
                      priority: w.priority,
                    }),
                    w.id === match?.id ? words.humsMatch : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  trailing={
                    w.id === target ? (
                      <Icon name="check" size={16} color={colors.textPrimary} />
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
          {related ? (
            <Press
              label={words.alsoMerge(
                timeText(related.created_at, new Date(now), requests.timeZone),
              )}
              onPress={() => setIncludeRelated((value) => !value)}
              role="checkbox"
              state={{ checked: includeRelated }}
              style={styles.related}
            >
              <HumText type="body" color={colors.textPrimary}>
                {words.alsoMerge(
                  timeText(
                    related.created_at,
                    new Date(now),
                    requests.timeZone,
                  ),
                )}
              </HumText>
              {includeRelated ? (
                <Icon name="check" size={16} color={colors.textPrimary} />
              ) : null}
            </Press>
          ) : null}
          <ActionButton
            label={
              picked
                ? words.mergeInto(
                    codeOf(picked),
                    includeRelated && related ? 2 : 1,
                  )
                : words.pickTarget
            }
            disabled={choices.length === 0}
            onPress={() => {
              setTried(true);
              if (!picked) return;
              decide({
                kind: "merge",
                work_order_id: picked.id,
                ...(includeRelated && related
                  ? { related_request_id: related.id }
                  : {}),
              });
            }}
          />
          <TextButton
            align="stretch"
            label={words.cancel}
            onPress={() => open(null)}
          />
        </View>
      ) : (
        <View style={styles.stack}>
          <StepInput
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
                style={[styles.chip, { borderColor: colors.hairlineStrong }]}
              >
                <HumText type="body" color={colors.textPrimary}>
                  {s}
                </HumText>
              </Press>
            ))}
          </View>
          <ActionButton
            label={words.rejectRequest}
            onPress={() => {
              setTried(true);
              if (triageReasonProblem(reason)) return;
              decide({ kind: "reject", reason });
            }}
          />
          <TextButton
            align="stretch"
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
  waiting: { flexDirection: "row", alignItems: "center", gap: spacing.unit },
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
  suggestion: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    gap: spacing.sm,
    padding: spacing.md,
  },
  related: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
});
