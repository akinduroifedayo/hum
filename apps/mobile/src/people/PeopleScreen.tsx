import { t } from "@hum/i18n/mobile";
import {
  type AgentRow,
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
import { spacing } from "@hum/tokens";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Alert, StyleSheet, View } from "react-native";
import { AgentScreen } from "../agents/AgentScreen";
import { agentsApi } from "../agents/api.ts";
import { kindFilter } from "../agents/copy.ts";
import { filterAgents, type Kind, mayOpenAgent } from "../agents/model.ts";
import { AgentRowView, AgentsEmpty } from "../agents/ui";
import {
  Fab,
  SearchEmpty,
  SectionTitle,
  Segments,
  SkeletonRows,
  Tag,
} from "../asset-types/ui";
import { type AuditAccess, Chip } from "../audit/ui";
import { SearchField } from "../auth/ui";
import { Layer as PageLayer } from "../pms/PmPages";
import { useBack } from "../shell/back-handler.ts";
import { SheetScrollView } from "../shell/DetentSheet";
import { useBottomInset } from "../shell/frame";
import {
  barShowsTitle,
  largeTextScale,
  screenMargin,
} from "../shell/layout.ts";
import { PinnedBarScope } from "../shell/pinned-bar";
import type { Connection } from "../shell/sync.ts";
import { HumText, LargeTitle, useShell } from "../shell/ui";
import { refused } from "../sites/copy.ts";
import { RETRY_MS, type Reach, sitesStatus } from "../sites/list.ts";
import { Banner, Snackbar } from "../sites/ui";
import { ListRow, Panel } from "../work-orders/blocks";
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
  type ListPerson,
  manageableSites,
  mayOpenPerson,
  outcome,
  type PeopleMemory,
  type PeopleStatus,
  peopleStatuses,
  rowMeta,
} from "./model.ts";
import { PersonAdded } from "./PersonAdded";
import {
  ImportedPersonScreen,
  PersonScreen,
  useLockExpiry,
} from "./PersonScreen";
import { RolesMatrix } from "./RolesMatrix";
import type { SavedPeople } from "./saved.ts";
import { Avatar, PeopleHeader, PinnedPrimary } from "./ui";

