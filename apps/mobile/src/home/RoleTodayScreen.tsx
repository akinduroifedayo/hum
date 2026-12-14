import { t } from "@hum/i18n/mobile";
import { siteClock, spokenText } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { Children, type ReactNode, useState } from "react";
import { StyleSheet, View } from "react-native";
import { SecondaryAction } from "../asset-types/ui";
import { TextButton } from "../auth/ui";
import {
  complianceCopy,
  homeDetail,
  homeSentence,
  rateText,
  stateText,
  targetText,
} from "../pm-compliance/copy.ts";
import {
  NumberCard,
  OfflineLines,
  StateLine,
} from "../pm-compliance/PmComplianceScreens";
import { Icon } from "../shell/icons";
import {
  largeTextScale,
  rootTitleMaxScale,
  touchTarget,
} from "../shell/layout.ts";
import { QuietLine } from "../shell/parts";
import {
  HumText,
  LargeTitle,
  Press,
  RecordTag,
  useShell,
  useShellStatus,
} from "../shell/ui";
import { MetaLine } from "../work-orders/MetaLine";
import { unbroken } from "../work-orders/model.ts";
import {
  type CrewStrip,
  pendingText,
  type RequestRow,
  type RoleSection,
  type RoleToday,
  type SectionState,
  type WeekView,
  type WorkRow,
  weekAsChart,
} from "./role-today.ts";

// Today by role (#861): the frame and each group of `roleTodayOf`, drawn
// from its `kind`. A group draws only what the model hands it.

export interface RoleTodayActions {
  onOpenWorkOrder: (id: string) => void;
  onOpenRequest: (id: string) => void;
  onRetry: () => void;
  /** PM compliance's report, from its group (#523). */
  onOpenCompliance: () => void;
  onRetryCompliance: () => void;
  /** Today's Home content, for a duty with no data on the phone yet. */
  existing: ReactNode;
}

const words = {
  title: t("mobile.work-orders.TodayScreen.TodayScreen"),
  retry: t("mobile.work-orders.TodayScreen.TodayScreen.label"),
  saved: (savedAt: string | null) =>
    t("mobile.home.roleToday.saved", {
      value: savedAt
        ? t("mobile.work-orders.TodayScreen.TodayScreen.2", { savedAt })
        : "",
    }),
  myRequests: t("mobile.requests.mine.title"),
  weekTitle: t("mobile.home.roleToday.weekTitle"),
};

/** The Today frame for a duty with its own Home, and its groups. */
export function RoleTodayScreen({
  today,
  syncedAt,
  timeZone,
  entry,
  ...actions
}: {
  today: RoleToday;
  syncedAt: number | null;
  timeZone: string;
  /** The My requests entry, under the title as on every Home (#821). */
  entry: ReactNode;
} & RoleTodayActions) {
  const { colors, scheme } = useShell();
  const status = useShellStatus();
  const offline = status.connection === "offline";
  const savedAt =
    syncedAt === null ? null : siteClock(new Date(syncedAt), timeZone);
  return (
    <View style={styles.stack}>
      <View style={styles.title}>
        <LargeTitle
          text={words.title}
          kind="root"
          maxScale={rootTitleMaxScale}
        />
        <MetaLine
          parts={today.facts}
          type="meta"
          color={colors.textSecondary}
        />
      </View>
      {today.entry ? entry : null}
      {(offline || status.syncError) && syncedAt !== null ? (
        <View style={[styles.notice, { borderColor: colors.hairline }]}>
          <View style={styles.noticeLine}>
            {/* Only the icon is amber, and only in light (#820, #161). */}
            <Icon
              name="no-connection"
              color={
                scheme === "dark" ? colors.textSecondary : colors.amberText
              }
              size={18}
            />
            <HumText
              type="body"
              color={colors.textSecondary}
              style={styles.fill}
              accessibilityLiveRegion="polite"
            >
              {words.saved(savedAt)}
            </HumText>
          </View>
          {offline ? null : (
            <TextButton
              label={words.retry}
              onPress={actions.onRetry}
              align="start"
            />
          )}
        </View>
      ) : null}
      <RoleSections
        sections={today.sections}
        timeZone={timeZone}
        {...actions}
      />
    </View>
  );
}

