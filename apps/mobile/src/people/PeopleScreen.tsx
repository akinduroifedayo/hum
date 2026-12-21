import { t } from "@hum/i18n/mobile";
import {
  type AgentRow,
  type PeopleAndAgentsView,
  type PersonDetail,
  type PersonRow,
  type PersonWithLink,
  roleMatrixCopy,
  type SessionView,
  signInLockedUntil,
  siteClock,
  spokenText,
  withPerson,
} from "@hum/session";
import {
  iconSize,
  nativeTextStyle,
  peopleStyle,
  radius,
  shadows,
  spacing,
} from "@hum/tokens";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Alert, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { AgentScreen } from "../agents/AgentScreen";
import { agentsApi } from "../agents/api.ts";
import { kindFilter } from "../agents/copy.ts";
import { filterAgents, type Kind, mayOpenAgent } from "../agents/model.ts";
import { AgentRowView, AgentsEmpty } from "../agents/ui";
import { SearchEmpty, Segments } from "../asset-types/ui";
import type { AuditAccess } from "../audit/ui";
import { Layer as PageLayer } from "../pms/PmPages";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { barShowsTitle, fabSize, largeTextScale } from "../shell/layout.ts";
import { PinnedBarScope } from "../shell/pinned-bar";
import type { Connection } from "../shell/sync.ts";
import { HumText, LargeTitle, Press, useShell } from "../shell/ui";
import { refused } from "../sites/copy.ts";
import { RETRY_MS, type Reach, sitesStatus } from "../sites/list.ts";
import { Banner, BarIcon, Snackbar } from "../sites/ui";
import { AddPersonSheet } from "./AddPersonSheet";
import { peopleApi } from "./api.ts";
import {
  loadError,
  noConnection,
  peopleScreen,
  personScreen,
  refusedAction,
} from "./copy.ts";
import {
  clock,
  filterPeople,
  manageableSites,
  mayOpenPerson,
  outcome,
  type PeopleMemory,
  rowMeta,
} from "./model.ts";
import { PersonAdded } from "./PersonAdded";
import { PersonScreen, useLockExpiry } from "./PersonScreen";
import { RolesMatrix } from "./RolesMatrix";
import { Avatar, Badge, PeopleHeader, PinnedPrimary } from "./ui";

/** What sits over the list, last on top. */
type Layer =
  | { kind: "person"; id: string; row: PersonRow | null }
  | { kind: "agent"; id: string; row: AgentRow | null }
  | { kind: "add" }
  | { kind: "link"; result: PersonWithLink; via: "added" | "restored" };

