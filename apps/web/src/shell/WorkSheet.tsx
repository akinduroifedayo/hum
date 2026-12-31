import { t } from "@hum/i18n/web";
import type { AssetRow, LabelRecord, LocationRow } from "@hum/session";
import {
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ContextMenuTrigger, type MenuPoint } from "@/context-menu.tsx";
import type { AssetLead } from "../asset-report-model.ts";
import {
  assetsCopy as assetWords,
  lifecycleCopy as lifecycleWords,
} from "../assets-copy.ts";
import { anyPicture, type RegisterPlace } from "../assets-model.ts";
import { AgentMark } from "../conflicts/AgentMark.tsx";
import { FieldMark } from "../conflicts/FieldReview.tsx";
import { ReviewBadge, ReviewBanner } from "../conflicts/ReviewBanner.tsx";
import { flagsCopy as flagWords } from "../flags-copy.ts";
import {
  isChoiceClick,
  LabelChoice,
  type LabelSelection,
} from "../labels/LabelChoice.tsx";
import { labelsCopy as labelWords } from "../labels-copy.ts";
import { MovedOut } from "../locations/AssetActivity.tsx";
import { AssetActions, AssetDialogs } from "../locations/AssetDialogs.tsx";
import { AssetForm, formId } from "../locations/AssetForm.tsx";
import {
  AssetColumns,
  type AssetCostPlace,
  AssetPage,
  AssetRowView,
  TablePager,
  tablePageSize,
} from "../locations/AssetPage.tsx";
import { AssetRegister } from "../locations/AssetRegister.tsx";
import { DraftForm } from "../locations/DraftForm.tsx";
import type { MainPhotoAccess } from "../locations/MainPhotoDialog.tsx";
import { arrowDownOpens, underMore } from "../locations/menu-point.ts";
import type { Assets } from "../locations/useAssets.ts";
import type { Locations } from "../locations/useLocations.ts";
import { locationsCopy as words } from "../locations-copy.ts";
import { draftColumns, type NodeId, type Tree } from "../locations-model.ts";
import { AssetMachineSignals } from "../machine-feeds/AssetMachineSignals.tsx";
import {
  AssetMeters,
  MeterPage,
  MeterTasks,
  meterTitle,
} from "../meters/MeterScreens.tsx";
import type { Meters } from "../meters/useMeters.ts";
import { nameplateCopy as plateWords } from "../nameplate-copy.ts";
import {
  overflowActions,
  type RecordLayout,
  recordLayoutOf,
  type Weight,
} from "../record-page-model.ts";
import { AssetReport } from "../requests/AssetReport.tsx";
import type { RequestsApi } from "../requests-api.ts";
import { statesCopy } from "../states-copy.ts";
import { loadFailureBody } from "../states-model.ts";
import { useMedia } from "../use-media.ts";
import { useRecordWidth } from "../work-orders/RecordPage.tsx";
import { Icon } from "./Icon.tsx";
import { EmptyView, LoadFailed, OfflineNote, TryAgain } from "./States.tsx";

interface Crumb {
  id: NodeId;
  name: string;
  asset?: AssetRow;
}

/** Site › … › parent › location once a path is longer than four places. */
function crumbsFor(
  tree: Tree | null,
  siteName: string,
  selected: NodeId,
  assets: Assets,
  reporting: boolean,
) {
  const all: Crumb[] = [{ id: null, name: siteName }];
  const asset = assets.activeDetail?.ok
    ? assets.activeDetail.value
    : assets.activeAsset;
  const locationId = asset?.location_id ?? selected;
  if (tree && locationId !== null) {
    for (const a of tree.path(locationId)) all.push({ id: a.id, name: a.name });
    const self = tree.get(locationId);
    if (self) all.push({ id: self.id, name: self.name });
  }
  if (asset) {
    const parent = asset.parent_id ? assets.tree.get(asset.parent_id) : null;
    if (parent)
      for (const ancestor of [...assets.tree.parents(parent.id), parent])
        all.push({ id: ancestor.id, name: ancestor.name, asset: ancestor });
    all.push({ id: asset.id, name: asset.name, asset });
  }
  if (assets.form)
    all.push({
      id: "asset-form",
      name: assets.form.kind === "edit" ? assetWords.edit : assetWords.newAsset,
    });
  if (reporting)
    all.push({ id: "asset-report", name: assetWords.reportProblem });
  const full = words.fullPath(all.map((c) => c.name));
  if (all.length <= 3) return { shown: all, hidden: false, full };
  return {
    shown: [all[0] as Crumb, ...all.slice(-2)],
    hidden: true,
    full,
  };
}

function PrintLabelButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="hum-btn hum-btn--secondary lbl-header-print"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <Icon id="printer" size={15} />
      <span>{label}</span>
    </button>
  );
}

