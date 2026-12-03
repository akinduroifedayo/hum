import {
  type AssetRow,
  type AssetState,
  type AssetType,
  assetFieldsOf,
  assetStateLabels,
  formatAssetValue,
  nameplateFields,
} from "@hum/session";
import { type ReactNode, useState } from "react";
import { Drawing } from "../asset-types/Drawing.tsx";
import { nameplateLabels, assetsCopy as words } from "../assets-copy.ts";
import { locationsCopy } from "../locations-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import type { IconId } from "../shell-model.ts";
import type { Assets } from "./useAssets.ts";

const date = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const dateText = (value: string) => date.format(new Date(value));

const stateIcon: Record<AssetState, IconId> = {
  in_service: "power",
  out_of_service: "pause",
  in_storage: "cube",
  retired: "archive",
};

function State({ state }: { state: AssetState }) {
  return (
    <span className="asset-state">
      <Icon id={stateIcon[state]} size={13} />
      {assetStateLabels[state]}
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
  childrenBelow,
  onOpen,
  menuCell = false,
}: {
  row: AssetRow;
  type?: AssetType;
  childrenBelow: number;
  onOpen: () => void;
  menuCell?: boolean;
}) {
  return (
    <tr
      className={`loc-content-row${row.state !== "in_service" ? " asset-row-muted" : ""}`}
      onClick={onOpen}
    >
      <td className="loc-col-code loc-code">{row.code}</td>
      <td className="loc-col-name">
        <button
          type="button"
          className="loc-open asset-row-open"
          title={row.name}
          onClick={(event) => {
            event.stopPropagation();
            onOpen();
          }}
        >
          <Drawing
            className="asset-row-drawing"
            size={24}
            id={type?.drawing ?? null}
          />
          <span>{row.name}</span>
          {childrenBelow > 0 ? (
            <small className="asset-child-meta">
              {words.childCount(childrenBelow)}
            </small>
          ) : null}
        </button>
      </td>
      <td className="asset-col-type">
        {type?.name ?? (row.asset_type_id ? "—" : words.noType)}
      </td>
      <td className="asset-col-state">{assetStateLabels[row.state]}</td>
      {menuCell ? <td className="loc-col-menu" /> : null}
    </tr>
  );
}

export function AssetColumns({ menu = false }: { menu?: boolean }) {
  return (
    <tr>
      <th scope="col" className="loc-col-code">
        {words.code}
      </th>
      <th scope="col">{words.name}</th>
      <th scope="col" className="asset-col-type">
        {words.typeColumn}
      </th>
      <th scope="col" className="asset-col-state">
        {words.stateColumn}
      </th>
      {menu ? (
        <th scope="col" className="loc-col-menu">
          <span className="sr-only">{words.rowActions}</span>
        </th>
      ) : null}
    </tr>
  );
}

export function AssetPage({
  asset,
  assets,
}: {
  asset: AssetRow;
  assets: Assets;
}) {
  const [page, setPage] = useState(0);
  const detail = assets.activeDetail;
  const row = detail?.ok ? detail.value : asset;
  const type = assets.assetTypes.get(row.asset_type_id ?? "");
  const children = assets.tree.children(row.id);
  const childTotal = children.length;
  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(children.length / tablePageSize) - 1),
  );
  const start = currentPage * tablePageSize;
  const fields =
    detail?.ok && type ? assetFieldsOf(type, detail.value.field_values) : null;
  return (
    <div className="asset-page">
      <div className="asset-title">
        <div className="asset-title-line">
          <Drawing
            size={48}
            id={type?.drawing ?? null}
            muted={row.state === "retired"}
          />
          <div>
            <h1 className="hum-type-title-page loc-name">{row.name}</h1>
            <p className="asset-meta">
              <span className="loc-code">{row.code}</span>
              {type ? <> · {type.name}</> : null}
              {childTotal > 0 ? <> · {words.childCount(childTotal)}</> : null}
            </p>
          </div>
        </div>
        <State state={row.state} />
      </div>
      {!detail ? (
        <div
          className="asset-section asset-detail-skeleton"
          role="status"
          aria-busy="true"
          aria-label={words.loadDetail}
        >
          {[85, 110, 76, 92].map((width) => (
            <span key={width} className="skeleton" style={{ width }} />
          ))}
        </div>
      ) : detail.ok ? (
        <section className="asset-section">
          <div className="asset-section-title">
            <h2 className="hum-type-title-section">
              {type ? words.typeFields(type.name) : words.nameplate}
            </h2>
            {type ? <p>{words.fromType(type.name)}</p> : null}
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
      ) : (
        <div className="loc-failed" role="alert">
          <p>
            {detail.error.error === "not_found"
              ? words.assetGone
              : words.detailFailed}
          </p>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={assets.reloadDetail}
          >
            {words.retry}
          </button>
        </div>
      )}
      <section className="asset-section asset-children">
        <div className="asset-section-title">
          <h2 className="hum-type-title-section">{words.childAssets}</h2>
          <p>{locationsCopy.number(children.length)}</p>
        </div>
        {children.length > 0 ? (
          <>
            <table className="loc-table asset-table">
              <thead>
                <AssetColumns />
              </thead>
              <tbody>
                {children.slice(start, start + tablePageSize).map((child) => (
                  <AssetRowView
                    key={child.id}
                    row={child}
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
    </div>
  );
}

function Value({
  label,
  mono,
  children,
}: {
  label: string;
  mono?: boolean;
  children: ReactNode;
}) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className={mono ? "loc-code" : undefined}>{children}</dd>
    </div>
  );
}

export function AssetRail({
  siteName,
  asset,
  assets,
}: {
  siteName: string;
  asset: AssetRow;
  assets: Assets;
}) {
  const detail = assets.activeDetail?.ok ? assets.activeDetail.value : null;
  const parents = assets.tree.parents(asset.id);
  const path = assets.tree.locationPath(asset.id);
  const type = assets.assetTypes.get(asset.asset_type_id ?? "");
  return (
    <aside className="shell-rail asset-rail" aria-label={words.detailsLabel}>
      <div className="rail-head">
        <h2 className="loc-rail-heading">{locationsCopy.details}</h2>
      </div>
      <div className="rail-body">
        <dl className="asset-rail-items">
          <Value label={words.state}>
            <State state={detail?.state ?? asset.state} />
          </Value>
          <Value label={words.type}>
            {type?.name ?? (asset.asset_type_id ? "—" : words.noType)}
          </Value>
          <Value label={words.locationPath}>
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
              {dateText(detail.created_at)} · {detail.created_by}
            </Value>
          ) : null}
        </dl>
      </div>
    </aside>
  );
}
