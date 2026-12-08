import { t } from "@hum/i18n/mobile";
import {
  type AssetCommand,
  type AssetEvent,
  type AssetType,
  buildAssetTree,
  conflictFieldLabel,
  type FieldReview,
  fieldReviewFor,
  labelRecordsUnder,
  type PlaceRef,
  spokenText,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import {
  Fragment,
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Animated,
  FlatList,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
  type ViewInstance,
} from "react-native";
import { OptionSheet, Tabs } from "../asset-types/ui";
import { AssetDetails, AssetRow, assetPill } from "../assets/AssetDetails";
import { AssetForm } from "../assets/AssetForm";
import { assetCopy, criticalityCopy, lifecycleCopy } from "../assets/copy.ts";
import {
  ArrivalNote,
  MovedOutSection,
  MoveSheet,
  RestoreSheet,
  RetiredBanner,
  RetireSheet,
  StateSheet,
} from "../assets/Lifecycle";
import { MainPhotoScreen } from "../assets/MainPhotoScreen";
import type { NameplateApi } from "../assets/nameplate-api.ts";
import { AssetPicture, type PhotoStatus } from "../assets/picture";
import { ScoreSheet } from "../assets/ScoreSheet";
import type {
  AssetCommandResult,
  AssetEdit,
  AssetEditResult,
  AssetNode,
} from "../assets/store.ts";
import {
  ActivityPanel,
  type AuditAccess,
  activityTabLabel,
  useRecordActivity,
} from "../audit/ui";
import { TextButton } from "../auth/ui";
import { DocumentsEntry } from "../documents/DocumentsEntry";
import { flagCopy } from "../flags/copy.ts";
import { FieldMark, OpenClashes } from "../inbox/FieldReview";
import { type LateOnRecord, ReviewBanner } from "../inbox/ReviewBanner";
import {
  LabelActions,
  OpenedLabel,
  type PhoneLabels,
} from "../labels/LabelActions";
import { useBack } from "../shell/back-handler.ts";
import { Icon } from "../shell/icons";
import {
  chevronOnly,
  iconBarLayout,
  largeTextScale,
  screenMargin,
  touchTarget,
} from "../shell/layout.ts";
import { BarPill, EmptyState } from "../shell/parts";
import { syncPill } from "../shell/sync.ts";
import { HumText, Press, useShell, useShellStatus } from "../shell/ui";
import { bar } from "../sites/copy.ts";
import { emptySite, locations, rowPill, search as searchCopy } from "./copy.ts";
import { LocationForm, RenameDialog } from "./LocationForm";
import { LocationRow, RowPill } from "./LocationRow";
import { MovePicker } from "./MovePicker";
import { RowMenu } from "./RowMenu";
import type { EditResult, LocationEdit, LocationNode } from "./store.ts";
import {
  addLabel,
  type Hit,
  levelOf,
  type Pill,
  pillFor,
  type Row,
  rowActions,
  SEPARATOR,
  searchLocations,
  shortPath,
  type Tree,
} from "./view.ts";

/** What the Assets tab reads and writes; asset rows come only from the phone store. */
export interface AssetsData {
  nodes: readonly LocationNode[];
  assets: readonly AssetNode[];
  /** Null until a type catalog has been fetched on this phone. */
  types: readonly AssetType[] | null;
  nameplateReader?: NameplateApi;
  /** The site's first download is still running. */
  loading: boolean;
  edit: ((edit: LocationEdit) => EditResult) | null;
  editAsset: ((edit: AssetEdit) => AssetEditResult) | null;
  /** Queues a state change, move, retire or restore (#71). */
  commandAsset:
    | ((id: string, command: AssetCommand) => AssetCommandResult)
    | null;
  /** What each command did, newest first, as last pulled. */
  events: readonly AssetEvent[];
  /** An asset's or location's name on this phone, removed and Retired ones too. */
  nameOf: (id: string) => string;
  /** The person's roles here allow moving and changing state. */
  mayMove: boolean;
  /** Retire and restore: Manager or Admin. */
  mayRetire: boolean;
  mayScore: boolean;
  personName: string;
  /** The site's: Activity and Moved out times show in it. */
  timeZone: string;
  /** Hum's audit trail at this site, for Activity; null shows none. */
  audit: AuditAccess | null;
  /** Scan and print QR labels (#73). */
  labels?: PhoneLabels;
  /** What waits for review on a record (#76); null when nothing does. */
  review: (
    table: "asset" | "location",
    id: string,
  ) => { fields: string[]; itemId: string | null } | null;
  /** A record's open clashes, for field marks and pinned Activity rows (#235). */
  clashes: (table: "asset" | "location", id: string) => FieldReview[];
  late?: (table: "asset" | "location", id: string) => LateOnRecord | null;
}

type MenuOverlay = { kind: "menu"; id: string; top: number | null };

type Overlay =
  | MenuOverlay
  | { kind: "add"; parentId: string | null; fromMenu?: MenuOverlay }
  | { kind: "rename"; id: string; fromMenu: MenuOverlay }
  | { kind: "move"; id: string; fromMenu: MenuOverlay }
  | { kind: "add-here"; locationId: string }
  | {
      kind: "add-asset";
      locationId: string;
      parentId: string | null;
      fromMenu?: MenuOverlay;
    }
  | { kind: "asset-actions" }
  | { kind: "edit-asset" }
  | { kind: "main-photo" }
  | { kind: "asset-state" }
  | { kind: "asset-move" }
  | { kind: "asset-retire" }
  | { kind: "asset-restore" }
  | { kind: "asset-score" };

interface Nav {
  site: string;
  level: string | null;
  assetId: string | null;
  /** null: not searching. */
  query: string | null;
  overlay: Overlay | null;
}

/** The shell owns the place in the trees so its add button can use it. */
export function useAssets(
  data: AssetsData,
  site: { id: string; name: string },
) {
  const assetTree = useMemo(
    () => buildAssetTree(data.nodes, data.assets),
    [data.nodes, data.assets],
  );
  const types = useMemo(
    () => new Map(data.types?.map((type) => [type.id, type])),
    [data.types],
  );
  const tree = assetTree.locations;
  const fresh: Nav = {
    site: site.id,
    level: null,
    assetId: null,
    query: null,
    overlay: null,
  };
  const [saved, setNav] = useState<Nav>(fresh);
  const nav = saved.site === site.id ? saved : fresh;
  const set = (change: Partial<Nav>) => setNav({ ...nav, ...change });
  const level = nav.level !== null && tree.get(nav.level) ? nav.level : null;
  const asset = nav.assetId === null ? undefined : assetTree.get(nav.assetId);
  const location = level === null ? undefined : tree.get(level);
  return {
    tree,
    assetTree,
    types,
    site,
    level,
    asset,
    query: nav.query,
    overlay: nav.overlay,
    addLabel: asset
      ? assetCopy.newChild
      : location
        ? assetCopy.addIn(location.name)
        : addLabel(tree, site.name, level),
    add: () =>
      set({
        overlay: asset
          ? {
              kind: "add-asset",
              locationId: asset.location_id,
              parentId: asset.id,
            }
          : level !== null
            ? { kind: "add-here", locationId: level }
            : { kind: "add", parentId: null },
      }),
    open: (to: string | null) =>
      set({ level: to, assetId: null, query: null, overlay: null }),
    openAsset: (id: string) => {
      const node = assetTree.get(id);
      set({
        level: node?.location_id ?? nav.level,
        assetId: id,
        query: null,
        overlay: null,
      });
    },
    search: (query: string | null) => set({ query }),
    show: (overlay: Overlay | null) => set({ overlay }),
  };
}
type Assets = ReturnType<typeof useAssets>;

const parentOf = (tree: Tree, id: string) => tree.path(id).at(-1)?.id ?? null;

type ContentRow =
  | { kind: "location"; row: Row | Hit }
  | { kind: "asset"; row: AssetNode; path?: string };

type ListRow =
  | { kind: "section"; title: string; count: number }
  | (ContentRow & { first: boolean; last: boolean });

export function AssetsTab({
  assets,
  data,
  mayEdit,
  rootHeader,
  top,
  bottom,
  scrollEndInset,
  onScrolled,
  onMessage,
  onSettle,
  onFlagQuery,
  assetFlags,
  assetCost,
}: {
  assets: Assets;
  data: AssetsData;
  mayEdit: boolean;
  /** Opens a record's item in the Conflict Inbox. */
  onSettle?: (itemId: string) => void;
  /** The shell's own header, shown at the site level. */
  rootHeader: ReactNode;
  top: number;
  bottom: number;
  scrollEndInset: number;
  /** Whether the list has left its top, said once per change (the Android flag FAB condenses). */
  onScrolled?: (scrolled: boolean) => void;
  onMessage: (text: string) => void;
  /** The flag offer under a search that found nothing (#98). */
  onFlagQuery?: { offer: string; flag: (query: string) => void };
  /** An asset's `From flags` section (#98): kept photos and the flags behind it. */
  assetFlags?: (assetId: string) => ReactNode;
  /** The asset's Cost readout (#416). */
  assetCost?: (assetId: string) => ReactNode;
}) {
  const { platform, colors, reduceMotion } = useShell();
  const status = useShellStatus();
  const {
    tree,
    assetTree,
    types,
    site,
    level: levelId,
    asset,
    query,
    overlay,
  } = assets;
  const searching = query !== null;
  const level = useMemo(
    () => levelOf(tree, site.name, levelId),
    [tree, site.name, levelId],
  );
  const parents = asset ? assetTree.parents(asset.id) : [];
  const locationPath = asset ? assetTree.locationPath(asset.id) : [];
  const parent = parents.at(-1);
  const place = locationPath.at(-1);
  const back = parent?.name ?? place?.name ?? level.back;
  const canWriteAssets = mayEdit && data.editAsset !== null;
  const canEditAsset =
    canWriteAssets && place !== undefined && asset?.state !== "retired";
  const commands = data.commandAsset;
  const canMove =
    data.mayMove &&
    commands !== null &&
    place !== undefined &&
    asset !== undefined &&
    asset.state !== "retired";
  const canRetire =
    data.mayRetire &&
    commands !== null &&
    asset !== undefined &&
    asset.state !== "retired";
  const canRestore =
    data.mayRetire && commands !== null && asset?.state === "retired";
  const canScore =
    data.mayScore &&
    commands !== null &&
    asset !== undefined &&
    asset.state !== "retired";
  const [tab, setTab] = useState<{ id: string; tab: "details" | "activity" }>({
    id: "",
    tab: "details",
  });
  const placeRef: PlaceRef | null = asset
    ? { kind: "asset", id: asset.id }
    : level.location
      ? { kind: "location", id: level.location.id }
      : null;
  const activity = useRecordActivity(
    data.audit,
    placeRef?.kind ?? "asset",
    placeRef?.id ?? "",
  );
  // Every role but Requester (DESIGN.md #56 role permissions).
  const maySeeActivity = data.audit?.maySee === true && placeRef !== null;
  const showActivity =
    maySeeActivity &&
    asset !== undefined &&
    tab.id === asset.id &&
    tab.tab === "activity";
  const clashes = placeRef ? data.clashes(placeRef.kind, placeRef.id) : [];
  const [clashTarget, setClashTarget] = useState<string | null>(null);
  const listRef = useRef<FlatList<ListRow>>(null);
  const scrollY = useRef(0);
  const listKey = searching ? "search" : (asset?.id ?? levelId ?? site.id);
  // A new list opens at its top.
  const reported = useRef<{ key: string | null; scrolled: boolean }>({
    key: null,
    scrolled: false,
  });
  useEffect(() => {
    if (reported.current.key === listKey) return;
    reported.current = { key: listKey, scrolled: false };
    onScrolled?.(false);
  }, [listKey, onScrolled]);
  const openClash = (conflictId: string) => {
    if (asset && maySeeActivity) setTab({ id: asset.id, tab: "activity" });
    setClashTarget(conflictId);
  };
  const landClash = useCallback(
    (row: ViewInstance) => {
      setClashTarget(null);
      const host = listRef.current?.getNativeScrollRef() as ViewInstance | null;
      if (!host) return;
      row.measureInWindow((_x, rowY) =>
        host.measureInWindow((_hx, listY) => {
          listRef.current?.scrollToOffset({
            offset: Math.max(0, scrollY.current + rowY - listY - spacing.lg),
            animated: !reduceMotion,
          });
          AccessibilityInfo.sendAccessibilityEvent(row, "focus");
        }),
      );
    },
    [reduceMotion],
  );
  const pinned = placeRef ? (
    <OpenClashes
      table={placeRef.kind}
      reviews={clashes}
      timeZone={data.timeZone}
      target={clashTarget}
      onLand={landClash}
      onSettle={onSettle}
    />
  ) : null;
  const mark = (field: string) => {
    const review = fieldReviewFor(clashes, field);
    return placeRef && review ? (
      <FieldMark table={placeRef.kind} review={review} onOpen={openClash} />
    ) : null;
  };
  const titleMarks = (fields: readonly string[]) => {
    const shown = fields.filter((f) => fieldReviewFor(clashes, f));
    if (!placeRef || shown.length === 0) return null;
    return (
      <View style={styles.titleMarks}>
        {shown.map((field) => (
          <View key={field} style={styles.titleMark}>
            <HumText type="body" color={colors.textSecondary}>
              {conflictFieldLabel(placeRef.kind, field)}
            </HumText>
            {mark(field)}
          </View>
        ))}
      </View>
    );
  };
  const type = asset?.asset_type_id
    ? types.get(asset.asset_type_id)
    : undefined;
  const goUp = () => {
    if (parent) assets.openAsset(parent.id);
    else if (asset) assets.open(place?.id ?? null);
    else assets.open(levelId === null ? null : parentOf(tree, levelId));
  };

  useBack(
    () => (searching ? assets.search(null) : goUp()),
    searching || levelId !== null || !!asset,
  );

  const openMenu = (id: string, top: number | null) =>
    assets.show({ kind: "menu", id, top });
  const list = useMemo(() => {
    const rows: ListRow[] = [];
    const group = <T,>(
      items: readonly T[],
      row: (item: T) => ContentRow,
      title: string,
    ) => {
      if (items.length === 0) return;
      rows.push({ kind: "section", title, count: items.length });
      items.forEach((item, i) => {
        rows.push({
          ...row(item),
          first: i === 0,
          last: i === items.length - 1,
        });
      });
    };
    if (query !== null) {
      group(
        searchLocations(tree, site.name, query),
        (row) => ({ kind: "location", row }),
        locations.section,
      );
      group(
        assetTree.search(query, 100),
        (hit) => ({
          kind: "asset",
          row: hit.asset,
          path: shortPath([
            site.name,
            ...hit.locations.map((l) => l.name),
            ...hit.parents.map((p) => p.name),
          ]),
        }),
        assetCopy.section,
      );
    } else if (asset && showActivity) {
      // Activity replaces the child assets under the tabs.
    } else if (asset) {
      group(
        assetTree.children(asset.id),
        (row) => ({ kind: "asset", row }),
        assetCopy.children,
      );
    } else {
      group(
        level.rows,
        (row) => ({
          kind: "location",
          row: { ...row, assetCount: assetTree.countIn(row.id) },
        }),
        locations.section,
      );
      if (level.location)
        group(
          assetTree.roots(level.location.id),
          (row) => ({ kind: "asset", row }),
          assetCopy.atLocation(level.location.name),
        );
      else
        group(
          data.assets.filter(
            (row) => row.sync === "needs_review" && !tree.get(row.location_id),
          ),
          (row) => ({ kind: "asset", row }),
          rowPill.needs_review,
        );
    }
    return rows;
  }, [
    asset,
    assetTree,
    data.assets,
    level,
    query,
    site.name,
    tree,
    showActivity,
  ]);
  const assetLane = list.some(
    (row) =>
      row.kind === "asset" &&
      (row.row.main_photo !== null || types.has(row.row.asset_type_id ?? "")),
  );

  const siteEmpty =
    !searching &&
    !data.loading &&
    !asset &&
    levelId === null &&
    list.length === 0;
  let empty: ReactNode;
  if (searching) {
    if (query.trim() !== "")
      empty = (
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
          {onFlagQuery ? (
            <View style={styles.flagOffer}>
              <HumText type="body" color={colors.textSecondary}>
                {onFlagQuery.offer}
              </HumText>
              <TextButton
                label={flagCopy.flagQuery(query.trim())}
                onPress={() => onFlagQuery.flag(query.trim())}
              />
            </View>
          ) : null}
        </View>
      );
  } else if (data.loading) {
    empty = <Skeleton />;
  } else if (siteEmpty) {
    empty = (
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
  } else if (showActivity) {
    empty = null;
  } else if (asset || level.location) {
    empty = (
      <View>
        {asset ? <SectionHeader title={assetCopy.children} count={0} /> : null}
        <EmptyLevel
          text={
            asset
              ? assetCopy.noChildren
              : assetCopy.empty(level.location?.name ?? site.name)
          }
        />
      </View>
    );
  }

  const menu = overlay?.kind === "menu" ? overlay : null;
  const menuNode = menu ? tree.get(menu.id) : undefined;
  const target =
    overlay?.kind === "rename" || overlay?.kind === "move"
      ? tree.get(overlay.id)
      : undefined;
  const newParent =
    overlay?.kind === "add-asset" && overlay.parentId
      ? assetTree.get(overlay.parentId)
      : undefined;
  const formLocationId =
    overlay?.kind === "add-asset"
      ? overlay.locationId
      : overlay?.kind === "edit-asset"
        ? asset?.location_id
        : undefined;
  const formLocation = formLocationId ? tree.get(formLocationId) : undefined;
  const actionLocation =
    overlay?.kind === "add-here" ? tree.get(overlay.locationId) : undefined;
  const close = () => assets.show(null);
  const cancel = () =>
    assets.show(
      platform === "android" && overlay && "fromMenu" in overlay
        ? (overlay.fromMenu ?? null)
        : null,
    );
  const edit = data.edit;
  const trail = [...locationPath, ...parents].map((node) => node.name);
  const fullTrail = [site.name, ...trail];
  const assetPath = trail.length
    ? { short: shortPath(fullTrail), full: fullTrail.join(SEPARATOR) }
    : null;
  // Synced shows once, in the bar's sync pill; the header shows only an exception.
  const pill = asset
    ? assetPill(asset)
    : level.location
      ? pillFor(level.location)
      : null;

  return (
    <>
      <View style={{ paddingTop: top }}>
        {searching ? (
          <SearchBar
            query={query}
            onChange={assets.search}
            onClose={() => assets.search(null)}
          />
        ) : asset || level.location ? (
          <LevelBar
            back={back}
            onBack={goUp}
            onActions={
              asset && (canEditAsset || canMove || canRetire)
                ? () => assets.show({ kind: "asset-actions" })
                : undefined
            }
          />
        ) : (
          rootHeader
        )}
      </View>
      <FlatList
        ref={listRef}
        key={listKey}
        style={[styles.fill, { marginBottom: scrollEndInset }]}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={7}
        data={list}
        onScroll={(e) => {
          scrollY.current = e.nativeEvent.contentOffset.y;
          const scrolled = scrollY.current > spacing.sm;
          if (scrolled !== reported.current.scrolled) {
            reported.current.scrolled = scrolled;
            onScrolled?.(scrolled);
          }
          if (showActivity || (maySeeActivity && placeRef?.kind === "location"))
            activity.onScroll(e);
        }}
        scrollEventThrottle={100}
        keyExtractor={(item) =>
          item.kind === "section" ? item.title : `${item.kind}:${item.row.id}`
        }
        contentContainerStyle={[
          styles.body,
          { paddingBottom: bottom },
          siteEmpty ? styles.grow : null,
        ]}
        ListHeaderComponent={
          searching ? (
            <Searching site={site.name} />
          ) : siteEmpty ? undefined : (
            <View style={styles.contentHeader}>
              {asset ? (
                <>
                  <LevelTitle
                    key={asset.id}
                    title={asset.name}
                    back={back}
                    picture={{
                      assetId: asset.id,
                      mainPhoto: asset.main_photo,
                      type: type ?? null,
                      muted: asset.state === "retired",
                    }}
                    code={asset.code}
                    meta={
                      type?.name ??
                      (asset.asset_type_id ? assetCopy.unknownType : "")
                    }
                    path={assetPath}
                    pill={pill}
                    onMessage={onMessage}
                  />
                  {canEditAsset ? (
                    <Press
                      label={
                        asset.main_photo
                          ? assetCopy.changeMainPhoto
                          : assetCopy.chooseMainPhoto
                      }
                      onPress={() => assets.show({ kind: "main-photo" })}
                      style={[
                        styles.photoPick,
                        { minHeight: touchTarget[platform].size },
                      ]}
                    >
                      <Icon name="image" size={16} color={colors.textPrimary} />
                      <HumText
                        type="body"
                        color={colors.textPrimary}
                        style={styles.strong}
                      >
                        {asset.main_photo
                          ? assetCopy.changeMainPhoto
                          : assetCopy.chooseMainPhoto}
                      </HumText>
                    </Press>
                  ) : null}
                  <OpenedLabel
                    labels={data.labels}
                    kind="asset"
                    id={asset.id}
                  />
                  <ReviewBanner
                    table="asset"
                    review={data.review("asset", asset.id)}
                    late={data.late?.("asset", asset.id) ?? null}
                    onSettle={onSettle}
                  />
                  {titleMarks([
                    "name",
                    "code",
                    "asset_type_id",
                    "field_values",
                  ])}
                  {asset.state === "retired" ? (
                    <RetiredBanner
                      asset={asset}
                      events={data.events}
                      nameOf={data.nameOf}
                      timeZone={data.timeZone}
                      onRestore={
                        canRestore
                          ? () => assets.show({ kind: "asset-restore" })
                          : undefined
                      }
                    />
                  ) : (
                    <ArrivalNote
                      asset={asset}
                      events={data.events}
                      tree={assetTree}
                      timeZone={data.timeZone}
                    />
                  )}
                  {maySeeActivity ? (
                    <Tabs
                      tabs={[
                        { value: "details", label: lifecycleCopy.details },
                        {
                          value: "activity",
                          label: activityTabLabel(activity),
                        },
                      ]}
                      value={showActivity ? "activity" : "details"}
                      onChange={(value) => setTab({ id: asset.id, tab: value })}
                    />
                  ) : null}
                  {showActivity || !maySeeActivity ? pinned : null}
                  {showActivity && data.audit ? (
                    <ActivityPanel
                      activity={activity}
                      access={data.audit}
                      name={asset.name}
                      code={asset.code}
                    />
                  ) : (
                    <AssetDetails
                      asset={asset}
                      cost={assetCost?.(asset.id)}
                      type={type}
                      mark={mark}
                      onState={
                        canMove
                          ? () => assets.show({ kind: "asset-state" })
                          : undefined
                      }
                      onScore={
                        canScore
                          ? () => assets.show({ kind: "asset-score" })
                          : undefined
                      }
                      location={
                        place
                          ? {
                              path: locationPath
                                .map((l) => l.name)
                                .join(SEPARATOR),
                              onOpen: () => assets.open(place.id),
                            }
                          : undefined
                      }
                      parent={
                        parent
                          ? {
                              path: parents.map((p) => p.name).join(SEPARATOR),
                              onOpen: () => assets.openAsset(parent.id),
                            }
                          : undefined
                      }
                    />
                  )}
                  {showActivity ? null : assetFlags?.(asset.id)}
                  {showActivity ? null : (
                    <LabelActions
                      labels={data.labels}
                      mayEditCode={canEditAsset}
                      scan={false}
                      records={[
                        {
                          kind: "asset",
                          id: asset.id,
                          name: asset.name,
                          code: asset.code,
                        },
                      ]}
                    />
                  )}
                </>
              ) : (
                <>
                  {level.location ? (
                    <LevelTitle
                      key={level.location.id}
                      title={level.location.name}
                      back={level.back}
                      code={level.location.code}
                      meta={assetCopy.assetCount(
                        assetTree.countIn(level.location.id),
                      )}
                      path={level.path}
                      pill={pill}
                      onMessage={onMessage}
                    />
                  ) : null}
                  {level.location ? (
                    <ReviewBanner
                      table="location"
                      review={data.review("location", level.location.id)}
                      late={data.late?.("location", level.location.id) ?? null}
                      onSettle={onSettle}
                    />
                  ) : null}
                  {level.location
                    ? titleMarks(["name", "code", "parent_id"])
                    : null}
                  {level.location ? (
                    <OpenedLabel
                      labels={data.labels}
                      kind="location"
                      id={level.location.id}
                    />
                  ) : null}
                  {level.location ? (
                    <DocumentsEntry
                      owner={{
                        kind: "location",
                        id: level.location.id,
                        name: level.location.name,
                      }}
                    />
                  ) : null}
                  <LabelActions
                    labels={data.labels}
                    records={
                      level.location
                        ? labelRecordsUnder(assetTree, level.location.id)
                        : null
                    }
                  />
                  <SearchBox onPress={() => assets.search("")} />
                </>
              )}
            </View>
          )
        }
        ListFooterComponent={
          !searching && placeRef && !showActivity ? (
            <View style={styles.footer}>
              <MovedOutSection
                place={placeRef}
                events={data.events}
                tree={assetTree}
                timeZone={data.timeZone}
                onOpen={assets.openAsset}
              />
              {placeRef.kind === "location" &&
              maySeeActivity &&
              data.audit &&
              level.location ? (
                <>
                  <SectionHeader
                    title={lifecycleCopy.activity}
                    count={activity.all ?? undefined}
                  />
                  {pinned}
                  <ActivityPanel
                    activity={activity}
                    access={data.audit}
                    name={level.location.name}
                    code={level.location.code}
                  />
                </>
              ) : placeRef.kind === "location" ? (
                pinned
              ) : null}
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          empty ? (
            <View style={siteEmpty ? styles.grow : styles.empty}>{empty}</View>
          ) : undefined
        }
        renderItem={({ item }) => {
          if (item.kind === "section")
            return <SectionHeader title={item.title} count={item.count} />;
          const row = item.row;
          return (
            <ListCell first={item.first} last={item.last}>
              {item.kind === "asset" ? (
                <AssetRow
                  asset={item.row}
                  type={
                    item.row.asset_type_id
                      ? types.get(item.row.asset_type_id)
                      : undefined
                  }
                  path={item.path}
                  lane={assetLane}
                  childCount={assetTree.children(row.id).length}
                  hasLateEntry={(data.late?.("asset", row.id)?.open ?? 0) > 0}
                  onOpen={() => assets.openAsset(row.id)}
                />
              ) : (
                <LocationRow
                  row={item.row}
                  path={"path" in item.row ? item.row.path : null}
                  onOpen={() => assets.open(row.id)}
                  onMenu={mayEdit ? (y) => openMenu(row.id, y) : undefined}
                  onMessage={onMessage}
                />
              )}
            </ListCell>
          );
        }}
      />
      {menu && menuNode && mayEdit ? (
        <RowMenu
          row={{
            id: menuNode.id,
            name: menuNode.name,
            code: menuNode.code,
            inside: tree.countBelow(menuNode.id),
            assetCount: assetTree.countIn(menuNode.id),
            pill: pillFor(menuNode),
          }}
          top={menu.top}
          actions={rowActions(menuNode.name, mayEdit, canWriteAssets)}
          onPick={(action) =>
            assets.show(
              action === "add"
                ? { kind: "add", parentId: menuNode.id, fromMenu: menu }
                : action === "asset"
                  ? {
                      kind: "add-asset",
                      locationId: menuNode.id,
                      parentId: null,
                      fromMenu: menu,
                    }
                  : { kind: action, id: menuNode.id, fromMenu: menu },
            )
          }
          onClose={close}
        />
      ) : null}
      {overlay?.kind === "add" && mayEdit && edit ? (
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
      {overlay?.kind === "rename" && target && mayEdit && edit ? (
        <RenameDialog
          location={target}
          onRename={(name) => edit({ kind: "rename", id: target.id, name })}
          onCancel={cancel}
          onSaved={close}
        />
      ) : null}
      {overlay?.kind === "move" && target && mayEdit && edit ? (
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
      {actionLocation && canWriteAssets ? (
        <OptionSheet
          title={assetCopy.addIn(actionLocation.name)}
          options={[
            { id: "asset", label: assetCopy.newIn(actionLocation.name) },
            { id: "location", label: locations.addInside(actionLocation.name) },
          ]}
          onPick={(id) =>
            assets.show(
              id === "asset"
                ? {
                    kind: "add-asset",
                    locationId: actionLocation.id,
                    parentId: null,
                  }
                : { kind: "add", parentId: actionLocation.id },
            )
          }
          onClose={close}
        />
      ) : null}
      {overlay?.kind === "asset-actions" &&
      asset &&
      (canEditAsset || canMove || canScore || canRetire) ? (
        <OptionSheet
          title={asset.name}
          options={[
            ...(canEditAsset
              ? [{ id: "edit-asset", label: lifecycleCopy.edit }]
              : []),
            ...(canMove
              ? [
                  { id: "asset-state", label: lifecycleCopy.changeState },
                  { id: "asset-move", label: lifecycleCopy.move },
                ]
              : []),
            ...(canScore
              ? [
                  {
                    id: "asset-score",
                    label: criticalityCopy.scoreCriticality,
                  },
                ]
              : []),
            ...(canRetire
              ? [{ id: "asset-retire", label: lifecycleCopy.retire }]
              : []),
          ]}
          onPick={(id) =>
            assets.show({
              kind: id as
                | "edit-asset"
                | "asset-state"
                | "asset-move"
                | "asset-score"
                | "asset-retire",
            })
          }
          onClose={close}
        />
      ) : null}
      {overlay?.kind === "main-photo" && asset && canEditAsset ? (
        <MainPhotoScreen
          key={asset.id}
          assetId={asset.id}
          name={asset.name}
          timeZone={data.timeZone}
          onClose={close}
          onSaved={onMessage}
        />
      ) : null}
      {asset && commands ? (
        <>
          {overlay?.kind === "asset-state" && canMove ? (
            <StateSheet
              asset={asset}
              mayRetire={canRetire}
              send={(command) => commands(asset.id, command)}
              onRetire={() => assets.show({ kind: "asset-retire" })}
              onClose={close}
              onSaved={() => {
                close();
                onMessage(lifecycleCopy.stateSaved);
              }}
            />
          ) : null}
          {overlay?.kind === "asset-move" && canMove ? (
            <MoveSheet
              asset={asset}
              tree={assetTree}
              site={site.name}
              send={(command) => commands(asset.id, command)}
              onClose={close}
              onSaved={(to) => {
                close();
                onMessage(lifecycleCopy.moved(asset.name, to));
              }}
            />
          ) : null}
          {overlay?.kind === "asset-retire" && canRetire ? (
            <RetireSheet
              asset={asset}
              tree={assetTree}
              send={(command) => commands(asset.id, command)}
              onClose={close}
              onSaved={() => {
                close();
                onMessage(lifecycleCopy.retired(asset.name));
              }}
            />
          ) : null}
          {overlay?.kind === "asset-score" && canScore ? (
            <ScoreSheet
              asset={asset}
              personName={data.personName}
              send={(command) => commands(asset.id, command)}
              onClose={close}
              onSaved={() => {
                close();
                onMessage(criticalityCopy.saved);
              }}
            />
          ) : null}
          {overlay?.kind === "asset-restore" && canRestore ? (
            <RestoreSheet
              asset={asset}
              tree={assetTree}
              send={(command) => commands(asset.id, command)}
              onOpenParent={assets.openAsset}
              onClose={close}
              onSaved={() => {
                close();
                onMessage(lifecycleCopy.restored(asset.name));
              }}
            />
          ) : null}
        </>
      ) : null}
      {formLocation &&
      canWriteAssets &&
      data.editAsset &&
      ((overlay?.kind === "edit-asset" && canEditAsset) ||
        (overlay?.kind === "add-asset" &&
          (overlay.parentId === null ||
            (newParent && newParent.state !== "retired")))) ? (
        <AssetForm
          asset={overlay.kind === "edit-asset" ? asset : undefined}
          parent={overlay.kind === "edit-asset" ? parent : newParent}
          locationId={formLocation.id}
          tree={assetTree}
          types={data.types}
          nameplateReader={data.nameplateReader}
          offline={status.connection !== "online"}
          onSave={data.editAsset}
          onClose={cancel}
          onSaved={(id, photoFailed) => {
            assets.openAsset(id);
            if (photoFailed)
              onMessage(t("mobile.locations.AssetsTab.AssetsTab.onSaved"));
          }}
        />
      ) : null}
    </>
  );
}

/** A level's pinned bar: back to the parent, and the sync pill. */
function LevelBar({
  back,
  onBack,
  onActions,
}: {
  back: string;
  onBack: () => void;
  onActions?: () => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const status = useShellStatus();
  const { width } = useWindowDimensions();
  const ios = platform === "ios";
  const target = touchTarget[platform].size;
  const layout = iconBarLayout({
    platform,
    fontScale,
    windowWidth: width,
    actions: onActions !== undefined,
    pillLabel: syncPill(status.sync).label,
  });
  return (
    <View style={styles.header}>
      <View style={styles.topRow}>
        {ios ? (
          <Press
            label={bar.backTo(back)}
            onPress={onBack}
            style={[styles.iosBack, { minHeight: target, minWidth: target }]}
          >
            <Icon name="chevron-left" size={22} color={colors.textPrimary} />
            {chevronOnly(platform, fontScale) ? null : (
              <HumText
                type="body-large"
                color={colors.textPrimary}
                // A bar item keeps its line; at AX1 and up only the chevron shows.
                lines={{ normal: 1, large: 1 }}
                style={styles.shrink}
              >
                {back}
              </HumText>
            )}
          </Press>
        ) : (
          <Press
            label={bar.backTo(back)}
            onPress={onBack}
            style={[styles.androidBack, { width: target, height: target }]}
          >
            <Icon name="arrow-left" color={colors.textPrimary} />
          </Press>
        )}
        <View style={styles.topRowEnd}>
          <BarPill fit={layout.pill} />
        </View>
        {onActions ? (
          <Press
            label={assetCopy.actions}
            onPress={onActions}
            style={[styles.square, { width: target, height: target }]}
          >
            <Icon
              name={ios ? "more-horizontal" : "more-vertical"}
              size={22}
              color={colors.textPrimary}
            />
          </Press>
        ) : null}
      </View>
    </View>
  );
}

/**
 * A level's large title, meta line, No connection on its own line (so a
 * longer state word never moves it) and deep path; it scrolls with the rows.
 */
function LevelTitle({
  title,
  back,
  code,
  meta,
  path,
  pill,
  picture,
  onMessage,
}: {
  title: string;
  back: string;
  code: string | null;
  meta: string;
  path: { short: string; full: string } | null;
  pill: Pill | null;
  picture?: Omit<Parameters<typeof AssetPicture>[0], "slot" | "name">;
  onMessage: (text: string) => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const [full, setFull] = useState(false);
  const [photo, setPhoto] = useState<PhotoStatus>("loading");
  const [attempt, setAttempt] = useState(0);
  const heading = (
    <HumText
      type="large-title"
      color={colors.textPrimary}
      accessibilityRole="header"
      maxScale={largeTextScale}
      style={picture ? styles.shrink : undefined}
    >
      {title}
    </HumText>
  );
  return (
    <View style={[styles.header, styles.titleBlock]}>
      {platform === "ios" ? null : (
        <HumText type="body" color={colors.textSecondary}>
          {back}
        </HumText>
      )}
      {picture ? (
        <View
          style={
            fontScale >= largeTextScale ? styles.titleStack : styles.titleRow
          }
        >
          {heading}
          <AssetPicture
            {...picture}
            name={title}
            slot="header"
            openable
            attempt={attempt}
            onStatus={setPhoto}
          />
        </View>
      ) : (
        heading
      )}
      {picture?.mainPhoto && photo === "failed" ? (
        <Press
          label={`${assetCopy.photoFailed}. ${assetCopy.photoRetry}`}
          onPress={() => setAttempt((n) => n + 1)}
          style={styles.photoRetry}
        >
          <HumText type="meta" color={colors.textSecondary}>
            {assetCopy.photoFailed} ·{" "}
            <HumText
              type="meta"
              color={colors.textPrimary}
              style={styles.strong}
            >
              {assetCopy.photoRetry}
            </HumText>
          </HumText>
        </Press>
      ) : null}
      <View style={styles.metaRow}>
        <HumText type="meta" color={colors.textSecondary}>
          <HumText
            type="meta"
            mono={code !== null}
            color={code === null ? colors.textMuted : colors.textSecondary}
          >
            {code ?? locations.codeLater}
          </HumText>
          {meta ? ` · ${meta}` : ""}
        </HumText>
        {pill ? (
          <RowPill
            pill={pill}
            onPress={
              pill.reason ? () => onMessage(pill.reason as string) : undefined
            }
          />
        ) : null}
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
            // A deep path truncates at every size; pressing it shows the full path.
            lines={full ? undefined : { normal: 2, large: 2 }}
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
      accessibilityLabel={spokenText(searchCopy.label)}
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
          <HumText type="body-large" color={colors.textPrimary} maxScale={1}>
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

function SectionHeader({
  title,
  count,
}: {
  title: string;
  /** Left off until it is known. */
  count?: number;
}) {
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
      {count === undefined ? null : (
        <HumText type="meta" mono color={colors.textMuted}>
          {count.toLocaleString("en-US")}
        </HumText>
      )}
    </View>
  );
}

function ListCell({
  first,
  last,
  children,
}: {
  first: boolean;
  last: boolean;
  children: ReactNode;
}) {
  const { colors, platform, scheme } = useShell();
  const ios = platform === "ios";
  return (
    <View
      style={[
        ios ? styles.cellInset : null,
        {
          backgroundColor: colors.surface,
          borderColor:
            ios && scheme === "light" ? "transparent" : colors.hairline,
          borderTopWidth: first ? StyleSheet.hairlineWidth : 0,
          borderBottomWidth: last ? StyleSheet.hairlineWidth : 0,
          borderLeftWidth: ios ? StyleSheet.hairlineWidth : 0,
          borderRightWidth: ios ? StyleSheet.hairlineWidth : 0,
        },
        first && ios && styles.cellTop,
        last && ios && styles.cellBottom,
      ]}
    >
      {first ? null : (
        <View
          style={[
            styles.divider,
            { backgroundColor: colors.hairline },
            ios && styles.dividerInset,
          ]}
        />
      )}
      {children}
    </View>
  );
}

/** iOS: an inset grouped card. Android: full-width rows on the surface. */
function RowGroup({ children }: { children: ReactElement[] }) {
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
        <Fragment key={child.key}>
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

function EmptyLevel({ text }: { text: string }) {
  const { colors } = useShell();
  return (
    <HumText type="body" color={colors.textSecondary} style={styles.note}>
      {text}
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
  flagOffer: { gap: spacing.sm, marginTop: spacing.lg },
  fill: { flex: 1 },
  grow: { flexGrow: 1 },
  shrink: { flexShrink: 1 },
  strong: { fontWeight: "600" },
  centred: { flexGrow: 1, justifyContent: "center" },
  inset: { paddingHorizontal: screenMargin },
  titleBlock: { marginTop: -spacing.lg + spacing.unit },
  titleRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  titleStack: { gap: spacing.sm, alignItems: "flex-start" },
  photoRetry: { alignSelf: "flex-start" },
  // On the content margin, the 16pt image icon beside the label, as on web.
  photoPick: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    alignSelf: "flex-start",
    marginHorizontal: screenMargin,
  },
  body: { paddingTop: spacing.lg },
  contentHeader: { gap: spacing.md, paddingBottom: spacing.md },
  titleMarks: { gap: spacing.sm, paddingHorizontal: screenMargin },
  titleMark: { gap: spacing.unit },
  empty: { paddingTop: spacing.md },
  footer: { gap: spacing.md, paddingTop: spacing.lg },
  cellInset: { marginHorizontal: screenMargin, overflow: "hidden" },
  cellTop: {
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
  },
  cellBottom: {
    borderBottomLeftRadius: radius.sheet,
    borderBottomRightRadius: radius.sheet,
  },
  header: { paddingHorizontal: screenMargin, gap: spacing.unit },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  topRowEnd: {
    flexGrow: 1,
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
    marginBottom: spacing.sm,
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
