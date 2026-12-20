import { t } from "@hum/i18n/session";
import type {
  AssetCostLines,
  AssetRow,
  CostKindId,
  PeriodCost,
} from "@hum/session";
import { purchaseCopy } from "@hum/session";
import {
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import {
  anyCostLines,
  COST_PERIODS,
  type CostPeriodId,
  costPeriod,
  DEFAULT_COST_PERIOD,
  groupDetail,
  groupTitle,
  type RollupFilter,
  type RollupGroup,
  rollupGroupOf,
  rollupView,
} from "../asset-cost-model.ts";
import { TypeIconSvg } from "../asset-types/Drawing.tsx";
import type { CostApi } from "../cost-api.ts";
import { costCopy as words } from "../cost-copy.ts";
import {
  activeKind,
  costReadout,
  formatMoney,
  toggledKind,
} from "../cost-model.ts";
import type { Assets } from "../locations/useAssets.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { SectionLoadFailed } from "../shell/States.tsx";
import { statesCopy } from "../states-copy.ts";
import {
  CostFilter,
  CostLedgerSkeleton,
  CostRow,
  TimeCategoryChip,
} from "./CostLedger.tsx";
import { COST_KIND_ICONS, CostReadout } from "./CostReadout.tsx";
import { type CostParts, CostStack } from "./CostSection.tsx";

/** The pages read so far for one filter. */
interface LedgerPages {
  filter: RollupFilter;
  groups: RollupGroup[];
  lines: number;
  more: number;
  cursor: string | null;
  /** A `Show more` read is on its way. */
  reading: boolean;
}

const pagesOf = (answer: AssetCostLines) => ({
  groups: answer.groups.map(rollupGroupOf),
  lines: answer.lines,
  more: answer.more,
  cursor: answer.next_cursor,
});

/**
 * An asset's cost roll-up (#416, DESIGN.md "Labour and other cost", Asset
 * roll-up): the readout for a period, a selector for the asset and each
 * child with its branch's total, and the ledger newest first, each work
 * order's lines grouped by kind. Read-only; labour money shows only where
 * the server sends it (rule 7). Hum groups, filters and pages the lines
 * (#568): a filter or period reads the first page again, `Show more` the next.
 */
export function AssetCostSection({
  costApi,
  asset,
  assets,
  timeZone,
  online,
  onOpenWorkOrder,
  onOpenOrder,
  stripMax,
  children: place = (parts) => (
    <CostStack parts={parts} className="cost-section asset-cost" />
  ),
}: {
  costApi: CostApi;
  asset: AssetRow;
  assets: Assets;
  timeZone: string;
  online: boolean;
  onOpenWorkOrder: (id: string) => void;
  onOpenOrder?: ((id: string, allocated: boolean) => void) | undefined;
  stripMax?: 4 | 2;
  children?: (parts: CostParts) => ReactNode;
}) {
  const headingId = useId();
  const { id: assetId, version } = asset;
  const [periodId, setPeriodId] = useState<CostPeriodId>(DEFAULT_COST_PERIOD);
  const [cost, setCost] = useState<
    | { kind: "loading" }
    | { kind: "loaded"; cost: PeriodCost }
    | { kind: "failed" }
  >({ kind: "loading" });
  const [ledger, setLedger] = useState<
    | { kind: "loading" }
    | ({ kind: "loaded" } & LedgerPages)
    | { kind: "failed" }
  >({ kind: "loading" });
  // Each selector's total over every kind, formatted; the filters never move it.
  const [totals, setTotals] = useState<ReadonlyMap<string, string> | null>(
    null,
  );
  const [tries, setTries] = useState(0);
  const [selected, setSelected] = useState<CostKindId | null>(null);
  const [scope, setScope] = useState<string | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  // The first page's read; a later filter or period aborts it and its pages.
  const reads = useRef<AbortController | null>(null);
  const period = useMemo(() => {
    void tries;
    void version;
    return costPeriod(periodId, timeZone, new Date());
  }, [periodId, timeZone, tries, version]);

  useEffect(() => {
    let live = true;
    void costApi.assetCost(assetId, period).then((result) => {
      if (live)
        setCost(
          result.ok
            ? { kind: "loaded", cost: result.value }
            : { kind: "failed" },
        );
    });
    return () => {
      live = false;
    };
  }, [costApi, assetId, period]);

  const readout = useMemo(
    () => (cost.kind === "loaded" ? costReadout(cost.cost) : null),
    [cost],
  );
  // Until the readout arrives the pick stands; then a tile that no longer
  // filters (labour after access was taken away) clears it.
  const kind = readout ? activeKind(selected, readout) : selected;

  useEffect(() => {
    const controller = new AbortController();
    reads.current = controller;
    const filter = { scope, kind };
    void costApi
      .assetCostLines(
        assetId,
        period,
        { ...filter, cursor: null },
        controller.signal,
      )
      .then((result) => {
        if (controller.signal.aborted) return;
        if (!result.ok) return setLedger({ kind: "failed" });
        setTotals(
          new Map(
            result.value.scopes.map((s) => [s.asset_id, formatMoney(s.total)]),
          ),
        );
        setLedger({
          kind: "loaded",
          filter,
          ...pagesOf(result.value),
          reading: false,
        });
      });
    return () => controller.abort();
  }, [costApi, assetId, period, scope, kind]);

  const children = useMemo(
    () => assets.tree.children(assetId),
    [assets.tree, assetId],
  );
  const scopes = useMemo(
    () => [assetId, ...children.map((child) => child.id)],
    [assetId, children],
  );
  const nameOf = (id: string) => assets.tree.get(id)?.name ?? "";
  const pages = ledger.kind === "loaded" ? ledger : null;
  const view =
    pages && cost.kind === "loaded"
      ? rollupView({
          groups: pages.groups,
          more: pages.more,
          lines: pages.lines,
          anyLines: anyCostLines(cost.cost),
          filter: pages.filter,
          timeZone,
          period,
          scopeName:
            pages.filter.scope === null ? null : nameOf(pages.filter.scope),
        })
      : null;
  const failed = cost.kind === "failed" || ledger.kind === "failed";
  const loading = cost.kind === "loading" || ledger.kind === "loading";
  const excluding = readout?.excludesLabour === true;
  const periodName = words.periods[periodId];

  const showMore = () => {
    const controller = reads.current;
    if (!controller || !pages || pages.cursor === null || pages.reading) return;
    setLedger({ ...pages, reading: true });
    void costApi
      .assetCostLines(
        assetId,
        period,
        { ...pages.filter, cursor: pages.cursor },
        controller.signal,
      )
      .then((result) => {
        if (controller.signal.aborted) return;
        if (!result.ok) return setLedger({ kind: "failed" });
        const next = pagesOf(result.value);
        setLedger((was) =>
          was.kind === "loaded"
            ? {
                ...was,
                ...next,
                groups: [...was.groups, ...next.groups],
                reading: false,
              }
            : was,
        );
      });
  };
  const choosePeriod = (next: CostPeriodId) => {
    if (next === periodId) return;
    setPeriodId(next);
    setCost({ kind: "loading" });
    setLedger({ kind: "loading" });
    setTotals(null);
    setOpen(new Set());
  };
  const chooseScope = (next: string | null) => {
    setScope(next);
    setLedger({ kind: "loading" });
  };
  const chooseKind = (next: CostKindId | null) => {
    setSelected(next);
    setLedger({ kind: "loading" });
  };
  // `All` and the chip clear the kind only; the asset scope stays.
  const clearKind = () => chooseKind(null);
  const toggleGroup = (key: string) =>
    setOpen((was) => {
      const next = new Set(was);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const parts: CostParts = {
    headingId,
    busy: loading || pages?.reading === true,
    heading: (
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
        <SegmentedControl
          className="asset-cost-periods"
          aria-label={words.periodLabel}
          selectedKeys={[periodId]}
          onSelectionChange={onChoice<(typeof COST_PERIODS)[number]>(
            choosePeriod,
          )}
        >
          {COST_PERIODS.map((id) => (
            <SegmentedControlItem key={id} id={id}>
              {words.periods[id]}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </div>
    ),
    strip: failed ? (
      <SectionLoadFailed
        title={words.loadFailedTitle}
        body={statesCopy.serverBody}
        offlineBody={words.loadOfflineBody}
        offline={!online}
        onRetry={() => {
          setCost({ kind: "loading" });
          setLedger({ kind: "loading" });
          setTries((n) => n + 1);
        }}
      />
    ) : (
      <>
        {loading ? (
          <p className="sr-only" role="status">
            {words.loading}
          </p>
        ) : null}
        <CostReadout
          readout={readout}
          selected={readout ? kind : null}
          onSelect={(next) => chooseKind(toggledKind(kind, next))}
          max={stripMax}
        />
      </>
    ),
    ledger: failed ? null : (
      <div className="cost-ledger-part">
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
                    assets.assetTypes.get(row?.asset_type_id ?? "")?.drawing ??
                    null
                  }
                  total={
                    totals === null
                      ? null
                      : (totals.get(id) ?? formatMoney("0"))
                  }
                  excluding={excluding}
                  pressed={scope === id}
                  onPress={() => chooseScope(scope === id ? null : id)}
                />
              );
            })}
          </fieldset>
        ) : null}
        {view ? (
          <div className="cost-ledger">
            {view.chip ? (
              <CostFilter chip={view.chip} onClear={clearKind} />
            ) : null}
            {view.empty ? (
              <p className="cost-empty">{view.empty}</p>
            ) : (
              <>
                <h3 className="asset-cost-ledger-head">
                  {words.ledgerNewestFirst(view.lines)}
                </h3>
                <ul className="cost-days" aria-label={words.ledger}>
                  {view.months.map((month) => (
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
                            onOpenOrder={onOpenOrder}
                          />
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
                {view.more > 0 ? (
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary asset-cost-more"
                    disabled={pages?.reading === true}
                    onClick={showMore}
                  >
                    {words.showMore}
                  </button>
                ) : null}
              </>
            )}
          </div>
        ) : (
          <CostLedgerSkeleton />
        )}
      </div>
    ),
  };

  return place(parts);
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
  onOpenOrder,
}: {
  group: RollupGroup;
  assetName: string;
  open: boolean;
  onToggle: () => void;
  onOpenOrder?: ((id: string, allocated: boolean) => void) | undefined;
  onOpenWorkOrder: (id: string) => void;
}) {
  const workOrder = group.workOrder;
  const code = workOrder?.code ?? t("session.part-issue.directCharge");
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
              <TimeCategoryChip categoryKey={single.categoryKey ?? ""}>
                {single.category}
              </TimeCategoryChip>
            ) : null}
            {single?.kind === "other" ? (
              <span>{single.category}</span>
            ) : single && "stock" in single ? (
              <span>{single.meta}</span>
            ) : (
              <span
                className={group.hours === null ? undefined : "wo-mono-reading"}
              >
                {groupDetail(group)}
              </span>
            )}
            {workOrder ? (
              <button
                type="button"
                className="hum-tag-id"
                aria-label={words.openWorkOrder(workOrder.code)}
                onClick={() => onOpenWorkOrder(workOrder.id)}
              >
                {workOrder.code}
              </button>
            ) : (
              <span>{t("session.part-issue.directCharge")}</span>
            )}
            <span className="asset-cost-asset">{assetName}</span>
            {single &&
              "purchase" in single &&
              onOpenOrder &&
              single.purchase.order_code && (
                <button
                  type="button"
                  className="hum-tag-id"
                  onClick={() =>
                    onOpenOrder(
                      single.purchase.order_id,
                      single.purchase.allocated,
                    )
                  }
                >
                  {purchaseCopy.orders} ·{" "}
                  <span className="wo-code">{single.purchase.order_code}</span>
                </button>
              )}
          </span>
        </span>
        <span className="cost-row-amount">
          <span className="wo-mono-reading">{group.amount}</span>
        </span>
      </div>
      {single ? null : (
        <ul id={linesId} className="cost-rows asset-cost-lines" hidden={!open}>
          {group.lines.map((line) => (
            <CostRow
              key={`${line.kind}-${line.key}`}
              line={line}
              onOpenOrder={onOpenOrder}
            />
          ))}
        </ul>
      )}
    </li>
  );
}
