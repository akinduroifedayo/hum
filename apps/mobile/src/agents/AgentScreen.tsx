import {
  type AgentDetail,
  type AgentKey,
  type AgentRow,
  agentGrantCopy,
  roleName,
  spokenText,
} from "@hum/session";
import { iconSize, peopleStyle, radius, spacing } from "@hum/tokens";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from "react-native";
import { Section, Tag } from "../asset-types/ui";
import { TextButton } from "../auth/ui";
import {
  loadError,
  noConnection,
  peopleScreen,
  personScreen,
} from "../people/copy.ts";
import { type Outcome, siteChips } from "../people/model.ts";
import { PeopleHeader, RoleWords } from "../people/ui";
import { switchLook } from "../primitives.ts";
import { ActionButton } from "../shell/action-button";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { largeTextScale, screenMargin } from "../shell/layout.ts";
import { HumText, LargeTitle, RecordTag, useShell } from "../shell/ui";
import { Banner } from "../sites/ui";
import { ListRow, Notice, Panel, PanelRow } from "../work-orders/blocks";
import type { AgentsApi } from "./api.ts";
import { askRevoke } from "./ask-revoke";
import { agentRow, agentScreen, readOnly, revokeKey } from "./copy.ts";
import {
  agentKeyOffNote,
  agentOutcome,
  agentRoles,
  agentSubLine,
  keyLine,
  lastActivity,
  mayOpenAgentTrail,
  mayRevoke,
  onlyAdminLine,
  readOnlyRow,
  revokedLine,
} from "./model.ts";
import { AgentPlate } from "./ui";

/** DESIGN *Loading*: skeletons show only after 300ms, static. */
const SKELETON_MS = 300;

/**
 * An agent's page on a phone (#571, #573): roles read-only, the `Read-only`
 * switch, each active key with `Revoke key`, and Last activity. Agents,
 * grants and new keys are set on the web, so no key is ever issued or shown
 * here.
 */