export function PeopleScreen({
  view,
  site,
  server,
  token,
  connection,
  memory,
  onChanged,
  onLost,
  onClose,
  audit = null,
  initialPersonId,
  initialAgentId,
  initialKind = "people",
}: {
  view: SessionView;
  /** The open site, whose people the list shows. */
  site: { id: string; name: string; time_zone: string };
  server: string;
  token: string;
  connection: Connection;
  memory: PeopleMemory;
  /** Ask the server for the session again: roles may have changed. */
  onChanged: () => void;
  onLost: (error: "signed_out" | "session_ended") => void;
  onClose: () => void;
  /** Hum's audit trail at this site, for each person's Activity. */
  audit?: AuditAccess | null;
  initialPersonId?: string;
  /** Back from an agent's audit trail: its page opens again (#573). */
  initialAgentId?: string;
  /** Manage › Agents opens the list with Kind set to Agents (#552). */
  initialKind?: Kind;
}) {
  const { colors, platform, scheme, fontScale } = useShell();
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  const api = useMemo(() => peopleApi(server, token), [server, token]);
  const agents = useMemo(() => agentsApi(server, token), [server, token]);
  const [list, setList] = useState<{
    view: PeopleAndAgentsView;
    at: number;
  } | null>(() => memory.lists.get(site.id) ?? null);
  const [reach, setReach] = useState<Reach>("asking");
  const [query, setQuery] = useState("");
  const [agentQuery, setAgentQuery] = useState("");
  const [permission, setPermission] = useState("");
  const [tab, setTab] = useState<Kind | "roles">(initialKind);
  const [layers, setLayers] = useState<Layer[]>(() =>
    initialPersonId
      ? [{ kind: "person", id: initialPersonId, row: null }]
      : initialAgentId
        ? [{ kind: "agent", id: initialAgentId, row: null }]
        : [],
  );
  const listRequest = useRef(0);
  const { connected, notice } = sitesStatus(reach, connection);
  // People change only once this screen's own request has the latest list.
  const live = connected && reach === "answered";

  // The session rebuilds `site` on every render; its fields are what count.
  const { id: siteId, name: siteName } = site;
  const callbacks = useRef({ onChanged, onClose, onLost });
  callbacks.current = { onChanged, onClose, onLost };

  const showPerson = useCallback(
    (person: PersonDetail) => {
      const saved = memory.lists.get(siteId);
      if (!saved) return;
      const next = {
        ...saved,
        view: { ...saved.view, ...withPerson(saved.view, person) },
      };
      memory.lists.set(siteId, next);
      setList(next);
    },
    [memory, siteId],
  );
  const now = new Date();
  useLockExpiry(
    (list?.view.people ?? [])
      .flatMap((p) => signInLockedUntil(p, now) ?? [])
      .sort()[0] ?? null,
  );

  const load = useCallback(
    (refusalAlreadyShown = false) => {
      const request = ++listRequest.current;
      api.list(siteId).then((answer) => {
        if (request !== listRequest.current) return;
        const result = outcome(answer);
        switch (result.kind) {
          case "ok": {
            const loaded = { view: result.value, at: Date.now() };
            memory.lists.set(siteId, loaded);
            setList(loaded);
            return setReach("answered");
          }
          case "unreachable":
            return setReach("unreachable");
          case "lost":
            return callbacks.current.onLost(result.error);
          case "refused":
            if (refusalAlreadyShown) return callbacks.current.onClose();
            return Alert.alert(
              refused.title,
              refused.body(siteName, refusedAction.open),
              [
                {
                  text: refused.ok,
                  onPress: () => {
                    callbacks.current.onChanged();
                    callbacks.current.onClose();
                  },
                },
              ],
              { cancelable: false },
            );
          default:
            return setReach("failed");
        }
      });
    },
    [api, memory, siteId, siteName],
  );

  useEffect(load, [load]);
  useEffect(() => {
    if (reach !== "unreachable") return;
    const timer = setInterval(load, RETRY_MS);
    return () => clearInterval(timer);
  }, [load, reach]);

  const push = (layer: Layer) => setLayers((all) => [...all, layer]);
  const pop = useCallback(() => setLayers((all) => all.slice(0, -1)), []);
  const replace = (layer: Layer) =>
    setLayers((all) => [...all.slice(0, -1), layer]);
  // Back closes the top layer, or the screen when none is open.
  useBack(
    useCallback(
      () => (layers.length > 0 ? pop() : onClose()),
      [layers, pop, onClose],
    ),
  );

  /** A change was refused: the person's roles changed (Foundation rule 10). */
  const refuse = (action: string) =>
    Alert.alert(
      refused.title,
      refused.body(siteName, action),
      [
        {
          text: refused.ok,
          onPress: () => {
            setLayers([]);
            load(true);
            onChanged();
          },
        },
      ],
      { cancelable: false },
    );
  const unreachable = () => setReach("unreachable");

  const rows = list ? filterPeople(list.view.people, query) : [];
  const agentRows = list ? filterAgents(list.view.agents, agentQuery) : [];
  const showAgents = tab === "agents";
  const background =
    ios || scheme === "dark" ? colors.canvas : colors.surfaceElevated;
  const sites = manageableSites(view);
  const mayAdd = tab === "people" && live && sites.length > 0;
  const top = layers.at(-1);

  const banner =
    notice === "no-connection" ? (
      <Banner
        icon="no-connection"
        lead={noConnection.title}
        body={list ? noConnection.saved(clock(list.at)) : noConnection.body}
        inset
        stacked
      />
    ) : notice === "load-error" ? (
      <Banner
        icon="alert"
        lead={list ? loadError.title : loadError.nothingSaved}
        body={list ? loadError.body(clock(list.at)) : ""}
        inset
        stacked
        action={
          ios || !list ? { label: loadError.action, onPress: load } : undefined
        }
      />
    ) : null;

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <PageLayer covered={top !== undefined}>
        <PeopleHeader
          title={ios ? null : peopleScreen.title}
          backLabel={peopleScreen.manage}
          onBack={onClose}
        />
        <PinnedBarScope
          bar={
            mayAdd && ios ? (
              <PinnedPrimary
                label={peopleScreen.addPerson}
                icon="plus"
                background={background}
                onPress={() => push({ kind: "add" })}
              />
            ) : null
          }
        >
          {(clearance) => (
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={[
                styles.body,
                ios && styles.iosBody,
                {
                  paddingBottom:
                    clearance ??
                    bottomInset +
                      (mayAdd ? spacing["3xl"] * 3 : spacing["3xl"]),
                },
              ]}
            >
              {ios || !barShowsTitle(platform, fontScale) ? (
                <View style={ios ? styles.titleBlock : styles.inset}>
                  <LargeTitle
                    text={peopleScreen.title}
                    kind="record"
                    margin={ios ? spacing.lg + spacing.unit : spacing.lg}
                  />
                  {large || !ios ? null : (
                    <HumText type="body" color={colors.textSecondary}>
                      {site.name}
                    </HumText>
                  )}
                </View>
              ) : null}
              {banner ? (
                <View style={ios ? null : styles.inset}>{banner}</View>
              ) : null}
              <View style={ios ? null : styles.inset}>
                <Segments
                  choices={[
                    {
                      value: "people",
                      label: list
                        ? `${roleMatrixCopy.people} · ${list.view.people.length}`
                        : roleMatrixCopy.people,
                    },
                    { value: "agents", label: kindFilter.agents },
                    { value: "roles", label: roleMatrixCopy.roles },
                  ]}
                  value={tab}
                  onChange={setTab}
                  label={peopleScreen.title}
                />
              </View>
              {tab === "roles" ? (
                <View style={[styles.filterGroup, !ios && styles.inset]}>
                  <Filter
                    label={peopleScreen.findPermission}
                    value={permission}
                    onChange={setPermission}
                  />
                  <RolesMatrix query={permission} />
                </View>
              ) : (
                <>
                  {(list || (!notice && reach === "asking")) &&
                  (!showAgents || list?.view.agents.length) ? (
                    <View style={!ios ? styles.inset : null}>
                      {showAgents ? (
                        <Filter
                          value={agentQuery}
                          onChange={setAgentQuery}
                          label={t("mobile.people.findAgent")}
                          count={list ? agentRows.length : undefined}
                        />
                      ) : (
                        <Filter
                          value={query}
                          onChange={setQuery}
                          count={list ? rows.length : undefined}
                        />
                      )}
                    </View>
                  ) : null}
                  {ios || large ? null : (
                    <HumText
                      type="meta"
                      color={colors.textSecondary}
                      accessibilityRole="header"
                      style={[styles.inset, styles.medium]}
                    >
                      {site.name}
                    </HumText>
                  )}
                  {list && showAgents ? (
                    agentRows.length > 0 ? (
                      <View
                        style={
                          ios
                            ? [
                                styles.group,
                                {
                                  backgroundColor: colors.surface,
                                  borderColor:
                                    scheme === "dark"
                                      ? colors.hairline
                                      : "transparent",
                                },
                              ]
                            : null
                        }
                      >
                        {agentRows.map((row, i) => (
                          <Fragment key={row.id}>
                            {i > 0 && ios ? (
                              <View
                                style={[
                                  styles.divider,
                                  { backgroundColor: colors.hairline },
                                ]}
                              />
                            ) : null}
                            <AgentRowView
                              row={row}
                              timeZone={site.time_zone}
                              onPress={
                                mayOpenAgent(row.id, live, memory.agents)
                                  ? () =>
                                      push({ kind: "agent", id: row.id, row })
                                  : undefined
                              }
                            />
                          </Fragment>
                        ))}
                      </View>
                    ) : list.view.agents.length === 0 ? (
                      <View style={styles.inset}>
                        <AgentsEmpty />
                      </View>
                    ) : (
                      <View style={styles.inset}>
                        <SearchEmpty
                          title={peopleScreen.noMatch(agentQuery.trim())}
                          body={null}
                          reset={{
                            label: peopleScreen.resetSearch,
                            onPress: () => setAgentQuery(""),
                          }}
                        />
                      </View>
                    )
                  ) : list ? (
                    rows.length > 0 ? (
                      <View
                        style={
                          ios
                            ? [
                                styles.group,
                                {
                                  backgroundColor: colors.surface,
                                  borderColor:
                                    scheme === "dark"
                                      ? colors.hairline
                                      : "transparent",
                                },
                              ]
                            : null
                        }
                      >
                        {rows.map((row, i) => (
                          <Fragment key={row.id}>
                            {i > 0 && ios ? (
                              <View
                                style={[
                                  styles.divider,
                                  { backgroundColor: colors.hairline },
                                ]}
                              />
                            ) : null}
                            <Row
                              row={row}
                              timeZone={site.time_zone}
                              onPress={
                                mayOpenPerson(row.id, live, memory)
                                  ? () =>
                                      push({ kind: "person", id: row.id, row })
                                  : undefined
                              }
                            />
                          </Fragment>
                        ))}
                      </View>
                    ) : (
                      <View style={styles.inset}>
                        <SearchEmpty
                          title={peopleScreen.noMatch(query.trim())}
                          body={peopleScreen.searchScope(site.name)}
                          reset={{
                            label: peopleScreen.resetSearch,
                            onPress: () => setQuery(""),
                          }}
                        />
                      </View>
                    )
                  ) : reach === "asking" ? (
                    <Skeleton />
                  ) : null}
                </>
              )}
            </ScrollView>
          )}
        </PinnedBarScope>
        {mayAdd && !ios ? (
          <View style={[styles.fabSlot, { bottom: bottomInset + spacing.lg }]}>
            <AddFab onPress={() => push({ kind: "add" })} />
          </View>
        ) : null}
        {!ios && notice === "load-error" && list ? (
          <Snackbar
            text={loadError.snackbar}
            action={{ label: loadError.action, onPress: load }}
            bottom={bottomInset + spacing.lg}
          />
        ) : null}
      </PageLayer>
      {top?.kind === "person" ? (
        <PersonScreen
          key={top.id}
          id={top.id}
          row={top.row}
          site={site}
          server={server}
          organisation={view.organisation.name}
          api={api}
          live={live}
          memory={memory}
          onRefused={refuse}
          onUnreachable={unreachable}
          onChanged={load}
          onPerson={showPerson}
          onRestored={(result) =>
            push({ kind: "link", result, via: "restored" })
          }
          onLost={onLost}
          onBack={pop}
          audit={audit}
        />
      ) : null}
      {top?.kind === "agent" ? (
        <AgentScreen
          key={top.id}
          id={top.id}
          row={top.row}
          site={site}
          api={agents}
          live={live}
          saved={memory.agents}
          onRefused={refuse}
          onUnreachable={unreachable}
          onChanged={load}
          onLost={onLost}
          onBack={pop}
          onOpenTrail={audit?.onOpenAgentTrail ?? null}
        />
      ) : null}
      {top?.kind === "add" && list ? (
        <AddPersonSheet
          organisation={view.organisation.name}
          sites={sites}
          openSiteId={site.id}
          mayGiveCompanyRole={list.view.may_give_company_role}
          signInSites={list.view.sign_in_sites}
          api={api}
          live={live}
          onUnreachable={unreachable}
          onDone={(result, via) => {
            load();
            replace({ kind: "link", result, via });
          }}
          onOpenPerson={(id) => replace({ kind: "person", id, row: null })}
          onRefused={(action) => refuse(action)}
          onLost={onLost}
          onClose={pop}
        />
      ) : null}
      {top?.kind === "link" ? (
        <PersonAdded
          result={top.result}
          via={top.via}
          server={server}
          organisation={view.organisation.name}
          onAddAnother={mayAdd ? () => replace({ kind: "add" }) : undefined}
          onDone={pop}
        />
      ) : null}
    </View>
  );
}

