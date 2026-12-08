import type { AssetRow } from "@hum/session";
import { useEffect, useId, useMemo, useState } from "react";
import {
  branchOf,
  COST_PERIODS,
  type CostPeriodId,
  costPeriod,
  DEFAULT_COST_PERIOD,
  groupDetail,
  groupTitle,
  ROLLUP_PAGE,
  type RollupGroup,
  rollupGroups,
  rollupView,
  scopeTotals,
} from "../asset-cost-model.ts";
import { TypeIconSvg } from "../asset-types/Drawing.tsx";
import {
  type AssetCostView,
  type CostApi,
  type CostPeriod,
  loadAssetCost,
} from "../cost-api.ts";
import { costCopy as words } from "../cost-copy.ts";
import {
  activeKind,
  type CostKindId,
  costReadout,
  toggledKind,
} from "../cost-model.ts";
import type { Assets } from "../locations/useAssets.ts";
import { Icon } from "../shell/Icon.tsx";
import type { WorkOrdersApi } from "../work-orders-api.ts";
import { workOrdersCopy } from "../work-orders-copy.ts";
import { CostLedger, CostRow } from "./CostLedger.tsx";
import { COST_KIND_ICONS, CostReadout } from "./CostReadout.tsx";

/**
 * An asset's cost roll-up (#416, DESIGN.md "Labour and other cost", Asset
 * roll-up): the readout for a period, a selector for the asset and each
 * child with its branch's total, and the ledger newest first, each work
 * order's lines grouped by kind. Read-only; labour money shows only where
 * the server sends it (rule 7). Hum sends no asset ledger, so the lines come
 * from each work order in scope and page here.
 */
