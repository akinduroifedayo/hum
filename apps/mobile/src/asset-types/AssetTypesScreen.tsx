import type {
  AssetTypeDetail,
  AssetTypesView,
  SessionView,
} from "@hum/session";
import { spokenText } from "@hum/session";
import { nativeTextStyle, radius, spacing } from "@hum/tokens";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Keyboard,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import type { AuditAccess } from "../audit/ui";
import type { SparePartsAccess } from "../parts/SparePartsSection";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import {
  barShowsTitle,
  fabFade,
  fabListBottom,
  largeTextScale,
  touchTarget,
} from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import type { Connection } from "../shell/sync.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { RETRY_MS, type Reach, sitesStatus } from "../sites/list.ts";
import { Banner, ScreenBar, Snackbar } from "../sites/ui";
import { assetTypesApi } from "./api.ts";
import type { Saved } from "./cache.ts";
import { emptyTypes, loadError, noConnection, typesScreen } from "./copy.ts";
import {
  archivedList,
  mayEditTypes,
  type TypeFilter,
  type TypeRow,
  typesList,
  withType,
} from "./list.ts";
import { NewTypeSheet } from "./NewTypeSheet";
import { phoneTypesCache } from "./storage.ts";
import { TypeScreen } from "./TypeScreen";
import {
  CritChip,
  Fab,
  fabHeight,
  SecondaryAction,
  Section,
  Segments,
  SkeletonRows,
  TypeTile,
  WideButton,
} from "./ui";

export interface TypesSite {
  id: string;
  name: string;
  time_zone: string;
}

interface AssetTypesScreenProps {
  view: SessionView;
  site: TypesSite;
  server: string;
  token: string;
  connection: Connection;
  /** Hum's audit trail at this site, for each type's Activity. */
  audit?: AuditAccess | null;
  /** Fitting spare parts on each type (#1104), last in Details on phones. */
  spareParts?: SparePartsAccess | null;
  initialTypeId?: string;
  typeBack?: string;
  onCount: (count: number) => void;
  onLost: (error: "signed_out" | "session_ended") => void;
  onClose: () => void;
}

export function AssetTypesScreen(props: AssetTypesScreenProps) {
  const key = JSON.stringify([
    props.server,
    props.view.person.id,
    props.site.id,
  ]);
  return <SiteAssetTypes key={key} {...props} />;
}