function Row({
  row,
  timeZone,
  onPress,
}: {
  row: PersonRow;
  timeZone: string;
  onPress?: () => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  const meta = rowMeta(row);
  const ended = row.access === "ended";
  const invited = row.access === "invited";
  const lockedUntil = signInLockedUntil(row, new Date());
  const name = row.you ? `${row.name} ${peopleScreen.you}` : row.name;
  return (
    <Press
      label={[
        name,
        meta,
        invited ? peopleScreen.invited : null,
        lockedUntil
          ? personScreen.locked.title(siteClock(lockedUntil, timeZone))
          : null,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onPress}
      style={[
        styles.row,
        { minHeight: peopleStyle.native.rowHeight[platform] },
        large && styles.rowTop,
      ]}
    >
      {large ? null : <Avatar initials={row.initials} access={row.access} />}
      <View style={styles.rowText}>
        <HumText
          type="body-large"
          color={ended ? colors.textSecondary : colors.textPrimary}
          lines={{ normal: ios ? 1 : 2, large: "wrap" }}
          style={styles.strong}
        >
          {name}
        </HumText>
        <HumText type="body" color={colors.textSecondary}>
          {meta}
        </HumText>
        {invited || lockedUntil || row.login === "guest" ? (
          <View style={[styles.start, styles.badges, { flexWrap: "wrap" }]}>
            {row.login === "guest" ? (
              <Badge label={peopleScreen.guest} />
            ) : null}
            {invited ? <Badge label={peopleScreen.invited} /> : null}
            {lockedUntil ? (
              <Badge icon="lock" label={personScreen.locked.badge} />
            ) : null}
          </View>
        ) : null}
      </View>
      {ios && onPress ? (
        <View style={styles.centred}>
          <Icon
            name="chevron-right"
            size={iconSize.compact}
            color={colors.textMuted}
          />
        </View>
      ) : null}
    </Press>
  );
}

function Filter({
  label = peopleScreen.filter,
  count,
  value,
  onChange,
}: {
  label?: string;
  count?: number;
  value: string;
  onChange: (v: string) => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  return (
    <View style={styles.filterGroup}>
      {large ? (
        <HumText type="body" color={colors.textSecondary} accessible={false}>
          {label}
        </HumText>
      ) : null}
      <View
        style={[
          styles.filter,
          {
            minHeight: peopleStyle.native.filterHeight[platform],
            borderRadius: ios ? radius.md : radius.pill,
            backgroundColor: colors.surface,
            borderColor: ios ? colors.hairline : "transparent",
          },
        ]}
      >
        <Icon
          name="people-search"
          size={iconSize.standard}
          color={colors.textSecondary}
        />
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={large ? undefined : label}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.focus}
          accessibilityLabel={spokenText(label)}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          returnKeyType="search"
          style={[
            styles.filterInput,
            nativeTextStyle(platform, "body-large"),
            { color: colors.textPrimary },
          ]}
        />
        {count !== undefined && !large ? (
          <HumText
            type="meta"
            color={colors.textSecondary}
            style={{ fontVariant: ["tabular-nums"] }}
          >
            {count}
          </HumText>
        ) : null}
        {value ? (
          <BarIcon
            label={peopleScreen.clearFilter}
            icon="close"
            onPress={() => onChange("")}
          />
        ) : null}
      </View>
    </View>
  );
}

function Skeleton() {
  const { colors, scheme } = useShell();
  const fill = scheme === "dark" ? colors.surfaceElevated : colors.hairline;
  return (
    <View
      accessible
      accessibilityLabel={spokenText(peopleScreen.loading)}
      style={styles.skeleton}
    >
      {peopleStyle.native.skeleton.widths.map((width, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed placeholder rows
        <View key={i} style={styles.skeletonRow}>
          <View style={[styles.skeletonAvatar, { backgroundColor: fill }]} />
          <View style={styles.skeletonLines}>
            <View
              style={[styles.skeletonLine, { width, backgroundColor: fill }]}
            />
            <View
              style={[
                styles.skeletonLine,
                { width: width * 0.5, backgroundColor: fill },
              ]}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

function AddFab({ onPress }: { onPress: () => void }) {
  const { colors, scheme } = useShell();
  return (
    <Press
      label={peopleScreen.addPerson}
      onPress={onPress}
      style={[
        styles.fab,
        {
          minHeight: fabSize,
          backgroundColor: colors.ctaPrimaryBg,
          boxShadow: scheme === "dark" ? undefined : shadows.light.float,
        },
      ]}
    >
      <Icon
        name="plus"
        size={iconSize.large}
        strokeWidth={peopleStyle.native.fabIconStroke}
        color={colors.ctaPrimaryFg}
      />
      <HumText
        type="body-large"
        color={colors.ctaPrimaryFg}
        style={styles.strong}
      >
        {peopleScreen.addPerson}
      </HumText>
    </Press>
  );
}

const styles = StyleSheet.create({
  strong: { fontWeight: "600" },
  medium: { fontWeight: "500" },
  start: { alignItems: "flex-start" },
  badges: { flexDirection: "row", gap: spacing.sm },
  centred: { alignSelf: "center" },
  body: { gap: spacing.lg, paddingTop: spacing.sm },
  iosBody: { paddingHorizontal: spacing.lg },
  inset: { marginHorizontal: spacing.lg },
  titleBlock: { gap: spacing.unit / 2, paddingHorizontal: spacing.unit },
  group: {
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: spacing.lg },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  rowTop: { alignItems: "flex-start", paddingVertical: spacing.md },
  rowText: { flex: 1, gap: spacing.unit / 2 },
  filterGroup: { gap: spacing.unit },
  filter: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  filterInput: { flex: 1, paddingVertical: spacing.sm },
  skeleton: {
    gap: spacing.xl,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  skeletonRow: { flexDirection: "row", alignItems: "center", gap: spacing.lg },
  skeletonAvatar: {
    width: peopleStyle.native.avatar.row,
    height: peopleStyle.native.avatar.row,
    borderRadius: peopleStyle.native.avatar.row / 2,
  },
  skeletonLines: { gap: spacing.sm },
  skeletonLine: {
    height: peopleStyle.native.skeleton.lineHeight,
    borderRadius: radius.sm,
  },
  fabSlot: { position: "absolute", right: spacing.lg },
  fab: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingLeft: spacing.lg,
    paddingRight: spacing.xl,
    borderRadius: peopleStyle.native.fabRadius,
  },
});
