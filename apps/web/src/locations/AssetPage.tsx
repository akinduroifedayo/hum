import { t } from "@hum/i18n/web";
import {
  type AssetRow,
  type AssetType,
  assetFieldsOf,
  assetStateLabels,
  type CriticalityAnswers,
  formatAssetValue,
  type LabelRef,
  nameplateFields,
  placeName,
  recentArrival,
} from "@hum/session";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { type ReactNode, useCallback, useId, useRef, useState } from "react";
import { whenText } from "../asset-lifecycle-model.ts";
import type { AssetLead } from "../asset-report-model.ts";
import {
  criticalityCopy,
  lifecycleCopy,
  mainPhotoCopy,
  nameplateLabels,
  assetsCopy as words,
} from "../assets-copy.ts";
import { anyPicture, photoSrc } from "../assets-model.ts";
import { RecordActivity, useRecordActivity } from "../audit/RecordActivity.tsx";
import { AgentMark } from "../conflicts/AgentMark.tsx";
import { FieldMark, OpenClashes } from "../conflicts/FieldReview.tsx";
import { ReviewBadge, ReviewBanner } from "../conflicts/ReviewBanner.tsx";
import { type CostParts, CostStrip } from "../cost/CostSection.tsx";
import { costCopy } from "../cost-copy.ts";
import { critChip, setsLevelText, sourcesText } from "../criticality-model.ts";
import { words as documentCopy } from "../documents-copy.ts";
import {
  isChoiceClick,
  LabelChoice,
  type LabelSelection,
  SelectAllLabels,
} from "../labels/LabelChoice.tsx";
import { locationsCopy } from "../locations-copy.ts";
import { lookIsNext } from "../look.ts";
import { copyText } from "../people/CopyLink.tsx";
import type { RecordLayout } from "../record-page-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { QuickView } from "../shell/QuickView.tsx";
import {
  LongWaitLoader,
  OfflineNote,
  SectionLoadFailed,
  TryAgain,
} from "../shell/States.tsx";
import { Toast, type ToastMessage } from "../shell/Toast.tsx";
import { useLoadingPhase } from "../shell/useLoadingPhase.ts";
import { statesCopy } from "../states-copy.ts";
import { StoppedSignal } from "../work-orders/AssetDowntime.tsx";
import {
  ActivityList,
  ArrivalNote,
  MovedOut,
  RailTabs,
  RetiredBanner,
} from "./AssetActivity.tsx";
import { AssetPicture, type PhotoStatus } from "./AssetPicture.tsx";
import { AssetStatePill } from "./AssetStatePill.tsx";
import { type MainPhotoAccess, MainPhotoDialog } from "./MainPhotoDialog.tsx";
import type { Assets } from "./useAssets.ts";

const dateText = (value: string, timeZone = "UTC") =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone,
  }).format(new Date(value));

export function CritChip({
  answers,
}: {
  answers: CriticalityAnswers | null | undefined;
}) {
  const chip = critChip(answers);
  return (
    <span
      className={`at-chip ${chip.level ? "is-mono" : "is-amber"}`}
      role="img"
      aria-label={chip.label}
    >
      {chip.level ? null : <Icon id="not-scored" size={14} />}
      {chip.text}
    </span>
  );
}

export const tablePageSize = 100;

export function TablePager({
  page,
  count,
  onPage,
}: {
  page: number;
  count: number;
  onPage: (page: number) => void;
}) {
  if (count <= tablePageSize) return null;
  const start = page * tablePageSize;
  return (
    <div className="asset-pager">
      <span role="status">
        {words.page(start + 1, Math.min(start + tablePageSize, count), count)}
      </span>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        disabled={page === 0}
        onClick={() => onPage(page - 1)}
      >
        {words.prev}
      </button>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        disabled={start + tablePageSize >= count}
        onClick={() => onPage(page + 1)}
      >
        {words.next}
      </button>
    </div>
  );
}

