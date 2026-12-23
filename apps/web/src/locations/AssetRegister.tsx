import { t } from "@hum/i18n/web";
import { t as part } from "@hum/i18n/web-ui";
import { type AssetRow, assetStateLabels, assetStates } from "@hum/session";
import { useMemo, useState } from "react";
import { Empty, EmptyContent, EmptyTitle } from "@/empty.tsx";
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "@/table.tsx";
import { criticalityCopy, assetsCopy as words } from "../assets-copy.ts";
import {
  anyPicture,
  assetRegister,
  type RegisterColumn,
  type RegisterFilter,
  type RegisterPlace,
  type RegisterSort,
} from "../assets-model.ts";
import {
  ChipMenu,
  ChipMenuRows,
  MenuOption,
} from "../audit/AuditTrailPage.tsx";
import {
  type LabelSelection,
  SelectAllLabels,
} from "../labels/LabelChoice.tsx";
import type { NodeId } from "../locations-model.ts";
import { lookIsNext } from "../look.ts";
import { Icon } from "../shell/Icon.tsx";
import { AssetRowView, TablePager, tablePageSize } from "./AssetPage.tsx";
import type { Assets } from "./useAssets.ts";

export function AssetRegister({
  initial,
  assets,
  location,
  onOpen,
  selection,
  query,
  onClear,
}: {
  assets: Assets;
  location: NodeId;
  initial?: RegisterPlace;
  onOpen: (row: AssetRow, place: RegisterPlace) => void;
  selection?: LabelSelection;
  query: string;
  onClear: () => void;
}) {
  const [filter, setFilter] = useState<RegisterFilter>(
    initial?.filter ?? "all",
  );
  const [sort, setSort] = useState<RegisterSort>(
    initial?.sort ?? {
      column: "code",
      descending: false,
    },
  );
  const [page, setPage] = useState(initial?.page ?? 0);
  const [focused, setFocused] = useState(initial?.assetId);
  const { rows, counts } = useMemo(
    () =>
      assetRegister(assets.tree, assets.rows, location, query, filter, sort),
    [assets.tree, assets.rows, location, query, filter, sort],
  );
  const current = Math.min(
    page,
    Math.max(0, Math.ceil(rows.length / tablePageSize) - 1),
  );
  const visible = rows.slice(
    current * tablePageSize,
    (current + 1) * tablePageSize,
  );
  const lane = anyPicture(visible, assets.assetTypes);

  const focusAt = Math.max(
    0,
    visible.findIndex((row) => row.id === focused),
  );
  const mostOpen = rows.reduce(
    (max, row) => Math.max(max, row.open_work_count ?? 0),
    1,
  );
  const hasWorkCounts = assets.rows.some(
    (row) => row.open_work_count !== undefined,
  );
  const filters: [RegisterFilter, string][] = [
    ["all", t("web.assets.allStates")],
    ...assetStates.map((state): [RegisterFilter, string] => [
      state,
      assetStateLabels[state],
    ]),
  ];
  if (hasWorkCounts || filter === "work")
    filters.push(["work", t("web.assets.withWork")]);
  if (counts.stopped || filter === "stopped")
    filters.push(["stopped", t("web.assets.stopped")]);
  if (counts.readings || filter === "readings")
    filters.push(["readings", t("web.assets.check")]);
  const apply = (id: RegisterFilter) => {
    setFilter(id);
    setPage(0);
  };
  const selected = filters.find(([id]) => id === filter)?.[1];
  const sortBy = (column: RegisterColumn) => {
    setSort({
      column,
      descending:
        sort.column === column
          ? !sort.descending
          : column === "open_work_count",
    });
    setPage(0);
  };
  const columns: Record<RegisterColumn, string> = {
    code: words.code,
    name: words.name,
    state: words.stateColumn,
    criticality: criticalityCopy.column,
    open_work_count: t("web.assets.openWork"),
  };
  const openRow = (row: AssetRow, direct = false) =>
    onOpen(row, {
      location,
      assetId: row.id,
      sort,
      filter,
      page: current,
      direct,
    });
  const heading = (
    column: RegisterColumn,
    text: string,
    className?: string,
  ) => {
    const active = sort.column === column;
    return (
      <TableHead
        className={className}
        aria-sort={
          active ? (sort.descending ? "descending" : "ascending") : undefined
        }
      >
        <button
          type="button"
          onClick={() => {
            sortBy(column);
          }}
        >
          {text}
          <Icon
            id={
              active
                ? sort.descending
                  ? "arrow-down"
                  : "arrow-up"
                : "chevron-down"
            }
            size={13}
          />
        </button>
      </TableHead>
    );
  };
  const title = t("web.assets.register");
  const noMatches = (
    <Empty>
      <EmptyTitle>{t("web.assets.empty")}</EmptyTitle>
      <EmptyContent>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => {
            setFilter("all");
            setPage(0);
            onClear();
          }}
        >
          {t("web.assets.reset")}
        </button>
      </EmptyContent>
    </Empty>
  );

  return (
    <section className="asset-register" aria-label={title}>
      <div className="register-head">
        {location ? <h2 className="hum-type-title-section">{title}</h2> : null}
        <div className="register-filters">
          {filters.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => apply(filter === id ? "all" : id)}
            >
              {id === "readings" ? <Icon id="warning" size={14} /> : null}
              {label}
              <span>{counts[id]}</span>
            </button>
          ))}
        </div>
        <div className="register-compact">
          <ChipMenu
            name={t("web.assets.filter")}
            label={
              lookIsNext()
                ? `${t("web.activity.filter")}${filter === "all" ? "" : " · 1"}`
                : `${selected} · ${counts[filter]}`
            }
            active={filter !== "all"}
            onClear={() => apply("all")}
            choice="single"
          >
            <ChipMenuRows selected={[filter]}>
              {filters.map(([id, label]) => (
                <MenuOption
                  key={id}
                  id={id}
                  label={label}
                  count={counts[id]}
                  onPick={() => apply(id)}
                />
              ))}
            </ChipMenuRows>
          </ChipMenu>
          <ChipMenu
            name={t("web.assets.sort")}
            label={
              lookIsNext()
                ? part("web-ui.gallery.overlays.sort")
                : columns[sort.column]
            }
            active={false}
            onClear={() => sortBy("code")}
            choice="single"
          >
            <ChipMenuRows selected={[sort.column]}>
              {(Object.keys(columns) as RegisterColumn[])
                .filter((col) => col !== "open_work_count" || hasWorkCounts)
                .map((col) => (
                  <MenuOption
                    key={col}
                    id={col}
                    label={columns[col]}
                    onPick={() => sortBy(col)}
                  />
                ))}
            </ChipMenuRows>
          </ChipMenu>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            aria-label={
              sort.descending
                ? t("web.assets.sortAscending")
                : t("web.assets.sortDescending")
            }
            onClick={() => sortBy(sort.column)}
          >
            <Icon id={sort.descending ? "arrow-down" : "arrow-up"} size={16} />
          </button>
        </div>
      </div>
      <span role="status" className="sr-only">
        {words.count(rows.length)}
      </span>
      {rows.length || lookIsNext() ? (
        <Table className="loc-table asset-table" aria-label={title}>
          <TableHeader>
            <TableRow>
              {selection ? (
                <TableHead className="lbl-choice-cell">
                  <SelectAllLabels
                    label={t("web.assets.chooseVisible")}
                    selection={selection}
                    records={visible.map((row) => ({
                      kind: "asset" as const,
                      id: row.id,
                    }))}
                  />
                </TableHead>
              ) : null}
              {heading("code", words.code, "loc-col-code")}
              {heading("name", words.name)}
              <TableHead className="asset-col-type">
                {words.typeColumn}
              </TableHead>
              {heading("state", words.stateColumn, "asset-col-state")}
              {heading("criticality", criticalityCopy.column, "asset-col-crit")}
              {hasWorkCounts
                ? heading(
                    "open_work_count",
                    t("web.assets.openWork"),
                    "register-work",
                  )
                : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map((row, index) => (
              <AssetRowView
                key={row.id}
                row={row}
                lane={lane}
                path={assets.tree
                  .locationPath(row.id)
                  .map((p) => p.name)
                  .join(" › ")}
                type={assets.assetTypes.get(row.asset_type_id ?? "")}
                childrenBelow={assets.tree.children(row.id).length}
                onOpen={() => openRow(row)}
                register={{
                  onDirect: () => openRow(row, true),
                  counts: hasWorkCounts,
                  mostOpen,
                  tabIndex: index === focusAt ? 0 : -1,
                  onFocus: () => setFocused(row.id),
                }}
                labelSelection={selection}
              />
            ))}
          </TableBody>
        </Table>
      ) : (
        noMatches
      )}
      {rows.length === 0 && lookIsNext() ? noMatches : null}
      <TablePager page={current} count={rows.length} onPage={setPage} />
    </section>
  );
}