export function AssetCostSection({
  costApi,
  workOrdersApi,
  asset,
  assets,
  timeZone,
  onOpenWorkOrder,
}: {
  costApi: CostApi;
  workOrdersApi: WorkOrdersApi;
  asset: AssetRow;
  assets: Assets;
  timeZone: string;
  onOpenWorkOrder: (id: string) => void;
}) {
  const headingId = useId();
  const { id: assetId, version } = asset;
  const [periodId, setPeriodId] = useState<CostPeriodId>(DEFAULT_COST_PERIOD);
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "loaded"; view: AssetCostView; period: CostPeriod }
    | { kind: "failed" }
  >({ kind: "loading" });
  const [tries, setTries] = useState(0);
  const [selected, setSelected] = useState<CostKindId | null>(null);
  const [scope, setScope] = useState<string | null>(null);
  const [shown, setShown] = useState(ROLLUP_PAGE);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    void tries;
    void version;
    let live = true;
    const period = costPeriod(periodId, timeZone, new Date());
    void loadAssetCost(
      costApi,
      async () => {
        const result = await workOrdersApi.forAsset(assetId);
        return result.ok
          ? { ok: true, value: result.value.work_orders }
          : { ok: false };
      },
      assetId,
      period,
    ).then((result) => {
      if (live)
        setState(
          result.ok
            ? { kind: "loaded", view: result.value, period }
            : { kind: "failed" },
        );
    });
    return () => {
      live = false;
    };
  }, [costApi, workOrdersApi, assetId, version, periodId, timeZone, tries]);

  const children = useMemo(
    () => assets.tree.children(assetId),
    [assets.tree, assetId],
  );
  const scopes = useMemo(
    () => [assetId, ...children.map((child) => child.id)],
    [assetId, children],
  );
  const loaded = state.kind === "loaded" ? state : null;
  const readout = useMemo(
    () => loaded && costReadout(loaded.view.cost),
    [loaded],
  );
  const groups = useMemo(
    () =>
      loaded &&
      rollupGroups({
        orders: loaded.view.orders,
        period: loaded.period,
        timeZone,
        labourShown: !loaded.view.cost.excludes_labour,
        scopeOf: (id) =>
          branchOf(
            assetId,
            id,
            assets.tree.parents(id).map((row) => row.id),
          ),
        selfId: assetId,
      }),
    [loaded, timeZone, assetId, assets.tree],
  );
  const totals = useMemo(
    () => groups && scopeTotals(groups, scopes),
    [groups, scopes],
  );
  const kind = readout ? activeKind(selected, readout) : null;
  const nameOf = (id: string) => assets.tree.get(id)?.name ?? "";
  const ledger =
    groups && loaded
      ? rollupView({
          groups,
          filter: { scope, kind },
          shown,
          timeZone,
          period: loaded.period,
          scopeName: scope === null ? null : nameOf(scope),
        })
      : null;
  const excluding = readout?.excludesLabour === true;
  const periodName = words.periods[periodId];

  const choosePeriod = (next: CostPeriodId) => {
    if (next === periodId) return;
    setPeriodId(next);
    setState({ kind: "loading" });
    setShown(ROLLUP_PAGE);
    setOpen(new Set());
  };
  const chooseScope = (next: string | null) => {
    setScope(next);
    setShown(ROLLUP_PAGE);
  };
  const toggleGroup = (key: string) =>
    setOpen((was) => {
      const next = new Set(was);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  return (
    <section
      className="cost-section asset-cost"
      aria-labelledby={headingId}
      aria-busy={state.kind === "loading"}
    >
      <div className="asset-cost-head">
        <div className="asset-cost-heading">
          <h2 id={headingId} className="hum-type-title-section">
            {words.title}
          </h2>
          <p className="asset-cost-sub">
            {children.length > 0
              ? words.periodWithChildren(periodName, children.length)
              : periodName}
          </p>
        </div>
        <fieldset className="hum-segmented asset-cost-periods">
          <legend className="sr-only">{words.periodLabel}</legend>
          {COST_PERIODS.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={periodId === id}
              onClick={() => choosePeriod(id)}
            >
              {words.periods[id]}
            </button>
          ))}
        </fieldset>
      </div>
      {state.kind === "failed" ? (
        <div className="cost-failed" role="alert">
          <p>{words.loadFailed}</p>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => {
              setState({ kind: "loading" });
              setTries((n) => n + 1);
            }}
          >
            {words.tryAgain}
          </button>
        </div>
      ) : (
        <>
          {state.kind === "loading" ? (
            <p className="sr-only" role="status">
              {words.loading}
            </p>
          ) : null}
          <CostReadout
            readout={readout}
            selected={kind}
            onSelect={(next) => {
              setSelected(toggledKind(kind, next));
              setShown(ROLLUP_PAGE);
            }}
          />
          {children.length > 0 ? (
            <fieldset className="asset-cost-scopes">
              <legend className="sr-only">{words.filterByAsset}</legend>
              <ScopeChip
                name={words.allAssets}
                drawing={null}
                total={readout?.total ?? null}
                excluding={excluding}
                pressed={scope === null}
                onPress={() => chooseScope(null)}
              />
              {scopes.map((id) => {
                const row = assets.tree.get(id);
                return (
                  <ScopeChip
                    key={id}
                    name={nameOf(id)}
                    drawing={
                      assets.assetTypes.get(row?.asset_type_id ?? "")
                        ?.drawing ?? null
                    }
                    total={totals?.get(id) ?? null}
                    excluding={excluding}
                    pressed={scope === id}
                    onPress={() => chooseScope(scope === id ? null : id)}
                  />
                );
              })}
            </fieldset>
          ) : null}
          {ledger ? (
            <div className="cost-ledger">
              {ledger.chip ? (
                <div className="cost-filter">
                  <button
                    type="button"
                    className="cost-chip"
                    aria-label={words.removeFilter(ledger.chip)}
                    onClick={() => setSelected(null)}
                  >
                    {ledger.chip}
                    <Icon id="close" size={14} />
                  </button>
                </div>
              ) : null}
              {ledger.empty ? (
                <p className="cost-empty">{ledger.empty}</p>
              ) : (
                <>
                  <h3 className="asset-cost-ledger-head">
                    {words.ledgerNewestFirst(ledger.lines)}
                  </h3>
                  <ul className="cost-days" aria-label={words.ledger}>
                    {ledger.months.map((month) => (
                      <li key={month.month} className="cost-day">
                        <h4 className="cost-day-head">{month.label}</h4>
                        <ul className="cost-rows">
                          {month.groups.map((group) => (
                            <GroupRow
                              key={group.key}
                              group={group}
                              assetName={nameOf(group.assetId)}
                              open={open.has(group.key)}
                              onToggle={() => toggleGroup(group.key)}
                              onOpenWorkOrder={onOpenWorkOrder}
                            />
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                  {ledger.more > 0 ? (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary asset-cost-more"
                      onClick={() => setShown((n) => n + ROLLUP_PAGE)}
                    >
                      {words.showMore}
                    </button>
                  ) : null}
                </>
              )}
            </div>
          ) : (
            <CostLedger view={null} onClearFilter={() => setSelected(null)} />
          )}
        </>
      )}
    </section>
  );
}

function ScopeChip({
  name,
  drawing,
  total,
  excluding,
  pressed,
  onPress,
}: {
  name: string;
  drawing: string | null;
  total: string | null;
  excluding: boolean;
  pressed: boolean;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      className="asset-cost-scope"
      aria-pressed={pressed}
      onClick={onPress}
    >
      {drawing === null ? null : (
        <span className="asset-cost-scope-icon" aria-hidden="true">
          <TypeIconSvg drawing={drawing} size={16} />
        </span>
      )}
      <span className="asset-cost-scope-name">{name}</span>
      <span className="asset-cost-scope-total wo-mono-reading">
        {total ?? "—"}
      </span>
      {excluding ? (
        <span className="asset-cost-scope-note">{words.excludingLabour}</span>
      ) : null}
    </button>
  );
}

function GroupRow({
  group,
  assetName,
  open,
  onToggle,
  onOpenWorkOrder,
}: {
  group: RollupGroup;
  assetName: string;
  open: boolean;
  onToggle: () => void;
  onOpenWorkOrder: (id: string) => void;
}) {
  const code = group.workOrder.code ?? workOrdersCopy.codeOnUpload;
  const [only] = group.lines;
  const single = group.lines.length === 1 ? only : undefined;
  const linesId = useId();
  return (
    <li className="asset-cost-group">
      <div className="cost-row">
        <span className="cost-row-icon">
          <Icon id={COST_KIND_ICONS[group.kind]} size={16} />
        </span>
        <span className="cost-row-text">
          {single ? (
            <span className="cost-row-title">
              {single.kind === "labour" ? single.person : single.description}
            </span>
          ) : (
            <button
              type="button"
              className="asset-cost-group-toggle cost-row-title"
              aria-expanded={open}
              aria-controls={linesId}
              onClick={onToggle}
            >
              <span className="asset-cost-chevron">
                <Icon id={open ? "chevron-down" : "chevron-right"} size={14} />
              </span>
              {groupTitle(group, code)}
            </button>
          )}
          <span className="cost-row-meta">
            {single?.kind === "labour" && single.category ? (
              <span className="cost-category-chip">{single.category}</span>
            ) : null}
            {single?.kind === "other" ? (
              <span>{single.category}</span>
            ) : (
              <span
                className={group.hours === null ? undefined : "wo-mono-reading"}
              >
                {groupDetail(group)}
              </span>
            )}
            <button
              type="button"
              className="asset-cost-wo"
              aria-label={words.openWorkOrder(code)}
              onClick={() => onOpenWorkOrder(group.workOrder.id)}
            >
              {code}
            </button>
            <span className="asset-cost-asset">{assetName}</span>
          </span>
        </span>
        <span className="cost-row-amount">
          <span className="wo-mono-reading">{group.amount}</span>
        </span>
      </div>
      {single ? null : (
        <ul id={linesId} className="cost-rows asset-cost-lines" hidden={!open}>
          {group.lines.map((line) => (
            <CostRow key={`${line.kind}-${line.key}`} line={line} />
          ))}
        </ul>
      )}
    </li>
  );
}