/** The groups alone, in order: under the #820 plate or under the frame. */
export function RoleSections({
  sections,
  timeZone,
  ...actions
}: {
  sections: readonly RoleSection[];
  timeZone: string;
} & RoleTodayActions) {
  return (
    <View style={styles.stack}>
      {sections.map((section) => (
        <SectionView
          key={section.kind}
          section={section}
          timeZone={timeZone}
          {...actions}
        />
      ))}
    </View>
  );
}

function SectionView({
  section,
  timeZone,
  ...actions
}: { section: RoleSection; timeZone: string } & RoleTodayActions) {
  switch (section.kind) {
    case "pmCompliance":
      return (
        <ComplianceGroup
          section={section}
          actions={actions}
          timeZone={timeZone}
        />
      );
    case "crew":
      return <CrewGroup section={section} actions={actions} />;
    case "week":
      return <WeekGroup section={section} actions={actions} />;
    case "requests":
      return <RequestsGroup section={section} actions={actions} />;
    case "review":
      return <ReviewGroup section={section} actions={actions} />;
    case "existing":
      return <>{actions.existing}</>;
  }
}

type GroupProps<K extends RoleSection["kind"]> = {
  section: Extract<RoleSection, { kind: K }>;
  actions: RoleTodayActions;
};

/**
 * What a group with no saved copy shows: still rows while the first pull
 * runs (hidden from speech, no shimmer), `Couldn’t load {thing}` with Try
 * again, or offline the same title and how to load it. Null when the group
 * has content.
 */
function Pending({
  kind,
  state,
  rows,
  onRetry,
}: {
  kind: Exclude<RoleSection["kind"], "existing">;
  state: SectionState;
  rows: number;
  onRetry: () => void;
}) {
  const { colors } = useShell();
  if (state === "loading")
    return (
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.pending}
      >
        {Array.from({ length: rows }, (_, i) => (
          <View
            key={i}
            style={[styles.skeleton, { backgroundColor: colors.skeleton }]}
          />
        ))}
      </View>
    );
  const text = pendingText(kind, state);
  if (!text) return null;
  return (
    <View style={styles.pending}>
      <HumText type="row-title" color={colors.textPrimary}>
        {text.title}
      </HumText>
      {text.body ? (
        <HumText type="body" color={colors.textSecondary}>
          {text.body}
        </HumText>
      ) : null}
      {text.retry ? (
        <TextButton label={words.retry} onPress={onRetry} align="start" />
      ) : null}
    </View>
  );
}

const pending = (state: SectionState) =>
  state === "loading" || state === "error" || state === "unavailable";

function Heading({ text }: { text: string }) {
  const { colors } = useShell();
  return (
    <HumText
      type="meta"
      color={colors.textSecondary}
      accessibilityRole="header"
      style={styles.heading}
    >
      {text}
    </HumText>
  );
}

function Group({ children }: { children: ReactNode }) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.group,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      {Children.toArray(children)}
    </View>
  );
}

/** One surface card around a group's own content rather than rows. */
function Card({ children }: { children: ReactNode }) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.group,
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      {children}
    </View>
  );
}

function CrewGroup({ section, actions }: GroupProps<"crew">) {
  return (
    <>
      {section.crews.map((crew) => (
        <View key={crew.id} style={styles.section}>
          <Heading text={crew.name} />
          <Card>
            {pending(section.state) ? (
              <Pending
                kind="crew"
                state={section.state}
                rows={1}
                onRetry={actions.onRetry}
              />
            ) : (
              <CrewMembers crew={crew} onOpen={actions.onOpenWorkOrder} />
            )}
          </Card>
        </View>
      ))}
    </>
  );
}

/**
 * The crew in one card: each member a centred column of initial, name and
 * then work order, Free or Status unavailable, flowing to further rows; at
 * large type one full-width row each. Each member reads as one element, and
 * only a working member's is a button.
 */