function SiteAssetTypes({
  view,
  site,
  server,
  token,
  connection,
  audit = null,
  spareParts = null,
  initialTypeId,
  typeBack,
  onCount,
  onLost,
  onClose,
}: AssetTypesScreenProps) {
  const personId = view.person.id;
  const api = useMemo(
    () => assetTypesApi(server, token, site.id),
    [server, token, site.id],
  );
  const cache = useMemo(
    () => phoneTypesCache({ server, personId, siteId: site.id }),
    [server, personId, site.id],
  );
  const [saved, setSaved] = useState<Saved<AssetTypesView> | null>(() =>
    cache.list(),
  );
  const [answered, setAnswered] = useState<AssetTypesView | null>(null);
  const [reach, setReach] = useState<Reach>("asking");
  const [filter, setFilter] = useState<TypeFilter>("all");
  const [query, setQuery] = useState("");
  const [mostUsed, setMostUsed] = useState(false);
  const [browsing, setBrowsing] = useState<"live" | "archived">("live");
  const [openId, setOpenId] = useState<string | null>(initialTypeId ?? null);
  const [creating, setCreating] = useState<string | null>(null);
  const { connected: deviceConnected, notice } = sitesStatus(reach, connection);
  const connected = deviceConnected && reach === "answered";
  const mayEdit = mayEditTypes(view, answered);
  const editable = mayEdit && connected;

  const callbacks = useRef({ onLost, onCount });
  callbacks.current = { onLost, onCount };
  const live = useRef(true);
  const latestLoad = useRef(0);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const load = useCallback(() => {
    const request = ++latestLoad.current;
    api.list(true).then((answer) => {
      if (!live.current || request !== latestLoad.current) return;
      if (answer.kind === "ok") {
        const at = Date.now();
        cache.saveList(answer.value, at);
        setSaved({ value: answer.value, savedAt: at });
        setAnswered(answer.value);
        setReach("answered");
      } else if (answer.kind === "unreachable") setReach("unreachable");
      else if (
        answer.error.error === "signed_out" ||
        answer.error.error === "session_ended"
      )
        callbacks.current.onLost(answer.error.error);
      else setReach("failed");
    });
  }, [api, cache]);

  const unreachable = useCallback(() => {
    latestLoad.current++;
    setReach("unreachable");
  }, []);

  useEffect(load, [load]);
  useEffect(() => {
    if (reach !== "unreachable") return;
    const timer = setInterval(load, RETRY_MS);
    return () => clearInterval(timer);
  }, [load, reach]);

  const types = saved?.value ?? null;
  const list = types
    ? typesList(types, view.organisation.name, filter, query, mostUsed)
    : null;
  const count = list?.counts.all;
  useEffect(() => {
    if (count !== undefined) callbacks.current.onCount(count);
  }, [count]);

  useBack(
    useCallback(() => {
      if (browsing === "archived") setBrowsing("live");
      else onClose();
    }, [browsing, onClose]),
  );

  /** A write or a page load answered: keep the list in step with it. */
  const typeChanged = (detail: AssetTypeDetail) => {
    if (!live.current) return;
    setSaved((was) => {
      if (!was) return was;
      const next = withType(was.value, detail.type, detail.mayEdit);
      const at = Date.now();
      cache.saveList(next, at);
      return { value: next, savedAt: at };
    });
    setAnswered((was) => (was ? { ...was, mayEdit: detail.mayEdit } : was));
  };

  const detail = openId ? (
    <TypeScreen
      key={openId}
      id={openId}
      from={types?.types.find((t) => t.id === openId) ?? null}
      all={types?.types ?? []}
      api={api}
      cache={cache}
      view={view}
      site={site}
      mayEdit={mayEdit}
      connected={connected}
      onChanged={typeChanged}
      onGone={() => {
        setOpenId(null);
        load();
      }}
      onUnreachable={unreachable}
      onLost={onLost}
      backLabel={typeBack}
      onBack={typeBack ? onClose : () => setOpenId(null)}
      onNewType={() => {
        setOpenId(null);
        setCreating("");
      }}
      audit={audit}
      spareParts={spareParts}
    />
  ) : null;

  return (
    <>
      <View
        pointerEvents={detail === null ? "auto" : "none"}
        accessibilityElementsHidden={detail !== null}
        importantForAccessibility={
          detail !== null ? "no-hide-descendants" : "auto"
        }
        style={StyleSheet.absoluteFill}
      >
        <ListFrame
          types={types}
          list={list}
          archived={types ? archivedList(types) : []}
          browsing={browsing}
          filter={filter}
          query={query}
          notice={notice}
          loading={!types && reach === "asking"}
          editable={editable}
          mayEdit={mayEdit}
          onFilter={setFilter}
          mostUsed={mostUsed}
          onSort={() => setMostUsed((value) => !value)}
          onQuery={setQuery}
          onBrowse={setBrowsing}
          onOpen={(id) => {
            Keyboard.dismiss();
            setOpenId(id);
          }}
          onNew={(name) => setCreating(name)}
          onRetry={load}
          onClose={onClose}
          sheet={
            creating !== null && types ? (
              <NewTypeSheet
                api={api}
                types={types.types}
                organisation={view.organisation.name}
                startName={creating}
                online={connected}
                onUnreachable={unreachable}
                onLost={onLost}
                onDone={(detail) => {
                  setCreating(null);
                  cache.saveDetail(detail, Date.now());
                  typeChanged(detail);
                  setQuery("");
                  setOpenId(detail.type.id);
                }}
                onClose={() => setCreating(null)}
              />
            ) : null
          }
        />
      </View>
      {detail}
    </>
  );
}

