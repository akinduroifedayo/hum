import { t } from "@hum/i18n/mobile";
import {
  type AgentProposalField,
  type AppRequestSender,
  type AssetCommand,
  type AssetEvent,
  type AssetType,
  buildAssetTree,
  conflictFieldLabel,
  criticalityLevel,
  type FieldReview,
  fieldReviewFor,
  labelRecordsUnder,
  type PlaceRef,
  proposalFieldLabel,
  spokenText,
  type WorkOrder,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import {
  Fragment,
  type ReactElement,
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  FlatList,
  type HostInstance,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
  type ViewInstance,
} from "react-native";
import { provenanceByField } from "../agent-proposals/model.ts";
import { ProvenanceLines } from "../agent-proposals/Provenance";
import type { InboxProposals } from "../agent-proposals/phone.ts";
import {
  RecordProposals,
  useRecordProposals,
} from "../agent-proposals/WorkOrderProposals";
import type { AskParts } from "../ask/AskHum";
import {
  CritChip,
  OptionSheet,
  SearchEmpty,
  SecondaryAction,
  Segments,
} from "../asset-types/ui";
import { AssetDetails, AssetRow, assetPill } from "../assets/AssetDetails";
import { AssetForm } from "../assets/AssetForm";
import { AssetStatePill } from "../assets/AssetStatePill";
import { assetCopy, criticalityCopy, lifecycleCopy } from "../assets/copy.ts";
import { EquipmentFilters } from "../assets/EquipmentFilter";
import { type EquipmentFilter, equipmentIndex } from "../assets/equipment.ts";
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
import { Note, PrimaryButton } from "../auth/ui";
import { DocumentsEntry } from "../documents/DocumentsEntry";
import { flagCopy } from "../flags/copy.ts";
import type { LeadReport } from "../flags/tip.ts";
import { FieldMark, OpenClashes } from "../inbox/FieldReview";
import { type LateOnRecord, ReviewBanner } from "../inbox/ReviewBanner";
import { labelCopy } from "../labels/copy.ts";
import {
  LabelActions,
  OpenedLabel,
  type PhoneLabels,
} from "../labels/LabelActions";
import { useBack } from "../shell/back-handler.ts";
import { Icon } from "../shell/icons";
import {
  backBar,
  iconBarLayout,
  largeTextScale,
  screenMargin,
  touchTarget,
} from "../shell/layout.ts";
import { BarPill, EmptyState } from "../shell/parts";
import { shellSyncPill } from "../shell/sync.ts";
import {
  HumText,
  LargeTitle,
  Press,
  useShell,
  useShellStatus,
} from "../shell/ui";
import {
  BackControl,
  MoreControl,
  useArrivalFocus,
  useBackStep,
} from "../sites/ui";
import { Panel } from "../work-orders/blocks";
import {
  AssetSection,
  AssetSectionSheet,
  type AssetSections,
  Sections,
} from "./AssetSections";
import { emptySite, locations, rowPill, search as searchCopy } from "./copy.ts";
import { LocationForm, RenameDialog } from "./LocationForm";
import { LocationRow, RowPill } from "./LocationRow";
import { MovePicker } from "./MovePicker";
import { RowMenu } from "./RowMenu";
import {
  type AssetDetailsPart,
  type AssetPagePart,
  assetDetailsOrder,
  assetLeadOf,
  assetPageOrder,
  levelHeaderOf,
} from "./record-page.ts";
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
  browse: "locations" | EquipmentFilter;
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
    browse: "all",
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
    browse: nav.browse,
    choose: (browse: Nav["browse"]) => set({ browse }),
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

/**
 * TalkBack's focus on a level's title once per visit (#754): an asset or a
 * location, by id, its name final at arrival. Pushed from the tree, or the
 * tab opened straight onto it (Inbox, Audit), it is an arrival either way.
 */
export function useLevelArrival(placeRef: PlaceRef | null) {
  return useArrivalFocus(
    placeRef ? `${placeRef.kind}:${placeRef.id}` : undefined,
    false,
    null,
  );
}

export function AssetsTab({
  assets,
  orders,
  data,
  mayEdit,
  ask,
  rootHeader,
  rootTitle,
  top,
  bottom,
  scrollEndInset,
  onScrolled,
  onMessage,
  onSettle,
  onFlagQuery,
  assetFlags,
  assetWork,
  assetPms,
  assetCost,
  assetMeters,
  assetSpareParts,
  reportProblem,
  flagTip,
  onLeadFrame,
  proposals,
}: {
  assets: Assets;
  orders?: readonly Pick<WorkOrder, "status" | "asset_id">[] | undefined;
  data: AssetsData;
  mayEdit: boolean;
  /** Opens a record's item in the Conflict Inbox. */
  onSettle?: (itemId: string) => void;
  /** Ask Hum on a location's or an asset's page; `rootHeader` has its own. */
  ask?: AskParts | null;
  /** The shell's own header, shown at the site level. */
  rootHeader: ReactNode;
  rootTitle: ReactNode;
  top: number;
  bottom: number;
  scrollEndInset: number;
  /** Whether the list has left its top, said once per change (the Android flag FAB condenses). */
  onScrolled?: (scrolled: boolean) => void;
  onMessage: (text: string) => void;
  /** The flag offer under a search that found nothing (#98). */
  onFlagQuery?: { offer: string; flag: (query: string) => void };
  /** An asset's downtime panel and `From flags` section: kept photos and the flags behind it. */
  assetFlags?: (assetId: string) => ReactNode;
  assetWork?: (assetId: string) => ReactNode;
  assetPms?: (assetId: string) => ReactNode;
  /** The asset's Cost readout (#416). */
  assetCost?: (assetId: string) => ReactNode;
  /** The asset's Meters group (#517); `openActivity` shows its Readings in Activity. */
  assetMeters?: (
    assetId: string,
    page: { retired: boolean; openActivity: () => void },
  ) => ReactNode;
  /** The asset's fitting spare parts (#1104), separate from asset Documents. */
  assetSpareParts?: (
    assetId: string,
    assetName: string,
    retired: boolean,
  ) => ReactNode;
  /** How the person looking may send a request at the asset's site (#905), and how to open the report sheet. */
  reportProblem?: {
    guest: boolean;
    sender: AppRequestSender | null;
    open: (assetId: string) => void;
  };
  /** The first-run flag tip as a note in the page, at large text (#979). */
  flagTip?: FlagTipNoteProps | null;
  /** Where the primary action's bottom is on screen, null when the page has none (#979). */
  onLeadFrame?: (report: LeadReport) => void;
  /** Agents' waiting proposals on the open asset or location, and its agent-set fields (#575). */
  proposals?: Pick<InboxProposals, "phone" | "lists" | "toast">;
}) {
  const { platform, colors, reduceMotion } = useShell();
  const leadRef = useRef<ViewInstance>(null);
  const measureLead = () =>
    leadRef.current?.measureInWindow((_x, y, _width, height) =>
      onLeadFrame?.({ page: leadPage, frame: { bottom: y + height } }),
    );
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
  /** The asset page the primary action's report belongs to (#979). */
  const leadPage = asset?.id ?? null;
  const searching = query !== null;
  const level = useMemo(
    () => levelOf(tree, site.name, levelId),
    [tree, site.name, levelId],
  );
  const equipment = useMemo(
    () =>
      equipmentIndex(
        data.assets.filter(
          (row) => tree.get(row.location_id) || row.sync === "needs_review",
        ),
        orders,
      ),
    [data.assets, tree, orders],
  );
  const root = !searching && !asset && levelId === null;
  const canBrowse = root && equipment.groups.all.length > 0;
  const browse =
    canBrowse && assets.browse !== "locations"
      ? equipment.groups[assets.browse].length > 0
        ? assets.browse
        : "all"
      : null;
  const fromRegister = useRef<{
    id: string;
    offset: number;
    site: string;
  } | null>(null);
  const returning = useRef<number | null>(null);
  const direct =
    !!asset &&
    asset.id === fromRegister.current?.id &&
    site.id === fromRegister.current.site;
  const parents = asset ? assetTree.parents(asset.id) : [];
  const locationPath = asset ? assetTree.locationPath(asset.id) : [];
  const parent = parents.at(-1);
  const place = locationPath.at(-1);
  const back = direct
    ? t("mobile.equipment.tab")
    : (parent?.name ?? place?.name ?? level.back);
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
  const arrival = useLevelArrival(placeRef);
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
  const sections = useRef<AssetSections>(new Map());
  const [sectionFor, setSectionFor] = useState<string | null>(null);
  const listKey = searching
    ? "search"
    : (asset?.id ?? levelId ?? `${site.id}:${browse ?? "locations"}`);
  // A new list opens at its top.
  const reported = useRef<{ key: string | null; scrolled: boolean }>({
    key: null,
    scrolled: false,
  });
  useEffect(() => {
    if (reported.current.key === listKey) return;
    scrollY.current = 0;
    setSectionFor(null);
    reported.current = { key: listKey, scrolled: false };
    onScrolled?.(false);
  }, [listKey, onScrolled]);
  const openClash = (conflictId: string) => {
    if (asset && maySeeActivity) setTab({ id: asset.id, tab: "activity" });
    setClashTarget(conflictId);
  };
  const landOn = useCallback(
    (row: ViewInstance | null) => {
      if (!row) {
        listRef.current?.scrollToOffset({ offset: 0, animated: !reduceMotion });
        return;
      }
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
  const landClash = useCallback(
    (row: ViewInstance) => {
      setClashTarget(null);
      landOn(row);
    },
    [landOn],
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
  const agent = useRecordProposals(
    proposals?.phone,
    placeRef?.kind ?? "asset",
    placeRef?.id ?? null,
    asset?.version ?? 0,
    site.id,
  );
  const agentSet = provenanceByField(agent.fields, {
    fields: agent.grantFields,
    timeZone: data.timeZone,
    now: new Date(),
  });
  const agentMarks = (fields: readonly AgentProposalField[]) => {
    const shown = fields.filter((f) => agentSet[f]?.length);
    if (!placeRef || shown.length === 0) return null;
    const kind = placeRef.kind === "asset" ? "asset_change" : "location_change";
    return (
      <View style={styles.titleMarks}>
        {shown.map((field) => (
          <View key={field} style={styles.titleMark}>
            <HumText type="body" color={colors.textSecondary}>
              {proposalFieldLabel(field, kind)}
            </HumText>
            <ProvenanceLines lines={agentSet[field]} />
          </View>
        ))}
      </View>
    );
  };
  const shownRecord = asset ?? level.location;
  const recordCode = shownRecord?.code ?? shownRecord?.name ?? "";
  const agentBlocks =
    proposals && placeRef ? (
      <View style={styles.titleMarks}>
        <RecordProposals
          proposals={proposals.phone}
          state={agent}
          code={recordCode}
          timeZone={data.timeZone}
          lists={proposals.lists}
          toast={proposals.toast}
        />
      </View>
    ) : null;
  const type = asset?.asset_type_id
    ? types.get(asset.asset_type_id)
    : undefined;
  const goUp = () => {
    if (direct) {
      returning.current = fromRegister.current?.offset ?? 0;
      fromRegister.current = null;
      assets.open(null);
    } else if (parent) assets.openAsset(parent.id);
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
    } else if (browse) {
      const shown = equipment.groups[browse];
      shown.forEach((row, i) => {
        rows.push({
          kind: "asset",
          row,
          first: i === 0,
          last: i === shown.length - 1,
          path: shortPath(
            [
              ...assetTree.locationPath(row.id),
              ...assetTree.parents(row.id),
            ].map((part) => part.name),
          ),
        });
      });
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
    browse,
    equipment,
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
          <SearchEmpty
            title={searchCopy.noResults(query.trim())}
            body={searchCopy.help}
            reset={{
              label: searchCopy.reset,
              onPress: () => assets.search(""),
            }}
          >
            {onFlagQuery ? (
              <View style={styles.flagOffer}>
                <HumText type="body" color={colors.textSecondary}>
                  {onFlagQuery.offer}
                </HumText>
                <SecondaryAction
                  label={flagCopy.flagQuery(query.trim())}
                  onPress={() => onFlagQuery.flag(query.trim())}
                />
              </View>
            ) : null}
          </SearchEmpty>
        </View>
      );
  } else if (data.loading) {
    empty = <Skeleton />;
  } else if (siteEmpty) {
    empty = (
      <View style={[styles.centred, styles.inset]}>
        <EmptyState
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
  const spares =
    asset && assetSpareParts?.(asset.id, asset.name, asset.state === "retired");
  const assetDetails: Record<AssetDetailsPart, ReactNode> | null = asset
    ? {
        work: assetWork?.(asset.id),
        pms: assetPms?.(asset.id),
        specification: (
          <AssetDetails
            asset={asset}
            type={type}
            mark={mark}
            spareParts={
              spares && <AssetSection part="spares">{spares}</AssetSection>
            }
            onState={
              canMove ? () => assets.show({ kind: "asset-state" }) : undefined
            }
            onScore={
              canScore ? () => assets.show({ kind: "asset-score" }) : undefined
            }
            location={
              place
                ? {
                    path: locationPath.map((l) => l.name).join(SEPARATOR),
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
        ),
        meters: assetMeters?.(asset.id, {
          retired: asset.state === "retired",
          openActivity: () => {
            if (!maySeeActivity) return;
            setTab({ id: asset.id, tab: "activity" });
            // i18n-ignore: an audit activity code, shown through a catalog lookup
            activity.setKind("Readings");
          },
        }),
        flags: assetFlags?.(asset.id),
        labels: (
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
        ),
      }
    : null;
  const assetPage: Record<AssetPagePart, ReactNode> | null = asset
    ? {
        nameplate: (
          <>
            <LevelTitle
              key={asset.id}
              titleRef={arrival.title}
              title={asset.name}
              kind="asset"
              parent={null}
              picture={{
                assetId: asset.id,
                mainPhoto: asset.main_photo,
                type: type ?? null,
                muted: asset.state === "retired",
              }}
              code={asset.code}
              meta={
                type?.name ?? (asset.asset_type_id ? assetCopy.unknownType : "")
              }
              path={assetPath}
              pill={pill}
              onMessage={onMessage}
            />
            <View style={[styles.inset, styles.metaRow]}>
              <AssetStatePill state={asset.state} />
              <CritChip level={criticalityLevel(asset.criticality)} />
            </View>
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
          </>
        ),
        exceptions: (
          <>
            <OpenedLabel labels={data.labels} kind="asset" id={asset.id} />
            <ReviewBanner
              table="asset"
              review={data.review("asset", asset.id)}
              late={data.late?.("asset", asset.id) ?? null}
              onSettle={onSettle}
            />
            {titleMarks(["name", "code", "asset_type_id", "field_values"])}
            {agentMarks([
              "name",
              "code",
              "asset_type_id",
              "state",
              "location_id",
              "parent_id",
              "make",
              "model",
              "serial_number",
              "installed_on",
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
            {agentBlocks}
          </>
        ),
        lead:
          reportProblem &&
          assetLeadOf({
            guest: reportProblem.guest,
            sender: reportProblem.sender,
            retired: asset.state === "retired",
          }) === "reportProblem" ? (
            <View
              ref={leadRef}
              collapsable={false}
              onLayout={measureLead}
              style={styles.inset}
            >
              <PrimaryButton
                label={t("mobile.requests.report.title")}
                onPress={() => reportProblem.open(asset.id)}
              />
            </View>
          ) : null,
        strip: assetCost?.(asset.id) ?? null,
        tip: flagTip ? (
          <View style={styles.inset}>
            <FlagTipNote {...flagTip} />
          </View>
        ) : null,
        tabs: maySeeActivity ? (
          <AssetPageTabs
            tabs={[
              { value: "details", label: lifecycleCopy.details },
              { value: "activity", label: activityTabLabel(activity) },
            ]}
            value={showActivity ? "activity" : "details"}
            onChange={(value) => setTab({ id: asset.id, tab: value })}
          />
        ) : null,
        body: (
          <>
            {showActivity || !maySeeActivity ? pinned : null}
            {showActivity && data.audit ? (
              <ActivityPanel
                activity={activity}
                access={data.audit}
                name={asset.name}
                code={asset.code}
              />
            ) : (
              <Sections.Provider value={sections.current} key={asset.id}>
                {assetDetailsOrder.map((part) =>
                  part === "flags" ? (
                    <Fragment key={part}>{assetDetails?.[part]}</Fragment>
                  ) : (
                    <AssetSection key={part} part={part}>
                      {assetDetails?.[part]}
                    </AssetSection>
                  ),
                )}
              </Sections.Provider>
            )}
          </>
        ),
      }
    : null;
  const hasLead = Boolean(assetPage?.lead);
  // Each page reports again, so the shell never places the tip by another
  // page's primary action.
  useEffect(() => {
    if (hasLead) measureLead();
    else onLeadFrame?.({ page: leadPage, frame: null });
  }, [leadPage, hasLead, onLeadFrame]);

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
          <>
            <LevelBar
              back={back}
              ask={ask?.trigger(true)}
              onBack={goUp}
              onSections={
                asset && !showActivity
                  ? () => setSectionFor(asset.id)
                  : undefined
              }
              onActions={
                asset && (canEditAsset || canMove || canRetire)
                  ? () => assets.show({ kind: "asset-actions" })
                  : undefined
              }
            />
            {ask?.strip}
          </>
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
        onContentSizeChange={
          browse
            ? () => {
                const offset = returning.current;
                if (offset === null) return;
                returning.current = null;
                if (offset > 0)
                  listRef.current?.scrollToOffset({ offset, animated: false });
              }
            : undefined
        }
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
          ) : siteEmpty ? (
            <>{rootTitle}</>
          ) : (
            <View style={styles.contentHeader}>
              {assetPage ? (
                assetPageOrder.map((part) => (
                  <Fragment key={part}>{assetPage[part]}</Fragment>
                ))
              ) : (
                <>
                  {root ? rootTitle : null}
                  {level.location ? (
                    <LevelTitle
                      key={level.location.id}
                      titleRef={arrival.title}
                      title={level.location.name}
                      kind="location"
                      parent={level.back}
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
                  {level.location
                    ? agentMarks(["name", "code", "parent_id"])
                    : null}
                  {level.location ? agentBlocks : null}
                  {level.location ? (
                    <OpenedLabel
                      labels={data.labels}
                      kind="location"
                      id={level.location.id}
                    />
                  ) : null}
                  {level.location ? (
                    <Panel style={styles.cellInset}>
                      <DocumentsEntry
                        owner={{
                          kind: "location",
                          id: level.location.id,
                          name: level.location.name,
                        }}
                      />
                    </Panel>
                  ) : null}
                  {level.location ? (
                    <LabelActions
                      labels={data.labels}
                      records={labelRecordsUnder(assetTree, level.location.id)}
                    />
                  ) : null}
                  <SearchBox
                    onPress={() => assets.search("")}
                    scan={root ? data.labels?.scan : undefined}
                  />
                  {canBrowse ? (
                    <AssetPageTabs
                      tabs={[
                        { value: "all", label: t("mobile.equipment.tab") },
                        { value: "locations", label: locations.section },
                      ]}
                      value={browse ? "all" : "locations"}
                      onChange={assets.choose}
                    />
                  ) : null}
                  {browse ? (
                    <EquipmentFilters
                      value={browse}
                      groups={equipment.groups}
                      onChange={assets.choose}
                    />
                  ) : null}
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
                  openHere={browse ? equipment.open.get(row.id) : undefined}
                  onOpen={() => {
                    if (browse)
                      fromRegister.current = {
                        id: row.id,
                        offset: scrollY.current,
                        site: site.id,
                      };
                    assets.openAsset(row.id);
                  }}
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
      {asset && sectionFor === asset.id && !showActivity && !searching ? (
        <AssetSectionSheet
          sections={sections.current}
          onPick={landOn}
          onClose={() => setSectionFor(null)}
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

/** A level's pinned bar: back to the parent, and the sync pill when it has one. */
type FlagTipNoteProps = {
  title: string;
  body: string;
  onClose: () => void;
};

/**
 * The first-run flag tip from `200%` text, or wherever the bubble won't fit
 * (DESIGN.md › The tip at large text, #979): the asset page's tray-fill note
 * under the primary action, with the flag, the tip's title and sentence at
 * the person's own size and a close at its top right. Closing it ends the
 * tip, and the page moves up.
 */
export function FlagTipNote({ title, body, onClose }: FlagTipNoteProps) {
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(`${title}. ${body}`);
  }, [title, body]);
  return (
    <Note
      tone="neutral"
      icon="flag"
      title={title}
      body={body}
      close={{ label: flagCopy.close, onPress: onClose }}
    />
  );
}

function LevelBar({
  back,
  ask,
  onBack,
  onActions,
  onSections,
}: {
  back: string;
  ask?: ReactNode;
  onSections?: () => void;
  onBack: () => void;
  onActions?: () => void;
}) {
  const { platform, fontScale, colors } = useShell();
  const status = useShellStatus();
  const { width } = useWindowDimensions();
  const sync = shellSyncPill(status.sync);
  const side = touchTarget[platform].size;
  const layout = iconBarLayout({
    platform,
    fontScale,
    windowWidth:
      width -
      (onActions && onSections ? side + spacing.sm : 0) -
      (ask ? side + spacing.sm : 0),
    actions: !!(onActions || onSections),
    pillLabel: sync?.label ?? null,
  });
  const more =
    ask || onActions || onSections ? (
      <View style={styles.topRowEnd}>
        {ask}
        {onSections ? (
          <Press
            label={t("mobile.assetSections.go")}
            onPress={onSections}
            style={{
              height: side,
              width: side,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name="contents" color={colors.textPrimary} size={22} />
          </Press>
        ) : null}
        {onActions ? (
          <MoreControl label={assetCopy.actions} onPress={onActions} />
        ) : null}
      </View>
    ) : null;
  // iOS: the sync pill's suffix gives way first, then the back pill steps
  // down, so neither pushes More off the bar (#717).
  const fit = useBackStep({
    parent: back,
    title: null,
    inset: 0,
    sync,
    trailing: more,
  });
  return (
    <View style={styles.header}>
      <View style={styles.topRow} onLayout={fit.row.onLayout}>
        <BackControl label={back} step={fit.step} onPress={onBack} />
        <View style={styles.topRowFill} />
        <View style={styles.topRowEnd}>
          {sync ? <BarPill fit={fit.pill ?? layout.pill} pill={sync} /> : null}
          {more}
        </View>
        {fit.measure}
      </View>
    </View>
  );
}

/**
 * A level's title block (#821): the code and any exception pill above
 * the title, then the facts and deep path. It scrolls with the rows.
 */
function LevelTitle({
  title,
  kind,
  parent,
  code,
  meta,
  path,
  pill,
  picture,
  onMessage,
  titleRef,
}: {
  title: string;
  titleRef?: Ref<HostInstance>;
  kind: "asset" | "location";
  parent: string | null;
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
  const header = levelHeaderOf({
    platform,
    kind,
    parentName: parent,
    code,
    meta,
  });
  const heading = (
    <LargeTitle
      ref={titleRef}
      text={title}
      kind="record"
      style={picture ? styles.shrink : undefined}
    />
  );
  const idLine = (
    <View style={styles.metaRow}>
      <HumText
        type="meta"
        mono={header.idLine !== null}
        color={header.idLine === null ? colors.textMuted : colors.textSecondary}
      >
        {header.idLine ?? locations.codeLater}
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
  );
  return (
    <View style={[styles.header, styles.titleBlock]}>
      <View
        style={
          fontScale >= largeTextScale ? styles.titleStack : styles.titleRow
        }
      >
        <View
          style={[styles.recordText, fontScale < largeTextScale && styles.fill]}
        >
          {idLine}
          {heading}
          {header.facts ? (
            <HumText type="meta" color={colors.textSecondary}>
              {header.facts}
            </HumText>
          ) : null}
        </View>
        {picture ? (
          <AssetPicture
            {...picture}
            name={title}
            slot="header"
            openable
            attempt={attempt}
            onStatus={setPhoto}
          />
        ) : null}
      </View>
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

function SearchBox({
  onPress,
  scan,
}: {
  onPress: () => void;
  scan?: () => void;
}) {
  const { colors, platform, scheme } = useShell();
  const ios = platform === "ios";
  return (
    <View style={styles.searchTools}>
      <Press
        label={searchCopy.label}
        role="search"
        onPress={onPress}
        style={[
          styles.searchBox,
          styles.fill,
          {
            minHeight: ios ? 44 : 52,
            borderRadius: ios ? radius.md : radius.pill,
            backgroundColor:
              scheme === "dark" ? colors.surfaceElevated : colors.hairline,
          },
        ]}
      >
        <Icon name="search" size={ios ? 18 : 22} color={colors.textSecondary} />
        <HumText
          type="body-large"
          color={colors.textMuted}
          style={styles.shrink}
        >
          {searchCopy.placeholder}
        </HumText>
      </Press>
      {scan ? (
        <Press
          label={labelCopy.scan}
          onPress={scan}
          style={[
            styles.square,
            {
              width: touchTarget[platform].size,
              height: touchTarget[platform].size,
            },
          ]}
        >
          <Icon name="scan" size={24} color={colors.textPrimary} />
        </Press>
      ) : null}
    </View>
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
      spellCheck={false}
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

export function SectionHeader({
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
      {/* Secondary, not muted: the root's first section can sit in the
          wash's top 150pt (DESIGN.md "Pass 2 look › Wash"). */}
      {count === undefined ? null : (
        <HumText type="meta" mono color={colors.textSecondary}>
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

/** First download: geometry-matched rows, static (DESIGN.md: skeletons never pulse). */
function Skeleton() {
  const { colors, platform } = useShell();
  const fill = colors.skeleton;
  const bar = (width: number | `${number}%`, height = 12) => (
    <View
      style={{ width, height, borderRadius: radius.sm, backgroundColor: fill }}
    />
  );
  const widths = ["40%", "52%", "60%", "46%"] as const;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ gap: spacing.md }}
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
    </View>
  );
}

/**
 * The asset page's `Details / Activity · N` control, inside the page margins
 * like the rest of the page.
 */
function AssetPageTabs<T extends string>({
  tabs,
  ...choice
}: {
  tabs: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View style={styles.inset}>
      <Segments tablist choices={tabs} {...choice} />
    </View>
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
  recordText: { gap: spacing.unit },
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
  topRow: { ...backBar.row, marginBottom: spacing.sm },
  topRowFill: backBar.fill,
  topRowEnd: backBar.end,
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
  searchTools: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginHorizontal: screenMargin,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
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