export function AssetRowView({
  row,
  type,
  lane,
  childrenBelow,
  path,
  onOpen,
  register,
  menuCell = false,
  labelSelection,
}: {
  row: AssetRow;
  type?: AssetType;
  lane: boolean;
  childrenBelow: number;
  path?: string;
  onOpen: () => void;
  register?: {
    counts: boolean;
    mostOpen: number;
    tabIndex: number;
    onFocus: () => void;
    onDirect: () => void;
  };
  menuCell?: boolean;
  labelSelection?: LabelSelection;
}) {
  return (
    <tr
      className={`loc-content-row${row.state !== "in_service" ? " asset-row-muted" : ""}`}
      onClick={(event) => {
        if (
          event.target instanceof Element &&
          (event.target.closest(".quick-trigger") ||
            event.target.closest(".quick-panel"))
        )
          return;
        if (!isChoiceClick(event)) onOpen();
      }}
    >
      {labelSelection ? (
        <td className="lbl-choice-cell">
          <LabelChoice
            record={{ ...row, kind: "asset" }}
            selection={labelSelection}
          />
        </td>
      ) : null}
      <td className="loc-col-code loc-code">
        {register ? (
          <QuickView
            tabIndex={register.tabIndex}
            onFocus={register.onFocus}
            label={row.name}
            trigger={
              <>
                {row.code}
                <Icon id="chevron-down" size={12} />
              </>
            }
          >
            {(close) => (
              <div className="equipment-preview">
                <div className="equipment-id">
                  <AssetPicture
                    src={photoSrc(row)}
                    name={row.name}
                    type={type ?? null}
                    slot="plate"
                    openable={false}
                  />
                  <div>
                    <strong>{row.code}</strong>
                    <div>{type?.name}</div>
                  </div>
                </div>
                {path && <span>{path}</span>}
                <div className="equipment-signals">
                  <AssetStatePill state={row.state} />
                  <CritChip answers={row.criticality} />
                  {childrenBelow > 0 && (
                    <span>{words.childCount(childrenBelow)}</span>
                  )}
                </div>
                {register.counts &&
                  row.open_work_count !== undefined &&
                  row.open_work_count > 0 && (
                    <button
                      type="button"
                      className="equipment-direct"
                      onClick={() => {
                        close();
                        register.onDirect();
                      }}
                    >
                      <Icon id="work-order" size={16} />
                      {t("web.assets.direct")}
                      <strong>{row.open_work_count}</strong>
                      <Icon id="chevron-right" size={16} />
                    </button>
                  )}
                <div className="equipment-actions">
                  <CopyAssetCode code={row.code} />
                  <button
                    type="button"
                    className="hum-btn hum-btn--primary"
                    onClick={() => {
                      close();
                      onOpen();
                    }}
                  >
                    {t("web.assets.openRecord")}
                  </button>
                </div>
              </div>
            )}
          </QuickView>
        ) : (
          row.code
        )}
      </td>
      <td className="loc-col-name">
        <div className="asset-row-open">
          <AssetPicture
            src={photoSrc(row)}
            name={row.name}
            type={type ?? null}
            slot="row"
            lane={lane}
          />
          <button
            type="button"
            className="loc-open"
            title={row.name}
            id={register ? "register-" + row.id : undefined}
            tabIndex={register?.tabIndex}
            onFocus={register?.onFocus}
            onKeyDown={
              register
                ? (e) => {
                    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey)
                      return;
                    const buttons = e.currentTarget
                      .closest("tbody")
                      ?.querySelectorAll<HTMLButtonElement>(".loc-open");
                    if (!buttons) return;
                    const i = Array.from(buttons).indexOf(e.currentTarget);
                    const to =
                      e.key === "ArrowDown"
                        ? Math.min(buttons.length - 1, i + 1)
                        : e.key === "ArrowUp"
                          ? Math.max(0, i - 1)
                          : e.key === "Home"
                            ? 0
                            : e.key === "End"
                              ? buttons.length - 1
                              : null;
                    if (to !== null) {
                      e.preventDefault();
                      buttons[to]?.focus();
                    }
                  }
                : undefined
            }
            onClick={(event) => {
              event.stopPropagation();
              onOpen();
            }}
          >
            <span>
              {row.name}
              {register ? (
                <small className="register-id-narrow">{row.code}</small>
              ) : null}
              {path ? (
                <small className="register-path" title={path}>
                  {path}
                </small>
              ) : null}
              {register?.counts &&
              row.open_work_count !== undefined &&
              row.open_work_count > 0 ? (
                <small className="register-work-narrow">
                  {t("web.assets.openCount", { count: row.open_work_count })}
                </small>
              ) : null}
              {register && lookIsNext() ? (
                <>
                  {type ? (
                    <small className="sr-only register-type-said">
                      {type.name}
                    </small>
                  ) : null}
                  <small className="sr-only register-crit-said">
                    {critChip(row.criticality).label}
                  </small>
                </>
              ) : null}
            </span>
          </button>
          {childrenBelow > 0 ? (
            <small className="asset-child-meta">
              {words.childCount(childrenBelow)}
            </small>
          ) : null}
        </div>
      </td>
      <td className="asset-col-type">
        {type?.name ?? (row.asset_type_id ? "—" : words.noType)}
      </td>
      <td className="asset-col-state">
        {path ? (
          <AssetStatePill state={row.state} />
        ) : (
          assetStateLabels[row.state]
        )}
        {row.has_reading_to_check ? (
          <span className="register-alert">
            <Icon id="warning" size={13} />
            {t("web.assets.check")}
          </span>
        ) : null}
        <ReviewBadge table="asset" id={row.id} />
      </td>
      <td className="asset-col-crit">
        <CritChip answers={row.criticality} />
      </td>
      {register?.counts ? (
        <td className="register-work" title={t("web.assets.direct")}>
          {row.open_work_count === undefined ? (
            "—"
          ) : row.open_work_count === 0 ? (
            <span>0</span>
          ) : (
            <button
              type="button"
              className="register-open-jobs"
              aria-label={t("web.assets.openAt", {
                asset: row.name,
                count: row.open_work_count,
              })}
              tabIndex={register.tabIndex}
              onFocus={register.onFocus}
              onClick={(event) => {
                event.stopPropagation();
                register.onDirect();
              }}
            >
              <span className="register-load" aria-hidden="true">
                <span
                  style={{
                    width: `${(100 * row.open_work_count) / register.mostOpen}%`,
                  }}
                />
              </span>
              {row.open_work_count.toLocaleString("en-US")}
              <Icon id="chevron-right" size={13} />
            </button>
          )}
        </td>
      ) : null}
      {menuCell ? <td className="loc-col-menu" /> : null}
    </tr>
  );
}