function CrewMembers({
  crew,
  onOpen,
}: {
  crew: CrewStrip;
  onOpen: (id: string) => void;
}) {
  const { colors, fontScale, platform } = useShell();
  const large = fontScale >= largeTextScale;
  const target = touchTarget[platform].size;
  return (
    <View style={large ? undefined : styles.memberColumns}>
      {crew.members.map((member, i) => {
        const { status } = member;
        const working = status.kind === "working";
        const body = (
          <>
            <View
              style={[
                styles.initial,
                { backgroundColor: colors.surfaceSubtle },
              ]}
            >
              {/* One letter in a fixed circle: it stops growing at large type to stay inside. */}
              <HumText
                type="row-title"
                color={colors.textPrimary}
                maxScale={largeTextScale}
              >
                {member.initial}
              </HumText>
            </View>
            <View style={large ? styles.fill : styles.memberText}>
              <HumText
                type="row-title"
                color={colors.textPrimary}
                style={!large && styles.centred}
              >
                {member.name}
              </HumText>
              <HumText
                type="meta"
                color={working ? colors.textPrimary : colors.textSecondary}
                mono={working}
                style={!large && styles.centred}
              >
                {member.statusText}
              </HumText>
            </View>
          </>
        );
        const look = [
          large ? styles.memberRow : styles.memberColumn,
          large && i > 0 && styles.divided,
          { minHeight: target, minWidth: target, borderColor: colors.hairline },
        ];
        // Only a running, readable work order opens; Free and unknown don't.
        return working ? (
          <Press
            key={member.id}
            label={member.label}
            onPress={() => onOpen(status.orderId)}
            style={look}
          >
            {body}
          </Press>
        ) : (
          <View
            key={member.id}
            accessible
            accessibilityLabel={spokenText(member.label)}
            style={look}
          >
            {body}
          </View>
        );
      })}
    </View>
  );
}

function WeekGroup({ section, actions }: GroupProps<"week">) {
  if (section.week)
    return <WeekBody week={section.week} onOpen={actions.onOpenWorkOrder} />;
  return (
    <Card>
      <WeekTitle />
      <Pending
        kind="week"
        state={section.state}
        rows={2}
        onRetry={actions.onRetry}
      />
    </Card>
  );
}

function WeekTitle() {
  const { colors } = useShell();
  return (
    <HumText
      type="title-section"
      color={colors.textPrimary}
      accessibilityRole="header"
    >
      {words.weekTitle}
    </HumText>
  );
}

/**
 * The week in one card: its title, seven bars with the count above and the
 * day below (or seven labelled rows where they'd collide), and the total
 * under them. Exceptions, affected rows and later work follow the card.
 */
function WeekBody({
  week,
  onOpen,
}: {
  week: WeekView;
  onOpen: (id: string) => void;
}) {
  const { colors, fontScale } = useShell();
  const [width, setWidth] = useState<number | null>(null);
  const largest = Math.max(0, ...week.days.map((d) => d.count));
  const chart = width !== null && weekAsChart({ width, fontScale, largest });
  return (
    <View style={styles.section}>
      <Card>
        <WeekTitle />
        <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          {width === null ? null : chart ? (
            <View style={styles.chart}>
              {week.days.map((day) => (
                <View
                  key={day.day}
                  accessible
                  accessibilityLabel={spokenText(day.spoken)}
                  style={styles.column}
                >
                  <HumText
                    type="meta"
                    color={colors.textPrimary}
                    style={styles.tabular}
                  >
                    {String(day.count)}
                  </HumText>
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.bar,
                        {
                          height: `${largest === 0 ? 0 : (day.count / largest) * 100}%`,
                          backgroundColor: day.today
                            ? colors.textPrimary
                            : colors.textSecondary,
                        },
                      ]}
                    />
                  </View>
                  <HumText
                    type="meta"
                    color={
                      day.today ? colors.textPrimary : colors.textSecondary
                    }
                    style={day.today && styles.strong}
                  >
                    {day.short}
                  </HumText>
                </View>
              ))}
            </View>
          ) : (
            // Seven labelled rows where the columns would collide.
            week.days.map((day, i) => (
              <View
                key={day.day}
                accessible
                accessibilityLabel={spokenText(day.spoken)}
                style={[
                  styles.dayRow,
                  i > 0 && styles.divided,
                  { borderColor: colors.hairline },
                ]}
              >
                <HumText
                  type="body"
                  color={colors.textPrimary}
                  style={[styles.fill, day.today && styles.strong]}
                >
                  {day.label}
                </HumText>
                <HumText
                  type="body"
                  color={colors.textPrimary}
                  style={styles.tabular}
                >
                  {String(day.count)}
                </HumText>
              </View>
            ))
          )}
        </View>
        <HumText type="meta" color={colors.textSecondary}>
          {week.footer}
        </HumText>
      </Card>
      {week.exceptions.map((text) => (
        <HumText key={text} type="body" color={colors.textPrimary}>
          {text}
        </HumText>
      ))}
      {week.quiet ? (
        <QuietLine text={week.quiet} spaceAbove={spacing.sm} />
      ) : null}
      {week.affected.length > 0 ? (
        <Group>
          {week.affected.map((row, i) => (
            <WorkOrderRow
              key={row.id}
              row={row}
              first={i === 0}
              onOpen={onOpen}
            />
          ))}
        </Group>
      ) : null}
      {week.later.map((day) => (
        <View key={day.day} style={styles.section}>
          <Heading text={day.label} />
          <Group>
            {day.rows.map((row, i) => (
              <WorkOrderRow
                key={row.id}
                row={row}
                first={i === 0}
                onOpen={onOpen}
              />
            ))}
          </Group>
        </View>
      ))}
    </View>
  );
}