export function AgentScreen({
  id,
  row,
  site,
  api,
  live,
  saved,
  onRefused,
  onUnreachable,
  onChanged,
  onLost,
  onBack,
  onOpenTrail,
}: {
  id: string;
  /** The list row it opened from, shown until the page loads. */
  row: AgentRow | null;
  site: { time_zone: string };
  api: AgentsApi;
  /** The list has the latest answer: key actions may be offered. */
  live: boolean;
  /** Agent pages loaded this session, kept in memory only. */
  saved: Map<string, AgentDetail>;
  onRefused: (action: string) => void;
  onUnreachable: () => void;
  /** The agent changed: the list loads again. */
  onChanged: () => void;
  onLost: (error: "signed_out" | "session_ended") => void;
  onBack: () => void;
  /** Opens the audit trail filtered to this agent; null without the trail. */
  onOpenTrail?: ((agent: { id: string; name: string }) => void) | null;
}) {
  const { colors, platform, type, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const [detail, setDetail] = useState<AgentDetail | null>(
    () => saved.get(id) ?? null,
  );
  const [failed, setFailed] = useState(false);
  const [slow, setSlow] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);
  /** The position asked for, shown until the server answers. */
  const [switching, setSwitching] = useState<boolean | null>(null);
  const [switchFailed, setSwitchFailed] = useState(false);
  const detailRequest = useRef(0);
  const callbacks = useRef({
    onRefused,
    onUnreachable,
    onChanged,
    onLost,
    onBack,
  });
  callbacks.current = { onRefused, onUnreachable, onChanged, onLost, onBack };

  const keep = useCallback(
    (agent: AgentDetail) => {
      saved.set(agent.id, agent);
      setDetail(agent);
      setFailed(false);
    },
    [saved],
  );

  /** Handles a refusal, a lost session or no connection; true on success. */
  const settle = useCallback(
    <T,>(
      result: Outcome<T>,
      action: string,
    ): result is {
      kind: "ok";
      value: T;
    } => {
      const on = callbacks.current;
      switch (result.kind) {
        case "ok":
          return true;
        case "refused":
          on.onRefused(action);
          break;
        case "lost":
          on.onLost(result.error);
          break;
        case "unreachable":
          on.onUnreachable();
          break;
        default:
          setFailed(true);
      }
      return false;
    },
    [],
  );

  const load = useCallback(() => {
    const request = ++detailRequest.current;
    setFailed(false);
    api.detail(id).then((answer) => {
      if (request !== detailRequest.current) return;
      const result = agentOutcome(answer);
      if (result.kind === "stale") {
        callbacks.current.onChanged();
        return callbacks.current.onBack();
      }
      if (settle(result, revokeKey.refused(row?.kind))) keep(result.value);
    });
  }, [api, id, row?.kind, keep, settle]);

  useEffect(() => {
    if (live) load();
  }, [live, load]);

  useEffect(() => {
    if (detail) return;
    const timer = setTimeout(() => setSlow(true), SKELETON_MS);
    return () => clearTimeout(timer);
  }, [detail]);

  const revoke = (key: AgentKey) => {
    if (!detail || !mayRevoke(detail, key.id, live) || revoking) return;
    askRevoke(detail.name, detail.waiting_proposals, () => {
      setRevoking(key.id);
      api.revoke(id, key.id).then((answer) => {
        setRevoking(null);
        const result = agentOutcome(answer);
        if (result.kind === "stale") return load();
        if (!settle(result, revokeKey.refused(detail.kind))) return;
        detailRequest.current++;
        callbacks.current.onChanged();
        if (!result.value.agent) return callbacks.current.onBack();
        keep(result.value.agent);
      });
    });
  };

  const switchReadOnly = (on: boolean) => {
    if (!detail || !live || !detail.may_act || switching !== null) return;
    setSwitching(on);
    setSwitchFailed(false);
    api.readOnly(id, on).then((answer) => {
      setSwitching(null);
      const result = agentOutcome(answer);
      if (result.kind === "stale") return load();
      if (result.kind === "failed") {
        setSwitchFailed(true);
        if (ios) AccessibilityInfo.announceForAccessibility(readOnly.failed);
        return;
      }
      if (!settle(result, readOnly.refused(detail.kind))) return;
      detailRequest.current++;
      callbacks.current.onChanged();
      if (!result.value.agent) return callbacks.current.onBack();
      keep(result.value.agent);
    });
  };

  const shown = detail ?? row;
  const background = colors.canvas;

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <PeopleHeader
        title={ios ? null : agentRow.badge(shown?.kind)}
        backLabel={peopleScreen.title}
        onBack={onBack}
      />
      <ScrollView
        contentContainerStyle={[
          styles.body,
          { paddingBottom: bottomInset + spacing["3xl"] },
        ]}
      >
        {shown ? (
          <View style={[styles.header, large && styles.stacked]}>
            <AgentPlate kind={shown.kind} />
            <View style={[styles.who, large ? null : styles.fill]}>
              <LargeTitle
                text={shown.name}
                kind="record"
                margin={
                  large
                    ? undefined
                    : screenMargin +
                      (peopleStyle.native.avatar.detail + spacing.lg) / 2
                }
              />
              <HumText
                type="body-large"
                text={type.fact}
                color={colors.textSecondary}
              >
                {[agentRow.badge(shown.kind), agentSubLine(shown)].join(" · ")}
              </HumText>
            </View>
          </View>
        ) : null}
        {detail ? (
          <KeyOffNote detail={detail} timeZone={site.time_zone} />
        ) : null}
        {live ? null : (
          <Banner
            icon="no-connection"
            lead={noConnection.title}
            body=""
            inset
          />
        )}
        {failed && !detail ? (
          <Banner
            icon="alert"
            lead={agentScreen.loadFailed}
            body=""
            inset
            action={
              live ? { label: loadError.action, onPress: load } : undefined
            }
          />
        ) : null}
        {detail ? (
          <Sections
            detail={detail}
            timeZone={site.time_zone}
            live={live}
            revoking={revoking}
            onRevoke={revoke}
            switching={switching}
            switchFailed={switchFailed}
            onReadOnly={switchReadOnly}
            onOpenTrail={
              onOpenTrail
                ? () => onOpenTrail({ id: detail.id, name: detail.name })
                : null
            }
          />
        ) : !failed && slow ? (
          <Skeleton />
        ) : null}
      </ScrollView>
    </View>
  );
}

/** Key off (#1008): the neutral note of an `Access ended` person page, never a warning. */
function KeyOffNote({
  detail,
  timeZone,
}: {
  detail: AgentDetail;
  timeZone: string;
}) {
  const { colors } = useShell();
  const note = agentKeyOffNote(detail, timeZone);
  if (!note) return null;
  return (
    <Notice
      icon="people"
      color={colors.textPrimary}
      iconColor={colors.textSecondary}
      title={note.title}
      body={note.body}
    />
  );
}