export function AssetColumns({
  locationsOnly = false,
  menu = false,
  labelSelection,
  labelRecords = [],
}: {
  locationsOnly?: boolean;
  menu?: boolean;
  labelSelection?: LabelSelection;
  labelRecords?: readonly LabelRef[];
}) {
  return (
    <tr>
      {labelSelection ? (
        <th scope="col" className="lbl-choice-cell">
          <SelectAllLabels records={labelRecords} selection={labelSelection} />
        </th>
      ) : null}
      <th scope="col" className="loc-col-code">
        {words.code}
      </th>
      <th scope="col">{locationsOnly ? locationsCopy.location : words.name}</th>
      <th scope="col" className="asset-col-type">
        {words.typeColumn}
      </th>
      <th scope="col" className="asset-col-state">
        {locationsOnly ? t("web.assets.total") : words.stateColumn}
      </th>
      <th scope="col" className="asset-col-crit">
        {criticalityCopy.column}
      </th>
      {menu ? (
        <th scope="col" className="loc-col-menu">
          <span className="sr-only">{words.rowActions}</span>
        </th>
      ) : null}
    </tr>
  );
}

export interface AssetCostPlace {
  stripMax: 4 | 2;
  children: (parts: CostParts) => ReactNode;
}

export function AssetPage({
  asset,
  assets,
  labelSelection,
  spareParts,
  documents,
  work,
  pms,
  cost,
  meters,
  mainPhoto,
  layout,
  actions,
  rail,
  leadOf,
  onReport,
  proposals,
}: {
  asset: AssetRow;
  assets: Assets;
  labelSelection?: LabelSelection;
  spareParts?: ReactNode;
  documents?: ReactNode;
  work?: ReactNode;
  pms?: ReactNode;
  cost?: (place: AssetCostPlace) => ReactNode;
  meters?: ReactNode;
  mainPhoto?: MainPhotoAccess;
  layout: RecordLayout;
  actions?: ReactNode;
  rail?: ReactNode;
  /** The lead slot for this person (#905): `assetLeadOf` with their session. */
  leadOf?: (retired: boolean) => AssetLead | null;
  onReport?: () => void;
  /** An outside agent's waiting proposals on the asset (#575). */
  proposals?: ReactNode;
}) {
  const [page, setPage] = useState(0);
  const [picking, setPicking] = useState(false);
  const [photo, setPhoto] = useState<PhotoStatus>("loading");
  const [attempt, setAttempt] = useState(0);
  const [photoToast, setPhotoToast] = useState<ToastMessage | null>(null);
  const pickerTrigger = useRef<HTMLButtonElement>(null);
  const clearPhotoToast = useCallback(() => setPhotoToast(null), []);
  const closePicker = () => {
    setPicking(false);
    requestAnimationFrame(() => pickerTrigger.current?.focus());
  };
  const detail = assets.activeDetail;
  const row = detail?.ok ? detail.value : asset;
  const type = assets.assetTypes.get(row.asset_type_id ?? "");
  const children = assets.tree.children(row.id);
  const childTotal = children.length;
  const childLane = anyPicture(children, assets.assetTypes);
  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(children.length / tablePageSize) - 1),
  );
  const start = currentPage * tablePageSize;
  const fields =
    detail?.ok && type ? assetFieldsOf(type, detail.value.field_values) : null;
  const setsLevel = setsLevelText(row.criticality);
  const openActivity = () => assets.setRailTab("activity");
  const agentFields = detail?.ok ? detail.value.agent_fields : undefined;
  const grantFields = detail?.ok ? detail.value.agent_grant_fields : undefined;
  const mark = (field: string, among: readonly string[] = [field]) => (
    <>
      <FieldMark
        table="asset"
        id={row.id}
        field={field}
        onOpen={openActivity}
      />
      <AgentMark
        proposed={agentFields}
        granted={grantFields}
        among={among}
        timeZone={assets.timeZone}
      />
    </>
  );
  const facts = [
    type?.name,
    childTotal > 0 ? words.childCount(childTotal) : undefined,
  ].filter((fact) => fact !== undefined);
  const two = layout.columns === 2;
  const lead = onReport ? (leadOf?.(row.state === "retired") ?? null) : null;
  const nameplate = (
    <div className={`wo-record-head${lead ? "" : " is-full"}`}>
      <div
        className={`asset-title${row.state === "retired" ? " is-retired" : ""}`}
      >
        <div className="asset-title-line">
          <AssetPicture
            src={photoSrc(row)}
            name={row.name}
            type={type ?? null}
            slot="header"
            muted={row.state === "retired"}
            attempt={attempt}
            onStatus={setPhoto}
          />
          <div>
            {/* The ID above the title, the facts under it (#821), as the
                location sheet's title block. */}
            <p className="loc-eyebrow">
              <span className="loc-code">{row.code}</span>
              {mark("code")}
            </p>
            <h1 className="hum-type-title-page loc-name">{row.name}</h1>
            {mark("name")}
            {facts.length > 0 ? (
              <p className="asset-meta">{facts.join(" · ")}</p>
            ) : null}
            {row.main_photo && photo === "failed" ? (
              <p className="asset-meta asset-photo-failed" role="status">
                <Icon id="image" size={14} />
                {words.photoFailed} ·{" "}
                <button
                  type="button"
                  className="asset-inline-action"
                  onClick={() => setAttempt((n) => n + 1)}
                >
                  {words.retry}
                </button>
              </p>
            ) : null}
            {mainPhoto && assets.mayEdit && row.state !== "retired" ? (
              <button
                ref={pickerTrigger}
                type="button"
                className="asset-inline-action asset-photo-pick"
                onClick={() => setPicking(true)}
              >
                <Icon id="image" size={16} />
                {row.main_photo ? mainPhotoCopy.change : mainPhotoCopy.choose}
              </button>
            ) : null}
          </div>
        </div>
        {actions}
        {picking && mainPhoto ? (
          <MainPhotoDialog
            asset={row}
            timeZone={assets.timeZone}
            access={mainPhoto}
            onClose={closePicker}
            onChanged={(text) => {
              setAttempt(0);
              assets.reload();
              assets.reloadDetail();
              setPhotoToast((last) => ({
                id: (last?.id ?? 0) + 1,
                text,
                done: true,
              }));
            }}
          />
        ) : null}
        <Toast message={photoToast} onDone={clearPhotoToast} />
        <ul className="at-chips asset-chips">
          <li>
            <AssetStatePill state={row.state} />
          </li>
          {row.downtime?.restarted_at === null ? (
            <li>
              <StoppedSignal />
            </li>
          ) : null}
          <li>
            <CritChip answers={row.criticality} />
          </li>
          {setsLevel ? <li className="at-chip-note">{setsLevel}</li> : null}
        </ul>
        <AgentMark
          proposed={agentFields}
          granted={grantFields}
          among={["state", "location_id", "parent_id", "asset_type_id"]}
          timeZone={assets.timeZone}
        />
      </div>
      {lead && onReport ? (
        <AssetLeadSlot online={assets.online} onReport={onReport} />
      ) : null}
    </div>
  );
  const specification = !detail ? (
    <AssetDetailSkeleton />
  ) : detail.ok ? (
    <section className="asset-section">
      <div className="asset-section-title">
        <h2 className="hum-type-title-section">
          {type ? words.typeFields(type.name) : words.nameplate}
        </h2>
        {type ? <p>{words.fromType(type.name)}</p> : null}
        {mark("field_values")}
      </div>
      {assets.catalogFailed && row.asset_type_id ? (
        <div className="loc-failed" role="alert">
          <p>{words.typeUnavailable}</p>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={assets.reload}
          >
            {words.retry}
          </button>
        </div>
      ) : null}
      <dl className="asset-values">
        {nameplateFields.map((field) => {
          const value = detail.value[field];
          return (
            <Value
              key={field}
              label={nameplateLabels[field]}
              mono={field === "serial_number"}
              mark={mark(field)}
            >
              {value && field === "installed_on"
                ? dateText(value)
                : (value ?? "—")}
            </Value>
          );
        })}
        {fields?.live.map(({ field, value }) => (
          <Value
            key={field.id}
            label={field.name}
            mono={field.kind === "number"}
          >
            {value === undefined ? "—" : formatAssetValue(field, value)}
            {field.options?.some(
              (option) => option.removed && option.id === value,
            ) ? (
              <small>{words.removedChoice}</small>
            ) : null}
          </Value>
        ))}
      </dl>
      {fields?.removed.length ? (
        <section className="asset-removed">
          <h3 className="hum-type-title-section">{words.removedFields}</h3>
          <dl className="asset-values">
            {fields.removed.map(({ field, text }) => (
              <Value
                key={field.id}
                label={field.name}
                mono={field.kind === "number"}
              >
                {text}
                <small>
                  {words.removed} · {dateText(field.removedAt)} ·{" "}
                  {field.removedBy}
                </small>
              </Value>
            ))}
          </dl>
        </section>
      ) : null}
    </section>
  ) : detail.error.error === "not_found" ? (
    <div className="loc-failed" role="alert">
      <p>{words.assetGone}</p>
      <TryAgain onClick={assets.reloadDetail} label={words.retry} />
    </div>
  ) : (
    <SectionLoadFailed
      title={words.detailFailedTitle}
      body={statesCopy.serverBody}
      offlineBody={words.detailOfflineBody}
      offline={!assets.online}
      onRetry={assets.reloadDetail}
    />
  );
  const switcher = rail ? (
    <div className={two ? "wo-rail-in-page" : "wo-rail-in-sheet"}>{rail}</div>
  ) : null;
  const childAssets = (
    <section className="asset-section asset-children">
      <div className="asset-section-title">
        <h2 className="hum-type-title-section">{words.childAssets}</h2>
        <p>{locationsCopy.number(children.length)}</p>
      </div>
      {children.length > 0 ? (
        <>
          <table className="loc-table asset-table asset-children-table">
            <thead>
              <AssetColumns
                labelSelection={labelSelection}
                labelRecords={children.map((child) => ({
                  kind: "asset",
                  id: child.id,
                }))}
              />
            </thead>
            <tbody>
              {children.slice(start, start + tablePageSize).map((child) => (
                <AssetRowView
                  key={child.id}
                  row={child}
                  lane={childLane}
                  labelSelection={labelSelection}
                  type={assets.assetTypes.get(child.asset_type_id ?? "")}
                  childrenBelow={assets.tree.children(child.id).length}
                  onOpen={() => assets.openAsset(child)}
                />
              ))}
            </tbody>
          </table>
          <TablePager
            page={currentPage}
            count={children.length}
            onPage={setPage}
          />
        </>
      ) : (
        <p className="asset-empty">{words.noChildAssets}</p>
      )}
    </section>
  );
  const record = (parts: CostParts | null) => (
    <article className={`asset-page wo-record${two ? " is-two" : ""}`}>
      {row.state === "retired" ? (
        <RetiredBanner asset={row} assets={assets} />
      ) : null}
      {nameplate}
      <ReviewBanner table="asset" id={row.id} />
      {proposals}
      {row.state !== "retired" ? (
        <ArrivalNote asset={row} assets={assets} />
      ) : null}
      <div className="wo-record-body">
        <div className="wo-record-left">
          <Tabs className="asset-panes" defaultValue="work">
            <TabsList
              className="asset-panes-list"
              aria-label={t("web.assets.sections")}
            >
              <TabsTab value="work">{t("web.assets.maintenance")}</TabsTab>
              {meters ? (
                <TabsTab value="meters">
                  {t("web.meters.meters")}
                  {row.has_reading_to_check ? (
                    <span className="asset-meter-alert">
                      <Icon id="warning" size={15} />
                      <span className="sr-only">{t("web.assets.check")}</span>
                    </span>
                  ) : null}
                </TabsTab>
              ) : null}
              {spareParts ? (
                <TabsTab value="parts">{t("web.assets.spares")}</TabsTab>
              ) : null}
              {documents ? (
                <TabsTab value="documents">{documentCopy.documents}</TabsTab>
              ) : null}
              {parts ? <TabsTab value="cost">{costCopy.title}</TabsTab> : null}
            </TabsList>
            <TabsPanel className="asset-pane" value="work">
              {work}
              {pms}
              {childAssets}
              <MovedOut place={{ kind: "asset", id: row.id }} assets={assets} />
            </TabsPanel>
            {meters ? (
              <TabsPanel className="asset-pane" value="meters">
                {meters}
              </TabsPanel>
            ) : null}
            {spareParts ? (
              <TabsPanel className="asset-pane" value="parts">
                {spareParts}
              </TabsPanel>
            ) : null}
            {documents ? (
              <TabsPanel className="asset-pane" value="documents">
                {documents}
              </TabsPanel>
            ) : null}
            {parts ? (
              <TabsPanel className="asset-pane" value="cost">
                <CostStrip
                  parts={parts}
                  className="cost-section wo-record-strip asset-record-strip"
                />
                {parts.ledger ? (
                  <section
                    className="asset-section asset-record-ledger"
                    aria-labelledby={parts.headingId}
                  >
                    {parts.ledger}
                  </section>
                ) : null}
              </TabsPanel>
            ) : null}
          </Tabs>
          {two ? null : switcher}
          {two || (rail && assets.railTab === "activity")
            ? null
            : specification}
        </div>
        {two ? (
          <div className="wo-record-right">
            {switcher}
            {rail && assets.railTab === "activity" ? null : specification}
          </div>
        ) : null}
      </div>
    </article>
  );
  return cost ? cost({ stripMax: 2, children: record }) : record(null);
}