/** A work order's tag, title, then time and reason; the row opens it. */
function WorkOrderRow({
  row,
  first,
  onOpen,
}: {
  row: WorkRow;
  first: boolean;
  onOpen: (id: string) => void;
}) {
  const { colors } = useShell();
  return (
    <Press
      label={row.label}
      onPress={() => onOpen(row.id)}
      style={[
        styles.row,
        !first && styles.divided,
        { borderColor: colors.hairline },
      ]}
    >
      <View style={styles.rowText}>
        <RecordTag code={unbroken(row.code)} />
        <HumText type="row-title" color={colors.textPrimary}>
          {unbroken(row.title)}
        </HumText>
        {row.meta.length > 0 ? (
          <MetaLine parts={row.meta} type="meta" color={colors.textSecondary} />
        ) : null}
      </View>
      <Icon name="chevron-right" size={14} color={colors.textSecondary} />
    </Press>
  );
}

function RequestsGroup({ section, actions }: GroupProps<"requests">) {
  const { colors } = useShell();
  if (pending(section.state))
    return (
      <View style={styles.section}>
        <Heading text={words.myRequests} />
        <Card>
          <Pending
            kind="requests"
            state={section.state}
            rows={3}
            onRetry={actions.onRetry}
          />
        </Card>
      </View>
    );
  return (
    <View style={styles.section}>
      {section.quiet ? (
        <QuietLine text={section.quiet} spaceAbove={spacing.sm} />
      ) : null}
      {section.firstUse ? (
        <HumText type="body" color={colors.textSecondary}>
          {section.firstUse}
        </HumText>
      ) : null}
      {section.groups.map((group) => (
        <View key={group.id} style={styles.section}>
          <Heading text={group.title} />
          <Group>
            {group.rows.map((row, i) => (
              <RequestItem
                key={row.id}
                row={row}
                first={i === 0}
                onOpen={actions.onOpenRequest}
              />
            ))}
          </Group>
        </View>
      ))}
    </View>
  );
}

/**
 * A request in its reading order: description, `Approved · Fri 11 Dec` as
 * plain text, then the
 * linked status or public reason. Every line wraps; the chevron sits
 * outside the text column.
 */
function RequestItem({
  row,
  first,
  onOpen,
}: {
  row: RequestRow;
  first: boolean;
  onOpen: (id: string) => void;
}) {
  const { colors } = useShell();
  return (
    <Press
      label={row.label}
      onPress={() => onOpen(row.id)}
      style={[
        styles.row,
        !first && styles.divided,
        { borderColor: colors.hairline },
      ]}
    >
      <View style={styles.rowText}>
        <HumText type="row-title" color={colors.textPrimary}>
          {row.description}
        </HumText>
        <MetaLine
          parts={[row.stateText, row.date]}
          type="meta"
          color={colors.textSecondary}
        />
        {row.extra ? (
          <HumText type="body" color={colors.textSecondary}>
            {row.extra}
          </HumText>
        ) : null}
      </View>
      <Icon name="chevron-right" size={14} color={colors.textSecondary} />
    </Press>
  );
}

function ReviewGroup({ section, actions }: GroupProps<"review">) {
  if (pending(section.state))
    return (
      <View style={styles.section}>
        <Heading text={section.title} />
        <Card>
          <Pending
            kind="review"
            state={section.state}
            rows={2}
            onRetry={actions.onRetry}
          />
        </Card>
      </View>
    );
  if (section.quiet)
    return <QuietLine text={section.quiet} spaceAbove={spacing.lg} />;
  return (
    <View style={styles.section}>
      <Heading text={section.title} />
      <Group>
        {section.rows.map((row, i) => (
          <WorkOrderRow
            key={row.id}
            row={{ ...row, meta: [row.reason] }}
            first={i === 0}
            onOpen={actions.onOpenWorkOrder}
          />
        ))}
      </Group>
    </View>
  );
}