function ListFrame({
  types,
  list,
  archived,
  browsing,
  filter,
  query,
  notice,
  loading,
  editable,
  mayEdit,
  onFilter,
  mostUsed,
  onSort,
  onQuery,
  onBrowse,
  onOpen,
  onNew,
  onRetry,
  onClose,
  sheet,
}: {
  types: AssetTypesView | null;
  list: ReturnType<typeof typesList> | null;
  archived: TypeRow[];
  browsing: "live" | "archived";
  filter: TypeFilter;
  query: string;
  notice: "no-connection" | "load-error" | null;
  loading: boolean;
  editable: boolean;
  mayEdit: boolean;
  onFilter: (filter: TypeFilter) => void;
  mostUsed: boolean;
  onSort: () => void;
  onQuery: (query: string) => void;
  onBrowse: (to: "live" | "archived") => void;
  onOpen: (id: string) => void;
  onNew: (name: string) => void;
  onRetry: () => void;
  onClose: () => void;
  sheet: React.ReactNode;
}) {
  const { colors, platform, scheme, fontScale } = useShell();
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const inArchive = browsing === "archived";
  const title = inArchive ? typesScreen.archived : typesScreen.title;
  const background =
    ios || scheme === "dark" ? colors.canvas : colors.surfaceElevated;
  const showNew = editable && !inArchive && types !== null;
  const back = inArchive ? () => onBrowse("live") : onClose;
  const backLabel = inArchive ? typesScreen.archivedBack : typesScreen.back;
  const rows = inArchive ? archived : (list?.rows ?? []);

  const banner =
    notice === "no-connection" ? (
      <Banner
        icon="no-connection"
        lead={noConnection.title}
        body={noConnection.body}
        inset={ios}
      />
    ) : ios && notice === "load-error" && types ? (
      <Banner
        icon="alert"
        lead={loadError.title}
        body={loadError.body}
        inset
        action={{ label: loadError.action, onPress: onRetry }}
      />
    ) : null;

  let body: React.ReactNode;
  if (loading) body = <SkeletonRows />;
  else if (!types || !list)
    body = (
      <TypesEmpty
        title={emptyTypes.firstTitle}
        body={emptyTypes.firstBody}
        actions={[{ label: loadError.action, onPress: onRetry }]}
      />
    );
  else if (inArchive && rows.length === 0)
    body = (
      <TypesEmpty
        title={emptyTypes.archivedTitle}
        body={emptyTypes.archivedBody}
        actions={[]}
      />
    );
  else if (!inArchive && rows.length === 0 && query.trim() !== "")
    body = (
      <TypesEmpty
        title={emptyTypes.noMatchTitle(query.trim())}
        body={emptyTypes.noMatchBody}
        textOnly
        actions={[
          { label: emptyTypes.resetSearch, onPress: () => onQuery("") },
          ...(showNew
            ? [
                {
                  label: emptyTypes.newNamed(query.trim()),
                  onPress: () => onNew(query.trim()),
                },
              ]
            : []),
        ]}
      />
    );
  else if (!inArchive && rows.length === 0 && filter === "custom")
    body = (
      <TypesEmpty
        title={emptyTypes.customTitle}
        body={emptyTypes.customBody}
        // One action (#822): an editor starts a type; anyone else
        // browses the starter types.
        actions={[
          showNew
            ? { label: typesScreen.newType, onPress: () => onNew("") }
            : {
                label: emptyTypes.browseStarter(list.counts.starter),
                onPress: () => onFilter("starter"),
              },
        ]}
      />
    );
  else body = <TypeList rows={rows} onOpen={onOpen} />;

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <ScreenBar
        kind="screen"
        title={ios ? null : title}
        back={{ label: backLabel, onPress: back }}
      />
      <PinnedBarScope
        bar={
          showNew && ios ? (
            <PinnedActionBar background={background}>
              <WideButton
                label={typesScreen.newType}
                icon="plus"
                onPress={() => onNew("")}
              />
            </PinnedActionBar>
          ) : null
        }
      >
        {(clearance) => (
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[
              ios ? styles.iosBody : styles.androidBody,
              {
                paddingBottom:
                  clearance ??
                  (showNew
                    ? fabListBottom(bottomInset, fabHeight)
                    : bottomInset + spacing["3xl"]),
              },
            ]}
          >
            {ios || !barShowsTitle(platform, fontScale) ? (
              <View style={[styles.titleBlock, ios ? null : styles.margin]}>
                <HumText
                  type="title-page"
                  color={colors.textPrimary}
                  accessibilityRole="header"
                >
                  {title}
                </HumText>
                {ios && list && !inArchive ? (
                  <HumText type="body" color={colors.textSecondary}>
                    {list.summary}
                  </HumText>
                ) : null}
              </View>
            ) : null}
            {banner}
            {inArchive ? (
              <HumText
                type="body"
                color={colors.textSecondary}
                style={styles.margin}
              >
                {typesScreen.archivedHelp}
              </HumText>
            ) : list && !loading ? (
              <>
                <View style={ios ? null : styles.margin}>
                  <Segments
                    label={typesScreen.title}
                    stackLarge
                    value={filter}
                    onChange={onFilter}
                    choices={[
                      {
                        value: "all",
                        label: typesScreen.segment(
                          typesScreen.all,
                          list.counts.all,
                        ),
                      },
                      {
                        value: "starter",
                        label: typesScreen.segment(
                          typesScreen.starter,
                          list.counts.starter,
                        ),
                      },
                      {
                        value: "custom",
                        label: typesScreen.segment(
                          typesScreen.custom,
                          list.counts.custom,
                        ),
                      },
                    ]}
                  />
                </View>
                <View
                  style={[
                    styles.searchTools,
                    ios ? null : styles.margin,
                    fontScale >= largeTextScale && styles.stacked,
                  ]}
                >
                  <SearchField value={query} onChange={onQuery} />
                  {list.counts.all > 1 ? (
                    <Press
                      label={typesScreen.mostUsed}
                      state={{ selected: mostUsed }}
                      onPress={onSort}
                      style={[
                        styles.order,
                        {
                          minHeight: touchTarget[platform].size,
                          borderColor: mostUsed
                            ? colors.textPrimary
                            : colors.hairlineStrong,
                          borderRadius: ios ? radius.md + 2 : radius.pill,
                          backgroundColor: mostUsed
                            ? colors.textPrimary
                            : colors.surface,
                        },
                      ]}
                    >
                      <HumText
                        type="body"
                        color={mostUsed ? colors.surface : colors.textPrimary}
                        style={styles.strong}
                      >
                        {typesScreen.mostUsed}
                      </HumText>
                    </Press>
                  ) : null}
                </View>
                {ios ? null : (
                  <HumText
                    type="meta"
                    color={colors.textSecondary}
                    style={[styles.margin, styles.strong]}
                  >
                    {list.summary}
                  </HumText>
                )}
                {mayEdit ? null : (
                  <View style={[styles.readOnly, ios ? null : styles.margin]}>
                    <Icon name="lock" size={16} color={colors.textMuted} />
                    <HumText
                      type="body"
                      color={colors.textSecondary}
                      style={styles.fill}
                    >
                      {typesScreen.readOnly}
                    </HumText>
                  </View>
                )}
              </>
            ) : null}
            {body}
            {!inArchive && list && list.archived > 0 ? (
              <Section>
                <ArchivedLink
                  count={list.archived}
                  onPress={() => onBrowse("archived")}
                />
              </Section>
            ) : null}
          </ScrollView>
        )}
      </PinnedBarScope>
      {showNew && !ios ? (
        <>
          <View
            style={styles.fabFade}
            pointerEvents="none"
            accessible={false}
            importantForAccessibility="no-hide-descendants"
          >
            <Svg width="100%" height="100%">
              <Defs>
                <LinearGradient
                  id="asset-types-fade"
                  x1="0%"
                  y1="0%"
                  x2="0%"
                  y2="100%"
                >
                  <Stop offset="0%" stopColor={background} stopOpacity="0" />
                  <Stop
                    offset="40%"
                    stopColor={background}
                    stopOpacity="0.92"
                  />
                  <Stop offset="75%" stopColor={background} stopOpacity="1" />
                </LinearGradient>
              </Defs>
              <Rect width="100%" height="100%" fill="url(#asset-types-fade)" />
            </Svg>
          </View>
          <View style={[styles.fabSlot, { bottom: bottomInset + spacing.lg }]}>
            <Fab
              label={typesScreen.newType}
              icon="plus"
              onPress={() => onNew("")}
            />
          </View>
        </>
      ) : null}
      {!ios && notice === "load-error" && types ? (
        <Snackbar
          text={`${loadError.title} ${loadError.body}`}
          action={{ label: loadError.action, onPress: onRetry }}
          bottom={
            bottomInset + spacing.lg + (showNew ? fabHeight + spacing.lg : 0)
          }
        />
      ) : null}
      {sheet}
    </View>
  );
}