/**
 * The asset's lead slot (#905): `Report a problem`, the page's one primary,
 * at the top of the header's right part, or under the nameplate in one
 * column. Offline it is disabled with the standard offline note.
 */
function AssetLeadSlot({
  online,
  onReport,
}: {
  online: boolean;
  onReport: () => void;
}) {
  const noteId = useId();
  return (
    <div className="asset-lead">
      <button
        type="button"
        className="hum-btn hum-btn--primary asset-lead-button"
        disabled={!online}
        aria-describedby={online ? undefined : noteId}
        onClick={onReport}
      >
        {words.reportProblem}
      </button>
      {online ? null : (
        <div id={noteId}>
          <OfflineNote body={words.reportOfflineBody} />
        </div>
      )}
    </div>
  );
}

function AssetDetailSkeleton() {
  const phase = useLoadingPhase();
  return (
    <div
      className="asset-section asset-detail-skeleton state-loading"
      role="status"
      aria-busy="true"
      aria-label={words.loadDetail}
    >
      {phase === "frame"
        ? null
        : [85, 110, 76, 92].map((width) => (
            <span key={width} className="hum-skeleton" style={{ width }} />
          ))}
      {phase === "long-wait" ? <LongWaitLoader /> : null}
    </div>
  );
}

function Value({
  label,
  mono,
  action,
  sub,
  mark,
  children,
}: {
  label: string;
  mono?: boolean;
  mark?: ReactNode;
  /** An inline text action, shown only to roles that may use it. */
  action?: { label: string; run: () => void };
  sub?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <dt>
        {label}
        {action ? (
          <button
            type="button"
            className="asset-inline-action"
            onClick={action.run}
          >
            {action.label}
          </button>
        ) : null}
      </dt>
      <dd className={mono ? "loc-code" : undefined}>
        {children}
        {sub ? <small className="asset-rail-sub">{sub}</small> : null}
        {mark}
      </dd>
    </div>
  );
}