function Sections({
  detail,
  timeZone,
  live,
  revoking,
  onRevoke,
  switching,
  switchFailed,
  onReadOnly,
  onOpenTrail,
}: {
  detail: AgentDetail;
  timeZone: string;
  live: boolean;
  revoking: string | null;
  onRevoke: (key: AgentKey) => void;
  switching: boolean | null;
  switchFailed: boolean;
  onReadOnly: (on: boolean) => void;
  onOpenTrail: (() => void) | null;
}) {
  const { colors, type } = useShell();
  const now = new Date();
  const roles = agentRoles(detail);
  const onlyAdmin = onlyAdminLine(detail);
  const readOnlyAt = readOnlyRow(detail, live);
  const activity = lastActivity(detail, timeZone, now);
  const onlyAdminText = onlyAdmin ? (
    <HumText type="body" color={colors.textSecondary}>
      {onlyAdmin}
    </HumText>
  ) : null;
  return (
    <>
      <Section title={agentScreen.roles} flush>
        {roles.company ? (
          <ListRow
            leading={
              <Icon
                name="house"
                size={iconSize.prominent}
                color={colors.textSecondary}
              />
            }
            title={roleName(roles.company)}
            under={<Tag label={personScreen.companyApplies} />}
            label={[roleName(roles.company), personScreen.companyApplies].join(
              ", ",
            )}
          />
        ) : null}
        {roles.sites.map((site) => (
          <ListRow
            key={site.id}
            leading={<RecordTag code={site.code} />}
            title={site.name}
            titleLines={2}
            under={<RoleWords chips={siteChips(detail, site.roles)} />}
            label={[site.name, ...site.roles.map(roleName)].join(", ")}
          />
        ))}
        {!roles.company && roles.sites.length === 0 ? (
          <PanelRow>
            <Tag label={personScreen.none} />
          </PanelRow>
        ) : null}
      </Section>
      {readOnlyAt ? (
        <View style={styles.section}>
          {onlyAdminText}
          <Panel>
            <ReadOnlyRow
              on={switching ?? readOnlyAt.on}
              control={readOnlyAt.control}
              disabled={readOnlyAt.disabled || switching !== null}
              onChange={onReadOnly}
            />
          </Panel>
          {switchFailed ? (
            <View accessible accessibilityLiveRegion="polite">
              <HumText type="body" color={colors.redlineText}>
                {readOnly.failed}
              </HumText>
            </View>
          ) : null}
        </View>
      ) : null}
      <View style={styles.section}>
        <Section
          title={agentScreen.key}
          note={String(detail.keys.length)}
          flush
        />
        {readOnlyAt ? null : onlyAdminText}
        <Panel>
          {detail.keys.map((key) => {
            const line = keyLine(key, timeZone, now, detail);
            return (
              <View key={key.id} style={styles.keyRow}>
                <View accessible style={styles.keyLines}>
                  <HumText
                    type="body-large"
                    text={type.rowTitle}
                    color={colors.textPrimary}
                  >
                    {`${line.lead} `}
                    <HumText
                      type="body-large"
                      text={type.rowTitle}
                      mono
                      color={colors.textPrimary}
                    >
                      {line.lastFour}
                    </HumText>
                  </HumText>
                  {line.off ? (
                    <HumText
                      type="body"
                      text={type.rowMeta}
                      color={colors.textPrimary}
                    >
                      {line.off}
                    </HumText>
                  ) : null}
                  <HumText
                    type="body"
                    text={type.rowMeta}
                    color={colors.textSecondary}
                  >
                    {line.meta}
                  </HumText>
                </View>
                {detail.may_act ? (
                  <ActionButton
                    tone="danger"
                    size="list"
                    label={agentScreen.revoke}
                    disabled={!mayRevoke(detail, key.id, live)}
                    busy={revoking === key.id}
                    onPress={() => onRevoke(key)}
                  />
                ) : null}
              </View>
            );
          })}
          {detail.keys.length === 0 && detail.revoked ? (
            <View accessible style={styles.revokedRow}>
              <Icon
                name="lock"
                size={iconSize.standard}
                color={colors.textSecondary}
              />
              <HumText
                type="body"
                text={type.rowMeta}
                color={colors.textSecondary}
                style={styles.fill}
              >
                {revokedLine(detail.revoked, timeZone, now)}
              </HumText>
            </View>
          ) : null}
        </Panel>
        <HumText type="body" color={colors.textSecondary}>
          {agentScreen.webOnly}
        </HumText>
      </View>
      {activity ? (
        <View style={styles.section}>
          <Section title={agentScreen.lastActivity} flush>
            {activity.lastChange ? (
              <View accessible style={styles.keyText}>
                {activity.lastChange.title ? (
                  <ActivityTitle text={activity.lastChange.title} />
                ) : null}
                <HumText
                  type="body"
                  text={type.rowMeta}
                  color={colors.textSecondary}
                >
                  {activity.lastChange.line}
                </HumText>
              </View>
            ) : null}
            {activity.keys.length > 0 ? (
              <View accessible style={styles.keyText}>
                <ActivityTitle text={agentScreen.keyLastUsed} />
                {activity.keys.map(({ ending, used }) => (
                  <HumText
                    key={`${ending} ${used}`}
                    type="body"
                    text={type.rowMeta}
                    color={colors.textSecondary}
                  >
                    <HumText
                      type="body"
                      text={type.rowMeta}
                      mono
                      color={colors.textSecondary}
                    >
                      {ending}
                    </HumText>
                    {` · ${used}`}
                  </HumText>
                ))}
              </View>
            ) : null}
            {activity.recent.length > 0 ? (
              <View style={styles.keyText}>
                <ActivityTitle text={agentGrantCopy.recent} />
                {activity.recent.map((item) => (
                  <View key={item.id} accessible style={styles.recentItem}>
                    <HumText
                      type="body"
                      text={type.rowMeta}
                      color={colors.textSecondary}
                    >
                      {item.line}
                    </HumText>
                    {item.outcome ? <Tag label={item.outcome} /> : null}
                  </View>
                ))}
              </View>
            ) : null}
          </Section>
          {onOpenTrail && mayOpenAgentTrail(detail, live, true) ? (
            <TextButton
              align="start"
              icon="history"
              label={agentGrantCopy.openInAuditTrail}
              onPress={onOpenTrail}
            />
          ) : null}
        </View>
      ) : null}
    </>
  );
}