export function WorkSheet({
  siteName,
  siteCode,
  locations,
  assets,
  notify,
  drawer,
  rail,
  labels,
  onFlag,
  assetWork,
  assetPms,
  assetCost,
  assetSpareParts,
  assetDocuments,
  locationDocuments,
  assetProposals,
  locationProposals,
  mainPhoto,
  meters,
  report,
  onAskAsset,
}: {
  /** Asks Hum about the open asset (M5). */
  onAskAsset?: (id: string) => void;
  siteName: string;
  siteCode: string;
  locations: Locations;
  assets: Assets;
  notify: (text: string, done?: boolean) => void;
  drawer?: {
    open: boolean;
    controls: string;
    triggerRef: RefObject<HTMLButtonElement | null>;
    onOpen: () => void;
  };
  rail?: ReactNode;
  labels?: {
    print?: (
      records: readonly LabelRecord[],
      mode?: "single" | "batch",
    ) => void;
    selection?: LabelSelection;
    editCode?: (record: LabelRecord & { code: string }) => void;
  };
  /**
   * `Flag equipment` as the header's primary (#98): set only while flagging
   * is the person's main action here (they may flag but not add assets).
   */
  onFlag?: (place: {
    location_id: string | null;
    near_asset_id: string | null;
  }) => void;
  assetWork?: (asset: AssetRow) => ReactNode;
  assetPms?: (asset: AssetRow) => ReactNode;
  assetCost?: (asset: AssetRow, place?: AssetCostPlace) => ReactNode;
  assetSpareParts?: (asset: AssetRow) => ReactNode;
  assetDocuments?: (asset: AssetRow) => ReactNode;
  locationDocuments?: (locationId: string) => ReactNode;
  /** An outside agent's waiting proposals on the record (#575). */
  assetProposals?: (asset: AssetRow) => ReactNode;
  locationProposals?: (locationId: string) => ReactNode;
  mainPhoto?: MainPhotoAccess;
  meters: Meters;
  /**
   * `Report a problem` on an open asset (#905): who has it (`assetLeadOf`
   * with the person's session) and the routes its form goes through.
   */
  report?: {
    leadOf: (retired: boolean) => AssetLead | null;
    api: RequestsApi;
    /** The person sends as staff, so their report looks for ones like it (#1693). */
    staff: boolean;
  };
}) {
  const { state, dispatch, editable, startAdd } = locations;
  const { load, selected, edit, notice } = state;
  const tree = load.kind === "loaded" ? load.tree : null;
  const asset = assets.activeAsset;
  const form = assets.form;
  const meter = meters.selected;
  const meterProps = asset
    ? { asset, meters, timeZone: assets.timeZone }
    : null;
  const assetRecord = !!asset && !meter && !form;
  const meterRecord = !!asset && !!meter && !form;
  // The report form stands in for the asset page until the person leaves it
  // or anything else opens in the sheet.
  const [reportFor, setReportFor] = useState<string | null>(null);
  const reportAsset =
    report && assetRecord && asset.id === reportFor ? asset : null;
  const reporting = reportAsset !== null;
  if (reportFor !== null && !reporting) setReportFor(null);
  const recordWidth = useRecordWidth();
  // The details stand beside the asset from 1280 only (#1354).
  const recordLayout: RecordLayout = {
    ...recordLayoutOf(recordWidth),
    columns: recordWidth === "wide" ? 2 : 1,
  };
  const inMenu = overflowActions("asset", recordWidth);
  const crumbs = crumbsFor(tree, siteName, selected, assets, reporting);
  const atSite =
    tree !== null &&
    selected === null &&
    !form &&
    !meter &&
    !asset &&
    (assets.view === null || assets.rows.length > 0);
  const [showLocations, setShowLocations] = useState(false);
  const expanded =
    !atSite || edit.kind !== "none" || (showLocations && !drawer);
  const locationCount = load.kind === "loaded" ? load.rows.length : 0;
  const [savingTarget, setSavingTarget] = useState(form);
  const [aiMarks, setAiMarks] = useState<{
    form: typeof form;
    marked: number;
  }>({ form, marked: 0 });
  const confirmAi =
    form?.kind === "create" && aiMarks.form === form && aiMarks.marked > 0;
  const saving = form !== null && savingTarget === form;
  const sheet = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const register = assets.register;
  const restoring = useRef<string | null>(null);
  const registerScroll = useRef({ sheet: 0, body: 0 });
  const recordId = meter
    ? `meter:${meter.id}`
    : asset
      ? `asset:${asset.id}${reporting ? ":report" : ""}`
      : `location:${selected ?? ""}`;
  useLayoutEffect(() => {
    void recordId;
    sheet.current?.scrollTo(0, 0);
    body.current?.scrollTo(0, 0);
    if (restoring.current) {
      const button = document.getElementById("register-" + restoring.current);
      restoring.current = null;
      if (button) {
        button.focus({ preventScroll: true });
        sheet.current?.scrollTo(0, registerScroll.current.sheet);
        body.current?.scrollTo(0, registerScroll.current.body);
      } else
        sheet.current
          ?.querySelector<HTMLButtonElement>(".register-filters button")
          ?.focus();
    }
  }, [recordId]);
  // Under 1280 a meter's tabs change the page itself: start it at the top.
  const compactTab =
    rail && meter && recordWidth !== "wide" ? meters.tab : undefined;
  useLayoutEffect(() => {
    if (!compactTab) return;
    sheet.current?.scrollTo(0, 0);
    body.current?.scrollTo(0, 0);
  }, [compactTab]);
  const mayEditAsset =
    assets.editable &&
    assets.activeDetail?.ok &&
    assets.activeDetail.value.may_edit;
  const openLocation = (id: NodeId) => {
    setReportFor(null);
    meters.closeMeter();
    assets.openLocation(id);
    body.current?.scrollTo(0, 0);
  };
  const openAsset = (row: AssetRow, place?: RegisterPlace) => {
    setReportFor(null);
    meters.closeMeter();
    if (place)
      registerScroll.current = {
        sheet: sheet.current?.scrollTop ?? 0,
        body: body.current?.scrollTop ?? 0,
      };
    assets.openAsset(row, place);
    body.current?.scrollTo(0, 0);
  };
  const locationRow = selected ? tree?.get(selected) : undefined;
  const record = asset
    ? {
        kind: "asset" as const,
        id: asset.id,
        name: asset.name,
        code: asset.code,
      }
    : locationRow
      ? {
          kind: "location" as const,
          id: locationRow.id,
          name: locationRow.name,
          code: locationRow.code,
        }
      : null;
  const editCode = labels?.editCode;
  const printLabels = labels?.print;
  const printButton = printLabels ? (
    <PrintLabelButton
      label={asset ? labelWords.printOne : labelWords.printMany}
      onClick={() =>
        printLabels(record ? [record] : [], asset ? "single" : "batch")
      }
    />
  ) : null;
  const flagButton = (
    place: {
      location_id: string | null;
      near_asset_id: string | null;
    },
    weight: Weight,
  ) =>
    onFlag ? (
      <button
        type="button"
        className={`hum-btn hum-btn--${weight} loc-compact-action`}
        aria-label={
          place.near_asset_id ? flagWords.flagNotInHum : flagWords.flagEquipment
        }
        title={flagWords.flagEquipment}
        onClick={() => onFlag(place)}
      >
        <Icon id="flag" size={14} />
        <span className="loc-compact-label">{flagWords.flagEquipment}</span>
      </button>
    ) : null;
  const assetActions = asset ? (
    <div className="loc-actions asset-header-actions">
      {inMenu.includes("printLabels") ? null : printButton}
      {flagButton(
        {
          location_id: asset.location_id,
          near_asset_id: asset.id,
        },
        "secondary",
      )}
      {asset.state === "retired" && assets.mayRetire ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => assets.openDialog("restore")}
        >
          <Icon id="history" size={14} />
          {lifecycleWords.restore}
        </button>
      ) : null}
      {mayEditAsset && !inMenu.includes("edit") ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary loc-compact-action"
          aria-label={assetWords.edit}
          title={assetWords.edit}
          onClick={assets.startEdit}
        >
          <Icon id="pencil" size={14} />
          <span className="loc-compact-label">{assetWords.edit}</span>
        </button>
      ) : null}
      <AssetActions
        asset={asset}
        assets={assets}
        onEditCode={
          editCode && mayEditAsset && record
            ? () => editCode(record)
            : undefined
        }
        moved={[
          ...(onAskAsset
            ? [
                {
                  label: t("web.ask.switchAsset"),
                  icon: "sparkles" as const,
                  run: () => onAskAsset(asset.id),
                },
              ]
            : []),
          ...(printLabels && record && inMenu.includes("printLabels")
            ? [
                {
                  label: labelWords.printOne,
                  icon: "printer" as const,
                  run: () => printLabels([record], "single"),
                },
              ]
            : []),
          ...(mayEditAsset && inMenu.includes("edit")
            ? [
                {
                  label: assetWords.edit,
                  icon: "pencil" as const,
                  run: assets.startEdit,
                },
              ]
            : []),
        ]}
      />
      {assets.editable &&
      asset.state !== "retired" &&
      (!assets.activeDetail || mayEditAsset) ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary loc-compact-action"
          aria-label={assetWords.addChild}
          title={assetWords.addChild}
          onClick={() => assets.startCreate(asset.location_id, asset)}
        >
          <Icon id="plus" size={14} />
          <span className="loc-compact-label">{assetWords.addChild}</span>
        </button>
      ) : null}
    </div>
  ) : null;
  const addLocation = () => {
    assets.openLocation(selected);
    startAdd(selected);
  };
  const emptySite =
    load.kind === "loaded" && load.rows.length === 0 && edit.kind !== "adding";

  if (assets.replayLoad)
    return (
      <main ref={sheet} className="shell-sheet loc-sheet">
        <div className="loc-body" ref={body}>
          {assets.replayLoad === "loading" ? (
            <SheetSkeleton />
          ) : (
            <LoadFailed
              title={
                load.kind === "failed"
                  ? words.loadFailedTitleV2
                  : assetWords.listFailedTitle
              }
              body={
                assets.online
                  ? statesCopy.serverBody
                  : assetWords.listOfflineBody
              }
              offline={!assets.online}
              onRetry={() => assets.recheckPlace(selected)}
            />
          )}
        </div>
      </main>
    );

  return (
    <main
      ref={sheet}
      className={`shell-sheet loc-sheet${assetRecord || meterRecord ? " asset-record-sheet" : ""}`}
    >
      <header className={`sheet-head${asset && !meter ? " asset-head" : ""}`}>
        {drawer ? (
          <button
            ref={drawer.triggerRef}
            type="button"
            className="hum-btn hum-btn--secondary sheet-tray-button"
            aria-label={atSite ? undefined : words.openTree}
            title={words.openTree}
            aria-expanded={drawer.open}
            aria-controls={drawer.controls}
            onClick={drawer.onOpen}
          >
            <Icon id="tree" size={14} />
            {atSite ? (
              <>
                <span>{t("web.assets.directory")}</span>
                <span className="loc-total">{locationCount}</span>
              </>
            ) : (
              <span>{words.tree}</span>
            )}
          </button>
        ) : null}
        {assetRecord &&
        !reporting &&
        register &&
        asset?.id === register.assetId ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary register-return"
            aria-label={t("web.assets.return")}
            title={t("web.assets.return")}
            onClick={() => {
              restoring.current = register.assetId;
              openLocation(register.location);
            }}
          >
            <Icon id="table" size={15} />
            <span>{t("web.assets.register")}</span>
          </button>
        ) : null}
        {atSite ? (
          <div className="register-site">
            <div>
              <h1 className="hum-type-title-page loc-name">
                {t("web.assets.register")}
              </h1>
              <p className="loc-subtitle">
                {siteName} · <span className="loc-code">{siteCode}</span>
              </p>
            </div>
            {/* Where the tree is a drawer, its button is the one way in: every
                location, its menu and its tick box are in the tree. */}
            {edit.kind === "none" && !drawer ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                aria-expanded={expanded}
                title={words.inside(tree.children(null).length, locationCount)}
                onClick={() => setShowLocations(!showLocations)}
              >
                <Icon id="tree" size={16} />
                {t("web.assets.directory")}
                <span>{locationCount}</span>
                <Icon
                  id={expanded ? "chevron-down" : "chevron-right"}
                  size={14}
                />
              </button>
            ) : null}
          </div>
        ) : (
          <nav aria-label={words.breadcrumb} className="loc-crumbs-nav">
            <ol
              className={`sheet-crumbs is-chevron loc-crumbs${meter ? " meter-crumbs" : ""}`}
            >
              {crumbs.shown.map((c, i) => {
                const last = !meter && i === crumbs.shown.length - 1;
                return (
                  <li
                    key={c.id ?? ""}
                    aria-current={last ? "page" : undefined}
                    className={i === 1 && crumbs.hidden ? "has-gap" : undefined}
                  >
                    {i === 1 && crumbs.hidden ? (
                      <span className="loc-crumb-gap" title={crumbs.full}>
                        …
                      </span>
                    ) : null}
                    {last ? (
                      <span className="loc-crumb" title={c.name}>
                        {c.name}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="loc-crumb"
                        title={c.name}
                        onClick={() =>
                          c.asset ? openAsset(c.asset) : openLocation(c.id)
                        }
                      >
                        {c.name}
                      </button>
                    )}
                  </li>
                );
              })}
              {meter ? (
                <li aria-current="page">
                  <span className="loc-crumb" title={meterTitle(meters)}>
                    {meterTitle(meters)}
                  </span>
                </li>
              ) : null}
            </ol>
          </nav>
        )}
        {form ? (
          <div
            key="asset-form-actions"
            className="loc-actions asset-header-actions"
          >
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={assets.closeForm}
              disabled={saving}
            >
              {assetWords.cancel}
            </button>
            <button
              type="submit"
              form={formId}
              className={`hum-btn ${confirmAi ? "hum-btn--secondary" : "hum-btn--primary"}`}
              disabled={saving || !assets.mayEdit || !assets.online}
              aria-busy={saving || undefined}
            >
              {confirmAi && !saving ? <Icon id="check" size={14} /> : null}
              {form.kind === "create"
                ? saving
                  ? assetWords.adding
                  : confirmAi
                    ? plateWords.confirm
                    : assetWords.addAsset
                : saving
                  ? assetWords.saving
                  : assetWords.save}
            </button>
          </div>
        ) : meter ? null : reporting ? (
          <div
            key="asset-report-actions"
            className="loc-actions asset-header-actions"
          >
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => setReportFor(null)}
            >
              {assetWords.backToAsset}
            </button>
          </div>
        ) : asset ? null : !emptySite &&
          (editable || assets.editable || printButton || onFlag) ? (
          <div
            key="location-actions"
            className={`loc-actions asset-header-actions${edit.kind === "adding" ? " is-quiet" : ""}`}
          >
            {printButton}
            {flagButton(
              { location_id: selected, near_asset_id: null },
              "primary",
            )}
            {editable ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary loc-compact-action"
                aria-label={words.addLocation}
                title={words.addLocation}
                onClick={addLocation}
              >
                <span className="loc-compact-only">
                  <Icon id="pin" size={14} />
                </span>
                <span className="loc-compact-label">{words.addLocation}</span>
              </button>
            ) : null}
            {assets.editable ? (
              <button
                type="button"
                className="hum-btn hum-btn--primary loc-compact-action"
                aria-label={assetWords.newAsset}
                title={assetWords.newAsset}
                onClick={() => assets.startCreate(selected)}
              >
                <Icon id="plus" size={14} />
                <span className="loc-compact-label">{assetWords.newAsset}</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </header>
      <div className="loc-body" ref={body} key={recordId}>
        {notice ? (
          <div className="sites-banner loc-banner" role="alert">
            <div>
              {notice.kind === "role_refused" ? (
                <>
                  <p className="sites-banner-title">{words.refusedTitle}</p>
                  <p>{words.refusedBody(siteName)}</p>
                </>
              ) : (
                <p>
                  {notice.what === "parent"
                    ? words.parentGone
                    : words.locationGone}
                </p>
              )}
            </div>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => dispatch({ type: "notice_dismissed" })}
            >
              {words.ok}
            </button>
          </div>
        ) : null}
        {!form &&
        !reporting &&
        load.kind === "loaded" &&
        (load.mayEdit || assets.mayEdit) &&
        !locations.online &&
        edit.kind === "none" ? (
          <OfflineNote
            body={asset ? assetWords.offlineBody : words.offlineBody}
            action={
              <TryAgain
                onClick={() => {
                  dispatch({ type: "reload" });
                  assets.reload();
                  assets.reloadDetail();
                }}
              />
            }
          />
        ) : null}
        {!form &&
        !asset &&
        assets.view &&
        !assets.view.ok &&
        load.kind === "loaded" ? (
          <LoadFailed
            title={assetWords.listFailedTitle}
            body={
              assets.online ? statesCopy.serverBody : assetWords.listOfflineBody
            }
            offline={!assets.online}
            onRetry={assets.reload}
          />
        ) : null}
        {form ? (
          <AssetForm
            key={form.kind === "create" ? form.id : form.detail.id}
            target={form}
            assets={assets}
            siteName={siteName}
            onSaved={(text) => notify(text, true)}
            onSaving={(busy) =>
              setSavingTarget((was) =>
                busy ? form : was === form ? null : was,
              )
            }
            onAddLocation={editable ? addLocation : undefined}
            onAiMarks={(marked) =>
              setAiMarks((was) =>
                was.form === form && was.marked === marked
                  ? was
                  : { form, marked },
              )
            }
          />
        ) : meter && meterProps ? (
          <MeterPage {...meterProps} rail={rail} />
        ) : reportAsset && report ? (
          <AssetReport
            key={reportAsset.id}
            assetId={reportAsset.id}
            api={report.api}
            similar={
              report.staff
                ? { timeZone: assets.timeZone, online: assets.online }
                : undefined
            }
          />
        ) : asset ? (
          <AssetPage
            key={asset.id}
            asset={asset}
            assets={assets}
            labelSelection={labels?.selection}
            spareParts={assetSpareParts?.(asset)}
            documents={assetDocuments?.(asset)}
            work={assetWork?.(asset)}
            pms={assetPms?.(asset)}
            cost={assetCost ? (place) => assetCost(asset, place) : undefined}
            meters={
              meters.actions.read && meterProps ? (
                <>
                  <AssetMeters {...meterProps} />
                  <AssetMachineSignals
                    key={asset.id}
                    siteId={asset.site_id}
                    assetId={asset.id}
                    timeZone={meterProps.timeZone}
                    online={meters.online}
                  />
                </>
              ) : null
            }
            mainPhoto={mainPhoto}
            layout={recordLayout}
            actions={assetActions}
            rail={rail}
            leadOf={report?.leadOf}
            onReport={report ? () => setReportFor(asset.id) : undefined}
            proposals={assetProposals?.(asset)}
          />
        ) : load.kind === "loading" ? (
          <SheetSkeleton />
        ) : load.kind === "failed" ? (
          <LoadFailed
            title={words.loadFailedTitleV2}
            body={
              loadFailureBody(locations.online) === "server"
                ? statesCopy.serverBody
                : words.loadNoConnection
            }
            offline={!locations.online}
            onRetry={() => dispatch({ type: "reload" })}
          />
        ) : emptySite ? (
          <EmptyView
            art="plate"
            className="loc-empty"
            title={assetWords.emptyTitle}
            body={
              editable
                ? assetWords.emptyBody
                : words.emptyBodyReadOnly(siteName)
            }
            // One start action, the standard secondary (#822): the body
            // says to add a location, so that leads; New asset stands in
            // only for a role that adds assets but not locations.
            actions={
              editable ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={addLocation}
                >
                  {words.addLocation}
                </button>
              ) : assets.editable ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={() => assets.startCreate(null)}
                >
                  <Icon id="plus" size={14} />
                  {assetWords.newAsset}
                </button>
              ) : undefined
            }
          />
        ) : tree ? (
          <Contents
            key={selected ?? "site"}
            locations={locations}
            assets={assets}
            onOpenLocation={openLocation}
            onOpenAsset={openAsset}
            register={register?.location === selected ? register : undefined}
            tree={tree}
            total={locationCount}
            atSite={atSite}
            expanded={expanded}
            siteName={siteName}
            siteCode={siteCode}
            labelSelection={labels?.selection}
            documents={
              selected !== null ? locationDocuments?.(selected) : undefined
            }
            proposals={
              selected !== null ? locationProposals?.(selected) : undefined
            }
          />
        ) : null}
      </div>
      {!meter && !assetRecord ? rail : null}
      {meterProps ? <MeterTasks {...meterProps} /> : null}
      <AssetDialogs assets={assets} notify={notify} />
    </main>
  );
}

