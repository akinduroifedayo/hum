import type { AssetRow, LabelRecord, LocationRow } from "@hum/session";
import {
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  assetsCopy as assetWords,
  lifecycleCopy as lifecycleWords,
} from "../assets-copy.ts";
import { anyPicture } from "../assets-model.ts";
import { FieldMark } from "../conflicts/FieldReview.tsx";
import { ReviewBadge, ReviewBanner } from "../conflicts/ReviewBanner.tsx";
import { flagsCopy as flagWords } from "../flags-copy.ts";
import { LabelChoice, type LabelSelection } from "../labels/LabelChoice.tsx";
import { labelsCopy as labelWords } from "../labels-copy.ts";
import { MovedOut } from "../locations/AssetActivity.tsx";
import { AssetActions, AssetDialogs } from "../locations/AssetDialogs.tsx";
import { AssetForm, formId } from "../locations/AssetForm.tsx";
import {
  AssetColumns,
  AssetPage,
  AssetRowView,
  TablePager,
  tablePageSize,
} from "../locations/AssetPage.tsx";
import { DraftForm } from "../locations/DraftForm.tsx";
import type { MainPhotoAccess } from "../locations/MainPhotoDialog.tsx";
import type { Assets } from "../locations/useAssets.ts";
import type { Locations } from "../locations/useLocations.ts";
import { locationsCopy as words } from "../locations-copy.ts";
import type { NodeId, Tree } from "../locations-model.ts";
import {
  AssetMeters,
  MeterHeaderActions,
  MeterPage,
  MeterTasks,
  meterTitle,
} from "../meters/MeterScreens.tsx";
import type { Meters } from "../meters/useMeters.ts";
import { nameplateCopy as plateWords } from "../nameplate-copy.ts";
import { Icon } from "./Icon.tsx";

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
  assetCost,
  assetDocuments,
  locationDocuments,
  mainPhoto,
  meters,
  compactAssetView,
}: {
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
  assetCost?: (asset: AssetRow) => ReactNode;
  assetDocuments?: (asset: AssetRow) => ReactNode;
  locationDocuments?: (locationId: string) => ReactNode;
  mainPhoto?: MainPhotoAccess;
  meters: Meters;
  compactAssetView?: Meters["tab"];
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
  const compactView = !meter && !form && asset ? compactAssetView : undefined;
  const crumbs = crumbsFor(tree, siteName, selected, assets);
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
  const recordId = meter
    ? `meter:${meter.id}`
    : asset
      ? `asset:${asset.id}`
      : `location:${selected ?? ""}`;
  useLayoutEffect(() => {
    void recordId;
    sheet.current?.scrollTo(0, 0);
    body.current?.scrollTo(0, 0);
  }, [recordId]);
  const compactTab = rail ? (meter ? meters.tab : compactView) : undefined;
  useLayoutEffect(() => {
    if (compactTab) sheet.current?.scrollTo(0, 0);
  }, [compactTab]);
  const mayEditAsset =
    assets.editable &&
    assets.activeDetail?.ok &&
    assets.activeDetail.value.may_edit;
  const openLocation = (id: NodeId) => {
    meters.closeMeter();
    assets.openLocation(id);
    body.current?.scrollTo(0, 0);
  };
  const openAsset = (row: AssetRow) => {
    meters.closeMeter();
    assets.openAsset(row);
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
  const flagButton = (place: {
    location_id: string | null;
    near_asset_id: string | null;
  }) =>
    onFlag ? (
      <button
        type="button"
        className="hum-btn hum-btn--primary loc-compact-action"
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
  const addLocation = () => {
    assets.openLocation(selected);
    startAdd(selected);
  };
  const emptySite =
    load.kind === "loaded" && load.rows.length === 0 && edit.kind !== "adding";

  return (
    <main ref={sheet} className="shell-sheet loc-sheet">
      <header className="sheet-head">
        {drawer ? (
          <button
            ref={drawer.triggerRef}
            type="button"
            className="hum-btn hum-btn--secondary sheet-tray-button"
            aria-label={words.openTree}
            aria-expanded={drawer.open}
            aria-controls={drawer.controls}
            onClick={drawer.onOpen}
          >
            <Icon id="tree" size={14} />
            <span>{words.tree}</span>
          </button>
        ) : null}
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
        ) : meter ? (
          <MeterHeaderActions meters={meters} />
        ) : asset ? (
          <div key="asset-actions" className="loc-actions asset-header-actions">
            {printButton}
            {flagButton({
              location_id: asset.location_id,
              near_asset_id: asset.id,
            })}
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
            {mayEditAsset ? (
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
            />
            {assets.editable &&
            asset.state !== "retired" &&
            (!assets.activeDetail || mayEditAsset) ? (
              <button
                type="button"
                className="hum-btn hum-btn--primary loc-compact-action"
                aria-label={assetWords.addChild}
                title={assetWords.addChild}
                onClick={() => assets.startCreate(asset.location_id, asset)}
              >
                <Icon id="plus" size={14} />
                <span className="loc-compact-label">{assetWords.addChild}</span>
              </button>
            ) : null}
          </div>
        ) : !emptySite &&
          (editable || assets.editable || printButton || onFlag) ? (
          <div
            key="location-actions"
            className={`loc-actions asset-header-actions${edit.kind === "adding" ? " is-quiet" : ""}`}
          >
            {printButton}
            {flagButton({ location_id: selected, near_asset_id: null })}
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
      {(meter || compactView) && rail ? rail : null}
      <div
        className="loc-body"
        ref={body}
        key={recordId}
        hidden={
          !!(meter && rail && meters.tab !== "overview") ||
          !!(compactView && compactView !== "overview")
        }
      >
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
        load.kind === "loaded" &&
        (load.mayEdit || assets.mayEdit) &&
        !locations.online &&
        edit.kind === "none" ? (
          <div className="loc-offline" role="status">
            <Icon id="wifi-off" size={16} />
            <div>
              <p className="loc-offline-title">{words.offlineTitle}</p>
              <p>{asset ? assetWords.offlineBody : words.offlineBody}</p>
            </div>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => {
                dispatch({ type: "reload" });
                assets.reload();
                assets.reloadDetail();
              }}
            >
              {words.tryAgain}
            </button>
          </div>
        ) : null}
        {!form &&
        !asset &&
        assets.view &&
        !assets.view.ok &&
        load.kind === "loaded" ? (
          <div className="loc-failed" role="alert">
            <p>{assetWords.listFailed}</p>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={assets.reload}
            >
              {assetWords.retry}
            </button>
          </div>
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
          <MeterPage {...meterProps} />
        ) : asset ? (
          <AssetPage
            key={asset.id}
            asset={asset}
            assets={assets}
            labelSelection={labels?.selection}
            documents={assetDocuments?.(asset)}
            work={assetWork?.(asset)}
            cost={assetCost?.(asset)}
            meters={
              meters.actions.read && meterProps ? (
                <AssetMeters {...meterProps} />
              ) : null
            }
            mainPhoto={mainPhoto}
          />
        ) : load.kind === "loading" ? (
          <SheetSkeleton />
        ) : load.kind === "failed" ? (
          <div className="loc-failed" role="alert">
            <Icon id="wifi-off" size={16} />
            <div>
              <p className="loc-offline-title">
                {load.failure.error === "no_connection"
                  ? words.loadFailedTitle
                  : words.serverErrorTitle}
              </p>
              <p>
                {load.failure.error === "no_connection"
                  ? words.loadNoConnection
                  : words.serverErrorBody}
              </p>
            </div>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => dispatch({ type: "reload" })}
            >
              {words.tryAgain}
            </button>
          </div>
        ) : emptySite ? (
          <div className="sheet-empty loc-empty">
            <div className="sheet-cad">
              <Icon id="building" size={32} />
            </div>
            <h1 className="hum-type-title-page">{assetWords.emptyTitle}</h1>
            <p className="hum-type-body sheet-empty-body">
              {editable
                ? assetWords.emptyBody
                : words.emptyBodyReadOnly(siteName)}
            </p>
            {editable || assets.editable ? (
              <div className="sheet-actions">
                {editable ? (
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={addLocation}
                  >
                    {words.addLocation}
                  </button>
                ) : null}
                {assets.editable ? (
                  <button
                    type="button"
                    className="hum-btn hum-btn--primary"
                    onClick={() => assets.startCreate(null)}
                  >
                    <Icon id="plus" size={14} />
                    {assetWords.newAsset}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : tree ? (
          <Contents
            key={selected ?? "site"}
            locations={locations}
            assets={assets}
            onOpenLocation={openLocation}
            onOpenAsset={openAsset}
            tree={tree}
            total={load.kind === "loaded" ? load.rows.length : 0}
            siteName={siteName}
            siteCode={siteCode}
            labelSelection={labels?.selection}
            documents={
              selected !== null ? locationDocuments?.(selected) : undefined
            }
          />
        ) : null}
      </div>
      {!meter && !compactView ? rail : null}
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
  tree,
  total,
  siteName,
  siteCode,
  labelSelection,
  documents,
}: {
  locations: Locations;
  assets: Assets;
  onOpenLocation: (id: NodeId) => void;
  onOpenAsset: (asset: AssetRow) => void;
  tree: Tree;
  total: number;
  siteName: string;
  siteCode: string;
  labelSelection?: LabelSelection;
  documents?: ReactNode;
}) {
  const { state, dispatch, editable, online, openMenu, submit } = locations;
  const { selected, edit } = state;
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
      <FieldMark
        table="location"
        id={self.id}
        field={field}
        onOpen={() => assets.setRailTab("activity")}
      />
    ) : null;

  return (
    <>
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
            {words.inside(direct, all)} ·{" "}
            {assetWords.inside(roots.length, countIn)}
          </p>
        ) : null}
      </div>
      {self ? <ReviewBanner table="location" id={self.id} /> : null}
      <table className="loc-table asset-table">
        <thead>
          <AssetColumns
            menu
            labelSelection={labelSelection}
            labelRecords={[
              ...kids.map((row) => ({ kind: "location" as const, id: row.id })),
              ...roots.map((row) => ({ kind: "asset" as const, id: row.id })),
            ]}
          />
        </thead>
        <tbody>
          {edit.kind === "adding" ? (
            <tr className="loc-draft-row">
              {labelSelection ? <td /> : null}
              <td className="loc-col-code" />
              <td colSpan={5}>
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
                <td colSpan={5}>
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
                inside={assets.tree.countIn(row.id)}
                editable={editable}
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
              <td colSpan={labelSelection ? 7 : 6} className="loc-nothing">
                {assetWords.noneInside(name)}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
      <TablePager page={currentPage} count={count} onPage={setPage} />
      {documents}
      {selected !== null ? (
        <MovedOut place={{ kind: "location", id: selected }} assets={assets} />
      ) : null}
    </>
  );
}

function ContentRow({
  row,
  inside,
  editable,
  onOpen,
  onMenu,
  labelSelection,
}: {
  row: LocationRow;
  inside: number;
  editable: boolean;
  onOpen: () => void;
  onMenu: (at: { x: number; y: number }) => void;
  labelSelection?: LabelSelection;
}) {
  const mayOpenMenu = editable || Boolean(labelSelection);
  return (
    <tr
      className="loc-content-row"
      onClick={onOpen}
      onContextMenu={(e) => {
        if (!mayOpenMenu) return;
        e.preventDefault();
        onMenu({ x: e.clientX, y: e.clientY });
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
          onKeyDown={(e) => {
            if (
              mayOpenMenu &&
              (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey))
            ) {
              e.preventDefault();
              const r = e.currentTarget.getBoundingClientRect();
              onMenu({ x: r.left, y: r.bottom + 2 });
            }
          }}
        >
          <Icon id="pin" size={14} />
          <span>{row.name}</span>
        </button>
      </td>
      <td className="asset-col-type">{words.location}</td>
      <td className="asset-col-state loc-count">
        {assetWords.count(inside)}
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
              const r = e.currentTarget.getBoundingClientRect();
              onMenu({ x: r.right - 220, y: r.bottom + 2 });
            }}
          >
            <Icon id="more" size={14} />
          </button>
        ) : null}
      </td>
    </tr>
  );
}

function SheetSkeleton() {
  const widths = [180, 240, 140, 220, 200, 240, 200, 140, 220, 240];
  return (
    <div role="status" aria-busy="true" aria-label={words.loading}>
      <div className="loc-title">
        <span className="skeleton" style={{ width: 90 }} />
        <span className="skeleton loc-skeleton-title" style={{ width: 160 }} />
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
                <span className="skeleton" style={{ width: 62 }} />
              </td>
              <td>
                <span className="skeleton" style={{ width: w }} />
              </td>
              <td className="loc-col-inside">
                <span className="skeleton" style={{ width: 70 }} />
              </td>
              <td />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
