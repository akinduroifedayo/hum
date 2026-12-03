import { buildTree } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import {
  Fragment,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Animated,
  BackHandler,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { Icon } from "../shell/icons";
import { largeTextScale, screenMargin, touchTarget } from "../shell/layout.ts";
import { EmptyState, NoConnection, SyncPill } from "../shell/parts";
import type { ShellStatus } from "../shell/sync.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { emptySite, locations, search as searchCopy } from "./copy.ts";
import { LocationForm, RenameDialog } from "./LocationForm";
import { LocationRow } from "./LocationRow";
import { MovePicker } from "./MovePicker";
import { RowMenu } from "./RowMenu";
import type { EditResult, LocationEdit, LocationNode } from "./store.ts";
import {
  addLabel,
  type Hit,
  levelOf,
  type Row,
  rowActions,
  searchLocations,
  type Tree,
} from "./view.ts";

/** What the Assets tab reads and writes; the phone's store sits behind it. */
export interface LocationsData {
  nodes: readonly LocationNode[];
  /** The site's first download is still running. */
  loading: boolean;
  /** null while the store isn't open: nothing can be changed. */
  edit: ((edit: LocationEdit) => EditResult) | null;
}

type MenuOverlay = { kind: "menu"; id: string; top: number | null };

type Overlay =
  | MenuOverlay
  | { kind: "add"; parentId: string | null; fromMenu?: MenuOverlay }
  | { kind: "rename"; id: string; fromMenu: MenuOverlay }
  | { kind: "move"; id: string; fromMenu: MenuOverlay };

interface Nav {
  site: string;
  level: string | null;
  /** null: not searching. */
  query: string | null;
  overlay: Overlay | null;
}

export interface Assets {
  tree: Tree;
  site: { id: string; name: string };
  level: string | null;
  query: string | null;
  overlay: Overlay | null;
  addLabel: string;
  open: (level: string | null) => void;
  search: (query: string | null) => void;
  show: (overlay: Overlay | null) => void;
}

/** The Assets tab's place in the tree, kept by the shell so its `+` adds to the open level. */
export function useAssets(
  data: LocationsData,
  site: { id: string; name: string },
): Assets {
  const tree = useMemo(() => buildTree(data.nodes), [data.nodes]);
  const fresh: Nav = { site: site.id, level: null, query: null, overlay: null };
  const [saved, setNav] = useState<Nav>(fresh);
  const nav = saved.site === site.id ? saved : fresh;
  const set = (change: Partial<Nav>) => setNav({ ...nav, ...change });
  const level = nav.level !== null && tree.get(nav.level) ? nav.level : null;
  return {
    tree,
    site,
    level,
    query: nav.query,
    overlay: nav.overlay,
    addLabel: addLabel(tree, site.name, level),
    open: (to) => set({ level: to, query: null, overlay: null }),
    search: (query) => set({ query }),
    show: (overlay) => set({ overlay }),
  };
}

const noStore = (): EditResult => {
  throw new Error("locations can't change before the phone store opens");
};

const parentOf = (tree: Tree, id: string) => tree.path(id).at(-1)?.id ?? null;

export function AssetsTab({
  assets,
  data,
  status,
  mayEdit,
  rootHeader,
  top,
  bottom,
  onMessage,
}: {
  assets: Assets;
  data: LocationsData;
  status: ShellStatus;
  mayEdit: boolean;
  /** The shell's own header, shown at the site level. */
  rootHeader: ReactNode;
  top: number;
  bottom: number;
  onMessage: (text: string) => void;
}) {
  const { platform } = useShell();
  const { tree, site, level: levelId, query, overlay } = assets;
  const level = levelOf(tree, site.name, levelId);
  const searching = query !== null;
  const goUp = () =>
    assets.open(levelId === null ? null : parentOf(tree, levelId));

  useEffect(() => {
    if (!searching && levelId === null) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (searching) assets.search(null);
      else goUp();
      return true;
    });
    return () => sub.remove();
  });

  const openMenu = (id: string, top: number | null) =>
    assets.show({ kind: "menu", id, top });
  const rows = (items: readonly (Row | Hit)[]) => (
    <RowGroup>
      {items.map((row) => (
        <LocationRow
          key={row.id}
          row={row}
          path={"path" in row ? row.path : null}
          onOpen={() => assets.open(row.id)}
          onMenu={
            rowActions(row.name, mayEdit).length > 0
              ? (y) => openMenu(row.id, y)
              : undefined
          }
          onMessage={onMessage}
        />
      ))}
    </RowGroup>
  );

  const siteEmpty =
    !searching && !data.loading && levelId === null && level.rows.length === 0;
  let body: ReactNode;
  if (searching) {
    const hits = searchLocations(tree, site.name, query);
    body = (
      <>
        <Searching site={site.name} />
        {query.trim() === "" ? null : hits.length > 0 ? (
          rows(hits)
        ) : (
          <View style={styles.inset}>
            <EmptyState
              icon="search-x"
              title={searchCopy.noResults(query.trim())}
              body={searchCopy.help}
              action={{
                label: searchCopy.reset,
                onPress: () => assets.search(""),
              }}
            />
          </View>
        )}
      </>
    );
  } else if (data.loading && level.rows.length === 0) {
    body = <Skeleton />;
  } else if (siteEmpty) {
    body = (
      <View style={[styles.centred, styles.inset]}>
        <EmptyState
          icon="pin"
          title={emptySite.title}
          body={
            mayEdit
              ? emptySite.canAdd(site.name)
              : emptySite.readOnly(site.name)
          }
          action={
            mayEdit
              ? {
                  label: emptySite.add,
                  icon: "pin-plus",
                  onPress: () => assets.show({ kind: "add", parentId: null }),
                }
              : null
          }
        />
      </View>
    );
  } else {
    body = (
      <>
        <SearchBox onPress={() => assets.search("")} />
        {level.rows.length > 0 ? (
          <>
            <SectionHeader
              title={locations.section}
              count={level.rows.length}
            />
            {rows(level.rows)}
          </>
        ) : level.location ? (
          <EmptyLevel name={level.location.name} />
        ) : null}
      </>
    );
  }

  const menu = overlay?.kind === "menu" ? overlay : null;
  const menuNode = menu ? tree.get(menu.id) : undefined;
  const target =
    overlay && overlay.kind !== "add" && overlay.kind !== "menu"
      ? tree.get(overlay.id)
      : undefined;
  const close = () => assets.show(null);
  const cancel = () =>
    assets.show(
      platform === "android" && overlay && overlay.kind !== "menu"
        ? (overlay.fromMenu ?? null)
        : null,
    );
  const edit = data.edit ?? noStore;

  return (
    <>
      <View style={{ paddingTop: top }}>
        {searching ? (
          <SearchBar
            query={query}
            onChange={assets.search}
            onClose={() => assets.search(null)}
          />
        ) : level.location ? (
          <LevelBar back={level.back} status={status} onBack={goUp} />
        ) : (
          rootHeader
        )}
      </View>
      <ScrollView
        style={styles.fill}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.body,
          { paddingBottom: bottom },
          siteEmpty ? styles.grow : null,
        ]}
      >
        {level.location && !searching ? (
          <LevelTitle
            title={level.location.name}
            back={level.back}
            meta={level.meta}
            path={level.path}
            status={status}
          />
        ) : null}
        {body}
      </ScrollView>
      {menu && menuNode ? (
        <RowMenu
          row={{
            id: menuNode.id,
            name: menuNode.name,
            code: menuNode.code,
            inside: tree.countBelow(menuNode.id),
            pill: null,
          }}
          top={menu.top}
          actions={rowActions(menuNode.name, mayEdit)}
          onPick={(action) =>
            assets.show(
              action === "add"
                ? { kind: "add", parentId: menuNode.id, fromMenu: menu }
                : { kind: action, id: menuNode.id, fromMenu: menu },
            )
          }
          onClose={close}
        />
      ) : null}
      {overlay?.kind === "add" ? (
        <LocationForm
          inside={
            (overlay.parentId && tree.get(overlay.parentId)?.name) || site.name
          }
          offline={status.connection === "offline"}
          onAdd={(name) =>
            edit({ kind: "add", name, parentId: overlay.parentId })
          }
          onCancel={cancel}
          onSaved={close}
        />
      ) : null}
      {overlay?.kind === "rename" && target ? (
        <RenameDialog
          location={target}
          onRename={(name) => edit({ kind: "rename", id: target.id, name })}
          onCancel={cancel}
          onSaved={close}
        />
      ) : null}
      {overlay?.kind === "move" && target ? (
        <MovePicker
          tree={tree}
          site={site.name}
          moving={target.id}
          onMove={(parentId) => edit({ kind: "move", id: target.id, parentId })}
          onMessage={onMessage}
          onCancel={cancel}
          onComplete={close}
        />
      ) : null}
    </>
  );
}