function Contents({
  locations,
  assets,
  onOpenLocation,
  onOpenAsset,
  register,
  atSite,
  expanded,
  tree,
  total,
  siteName,
  siteCode,
  labelSelection,
  documents,
  proposals,
}: {
  locations: Locations;
  assets: Assets;
  onOpenLocation: (id: NodeId) => void;
  onOpenAsset: (asset: AssetRow, place?: RegisterPlace) => void;
  register?: RegisterPlace;
  atSite: boolean;
  expanded: boolean;

  tree: Tree;
  total: number;
  siteName: string;
  siteCode: string;
  labelSelection?: LabelSelection;
  documents?: ReactNode;
  proposals?: ReactNode;
}) {
  const { state, dispatch, editable, online, openMenu, submit } = locations;
  const { selected, edit } = state;
  const mayOpenMenu = editable || Boolean(labelSelection);
  /**
   * A location row's menu: right-click anywhere on the row, or the
   * ContextMenu key or Shift+F10 on its name button. Asset rows, draft rows
   * and the header keep the browser's own menu.
   */
  const onOpenMenu = (
    at: MenuPoint,
    target: Element,
    by: "pointer" | "keyboard",
  ) => {
    const id = target.closest<HTMLElement>("tr[data-location-id]")?.dataset
      .locationId;
    if (!mayOpenMenu || !id) return false;
    if (by === "keyboard" && !target.closest(".loc-open")) return false;
    openMenu(id, at);
    return true;
  };
  const self = selected === null ? null : (tree.get(selected) ?? null);
  const name = self?.name ?? siteName;
  const kids = tree.children(selected);
  const direct = kids.length;
  const roots = selected === null ? [] : assets.tree.roots(selected);
  const assetLane = anyPicture(roots, assets.assetTypes);
  const count = direct + roots.length;
  const [page, setPage] = useState(0);
  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(count / tablePageSize) - 1),
  );
  const start = currentPage * tablePageSize;
  const end = start + tablePageSize;
  const countIn =
    selected === null ? assets.rows.length : assets.tree.countIn(selected);
  const all = selected === null ? total : tree.countBelow(selected);
  const locationsOnly = roots.length === 0;
  const draftSpan = draftColumns(
    locationsOnly,
    useMedia("(width < 1280px)"),
    useMedia("(max-width: 480px)"),
  );
  // Before the assets are read, or when they could not be, nothing here knows
  // how many there are: no figure and no "nothing inside", never a zero.
  const counted = Boolean(assets.view?.ok);

  const saving = edit.kind !== "none" && edit.phase === "saving";
  const problem = edit.kind !== "none" ? edit.problem : null;
  const draft = {
    problem,
    saving,
    online,
    onChange: (value: string) =>
      dispatch({ type: "draft_edited", name: value }),
    onSubmit: submit,
    onCancel: () => dispatch({ type: "cancelled" }),
  };
  const renaming = (id: string) =>
    edit.kind === "renaming" && edit.id === id ? edit : null;
  const renameSelf = self ? renaming(self.id) : null;
  const mark = (field: string) =>
    self ? (
      <>
        <FieldMark
          table="location"
          id={self.id}
          field={field}
          onOpen={() => assets.setRailTab("activity")}
        />
        <AgentMark
          proposed={self.agent_fields}
          granted={self.agent_grant_fields}
          among={[field]}
          timeZone={assets.timeZone}
        />
      </>
    ) : null;

  return (
    <>
      {atSite ? null : (
        <div className="loc-title">
          <p className="loc-eyebrow">
            <span className="loc-code">{self ? self.code : siteCode}</span>
            {self ? words.location : words.site}
            {mark("code")}
          </p>
          {renameSelf && self ? (
            <DraftForm
              {...draft}
              label={words.locationName(self.code)}
              value={renameSelf.name}
              help={words.renameHelp(self.code)}
              keysHelp={words.keysHelpRename}
              offlineText={words.renameOffline}
              submitLabel={words.saveName}
              savingLabel={words.saving}
            />
          ) : (
            <h1 className="hum-type-title-page loc-name">{name}</h1>
          )}
          {renameSelf ? null : mark("name")}
          {count > 0 ? (
            <p className="loc-subtitle">
              {locationsOnly
                ? words.locationCount(all)
                : words.inside(direct, all)}
              {counted
                ? ` · ${
                    locationsOnly
                      ? assetWords.count(countIn)
                      : assetWords.inside(roots.length, countIn)
                  }`
                : null}
            </p>
          ) : null}
        </div>
      )}
      {self ? <ReviewBanner table="location" id={self.id} /> : null}
      {proposals ? <div className="loc-proposals">{proposals}</div> : null}
      {expanded && (counted || count > 0 || edit.kind === "adding") ? (
        <>
          <ContextMenuTrigger onOpen={onOpenMenu}>
            <table
              className={`loc-table asset-table${locationsOnly ? " locations-only" : ""}`}
            >
              <thead>
                <AssetColumns
                  locationsOnly={locationsOnly}
                  menu
                  labelSelection={labelSelection}
                  labelRecords={[
                    ...kids.map((row) => ({
                      kind: "location" as const,
                      id: row.id,
                    })),
                    ...roots.map((row) => ({
                      kind: "asset" as const,
                      id: row.id,
                    })),
                  ]}
                />
              </thead>
              <tbody>
                {edit.kind === "adding" ? (
                  <tr className="loc-draft-row">
                    {labelSelection ? <td /> : null}
                    <td className="loc-col-code" />
                    <td colSpan={draftSpan}>
                      <DraftForm
                        {...draft}
                        label={words.newLocationName}
                        value={edit.name}
                        help={words.addHelp(name)}
                        keysHelp={words.keysHelpAdd}
                        offlineText={words.addOffline}
                        submitLabel={words.addLocation}
                        savingLabel={words.adding}
                      />
                    </td>
                  </tr>
                ) : null}
                {kids.slice(start, end).map((row) => {
                  const draftRename = renaming(row.id);
                  return draftRename ? (
                    <tr key={row.id} className="loc-draft-row">
                      {labelSelection ? <td /> : null}
                      <td className="loc-col-code loc-code">{row.code}</td>
                      <td colSpan={draftSpan}>
                        <DraftForm
                          {...draft}
                          label={words.locationName(row.code)}
                          value={draftRename.name}
                          help={words.renameHelp(row.code)}
                          keysHelp={words.keysHelpRename}
                          offlineText={words.renameOffline}
                          submitLabel={words.saveName}
                          savingLabel={words.saving}
                        />
                      </td>
                    </tr>
                  ) : (
                    <ContentRow
                      key={row.id}
                      row={row}
                      inside={counted ? assets.tree.countIn(row.id) : null}
                      mayOpenMenu={mayOpenMenu}
                      onOpen={() => onOpenLocation(row.id)}
                      onMenu={(at) => openMenu(row.id, at)}
                      labelSelection={labelSelection}
                    />
                  );
                })}
                {roots
                  .slice(Math.max(0, start - direct), Math.max(0, end - direct))
                  .map((asset) => (
                    <AssetRowView
                      key={asset.id}
                      row={asset}
                      lane={assetLane}
                      type={assets.assetTypes.get(asset.asset_type_id ?? "")}
                      childrenBelow={assets.tree.children(asset.id).length}
                      onOpen={() => onOpenAsset(asset)}
                      menuCell
                      labelSelection={labelSelection}
                    />
                  ))}
                {count === 0 && edit.kind !== "adding" ? (
                  <tr>
                    <td
                      colSpan={labelSelection ? 5 : 4}
                      className="loc-nothing"
                    >
                      {assetWords.noneInside(name)}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </ContextMenuTrigger>
          <TablePager page={currentPage} count={count} onPage={setPage} />
        </>
      ) : null}
      {assets.view === null ? <AssetsSkeleton /> : null}
      {locationsOnly && countIn > 0 && counted ? (
        <AssetRegister
          location={selected}
          assets={assets}
          initial={register}
          onOpen={onOpenAsset}
          selection={labelSelection}
          query={state.query}
          onClear={() => dispatch({ type: "query_changed", query: "" })}
        />
      ) : null}
      {documents}
      {selected !== null ? (
        <MovedOut place={{ kind: "location", id: selected }} assets={assets} />
      ) : null}
    </>
  );
}

/** A location row. Its right-click and key openings are the table's. */
function ContentRow({
  row,
  inside,
  mayOpenMenu,
  onOpen,
  onMenu,
  labelSelection,
}: {
  row: LocationRow;
  /** How many assets it holds; null until they are read. */
  inside: number | null;
  mayOpenMenu: boolean;
  onOpen: () => void;
  onMenu: (at: MenuPoint) => void;
  labelSelection?: LabelSelection;
}) {
  return (
    <tr
      className="loc-content-row"
      data-location-id={row.id}
      onClick={(event) => {
        if (!isChoiceClick(event)) onOpen();
      }}
    >
      {labelSelection ? (
        <td className="lbl-choice-cell">
          <LabelChoice
            record={{ ...row, kind: "location" }}
            selection={labelSelection}
          />
        </td>
      ) : null}
      <td className="loc-col-code loc-code">{row.code}</td>
      <td className="loc-col-name">
        <button
          type="button"
          className="loc-open"
          title={row.name}
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
        >
          <Icon id="pin" size={14} />
          <span>{row.name}</span>
        </button>
      </td>
      <td className="asset-col-type">{words.location}</td>
      <td className="asset-col-state loc-count">
        {inside === null ? null : assetWords.count(inside)}
        <ReviewBadge table="location" id={row.id} />
      </td>
      <td className="asset-col-crit" />
      <td className="loc-col-menu">
        {mayOpenMenu ? (
          <button
            type="button"
            className="loc-row-more"
            aria-label={words.rowActions(row.name)}
            onClick={(e) => {
              e.stopPropagation();
              onMenu(underMore(e.currentTarget));
            }}
            onKeyDown={arrowDownOpens(onMenu)}
          >
            <Icon id="more" size={14} />
          </button>
        ) : null}
      </td>
    </tr>
  );
}

/** The assets' own rows, still to come: the columns and still bars (#1354). */
function AssetsSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label={assetWords.loadList}>
      <table className="loc-table asset-table">
        <thead>
          <AssetColumns />
        </thead>
        <tbody>
          {[180, 240, 140, 220, 200, 240].map((w, i) => (
            <tr key={i} className="is-skeleton">
              <td className="loc-col-code">
                <span className="hum-skeleton" style={{ width: 62 }} />
              </td>
              <td>
                <span className="hum-skeleton" style={{ width: w }} />
              </td>
              <td className="asset-col-type">
                <span className="hum-skeleton" style={{ width: 70 }} />
              </td>
              <td className="asset-col-state">
                <span className="hum-skeleton" style={{ width: 70 }} />
              </td>
              <td className="asset-col-crit" />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SheetSkeleton() {
  const widths = [180, 240, 140, 220, 200, 240, 200, 140, 220, 240];
  return (
    <div role="status" aria-busy="true" aria-label={words.loading}>
      <div className="loc-title">
        <span className="hum-skeleton" style={{ width: 90 }} />
        <span
          className="hum-skeleton loc-skeleton-title"
          style={{ width: 160 }}
        />
      </div>
      <table className="loc-table">
        <thead>
          <tr>
            <th scope="col" className="loc-col-code">
              {words.columns.code}
            </th>
            <th scope="col">{words.columns.name}</th>
            <th scope="col" className="loc-col-inside">
              {words.columns.inside}
            </th>
            <th scope="col" className="loc-col-menu" />
          </tr>
        </thead>
        <tbody>
          {widths.map((w, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed skeleton rows
            <tr key={i} className="is-skeleton">
              <td className="loc-col-code">
                <span className="hum-skeleton" style={{ width: 62 }} />
              </td>
              <td>
                <span className="hum-skeleton" style={{ width: w }} />
              </td>
              <td className="loc-col-inside">
                <span className="hum-skeleton" style={{ width: 70 }} />
              </td>
              <td />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
