import { t } from "@hum/i18n/mobile";
import { t as sessionText } from "@hum/i18n/session";
import {
  COST_PERIODS,
  type CostPeriodId,
  DEFAULT_COST_PERIOD,
  resolveCostPeriod,
  spokenParts,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { SecondaryAction, Section, Segments } from "../asset-types/ui";
import { Chip } from "../audit/ui";
import { TextButton } from "../auth/ui";
import { PurchaseOrderLink } from "../parts/PurchaseOrderLink.tsx";
import { Icon } from "../shell/icons";
import { screenMargin } from "../shell/layout.ts";
import { HumText, Press, RecordTag, useShell } from "../shell/ui";
import type { CostApi, RollupState } from "./api.ts";
import { CostReadout } from "./CostReadout";
import { type CostLine, scopeKey } from "./model.ts";
import {
  ROLLUP_PAGE,
  type RollupGroup,
  type RollupKind,
  rollupKindFilters,
  rollupScopeLine,
  rollupView,
} from "./rollup.ts";

// The asset roll-up (#416 rule 6) under the asset's details: the shared Cost
// readout for a period, a chip per asset in scope with its total, the kind
// filter, and the ledger newest first with each work order's lines grouped
// by kind. Read-only and in memory only, keyed by asset, site, person and
// period, so another person's or site's money never shows.

const HOUR_MS = 3_600_000;

export function AssetCostRollup({
  api,
  asset,
  siteId,
  personId,
  timeZone,
  online,
  tree,
  onOpenWorkOrder,
  hasWorkOrder,
}: {
  api: CostApi | null;
  asset: { id: string; name: string };
  siteId: string;
  personId: string;
  timeZone: string;
  online: boolean;
  onOpenWorkOrder: (id: string) => void;
  hasWorkOrder: (id: string) => boolean;
  /** The site's asset tree as synced: each id's direct children. */
  tree: {
    children: (id: string) => readonly { id: string; name: string }[];
    name: (id: string) => string;
    /** The asset type's drawing, for the scope chip's icon. */
    drawing: (id: string) => string | null;
  };
}) {
  const { colors, platform } = useShell();
  const [details, setDetails] = useState(false);
  const [periodId, setPeriodId] = useState<CostPeriodId>(DEFAULT_COST_PERIOD);
  const period = useMemo(
    () => resolveCostPeriod(periodId, timeZone),
    [periodId, timeZone],
  );
  const scope = {
    record: "asset" as const,
    id: asset.id,
    siteId,
    personId,
    ...period,
  };
  const key = scopeKey(scope);
  const [attempt, setAttempt] = useState(0);
  const [snapshot, setSnapshot] = useState<{
    api: CostApi;
    attempt: number;
    answer: RollupState;
  } | null>(null);
  const [filter, setFilter] = useState<{
    key: string;
    scope: string | null;
    kind: RollupKind | null;
    shown: number;
    open: ReadonlySet<string>;
  }>({ key, scope: null, kind: null, shown: ROLLUP_PAGE, open: new Set() });
  useEffect(() => {
    setSnapshot(null);
    if (!api || !online) return;
    let live = true;
    void api.readRollup(scope, key).then((next) => {
      // An answer for an old asset, site, person or period is dropped.
      if (live && next.key === key) setSnapshot({ api, attempt, answer: next });
    });
    return () => {
      live = false;
    };
    // `scope` is fully described by `key`.
  }, [api, key, online, attempt]);

  // Filters belong to one key; a new key starts clear.
  const f =
    filter.key === key
      ? filter
      : {
          key,
          scope: null,
          kind: null,
          shown: ROLLUP_PAGE,
          open: new Set<string>(),
        };
  const state: RollupState | null = !api
    ? null
    : !online
      ? { status: "failed", key, problem: "offline" }
      : snapshot?.api === api &&
          snapshot.attempt === attempt &&
          snapshot.answer.key === key
        ? snapshot.answer
        : { status: "loading", key };

  const children = tree.children(asset.id);
  const scopes = [asset.id, ...children.map((c) => c.id)];
  const ready = state?.status === "ready" ? state : null;
  const kind =
    ready && f.kind && rollupKindFilters(ready.readout, f.kind) ? f.kind : null;
  const view = useMemo(
    () =>
      ready
        ? rollupView(ready.snap, { scope: f.scope, kind }, f.shown, timeZone)
        : null,
    [ready, f.scope, kind, f.shown, timeZone],
  );
  const totals = view?.totals ?? null;
  const set = (next: Partial<typeof f>) => setFilter({ ...f, ...next });
  const currency = ready?.readout.currency ?? "";

  const chip = (
    id: string,
    label: string,
    on: boolean,
    onPress: () => void,
    total?: string,
    drawing: string | null = null,
  ) => (
    <Chip
      key={id}
      label={spokenParts([label, total ? `${currency} ${total}` : ""])}
      name={label}
      detail={total ? `${currency} ${total}` : undefined}
      drawing={drawing}
      chosen={on}
      onPress={onPress}
    />
  );

  const title = t("mobile.cost.CostReadout.title");
  const periodLabel = t(`mobile.cost.rollup.period.${periodId}`);
  const excludes = ready?.readout.excludes_labour
    ? t("mobile.cost.CostReadout.excludingLabour")
    : "";
  const amount = ready ? `${currency} ${ready.readout.total}` : "";
  const scopeLabel = rollupScopeLine(period, children.length);
  const summary = [title, periodLabel, scopeLabel, amount, excludes].filter(
    Boolean,
  );
  const canExpand = !!ready;
  return (
    <View style={{ gap: 8, paddingHorizontal: screenMargin }}>
      {canExpand ? (
        <Press
          label={spokenParts(summary)}
          state={{ expanded: details }}
          onPress={() => setDetails(!details)}
          style={{
            borderRadius: radius.lg,
            borderColor: colors.hairline,
            borderWidth: 1,
            backgroundColor: colors.surface,
            minHeight: 52,
            padding: spacing.md,
            flexDirection: "row",
            alignItems: "center",
            gap: spacing.sm,
          }}
        >
          <View
            style={{
              flex: 1,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: spacing.sm,
            }}
          >
            <View style={{ flexShrink: 1 }}>
              <HumText type="row-title" color={colors.textPrimary}>
                {title} · {periodLabel}
              </HumText>
              {!details ? (
                <HumText type="meta" color={colors.textSecondary}>
                  {scopeLabel}
                </HumText>
              ) : null}
            </View>
            {!details ? (
              <View style={{ flexShrink: 1 }}>
                <HumText type="row-title" mono color={colors.textPrimary}>
                  {amount}
                </HumText>
                {excludes ? (
                  <HumText type="meta" color={colors.textSecondary}>
                    {excludes}
                  </HumText>
                ) : null}
              </View>
            ) : null}
          </View>
          <Icon
            name={details ? "chevron-down" : "chevron-right"}
            size={16}
            color={colors.textSecondary}
          />
        </Press>
      ) : null}
      {details || !canExpand ? (
        <>
          <Segments
            tablist
            choices={COST_PERIODS.map((id) => ({
              value: id,
              label: t(`mobile.cost.rollup.period.${id}`),
            }))}
            value={periodId}
            onChange={setPeriodId}
          />
          <HumText type="meta" color={colors.textSecondary}>
            {scopeLabel}
          </HumText>
          {/* The shared readout; its tiles stay static here (no `lines`). */}
          <CostReadout
            online={online}
            state={
              state?.status === "ready"
                ? {
                    status: "ready",
                    key,
                    readout: state.readout,
                    lines: null,
                  }
                : state
            }
            onRetry={() => {
              setAttempt((n) => n + 1);
            }}
          />
          {ready && view ? (
            <View style={{ gap: 8 }}>
              {ready.direct.lines > 0 ? (
                <HumText type="meta" color={colors.textSecondary}>
                  {t("mobile.cost.rollup.direct", {
                    amount: `${currency} ${ready.direct.amount}`,
                    value: String(ready.direct.lines),
                  })}
                </HumText>
              ) : null}
              {children.length > 0 ? (
                <View
                  style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
                >
                  {chip(
                    "all",
                    t("mobile.cost.rollup.allAssets"),
                    f.scope === null,
                    () => set({ scope: null, shown: ROLLUP_PAGE }),
                    ready.readout.total,
                  )}
                  {scopes.map((id) =>
                    chip(
                      id,
                      tree.name(id),
                      f.scope === id,
                      () =>
                        set({
                          scope: f.scope === id ? null : id,
                          shown: ROLLUP_PAGE,
                        }),
                      totals?.get(id) ?? undefined,
                      tree.drawing(id),
                    ),
                  )}
                </View>
              ) : null}
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {chip(
                  "kind-all",
                  t("mobile.cost.CostReadout.all"),
                  kind === null,
                  () => set({ kind: null, shown: ROLLUP_PAGE }),
                )}
                {(["labour", "other"] as const)
                  .filter((k) => rollupKindFilters(ready.readout, k))
                  .map((k) =>
                    chip(
                      `kind-${k}`,
                      t(`mobile.cost.CostReadout.${k}`),
                      kind === k,
                      () =>
                        set({
                          kind: kind === k ? null : k,
                          shown: ROLLUP_PAGE,
                        }),
                    ),
                  )}
              </View>
              {view.empty ? (
                <View>
                  <HumText type="body" color={colors.textSecondary}>
                    {view.empty === "kind" && kind
                      ? t("mobile.cost.CostReadout.emptyKind", {
                          kind: t(
                            `mobile.cost.CostReadout.${kind}`,
                          ).toLocaleLowerCase(),
                        })
                      : view.empty === "asset"
                        ? t("mobile.cost.rollup.noAssetLines", {
                            name: tree.name(f.scope ?? ""),
                          })
                        : t("mobile.cost.CostReadout.empty")}
                  </HumText>
                  {/* An empty kind leads with its reset, `All` (#822). */}
                  {view.empty === "kind" && kind ? (
                    <SecondaryAction
                      label={t("mobile.cost.CostReadout.all")}
                      onPress={() => set({ kind: null, shown: ROLLUP_PAGE })}
                    />
                  ) : null}
                </View>
              ) : (
                <>
                  {/* One shared section: the roll-up has no days. Android's run the
                  page's full width, with their rows on the margin. */}
                  <View
                    style={
                      platform === "android" && {
                        marginHorizontal: -screenMargin,
                      }
                    }
                  >
                    <Section
                      title={t("mobile.cost.rollup.newestFirst", {
                        value: String(view.lines),
                      })}
                    >
                      {view.groups.map((group) => (
                        <GroupRow
                          key={group.key}
                          group={group}
                          currency={currency}
                          assetName={tree.name(group.assetId)}
                          open={f.open.has(group.key)}
                          onOpenWorkOrder={
                            group.workOrder && hasWorkOrder(group.workOrder.id)
                              ? () => {
                                  if (group.workOrder)
                                    onOpenWorkOrder(group.workOrder.id);
                                }
                              : undefined
                          }
                          onToggle={() => {
                            const open = new Set(f.open);
                            if (!open.delete(group.key)) open.add(group.key);
                            set({ open });
                          }}
                        />
                      ))}
                    </Section>
                  </View>
                  {view.more > 0 ? (
                    <TextButton
                      label={t("mobile.cost.rollup.showMore")}
                      onPress={() => set({ shown: f.shown + ROLLUP_PAGE })}
                    />
                  ) : null}
                </>
              )}
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

function lineTitle(line: CostLine) {
  return line.kind === "labour"
    ? spokenParts([line.title, line.category ?? ""])
    : spokenParts([line.title, line.category]);
}

function GroupRow({
  group,
  currency,
  assetName,
  open,
  onToggle,
  onOpenWorkOrder,
}: {
  group: RollupGroup;
  currency: string;
  assetName: string;
  open: boolean;
  onToggle: () => void;
  onOpenWorkOrder?: (() => void) | undefined;
}) {
  const { colors } = useShell();
  const workOrder = group.workOrder;
  const code = workOrder
    ? (workOrder.code ?? t("mobile.cost.rollup.codeOnUpload"))
    : sessionText("session.part-issue.directCharge");
  const single = group.lines.length === 1 ? group.lines[0] : undefined;
  const title = single
    ? lineTitle(single)
    : t("mobile.cost.rollup.groupTitle", {
        kind: t(`mobile.cost.CostReadout.${group.kind}`),
        code,
        value: String(group.lines.length),
      });
  const detail =
    group.ms !== null
      ? t("mobile.cost.CostReadout.hours", {
          value: (group.ms / HOUR_MS).toFixed(1),
        })
      : null;
  const meta = spokenParts([detail ?? "", code, assetName]);
  const amount = `${currency} ${group.amount}`;
  const body = (
    <View style={{ flexDirection: "row", gap: 8, paddingVertical: spacing.sm }}>
      {single ? (
        <View style={{ width: 16 }} />
      ) : (
        <Icon
          name={open ? "chevron-down" : "chevron-right"}
          size={16}
          color={colors.textSecondary}
        />
      )}
      <View style={{ flex: 1 }}>
        <HumText type="row-title" color={colors.textPrimary}>
          {title}
        </HumText>
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 6,
          }}
        >
          {detail ? (
            <HumText type="meta" color={colors.textSecondary}>
              {detail}
            </HumText>
          ) : null}
          {workOrder?.code ? (
            <RecordTag code={workOrder.code} />
          ) : (
            <HumText type="meta" color={colors.textSecondary}>
              {code}
            </HumText>
          )}
          <HumText type="meta" color={colors.textSecondary}>
            {assetName}
          </HumText>
        </View>
      </View>
      <HumText type="body" mono color={colors.textPrimary}>
        {amount}
      </HumText>
    </View>
  );
  // The section's row inset; child lines sit under the title text.
  return (
    <View style={{ paddingHorizontal: spacing.lg }}>
      {single ? (
        <View
          accessible
          accessibilityLabel={spokenParts([title, meta, amount])}
        >
          {body}
        </View>
      ) : (
        <Press
          label={spokenParts([title, meta, amount])}
          role="button"
          state={{ expanded: open }}
          onPress={onToggle}
        >
          {body}
        </Press>
      )}
      {single && "purchase" in single && (
        <PurchaseOrderLink
          id={single.purchase.order_id}
          code={single.purchase.order_code}
          allocated={single.purchase.allocated}
        />
      )}
      {onOpenWorkOrder ? (
        <TextButton
          align="start"
          label={t("mobile.cost.rollup.openWorkOrder", { code })}
          onPress={onOpenWorkOrder}
        />
      ) : null}
      {open && !single
        ? group.lines.map((line) => (
            <View key={line.key}>
              <View
                accessible
                style={{
                  flexDirection: "row",
                  gap: 8,
                  paddingLeft: 24,
                  paddingBottom: spacing.sm,
                }}
              >
                <HumText
                  type="meta"
                  color={colors.textSecondary}
                  style={{ flex: 1 }}
                >
                  {lineTitle(line)}
                </HumText>
                <HumText type="meta" mono color={colors.textPrimary}>
                  {line.amount === null
                    ? t("mobile.cost.CostReadout.pending")
                    : `${currency} ${line.amount}`}
                </HumText>
              </View>
              {"purchase" in line && (
                <PurchaseOrderLink
                  id={line.purchase.order_id}
                  code={line.purchase.order_code}
                  allocated={line.purchase.allocated}
                />
              )}
            </View>
          ))
        : null}
    </View>
  );
}