/** A level's pinned bar: back to the parent, and the sync pill. */
function LevelBar({
  back,
  status,
  onBack,
}: {
  back: string;
  status: ShellStatus;
  onBack: () => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const ios = platform === "ios";
  const target = touchTarget[platform].size;
  return (
    <View style={styles.header}>
      <View style={styles.topRow}>
        {ios ? (
          <Press
            label={`${locations.back}, ${back}`}
            onPress={onBack}
            style={[styles.iosBack, { minHeight: target }]}
          >
            <Icon name="chevron-left" size={22} color={colors.focus} />
            <HumText
              type="body-large"
              color={colors.focus}
              numberOfLines={1}
              style={styles.shrink}
            >
              {back}
            </HumText>
          </Press>
        ) : (
          <Press
            label={`${locations.back}, ${back}`}
            onPress={onBack}
            style={[styles.androidBack, { width: target, height: target }]}
          >
            <Icon name="arrow-left" color={colors.textPrimary} />
          </Press>
        )}
        <View style={styles.topRowEnd}>
          {fontScale >= largeTextScale ? null : <SyncPill status={status} />}
        </View>
      </View>
    </View>
  );
}

/** A level's large title, meta line and deep path; it scrolls with the rows. */
function LevelTitle({
  title,
  back,
  meta,
  path,
  status,
}: {
  title: string;
  back: string;
  meta: string;
  path: { short: string; full: string } | null;
  status: ShellStatus;
}) {
  const { colors, platform, fontScale } = useShell();
  const [full, setFull] = useState(false);
  return (
    <View style={[styles.header, styles.titleBlock]}>
      {platform === "ios" ? null : (
        <HumText type="body" color={colors.textSecondary}>
          {back}
        </HumText>
      )}
      <HumText
        type="large-title"
        color={colors.textPrimary}
        accessibilityRole="header"
        maxScale={largeTextScale}
      >
        {title}
      </HumText>
      {fontScale >= largeTextScale ? (
        <View style={styles.ownRow}>
          <SyncPill status={status} />
        </View>
      ) : null}
      <View style={styles.metaRow}>
        <HumText type="meta" mono color={colors.textSecondary}>
          {meta}
        </HumText>
        {status.connection === "offline" ? <NoConnection /> : null}
      </View>
      {path ? (
        <Press
          label={full ? path.full : path.short}
          hint={full ? locations.hidePath : locations.showPath}
          state={{ expanded: full }}
          onPress={() => setFull(!full)}
          style={styles.path}
        >
          <HumText
            type="body"
            color={colors.textSecondary}
            numberOfLines={full ? undefined : 2}
            style={styles.shrink}
          >
            {full ? path.full : path.short}
          </HumText>
          <Icon
            name={full ? "chevron-down" : "chevron-right"}
            size={14}
            color={colors.textMuted}
          />
        </Press>
      ) : null}
    </View>
  );
}

function SearchBox({ onPress }: { onPress: () => void }) {
  const { colors, platform, scheme } = useShell();
  const ios = platform === "ios";
  return (
    <Press
      label={searchCopy.label}
      role="search"
      onPress={onPress}
      style={[
        styles.searchBox,
        {
          minHeight: ios ? 40 : 56,
          borderRadius: ios ? radius.md : radius.pill,
          backgroundColor:
            scheme === "dark" ? colors.surfaceElevated : colors.hairline,
        },
      ]}
    >
      <Icon name="search" size={ios ? 18 : 22} color={colors.textSecondary} />
      <HumText type="body-large" color={colors.textMuted} style={styles.shrink}>
        {searchCopy.placeholder}
      </HumText>
    </Press>
  );
}

function SearchBar({
  query,
  onChange,
  onClose,
}: {
  query: string;
  onChange: (query: string) => void;
  onClose: () => void;
}) {
  const { colors, platform, scheme, fontScale } = useShell();
  const ios = platform === "ios";
  const target = touchTarget[platform].size;
  const input = (
    <TextInput
      value={query}
      onChangeText={onChange}
      autoFocus
      autoCorrect={false}
      returnKeyType="search"
      accessibilityLabel={searchCopy.label}
      placeholder={searchCopy.placeholder}
      placeholderTextColor={colors.textMuted}
      selectionColor={colors.focus}
      style={[
        styles.searchInput,
        { color: colors.textPrimary, fontSize: (ios ? 17 : 16) * fontScale },
      ]}
    />
  );
  const clear =
    query === "" ? null : (
      <Press
        label={searchCopy.clear}
        onPress={() => onChange("")}
        style={[styles.square, { width: target, height: target }]}
      >
        <Icon name="close" size={20} color={colors.textSecondary} />
      </Press>
    );
  if (ios)
    return (
      <View style={[styles.header, styles.iosSearchRow]}>
        <View
          style={[
            styles.searchBox,
            styles.fill,
            {
              marginHorizontal: 0,
              minHeight: 40,
              borderRadius: radius.md,
              paddingRight: 0,
              backgroundColor:
                scheme === "dark" ? colors.surfaceElevated : colors.hairline,
            },
          ]}
        >
          <Icon name="search" size={18} color={colors.textSecondary} />
          {input}
          {clear}
        </View>
        <Press
          label={searchCopy.cancel}
          onPress={onClose}
          style={{ minHeight: target, justifyContent: "center" }}
        >
          <HumText type="body-large" color={colors.focus} maxScale={1}>
            {searchCopy.cancel}
          </HumText>
        </Press>
      </View>
    );
  return (
    <View
      style={[
        styles.androidSearchBar,
        {
          backgroundColor:
            scheme === "dark" ? colors.surface : colors.surfaceSubtle,
          borderBottomColor: colors.hairline,
        },
      ]}
    >
      <Press
        label={searchCopy.close}
        onPress={onClose}
        style={[styles.square, { width: target, height: target }]}
      >
        <Icon name="arrow-left" color={colors.textPrimary} />
      </Press>
      {input}
      {clear}
    </View>
  );
}

function Searching({ site }: { site: string }) {
  const { colors } = useShell();
  return (
    <View style={styles.searching}>
      <Icon name="pin" size={16} color={colors.textSecondary} />
      <HumText type="meta" color={colors.textSecondary} style={styles.shrink}>
        {searchCopy.everywhere(site)}
      </HumText>
    </View>
  );
}

function SectionHeader({ title, count }: { title: string; count: number }) {
  const { colors, platform } = useShell();
  return (
    <View
      style={[
        styles.section,
        platform === "ios" ? styles.iosSection : styles.androidSection,
      ]}
    >
      <HumText
        type="meta"
        color={colors.textSecondary}
        accessibilityRole="header"
        style={[styles.strong, styles.shrink]}
      >
        {title}
      </HumText>
      <HumText type="meta" mono color={colors.textMuted}>
        {count}
      </HumText>
    </View>
  );
}

/** iOS: an inset grouped card. Android: full-width rows on the surface. */
function RowGroup({ children }: { children: ReactNode[] }) {
  const { colors, platform, scheme } = useShell();
  const ios = platform === "ios";
  return (
    <View
      style={[
        ios ? styles.iosGroup : styles.androidGroup,
        {
          backgroundColor: colors.surface,
          borderColor:
            ios && scheme !== "dark" ? "transparent" : colors.hairline,
        },
      ]}
    >
      {children.map((child, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: dividers follow their rows
        <Fragment key={i}>
          {i > 0 ? (
            <View
              style={[
                styles.divider,
                { backgroundColor: colors.hairline },
                ios ? styles.dividerInset : null,
              ]}
            />
          ) : null}
          {child}
        </Fragment>
      ))}
    </View>
  );
}

function EmptyLevel({ name }: { name: string }) {
  const { colors } = useShell();
  return (
    <HumText type="body" color={colors.textSecondary} style={styles.note}>
      {locations.emptyLevel(name)}
    </HumText>
  );
}

/** First download: geometry-matched rows, pulsing unless Reduce Motion is on. */
function Skeleton() {
  const { colors, scheme, platform, reduceMotion } = useShell();
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduceMotion) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.5,
          duration: 700,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 1,
          duration: 700,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduceMotion]);
  const fill = scheme === "dark" ? colors.surfaceElevated : colors.hairline;
  const bar = (width: number | `${number}%`, height = 12) => (
    <View
      style={{ width, height, borderRadius: radius.sm, backgroundColor: fill }}
    />
  );
  const widths = ["40%", "52%", "60%", "46%"] as const;
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ opacity: pulse, gap: spacing.md }}
    >
      <View style={styles.iosSection}>{bar(72, 10)}</View>
      <RowGroup>
        {widths.map((w) => (
          <View
            key={w}
            style={[
              styles.row,
              {
                minHeight: platform === "ios" ? 60 : 72,
                paddingHorizontal: spacing.lg,
              },
            ]}
          >
            {bar(22, 22)}
            <View style={[styles.rowText, { gap: spacing.sm }]}>
              {bar(w)}
              {bar(64, 10)}
            </View>
            {bar(24)}
          </View>
        ))}
      </RowGroup>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flexGrow: 1 },
  shrink: { flexShrink: 1 },
  strong: { fontWeight: "600" },
  centred: { flexGrow: 1, justifyContent: "center" },
  inset: { paddingHorizontal: screenMargin },
  titleBlock: { marginTop: -spacing.lg + spacing.unit },
  body: { paddingTop: spacing.lg, gap: spacing.md },
  header: { paddingHorizontal: screenMargin, gap: spacing.unit },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  topRowEnd: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  iosBack: {
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    marginLeft: -spacing.sm,
  },
  androidBack: {
    alignItems: "center",
    justifyContent: "center",
    marginLeft: -spacing.md,
  },
  ownRow: { flexDirection: "row", marginVertical: spacing.sm },
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: spacing.lg,
    rowGap: spacing.unit,
  },
  path: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    paddingVertical: spacing.unit,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginHorizontal: screenMargin,
    paddingHorizontal: spacing.md,
  },
  searchInput: { flex: 1, paddingVertical: spacing.sm },
  iosSearchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingBottom: spacing.sm,
  },
  androidSearchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    minHeight: 64,
    paddingHorizontal: spacing.unit,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  square: { alignItems: "center", justifyContent: "center" },
  searching: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: screenMargin + spacing.unit,
  },
  section: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  iosSection: { paddingHorizontal: screenMargin + spacing.lg },
  androidSection: { paddingHorizontal: screenMargin },
  iosGroup: {
    marginHorizontal: screenMargin,
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  androidGroup: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  divider: { height: StyleSheet.hairlineWidth },
  dividerInset: { marginLeft: spacing.lg + 22 + spacing.md },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  rowText: { flex: 1, gap: 2 },
  note: { paddingHorizontal: screenMargin + spacing.unit },
});