function SearchField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { colors, platform, scheme } = useShell();
  const ios = platform === "ios";
  return (
    <View
      style={[
        styles.search,
        {
          minHeight: touchTarget[platform].size,
          borderRadius: ios ? radius.md + 2 : radius.pill,
          backgroundColor: colors.surface,
          borderColor:
            ios && scheme === "light" ? colors.hairline : colors.hairlineStrong,
        },
      ]}
    >
      <Icon name="search" size={18} color={colors.textMuted} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={typesScreen.find}
        placeholderTextColor={colors.textMuted}
        selectionColor={colors.focus}
        accessibilityLabel={spokenText(typesScreen.find)}
        autoCorrect={false}
        spellCheck={false}
        returnKeyType="search"
        style={[
          styles.searchInput,
          {
            color: colors.textPrimary,
            fontSize: nativeTextStyle(platform, "body-large").fontSize,
          },
        ]}
      />
      {value ? (
        <Press
          label={typesScreen.clearSearch}
          onPress={() => onChange("")}
          style={styles.clear}
        >
          <Icon name="close" size={16} color={colors.textMuted} />
        </Press>
      ) : null}
    </View>
  );
}

function TypeList({
  rows,
  onOpen,
}: {
  rows: TypeRow[];
  onOpen: (id: string) => void;
}) {
  const { colors, platform, scheme } = useShell();
  const ios = platform === "ios";
  return (
    <View
      style={
        ios
          ? [
              styles.group,
              {
                backgroundColor: colors.surface,
                borderColor:
                  scheme === "dark" ? colors.hairline : "transparent",
              },
            ]
          : null
      }
    >
      {rows.map((row, i) => (
        <View key={row.id}>
          {i > 0 ? (
            <View
              style={[
                styles.line,
                ios ? styles.lineInset : null,
                { backgroundColor: colors.hairline },
              ]}
            />
          ) : null}
          <Row row={row} onPress={() => onOpen(row.id)} />
        </View>
      ))}
    </View>
  );
}