/** What sits over the list, last on top. */
type Layer =
  | { kind: "imported"; id: string }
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
  const { colors, platform, fontScale } = useShell();
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  const api = useMemo(() => peopleApi(server, token), [server, token]);
  const agents = useMemo(() => agentsApi(server, token), [server, token]);
  const [list, setList] = useState<SavedPeople | null>(
    () => memory.lists.get(site.id) ?? memory.cache?.read(site.id) ?? null,
  );
  const [reach, setReach] = useState<Reach>("asking");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<PeopleStatus>("all");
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
  const { connected, notice } = sitesStatus(reach, connection);
  // People change only once this screen's own request has the latest list.
  const live = list !== null && connected && reach === "answered";

  // The session rebuilds `site` on every render; its fields are what count.
  const { id: siteId, name: siteName } = site;
  const requests = useMemo(
    () => ({
      api,
      memory,
      siteId,
      active: false,
      latest: 0,
      confirmed: 0,
      refused: false,
    }),
    [api, memory, siteId],
  );
  // Retire the list at the site or account change commit.
  useLayoutEffect(() => {
    requests.active = true;
    return () => {
      requests.active = false;
      requests.confirmed = requests.latest;
    };
  }, [requests]);
  const callbacks = useRef({ onChanged, onClose, onLost });
  callbacks.current = { onChanged, onClose, onLost };

  const showPerson = useCallback(
    (person: PersonDetail) => {
      if (!requests.active) return;
      const saved = memory.lists.get(siteId);
      if (!saved) return;
      const next = {
        ...saved,
        view: { ...saved.view, ...withPerson(saved.view, person) },
      };
      memory.lists.set(siteId, next);
      memory.cache?.save(siteId, next);
      setList(next);
    },
    [memory, requests, siteId],
  );
  const now = new Date();
  useLockExpiry(
    (list?.view.people ?? [])
      .flatMap((p) => signInLockedUntil(p, now) ?? [])
      .sort()[0] ?? null,
  );

  const load = useCallback(
    (refusalAlreadyShown = false) => {
      if (!requests.active) return;
      const { api, memory, siteId } = requests;
      const request = ++requests.latest;
      api.list(siteId).then((answer) => {
        if (!requests.active || request <= requests.confirmed) return;
        // A missing site on the list means access was lost. A missing person
        // on a detail or edit still uses the usual stale-record outcome.
        const result =
          answer.kind === "refused" && answer.error.error === "not_found"
            ? { kind: "refused" as const }
            : outcome(answer);
        // A reconnect or a transient answer can't supersede a site refusal.
        if (request !== requests.latest && result.kind !== "refused") return;
        switch (result.kind) {
          case "ok": {
            requests.confirmed = request;
            requests.refused = false;
            const loaded = { view: result.value, at: Date.now() };
            memory.lists.set(siteId, loaded);
            memory.cache?.save(siteId, loaded);
            setList(loaded);
            setLayers((current) =>
              current.filter(
                (layer) =>
                  layer.kind !== "imported" ||
                  loaded.view.not_invited.some((row) => row.id === layer.id),
              ),
            );
            if (!loaded.view.not_invited.length) setStatus("all");
            return setReach("answered");
          }
          case "unreachable":
            return setReach("unreachable");
          case "lost":
            return callbacks.current.onLost(result.error);
          case "refused":
            requests.confirmed = request;
            requests.refused = true;
            memory.cache?.forget(siteId);
            memory.lists.delete(siteId);
            memory.people.clear();
            memory.agents.clear();
            setList(null);
            setLayers([]);
            if (refusalAlreadyShown) return callbacks.current.onClose();
            return Alert.alert(
              refused.title,
              refused.body(siteName, refusedAction.open),
              [
                {
                  text: refused.ok,
                  onPress: () => {
                    if (!requests.active || requests.confirmed !== request)
                      return;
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
    [requests, siteName],
  );

  useEffect(() => {
    if (connection === "online") load();
    else setReach("unreachable");
    return () => {
      requests.latest++;
    };
  }, [load, connection, requests]);
  useEffect(() => {
    if (connection === "offline" || reach !== "unreachable") return;
    const timer = setInterval(() => {
      if (!requests.refused) load();
    }, RETRY_MS);
    return () => clearInterval(timer);
  }, [load, reach, connection, requests]);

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

  const imported = list?.view.not_invited ?? [];
  const all = list ? [...list.view.people, ...imported] : [];
  const rows = filterPeople(all, query, imported.length ? status : "all");
  const agentRows = list ? filterAgents(list.view.agents, agentQuery) : [];
  const showAgents = tab === "agents";
  const background = colors.canvas;
  const sites = manageableSites(view);
  const mayAdd = tab === "people" && live && sites.length > 0;
  const top = layers.at(-1);
  const importedDetail =
    top?.kind === "imported"
      ? imported.find((row) => row.id === top.id)
      : undefined;

  const banner =
    notice === "no-connection" ? (
      <Banner
        icon="no-connection"
        lead={noConnection.title}
        body={
          list
            ? noConnection.saved(clock(list.at))
            : tab === "roles"
              ? noConnection.body
              : noConnection.nothingSaved
        }
        inset
      />
    ) : notice === "load-error" ? (
      <Banner
        icon="alert"
        lead={list ? loadError.title : loadError.nothingSaved}
        body={list ? loadError.body(clock(list.at)) : ""}
        inset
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
                onPress={() => push({ kind: "add" })}
              />
            ) : null
          }
        >
          {(clearance) => (
            <SheetScrollView
              obscured={clearance}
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
                <View style={ios ? styles.title : styles.inset}>
                  <LargeTitle text={peopleScreen.title} kind="record" />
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
                    {
                      value: "agents",
                      label: list
                        ? `${kindFilter.programs} · ${list.view.agents.length}`
                        : kindFilter.programs,
                    },
                    { value: "roles", label: roleMatrixCopy.roles },
                  ]}
                  value={tab}
                  onChange={setTab}
                  label={peopleScreen.title}
                />
              </View>
              {tab === "people" && imported.length > 0 ? (
                <View style={[styles.filter, !ios && styles.inset]}>
                  <HumText type="body" color={colors.textSecondary} tabular>
                    {peopleScreen.separateCount(imported.length)}
                  </HumText>
                  <View
                    style={styles.statuses}
                    accessibilityRole="radiogroup"
                    accessibilityLabel={spokenText(t("mobile.people.status"))}
                  >
                    {peopleStatuses.map(([value, label]) => (
                      <Chip
                        key={value}
                        label={label}
                        chosen={status === value}
                        radio
                        wrap
                        onPress={() => setStatus(value)}
                      />
                    ))}
                  </View>
                </View>
              ) : null}
              {tab === "roles" ? (
                <View style={[styles.roles, ios ? null : styles.inset]}>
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
                    <View style={ios ? null : styles.inset}>
                      {showAgents ? (
                        <Filter
                          value={agentQuery}
                          onChange={setAgentQuery}
                          label={t("mobile.people.findAgent")}
                          found={
                            list
                              ? leftOf(agentRows, list.view.agents)
                              : undefined
                          }
                        />
                      ) : (
                        <Filter
                          value={query}
                          onChange={setQuery}
                          found={list ? leftOf(rows, all) : undefined}
                        />
                      )}
                    </View>
                  ) : null}
                  {ios || large || !(list || reach === "asking") ? null : (
                    <SectionTitle title={site.name} style={styles.inset} />
                  )}
                  {list && showAgents ? (
                    agentRows.length > 0 ? (
                      <Panel style={ios ? undefined : styles.inset}>
                        {agentRows.map((row) => (
                          <AgentRowView
                            key={row.id}
                            row={row}
                            timeZone={site.time_zone}
                            onPress={
                              mayOpenAgent(row.id, live, memory.agents)
                                ? () => push({ kind: "agent", id: row.id, row })
                                : undefined
                            }
                          />
                        ))}
                      </Panel>
                    ) : list.view.agents.length === 0 ? (
                      <View style={ios ? null : styles.inset}>
                        <AgentsEmpty />
                      </View>
                    ) : (
                      <View style={ios ? null : styles.inset}>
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
                      <Panel style={ios ? undefined : styles.inset}>
                        {rows.map((row) => (
                          <Row
                            key={row.id}
                            row={row}
                            timeZone={site.time_zone}
                            onPress={
                              row.access === "not_invited"
                                ? () => push({ kind: "imported", id: row.id })
                                : mayOpenPerson(row.id, live, memory)
                                  ? () =>
                                      push({ kind: "person", id: row.id, row })
                                  : undefined
                            }
                          />
                        ))}
                      </Panel>
                    ) : (
                      <View style={ios ? null : styles.inset}>
                        <SearchEmpty
                          title={
                            query.trim() || !imported.length
                              ? peopleScreen.noMatch(query.trim())
                              : peopleScreen.noStatusMatch
                          }
                          body={peopleScreen.searchScope(site.name)}
                          reset={{
                            label: peopleScreen.resetSearch,
                            onPress: () => {
                              setQuery("");
                              setStatus("all");
                            },
                          }}
                        />
                      </View>
                    )
                  ) : reach === "asking" ? (
                    <SkeletonRows label={peopleScreen.loading} />
                  ) : null}
                </>
              )}
            </SheetScrollView>
          )}
        </PinnedBarScope>
        {mayAdd && !ios ? (
          <View style={[styles.fabSlot, { bottom: bottomInset + spacing.lg }]}>
            <Fab
              label={peopleScreen.addPerson}
              icon="plus"
              onPress={() => push({ kind: "add" })}
            />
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
      {importedDetail ? (
        <ImportedPersonScreen
          row={importedDetail}
          timeZone={site.time_zone}
          onBack={pop}
        />
      ) : null}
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
  row: ListPerson;
  timeZone: string;
  onPress?: () => void;
}) {
  const meta = rowMeta(row);
  const imported = row.access === "not_invited";
  const lockedUntil = imported ? null : signInLockedUntil(row, new Date());
  const name =
    !imported && row.you ? `${row.name} ${peopleScreen.you}` : row.name;
  const guest = !imported && row.login === "guest" ? peopleScreen.guest : null;
  const invited = imported
    ? peopleScreen.notInvited
    : row.access === "invited"
      ? peopleScreen.invited
      : null;
  return (
    <ListRow
      leading={<Avatar initials={row.initials} access={row.access} />}
      title={name}
      quiet={row.access === "ended"}
      under={meta ? <Tag label={meta} /> : undefined}
      state={
        guest || invited || lockedUntil ? (
          <View style={styles.states}>
            {guest ? <Tag label={guest} /> : null}
            {invited ? <Tag icon="person-plus" label={invited} /> : null}
            {lockedUntil ? (
              <Tag icon="lock" label={personScreen.locked.badge} />
            ) : null}
          </View>
        ) : undefined
      }
      label={[
        name,
        meta,
        guest,
        invited,
        lockedUntil
          ? personScreen.locked.title(siteClock(lockedUntil, timeZone))
          : null,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onPress}
    />
  );
}

/** How many rows a search left, of how many. */
function leftOf(left: readonly unknown[], all: readonly unknown[]) {
  return `${left.length} / ${all.length}`;
}

/** The search box over a list and, while it holds words, how many rows are left. */
function Filter({
  label = peopleScreen.filter,
  found,
  value,
  onChange,
}: {
  label?: string;
  /** `2 / 7`. */
  found?: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const { colors, type } = useShell();
  return (
    <View style={styles.filter}>
      <SearchField label={label} value={value} onChangeText={onChange} />
      {found && value.trim() ? (
        <HumText
          type="body"
          text={type.rowMeta}
          tabular
          color={colors.textSecondary}
          accessibilityLiveRegion="polite"
        >
          {found}
        </HumText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  statuses: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  states: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing.md },
  body: { gap: spacing.lg, paddingTop: spacing.sm },
  iosBody: { paddingHorizontal: screenMargin },
  inset: { marginHorizontal: screenMargin },
  title: { gap: spacing.unit / 2 },
  filter: { gap: spacing.sm },
  roles: { gap: spacing.lg },
  fabSlot: { position: "absolute", right: spacing.lg },
});