export function AssetRail({
  siteName,
  asset,
  assets,
  qrCard,
  flags,
  meters,
}: {
  siteName: string;
  asset: AssetRow;
  assets: Assets;
  qrCard?: ReactNode;
  /** The flags added as or attached to this asset (#98), below the QR card. */
  flags?: ReactNode;
  meters?: ReactNode;
}) {
  const detail = assets.activeDetail?.ok ? assets.activeDetail.value : null;
  const current = detail ?? asset;
  const unscored = current.state !== "retired" && current.criticality === null;
  const parents = assets.tree.parents(asset.id);
  const path = assets.tree.locationPath(asset.id);
  const type = assets.assetTypes.get(asset.asset_type_id ?? "");
  const answers = detail?.criticality ?? asset.criticality;
  const setBy = setsLevelText(answers);
  const now = new Date();
  const moved = recentArrival(assets.recentMoves, asset.id, now);
  const arrival = moved
    ? lifecycleCopy.movedFrom(
        placeName(assets.tree, {
          location_id: moved.from_location_id,
          parent_id: moved.from_parent_id,
        }),
        whenText(moved.created_at, now, assets.timeZone),
      )
    : undefined;
  // The audit trail's Activity when the shell has it; else the asset's events.
  const record = useRecordActivity(
    "asset",
    asset.id,
    `${asset.code} ${asset.name}`,
  );
  return (
    <section className="asset-rail" aria-label={words.detailsLabel}>
      <div className="rail-head">
        <RailTabs
          assets={assets}
          count={
            record
              ? record.total
              : assets.activity?.ok
                ? assets.activity.value.events.length
                : null
          }
        />
      </div>
      <div className="rail-body" key={assets.railTab}>
        {assets.railTab === "activity" ? (
          <OpenClashes table="asset" id={asset.id} />
        ) : null}
        {assets.railTab === "activity" && record ? (
          <RecordActivity activity={record} requestSource={asset.name} />
        ) : assets.railTab === "activity" ? (
          <ActivityList
            activity={assets.activity}
            place={{ kind: "asset", id: asset.id }}
            timeZone={assets.timeZone}
            onRetry={assets.reloadActivity}
          />
        ) : (
          <dl className="asset-rail-items">
            <Value
              label={words.state}
              action={
                assets.mayMove
                  ? {
                      label: lifecycleCopy.change,
                      run: () => assets.openDialog("state"),
                    }
                  : undefined
              }
            >
              <AssetStatePill state={current.state} />
            </Value>
            <Value
              label={criticalityCopy.criticality}
              action={
                assets.mayScore && !unscored
                  ? {
                      label: criticalityCopy.score,
                      run: () => assets.openDialog("score"),
                    }
                  : undefined
              }
              sub={
                detail
                  ? (sourcesText(detail, assets.timeZone) ?? undefined)
                  : undefined
              }
            >
              <span className="asset-rail-criticality">
                <CritChip answers={answers} />
                {setBy ? <span>{setBy}</span> : null}
              </span>
              {unscored ? (
                <div className="asset-unscored">
                  <p>
                    <span className="asset-unscored-title">
                      {criticalityCopy.unscoredTitle}
                    </span>
                    {" · "}
                    {criticalityCopy.unscoredBody(current.name)}
                  </p>
                  {assets.mayScore ? (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      onClick={() => assets.openDialog("score")}
                    >
                      {criticalityCopy.scoreCriticality}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </Value>
            <Value
              label={words.type}
              mark={
                <FieldMark
                  table="asset"
                  id={asset.id}
                  field="asset_type_id"
                  onOpen={() => assets.setRailTab("activity")}
                />
              }
            >
              {type?.name ?? (asset.asset_type_id ? "—" : words.noType)}
            </Value>
            <Value
              label={words.locationPath}
              action={
                assets.mayMove
                  ? {
                      label: lifecycleCopy.move,
                      run: () => assets.openDialog("move"),
                    }
                  : undefined
              }
              sub={arrival}
            >
              <ol className="asset-rail-path">
                <li>
                  <button
                    type="button"
                    className="loc-crumb"
                    onClick={() => assets.openLocation(null)}
                  >
                    {siteName}
                  </button>
                </li>
                {path.map((location) => (
                  <li key={location.id}>
                    <button
                      type="button"
                      className="loc-crumb"
                      onClick={() => assets.openLocation(location.id)}
                    >
                      {location.name}
                    </button>
                  </li>
                ))}
              </ol>
            </Value>
            <Value label={words.assetPath}>
              <ol className="asset-rail-path">
                {parents.map((parent) => (
                  <li key={parent.id}>
                    <button
                      type="button"
                      className="loc-crumb"
                      onClick={() => assets.openAsset(parent)}
                    >
                      {parent.name}
                    </button>
                  </li>
                ))}
                <li aria-current="page">{asset.name}</li>
              </ol>
            </Value>
            {detail ? (
              <Value label={words.added}>
                {dateText(detail.created_at, assets.timeZone)} ·{" "}
                {detail.created_by}
              </Value>
            ) : null}
          </dl>
        )}
        {assets.railTab === "activity" ? null : meters}
        {assets.railTab === "activity" ? null : qrCard}
        {assets.railTab === "activity" ? null : flags}
      </div>
    </section>
  );
}

function CopyAssetCode({ code }: { code: string }) {
  const [notice, setNotice] = useState("");
  return (
    <div>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        onClick={async () => {
          const ok = await copyText(Promise.resolve(code));
          setNotice(
            ok
              ? t("web.register.copied", { code })
              : t("web.register.copyFailed", { code }),
          );
        }}
      >
        <Icon id="copy" size={14} />
        {t("web.register.copy")}
      </button>
      <span role="status">{notice}</span>
    </div>
  );
}
