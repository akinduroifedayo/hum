import {
  type AgentDetail,
  type AgentKey,
  type AgentRow,
  roleName,
  spokenText,
} from "@hum/session";
import { iconSize, peopleStyle, radius, spacing } from "@hum/tokens";
import { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  loadError,
  noConnection,
  peopleScreen,
  personScreen,
} from "../people/copy.ts";
import { type Outcome, siteChips } from "../people/model.ts";
import {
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
import { HumText, useShell } from "../shell/ui";
import { Banner } from "../sites/ui";
import type { AgentsApi } from "./api.ts";
import { askRevoke } from "./ask-revoke";
import { agentScreen, revokeKey } from "./copy.ts";
import {
  agentOutcome,
  agentRoles,
  agentSubLine,
  keyLastUsed,
  keyLine,
  mayRevoke,
  onlyAdminLine,
  revokedLine,
} from "./model.ts";
import { AgentName, AgentTile } from "./ui";

/** DESIGN *Loading*: skeletons show only after 300ms, static. */
const SKELETON_MS = 300;

/**
 * An agent's page on a phone (#571): roles read-only, each active key with
 * `Revoke key`, and when each key was last used. Agents, grants and new
 * keys are set on the web, so no key is ever issued or shown here.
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
          />
        ) : !failed && slow ? (
          <Skeleton />
        ) : null}
      </ScrollView>
    </View>
  );
}

function Sections({
  detail,
  timeZone,
  live,
  revoking,
  onRevoke,
}: {
  detail: AgentDetail;
  timeZone: string;
  live: boolean;
  revoking: string | null;
  onRevoke: (key: AgentKey) => void;
}) {
  const { colors } = useShell();
  const now = new Date();
  const roles = agentRoles(detail);
  const onlyAdmin = onlyAdminLine(detail);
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
      <View style={styles.section}>
        <SectionTitle title={agentScreen.key} />
        {onlyAdmin ? (
          <HumText type="body" color={colors.textSecondary}>
            {onlyAdmin}
          </HumText>
        ) : null}
        <Card>
          {detail.keys.map((key) => {
            const line = keyLine(key, timeZone, now);
            return (
              <View key={key.id} style={styles.keyRow}>
                <View accessible style={styles.keyLines}>
                  <HumText type="body-large" color={colors.textPrimary}>
                    {`${line.lead} `}
                    <HumText type="body-large" mono color={colors.textPrimary}>
                      {line.lastFour}
                    </HumText>
                  </HumText>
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
      {detail.keys.length > 0 ? (
        <View style={styles.section}>
          <SectionTitle title={agentScreen.lastActivity} />
          <Card>
            <View accessible style={styles.keyText}>
              <HumText type="body-large" color={colors.textPrimary}>
                {agentScreen.keyLastUsed}
              </HumText>
              {detail.keys.map((key) => (
                <HumText
                  key={key.id}
                  type="body"
                  mono
                  color={colors.textSecondary}
                >
                  {keyLastUsed(key, timeZone, now)}
                </HumText>
              ))}
            </View>
          </Card>
        </View>
      ) : null}
    </>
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
