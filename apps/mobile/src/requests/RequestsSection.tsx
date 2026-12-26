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
import { iconSize, phoneSizes, radius, spacing } from "@hum/tokens";
import { type ReactNode, type Ref, useContext, useRef, useState } from "react";
import {
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  type TextInputInstance,
  View,
} from "react-native";
import { triageCopy } from "../agent-proposals/copy.ts";
import { programIcon } from "../agents/model.ts";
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
import { choiceLook } from "../primitives.ts";
import { ActionButton } from "../shell/action-button";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { largeTextScale, screenMargin } from "../shell/layout.ts";
import {
  BarInPlaceOfTabs,
  PinnedActionBar,
  PinnedBarScope,
} from "../shell/pinned-bar";
import { HumText, LargeTitle, Press, useShell } from "../shell/ui";
import { useFormChanged, useSentDraft } from "../sites/leave-form.ts";
import { ListRow, Panel, PanelRow } from "../work-orders/blocks";
import { PlaceRow } from "../work-orders/RecordTop";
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
  raisedByLine,
  raisedByName,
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
  const { colors, type } = useShell();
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
  const place = requests.placeOf(request);
  return (
    <ListRow
      leading={
        picture ? <AssetPicture {...picture} slot="row" lane /> : undefined
      }
      title={request.description}
      titleLines={2}
      under={place}
      state={pill ? <RowPill pill={pill} /> : undefined}
      label={[
        place,
        request.description,
        request.raised_by ? raisedByName(request.raised_by) : null,
        meta,
        proposal ? triageCopy.waiting : null,
        urgency,
        likely,
        pill?.label,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onOpen}
    >
      {request.raised_by ? (
        <View style={styles.waiting}>
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {words.raisedBy}
          </HumText>
          <Icon
            name={programIcon(request.raised_by.kind)}
            size={iconSize.compact}
            color={colors.textSecondary}
          />
          <HumText
            type="body"
            text={type.rowMeta}
            color={colors.textSecondary}
            style={styles.shrink}
          >
            {request.raised_by.agent_name}
          </HumText>
        </View>
      ) : null}
      <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
        {meta}
      </HumText>
      {proposal ? (
        <View style={styles.waiting}>
          <Icon
            name="source-agent"
            size={iconSize.compact}
            color={colors.textSecondary}
          />
          <HumText
            type="body"
            text={type.rowMeta}
            color={colors.textSecondary}
            style={styles.shrink}
          >
            {triageCopy.waiting}
          </HumText>
        </View>
      ) : null}
      {urgency || likely ? (
        // The first of them says it is Hum's, in the row's one coloured word.
        <HumText type="body" text={type.rowMeta} color={colors.focus}>
          {urgency ?? likely}
          {urgency && likely ? (
            <HumText
              type="body"
              text={type.rowMeta}
              color={colors.textSecondary}
            >
              {` · ${likely}`}
            </HumText>
          ) : null}
        </HumText>
      ) : null}
    </ListRow>
  );
}

type Decision = "approve" | "merge" | "reject" | null;

