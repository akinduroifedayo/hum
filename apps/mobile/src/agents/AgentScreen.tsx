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
import {
  loadError,
  noConnection,
  peopleScreen,
  personScreen,
} from "../people/copy.ts";
import { type Outcome, siteChips } from "../people/model.ts";
import {
  Badge,
  Card,
  Chips,
  CodeTile,
  IconTile,
  OutlineButton,
  PeopleHeader,
  SectionTitle,
} from "../people/ui";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { Banner } from "../sites/ui";
import type { AgentsApi } from "./api.ts";
import { askRevoke } from "./ask-revoke";
import { agentScreen, readOnly, revokeKey } from "./copy.ts";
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
import { AgentName, AgentTile } from "./ui";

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
  const { colors, platform, scheme } = useShell();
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
      if (settle(result, revokeKey.refused)) keep(result.value);
    });
  }, [api, id, keep, settle]);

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
    askRevoke(detail.name, () => {
      setRevoking(key.id);
      api.revoke(id, key.id).then((answer) => {
        setRevoking(null);
        const result = agentOutcome(answer);
        if (result.kind === "stale") return load();
        if (!settle(result, revokeKey.refused)) return;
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
      if (!settle(result, readOnly.refused)) return;
      detailRequest.current++;
      callbacks.current.onChanged();
      if (!result.value.agent) return callbacks.current.onBack();
      keep(result.value.agent);
    });
  };

  const shown = detail ?? row;
  const background =
    ios || scheme === "dark" ? colors.canvas : colors.surfaceElevated;

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <PeopleHeader
        title={ios ? null : agentScreen.title}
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
          <View style={styles.header}>
            <AgentTile />
            <View style={styles.fill}>
              <AgentName name={shown.name} type="title-page" wrap />
              <HumText type="body" color={colors.textSecondary}>
                {agentSubLine(shown)}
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
            stacked
          />
        )}
        {failed && !detail ? (
          <Banner
            icon="alert"
            lead={agentScreen.loadFailed}
            body=""
            inset
            stacked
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
  const { colors, scheme } = useShell();
  const note = agentKeyOffNote(detail, timeZone);
  if (!note) return null;
  return (
    <View
      accessible
      style={[
        styles.note,
        {
          backgroundColor: colors.surface,
          borderColor: scheme === "dark" ? colors.hairline : "transparent",
        },
      ]}
    >
      <Icon
        name="people"
        size={iconSize.standard}
        color={colors.textSecondary}
      />
      <View style={styles.fill}>
        <HumText type="body" color={colors.textPrimary} style={styles.strong}>
          {note.title}
        </HumText>
        <HumText type="body" color={colors.textSecondary}>
          {note.body}
        </HumText>
      </View>
    </View>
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
  const { colors } = useShell();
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
      <View style={styles.section}>
        <SectionTitle title={agentScreen.roles} />
        <Card>
          {roles.company ? (
            <View accessible style={styles.roleRow}>
              <IconTile name="house" />
              <View style={styles.fill}>
                <HumText type="body-large" color={colors.textPrimary}>
                  {roleName(roles.company)}
                </HumText>
                <HumText type="body" color={colors.textSecondary}>
                  {personScreen.companyApplies}
                </HumText>
              </View>
            </View>
          ) : null}
          {roles.sites.map((site) => (
            <View
              key={site.id}
              accessible
              accessibilityLabel={spokenText(
                [site.name, ...site.roles.map(roleName)].join(", "),
              )}
              style={styles.roleRow}
            >
              <CodeTile code={site.code} current={false} hairline />
              <View style={styles.siteText}>
                <HumText type="body-large" color={colors.textPrimary}>
                  {site.name}
                </HumText>
                <Chips chips={siteChips(detail, site.roles)} />
              </View>
            </View>
          ))}
          {!roles.company && roles.sites.length === 0 ? (
            <View style={styles.roleRow}>
              <HumText type="body" color={colors.textSecondary}>
                {personScreen.none}
              </HumText>
            </View>
          ) : null}
        </Card>
      </View>
      {readOnlyAt ? (
        <View style={styles.section}>
          {onlyAdminText}
          <Card>
            <ReadOnlyRow
              on={switching ?? readOnlyAt.on}
              control={readOnlyAt.control}
              disabled={readOnlyAt.disabled || switching !== null}
              onChange={onReadOnly}
            />
          </Card>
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
        <SectionTitle title={agentScreen.key} />
        {readOnlyAt ? null : onlyAdminText}
        <Card>
          {detail.keys.map((key) => {
            const line = keyLine(key, timeZone, now, detail);
            return (
              <View key={key.id} style={styles.keyRow}>
                <View accessible style={styles.keyLines}>
                  <HumText type="body-large" color={colors.textPrimary}>
                    {`${line.lead} `}
                    <HumText type="body-large" mono color={colors.textPrimary}>
                      {line.lastFour}
                    </HumText>
                  </HumText>
                  {line.off ? (
                    <HumText type="body" color={colors.textPrimary}>
                      {line.off}
                    </HumText>
                  ) : null}
                  <HumText type="body" color={colors.textSecondary}>
                    {line.meta}
                  </HumText>
                </View>
                {detail.may_act ? (
                  <OutlineButton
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
                color={colors.textSecondary}
                style={styles.fill}
              >
                {revokedLine(detail.revoked, timeZone, now)}
              </HumText>
            </View>
          ) : null}
        </Card>
        <HumText type="meta" color={colors.textMuted}>
          {agentScreen.webOnly}
        </HumText>
      </View>
      {activity ? (
        <View style={styles.section}>
          <SectionTitle title={agentScreen.lastActivity} />
          <Card>
            {activity.lastChange ? (
              <View accessible style={styles.keyText}>
                {activity.lastChange.title ? (
                  <HumText type="body-large" color={colors.textPrimary}>
                    {activity.lastChange.title}
                  </HumText>
                ) : null}
                <HumText type="body" color={colors.textSecondary}>
                  {activity.lastChange.line}
                </HumText>
              </View>
            ) : null}
            {activity.keys.length > 0 ? (
              <View accessible style={styles.keyText}>
                <HumText type="body-large" color={colors.textPrimary}>
                  {agentScreen.keyLastUsed}
                </HumText>
                {activity.keys.map((line) => (
                  <HumText
                    key={line}
                    type="body"
                    mono
                    color={colors.textSecondary}
                  >
                    {line}
                  </HumText>
                ))}
              </View>
            ) : null}
            {activity.recent.length > 0 ? (
              <View style={styles.keyText}>
                <HumText type="body-large" color={colors.textPrimary}>
                  {agentGrantCopy.recent}
                </HumText>
                {activity.recent.map((item) => (
                  <View key={item.id} accessible style={styles.recentItem}>
                    <HumText type="body" color={colors.textSecondary}>
                      {item.line}
                    </HumText>
                    {item.outcome ? (
                      <HumText type="meta" color={colors.textMuted}>
                        {item.outcome}
                      </HumText>
                    ) : null}
                  </View>
                ))}
              </View>
            ) : null}
          </Card>
          {onOpenTrail && mayOpenAgentTrail(detail, live, true) ? (
            <OpenTrail onPress={onOpenTrail} />
          ) : null}
        </View>
      ) : null}
    </>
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
  const { colors, platform, fontScale } = useShell();
  const stacked = fontScale >= largeTextScale;
  const label = agentGrantCopy.readOnly;
  const help = agentGrantCopy.readOnlyHelp;
  return (
    <View
      accessible={control === "text"}
      style={[
        stacked ? styles.stackedRow : styles.switchRow,
        { minHeight: touchTarget[platform].size + 8 },
      ]}
    >
      <View style={stacked ? undefined : styles.fill}>
        <HumText type="body-large" color={colors.textPrimary}>
          {label}
        </HumText>
        <HumText type="body" color={colors.textSecondary}>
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
          style={stacked ? styles.leadingSwitch : undefined}
          trackColor={{
            true: colors.textPrimary,
            false: colors.hairlineStrong,
          }}
          thumbColor={colors.surface}
          ios_backgroundColor={colors.hairlineStrong}
        />
      ) : on ? (
        <Badge icon="hold" label={label} />
      ) : null}
    </View>
  );
}

function OpenTrail({ onPress }: { onPress: () => void }) {
  const { colors, platform } = useShell();
  return (
    <Press
      label={agentGrantCopy.openInAuditTrail}
      onPress={onPress}
      style={[styles.trailLink, { minHeight: touchTarget[platform].size }]}
    >
      <Icon name="history" size={18} color={colors.textPrimary} />
      <HumText type="body" color={colors.textPrimary} style={styles.strong}>
        {agentGrantCopy.openInAuditTrail}
      </HumText>
    </Press>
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
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  header: { flexDirection: "row", alignItems: "flex-start", gap: spacing.lg },
  note: {
    flexDirection: "row",
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
  },
  section: { gap: spacing.sm },
  roleRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  siteText: { flex: 1, gap: spacing.sm },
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
  leadingSwitch: { alignSelf: "flex-start" },
  trailLink: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  strong: { fontWeight: "600" },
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