function ComplianceGroup({
  section,
  actions,
  timeZone,
}: GroupProps<"pmCompliance"> & { timeZone: string }) {
  const { colors } = useShell();
  const { answer } = section;
  const notes =
    section.note === "offline" ? (
      <OfflineLines savedAt={section.savedAt} timeZone={timeZone} />
    ) : section.note === "failed" ? (
      <View style={styles.pending}>
        <HumText type="body" color={colors.textSecondary}>
          {complianceCopy.loadFailed}
        </HumText>
        <TextButton
          label={words.retry}
          onPress={actions.onRetryCompliance}
          align="start"
        />
      </View>
    ) : null;
  if (!answer)
    return (
      <Card>
        <HumText
          type="title-section"
          color={colors.textPrimary}
          accessibilityRole="header"
        >
          {complianceCopy.title}
        </HumText>
        <Pending
          kind="pmCompliance"
          state={section.state}
          rows={1}
          onRetry={actions.onRetryCompliance}
        />
      </Card>
    );
  const { site } = answer;
  if (section.lifted)
    return (
      <View style={styles.section}>
        <NumberCard
          site={site}
          tone={section.tone}
          lifted
          sentence={homeSentence(site)}
          more={null}
        >
          <SecondaryAction
            label={complianceCopy.openReport}
            onPress={actions.onOpenCompliance}
          />
        </NumberCard>
        {notes}
      </View>
    );
  const detail =
    site.rate === null ? complianceCopy.nothingDue : homeDetail(site);
  const target = site.target === null ? null : targetText(site.target);
  return (
    <View style={styles.section}>
      <Group>
        <Press
          label={[
            complianceCopy.title,
            section.period,
            detail,
            site.rate === null ? null : rateText(site.rate),
            target,
            stateText(site.state),
          ]
            .filter(Boolean)
            .join(", ")}
          onPress={actions.onOpenCompliance}
          style={styles.row}
        >
          <View style={styles.rowText}>
            <HumText type="row-title" color={colors.textPrimary}>
              {complianceCopy.title}
            </HumText>
            {section.period ? (
              <HumText type="meta" color={colors.textSecondary}>
                {section.period}
              </HumText>
            ) : null}
            <HumText type="body" color={colors.textSecondary}>
              {detail}
            </HumText>
            {target ? (
              <HumText type="body" color={colors.textSecondary}>
                {target}
              </HumText>
            ) : null}
            <StateLine state={site.state} tone={section.tone} />
          </View>
          {site.rate === null ? null : (
            <HumText
              type="title-section"
              color={colors.textPrimary}
              style={styles.tabular}
            >
              {rateText(site.rate)}
            </HumText>
          )}
          <Icon name="chevron-right" size={14} color={colors.textSecondary} />
        </Press>
      </Group>
      {notes}
    </View>
  );
}

const styles = StyleSheet.create({
  // 16 between groups, 12 within (DESIGN.md *Fit and feedback*).
  stack: { gap: spacing.lg },
  section: { gap: spacing.md },
  title: { gap: spacing.unit },
  fill: { flex: 1 },
  strong: { fontWeight: "600" },
  tabular: { fontVariant: ["tabular-nums"] },
  notice: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.md,
  },
  noticeLine: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  pending: { gap: spacing.sm },
  card: { gap: spacing.md, padding: spacing.md },
  heading: {
    paddingHorizontal: spacing.unit,
    fontWeight: "600",
    textTransform: "uppercase",
  },
  group: {
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  skeleton: { height: 44, borderRadius: radius.md },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 60,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  divided: { borderTopWidth: StyleSheet.hairlineWidth },
  rowText: { flex: 1, gap: 2 },
  memberColumns: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: spacing.md,
    columnGap: spacing.sm,
  },
  // Four 72-wide columns fit a 375pt phone's card; names wrap inside one.
  memberColumn: {
    width: 72,
    alignItems: "center",
    gap: spacing.unit,
    borderRadius: radius.md,
  },
  memberRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  memberText: { alignSelf: "stretch", gap: 2 },
  centred: { textAlign: "center" },
  initial: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  chart: { flexDirection: "row" },
  column: { flex: 1, alignItems: "center", gap: spacing.unit },
  barTrack: {
    height: 72,
    width: "60%",
    justifyContent: "flex-end",
  },
  bar: { width: "100%", borderRadius: radius.sm },
  dayRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 44,
    paddingVertical: spacing.sm,
  },
});