export function RequestSheet({
  row,
  requests,
  now,
  agent,
  onChanged,
  onDone,
  onOpenOrder,
}: {
  row: RequestRow;
  requests: PhoneRequests;
  now: number;
  /** An agent's triage proposals, under the request text (#575). */
  agent?: ReactNode;
  onChanged: (changed: boolean) => void;
  onDone: () => void;
  onOpenOrder: (order: TriageOrder) => void;
}) {
  const { colors, type, platform, reduceMotion } = useShell();
  const { request, queued } = row;
  const [showActivity, setShowActivity] = useState(false);
  const activity = useRecordActivity(
    requests.audit ?? null,
    "request",
    request.id,
  );
  const [panel, setPanel] = useState<Decision>(null);
  const [title, setTitle] = useState(() =>
    titleFromRequest(request.description),
  );
  const [workType, setWorkType] = useState<WorkType>("corrective");
  const [ownUrgency, setUrgency] = useState<Urgency | null>(null);
  const [ownTarget, setTarget] = useState<string | null>(null);
  const [includeRelated, setIncludeRelated] = useState(false);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const { changed } = useSentDraft({
    title,
    workType,
    ownUrgency,
    ownTarget,
    includeRelated,
    reason,
  });
  useFormChanged(changed && !queued, onChanged);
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
  const alsoMerge = related
    ? words.alsoMerge(
        timeText(related.created_at, new Date(now), requests.timeZone),
      )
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
  // The bar opens its fields at the end of the page, so the page goes to them.
  const scroll = useRef<ScrollViewInstance | null>(null);
  const fieldsTop = useRef(0);
  const opening = useRef(false);
  /** The field of the open decision that is typed in. */
  const typed = useRef<TextInputInstance | null>(null);
  const toFields = () =>
    scroll.current?.scrollTo({
      y: Math.max(0, fieldsTop.current - spacing.lg),
      animated: !reduceMotion,
    });
  const open = (next: Decision) => {
    setTried(false);
    setPanel(next);
    opening.current = next !== null;
  };
  /** Decides, or goes back to what is still missing. */
  const send = (decision: TriageDecision | null) => {
    setTried(true);
    if (decision) decide(decision);
    else toFields();
  };

  if (showActivity)
    return (
      <Page bar={null}>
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
      </Page>
    );

  const cancel = (
    <TextButton
      label={words.cancel}
      tone="neutral"
      onPress={() => open(null)}
    />
  );
  const bar = queued ? null : (
    <PinnedActionBar>
      {panel === null ? (
        <>
          <ActionButton label={words.approve} onPress={() => open("approve")} />
          <View style={styles.others}>
            <ActionButton
              label={words.merge}
              tone="secondary"
              onPress={() => open("merge")}
              style={styles.other}
            />
            <ActionButton
              label={words.reject}
              tone="danger"
              onPress={() => open("reject")}
              style={styles.other}
            />
          </View>
        </>
      ) : panel === "approve" ? (
        <>
          <ActionButton
            label={words.approveAndCreate}
            onPress={() =>
              send(
                titleProblem(title) || !urgency
                  ? null
                  : {
                      kind: "approve",
                      work_order_id: workOrderId,
                      title,
                      work_type: workType,
                      urgency,
                    },
              )
            }
          />
          {cancel}
        </>
      ) : panel === "merge" ? (
        <>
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
            onPress={() =>
              send(
                picked
                  ? {
                      kind: "merge",
                      work_order_id: picked.id,
                      ...(includeRelated && related
                        ? { related_request_id: related.id }
                        : {}),
                    }
                  : null,
              )
            }
          />
          {cancel}
        </>
      ) : (
        <>
          <ActionButton
            label={words.rejectRequest}
            tone="danger"
            onPress={() =>
              send(
                triageReasonProblem(reason) ? null : { kind: "reject", reason },
              )
            }
          />
          {cancel}
        </>
      )}
    </PinnedActionBar>
  );
  return (
    <Page
      bar={bar}
      scroll={scroll}
      // Hum's proposal has fields of its own: those stay where they are.
      onKeyboard={() => {
        if (typed.current?.isFocused()) toFields();
      }}
    >
      <View style={styles.heading}>
        <RequestTitle text={request.description} />
        {request.raised_by ? (
          <HumText type="body" text={type.status} color={colors.textSecondary}>
            {raisedByLine(request.raised_by)}
          </HumText>
        ) : null}
        <HumText type="body" text={type.status} color={colors.textSecondary}>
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
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {requests.content
              ? t("mobile.requests.evidence.waiting")
              : words.photoNote}
          </HumText>
        ) : null}
      </View>
      <About request={request} requests={requests} />
      {queued ? null : agent}

      {activity.thread ? (
        <TextButton
          align="stretch"
          label={activityTabLabel(activity)}
          onPress={() => setShowActivity(true)}
        />
      ) : null}

      {!queued && (suggestion?.urgency || match) ? (
        <Section title={words.suggestion} flush>
          <View style={styles.suggestion}>
            <HumText
              type="body"
              text={type.rowMeta}
              color={colors.textSecondary}
            >
              {words.suggestionHelp}
            </HumText>
            {suggestion?.urgency ? (
              <>
                <AiMark value={urgencyLabels[suggestion.urgency.value]} />
                <HumText type="body" color={colors.textPrimary}>
                  {suggestion.urgency.reason}
                </HumText>
                <HumText
                  type="body"
                  text={type.rowMeta}
                  color={colors.textSecondary}
                >
                  {words.sources(requests.placeOf(request))}
                </HumText>
              </>
            ) : null}
          </View>
          {match && suggestion?.duplicate ? (
            <View>
              <InfoRow
                label={`${codeOf(match)} · ${match.title}`}
                detail={words.humsMatch}
                onPress={() => onOpenOrder(match)}
              />
              <HumText
                type="body"
                color={colors.textPrimary}
                style={styles.matchReason}
              >
                {suggestion.duplicate.reason}
              </HumText>
            </View>
          ) : null}
        </Section>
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
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {words.offlineNote}
        </HumText>
      ) : (
        <View
          key={panel}
          onLayout={(e) => {
            fieldsTop.current = e.nativeEvent.layout.y;
            if (!opening.current) return;
            opening.current = false;
            toFields();
          }}
          style={styles.stack}
        >
          {panel === "approve" ? (
            <>
              <StepInput
                inputRef={typed}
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
              <HumText
                type="body"
                text={type.rowMeta}
                color={colors.textSecondary}
              >
                {words.startsApproved}
              </HumText>
            </>
          ) : panel === "merge" ? (
            <>
              {choices.length === 0 ? (
                <HumText type="body" color={colors.textSecondary}>
                  {words.noOpenWork}
                </HumText>
              ) : (
                <Section title={words.merge} flush>
                  {choices.map((w) => (
                    <InfoRow
                      key={w.id}
                      label={`${codeOf(w)} · ${w.title}`}
                      by={w.title_by}
                      detail={[
                        workOrderStatusLabels[w.status],
                        t(
                          "mobile.requests.RequestsSection.RequestSheet.detail",
                          {
                            priority: w.priority,
                          },
                        ),
                        w.id === match?.id ? words.humsMatch : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      trailing={
                        w.id === target ? (
                          <Icon
                            name="check"
                            size={16}
                            color={colors.textPrimary}
                          />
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
              {alsoMerge ? (
                <Panel>
                  <Press
                    label={alsoMerge}
                    onPress={() => setIncludeRelated((value) => !value)}
                    role="checkbox"
                    state={{ checked: includeRelated }}
                    style={[
                      styles.related,
                      { minHeight: phoneSizes.fact.tappable[platform] },
                    ]}
                    pressedStyle={{ backgroundColor: colors.surfaceElevated }}
                  >
                    <View
                      style={[styles.tick, { borderColor: colors.controlLine }]}
                    >
                      {includeRelated ? (
                        <Icon
                          name="check"
                          size={iconSize.compact}
                          color={colors.textPrimary}
                        />
                      ) : null}
                    </View>
                    <HumText
                      type="body"
                      color={colors.textPrimary}
                      style={styles.shrink}
                    >
                      {alsoMerge}
                    </HumText>
                  </Press>
                </Panel>
              ) : null}
            </>
          ) : (
            <>
              <StepInput
                inputRef={typed}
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
                    style={[
                      styles.chip,
                      { minHeight: phoneSizes.tabs.height[platform] },
                      choiceLook(colors, false, {
                        x: spacing.md,
                        y: spacing.sm,
                      }),
                    ]}
                  >
                    <HumText type="body" color={colors.textPrimary}>
                      {s}
                    </HumText>
                  </Press>
                ))}
              </View>
            </>
          )}
        </View>
      )}
    </Page>
  );
}

/** The page keeps its own scroll, so its actions stay in view at the foot. */
function Page({
  bar,
  scroll,
  onKeyboard,
  children,
}: {
  bar: ReactNode;
  scroll?: Ref<ScrollViewInstance>;
  /**
   * The page has given way to the keyboard. Its end is shorter then, so the
   * phone has pulled the page back, and its field out of sight.
   */
  onKeyboard?: (() => void) | undefined;
  children: ReactNode;
}) {
  const bottomInset = useBottomInset();
  const onBarHeight = useContext(BarInPlaceOfTabs);
  const height = useRef(0);
  return (
    <PinnedBarScope bar={bar} onBarHeight={onBarHeight}>
      {(clearance) => (
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.page,
            { paddingBottom: clearance ?? bottomInset + spacing["3xl"] },
          ]}
          onLayout={(e) => {
            const was = height.current;
            height.current = e.nativeEvent.layout.height;
            if (clearance === null && height.current < was) onKeyboard?.();
          }}
        >
          {children}
        </ScrollView>
      )}
    </PinnedBarScope>
  );
}

/** Longer than this, the request's words are read as text, not as a title. */
const titleLength = 120;

function RequestTitle({ text }: { text: string }) {
  const { colors } = useShell();
  if (text.length <= titleLength)
    return <LargeTitle text={text} kind="record" />;
  return (
    <HumText
      type="title-section"
      color={colors.textPrimary}
      accessibilityRole="header"
    >
      {text}
    </HumText>
  );
}

/** What the request is about: the machine with its picture, or the place. */
function About({
  request,
  requests,
}: {
  request: SiteRequest;
  requests: PhoneRequests;
}) {
  const { colors, type, fontScale } = useShell();
  const place = requests.placeOf(request);
  const picture = requests.pictureOf?.(request) ?? null;
  if (!picture) return place ? <PlaceRow text={place} /> : null;
  const words = (
    <HumText
      type="body"
      text={type.rowTitle}
      mono={place !== picture.name}
      color={colors.textPrimary}
      style={styles.shrink}
    >
      {place}
    </HumText>
  );
  if (!picture.mainPhoto && !picture.type)
    return (
      <Panel>
        <PanelRow>{words}</PanelRow>
      </Panel>
    );
  return (
    <Panel
      kind="lead"
      fill="focus"
      style={fontScale >= largeTextScale ? styles.machineTall : styles.machine}
    >
      <AssetPicture {...picture} slot="header" openable />
      {words}
    </Panel>
  );
}

const styles = StyleSheet.create({
  shrink: { flexShrink: 1 },
  waiting: { flexDirection: "row", alignItems: "center", gap: spacing.unit },
  page: {
    flexGrow: 1,
    gap: spacing.lg,
    paddingHorizontal: screenMargin,
    paddingTop: spacing.lg,
  },
  heading: { gap: spacing.sm },
  machine: { flexDirection: "row", alignItems: "center" },
  machineTall: { alignItems: "flex-start" },
  stack: { gap: spacing.md },
  suggestion: { gap: spacing.sm, padding: phoneSizes.panel.padding },
  matchReason: {
    paddingHorizontal: phoneSizes.panel.padding,
    paddingBottom: phoneSizes.row.paddingVertical,
  },
  related: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  tick: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: radius.sm,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: { justifyContent: "center" },
  others: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  other: { flexGrow: 1 },
});