function Row({ row, onPress }: { row: TypeRow; onPress: () => void }) {
  const { colors, platform, fontScale } = useShell();
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  const crit = row.archived ? null : <CritChip level={row.crit} />;
  return (
    <Press
      label={[
        row.name,
        ...(row.field ? [row.field] : []),
        row.line,
        row.archived
          ? typesScreen.archived
          : row.crit
            ? typesScreen.crit(row.crit)
            : typesScreen.notScored,
      ].join(", ")}
      onPress={onPress}
      style={[styles.row, { minHeight: ios ? 60 : 66 }]}
    >
      <TypeTile drawing={row.drawing} size={36} muted={row.archived} />
      <View style={styles.fill}>
        <HumText
          type="body-large"
          color={row.archived ? colors.textSecondary : colors.textPrimary}
          lines={{ normal: 2, large: "wrap" }}
        >
          {row.name}
        </HumText>
        {row.field ? (
          <HumText type="body" color={colors.textPrimary}>
            {row.field}
          </HumText>
        ) : null}
        <HumText type="body" color={colors.textSecondary}>
          {row.line}
        </HumText>
        {large ? crit : null}
      </View>
      {large ? null : crit}
      {ios ? (
        <Icon name="chevron-right" size={14} color={colors.textMuted} />
      ) : null}
    </Press>
  );
}

function ArchivedLink({
  count,
  onPress,
}: {
  count: number;
  onPress: () => void;
}) {
  const { colors, platform } = useShell();
  return (
    <Press
      label={typesScreen.showArchived(count)}
      onPress={onPress}
      style={[styles.row, { minHeight: platform === "ios" ? 52 : 56 }]}
    >
      <Icon name="archive" size={20} color={colors.textSecondary} />
      <HumText type="body-large" color={colors.textPrimary} style={styles.fill}>
        {typesScreen.showArchived(count)}
      </HumText>
      {platform === "ios" ? (
        <Icon name="chevron-right" size={14} color={colors.textMuted} />
      ) : null}
    </Press>
  );
}

/** An empty or first-load state: the dashed fallback tile, words and up to two actions. */
function TypesEmpty({
  title,
  body,
  actions,
  textOnly = false,
}: {
  title: string;
  body: string;
  actions: { label: string; onPress: () => void }[];
  /** A search with no hits is text only, without the tile (#822). */
  textOnly?: boolean;
}) {
  const { colors, platform } = useShell();
  return (
    <View style={[styles.empty, platform === "ios" ? null : styles.margin]}>
      {textOnly ? null : <TypeTile drawing={null} size={48} />}
      <HumText
        type="title-section"
        color={colors.textPrimary}
        accessibilityRole="header"
        style={styles.centre}
      >
        {title}
      </HumText>
      <HumText type="body" color={colors.textSecondary} style={styles.centre}>
        {body}
      </HumText>
      {actions.map((a) => (
        <SecondaryAction
          key={a.label}
          label={a.label}
          onPress={a.onPress}
          align="center"
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  centre: { textAlign: "center" },
  strong: { fontWeight: "600" },
  iosBody: { paddingHorizontal: spacing.lg, gap: spacing.lg },
  androidBody: { paddingTop: spacing.sm, gap: spacing.md },
  titleBlock: { gap: spacing.unit, paddingHorizontal: spacing.unit },
  margin: { marginHorizontal: spacing.lg },
  readOnly: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  searchTools: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" },
  stacked: { flexDirection: "column" },
  order: {
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  search: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 180,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingLeft: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: { flex: 1, minWidth: 0, paddingVertical: spacing.sm },
  clear: {
    width: 44,
    alignSelf: "stretch",
    alignItems: "center",
    justifyContent: "center",
  },
  group: {
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  line: { height: StyleSheet.hairlineWidth },
  lineInset: { marginLeft: spacing.lg + 36 + spacing.md },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  empty: {
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing["2xl"],
  },
  fabFade: {
    position: "absolute",
    right: 0,
    bottom: 0,
    left: 0,
    height: fabFade,
  },
  fabSlot: { position: "absolute", right: spacing.lg },
});