/** What the lines under it are about: `Last change`, `Key last used`. */
function ActivityTitle({ text }: { text: string }) {
  const { colors, type } = useShell();
  return (
    <HumText type="body-large" text={type.rowTitle} color={colors.textPrimary}>
      {text}
    </HumText>
  );
}

function ReadOnlyRow({
  on,
  control,
  disabled,
  onChange,
}: {
  on: boolean;
  control: "switch" | "text";
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  const { colors, type, fontScale } = useShell();
  const stacked = fontScale >= largeTextScale;
  const label = agentGrantCopy.readOnly;
  const help = agentGrantCopy.readOnlyHelp;
  return (
    <View
      accessible={control === "text"}
      style={stacked ? styles.stackedRow : styles.switchRow}
    >
      <View style={stacked ? undefined : styles.fill}>
        <HumText type="body-large" text={type.fact} color={colors.textPrimary}>
          {label}
        </HumText>
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {help}
        </HumText>
      </View>
      {control === "switch" ? (
        <Switch
          accessibilityLabel={spokenText(label)}
          accessibilityHint={help}
          value={on}
          disabled={disabled}
          onValueChange={onChange}
          {...switchLook(colors, stacked)}
        />
      ) : on ? (
        <Tag icon="hold" label={label} />
      ) : null}
    </View>
  );
}

function Skeleton() {
  const { colors, scheme } = useShell();
  const fill = scheme === "dark" ? colors.surfaceElevated : colors.hairline;
  return (
    <View
      accessible
      accessibilityLabel={spokenText(agentScreen.loading)}
      style={styles.section}
    >
      {[120, 200, 160].map((width) => (
        <View
          key={width}
          style={[styles.skeletonLine, { width, backgroundColor: fill }]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: {
    gap: spacing.xl,
    paddingHorizontal: screenMargin,
    paddingTop: spacing.sm,
  },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.lg },
  stacked: { flexDirection: "column", alignItems: "flex-start" },
  who: { gap: spacing.unit / 2 },
  section: { gap: spacing.sm },
  keyRow: {
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  keyLines: { gap: spacing.unit },
  keyText: {
    gap: spacing.unit,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  recentItem: { gap: spacing.unit / 2, paddingTop: spacing.sm },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  stackedRow: {
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  revokedRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  skeletonLine: {
    height: peopleStyle.native.skeleton.lineHeight,
    borderRadius: radius.sm,
  },
});
