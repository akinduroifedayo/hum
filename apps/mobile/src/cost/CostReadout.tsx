import { t } from "@hum/i18n/mobile";
import {
  costShareText,
  settleByScope,
  spokenParts,
  spokenText,
} from "@hum/session";
import { nextPhoneSizes, radius, spacing } from "@hum/tokens";
import {
  Fragment,
  type ReactNode,
  useCallback,
  useEffect,
  useState,
} from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { SecondaryAction, Section } from "../asset-types/ui";
import { Chip } from "../audit/ui";
import { TextButton } from "../auth/ui";
import { PurchaseOrderLink } from "../parts/PurchaseOrderLink.tsx";
import { Icon, type IconName } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { LoadFailedNote } from "../shell/states";
import { skeletonBar } from "../shell/states-model.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { NoConnectionBanner } from "../sites/ui";
import type { CostApi } from "./api.ts";
import {
  type CostKindName,
  type CostLine,
  type CostState,
  type CostTile,
  costDays,
  scopeKey,
  toggleKind,
  type WorkOrderCostScope,
} from "./model.ts";
import {
  STRIP_CELL_PADDING,
  STRIP_KINDS,
  STRIP_SKELETON_DELAY_MS,
  type StripCell,
  stripCellsOf,
  stripColumnsOf,
  stripLoadingLook,
} from "./strip.ts";

// On a work order the visible cells filter the ledger of cost lines below
// them; an asset has no ledger yet, so its cells are static.

/**
 * Reads the scope's cost while it stays on screen. A new record, site or
 * person starts over at loading; an answer for an old scope is dropped; with
 * no connection it fails closed without asking.
 */
export function useCostReadout(
  api: CostApi | null,
  scope: WorkOrderCostScope | null,
  online: boolean,
  refreshKey: string,
) {
  const key = scope ? scopeKey(scope) : null;
  const [snapshot, setSnapshot] = useState<{
    api: CostApi;
    attempt: number;
    answer: CostState;
  } | null>(null);
  const [kept, setKept] = useState<{
    api: CostApi;
    answer: Extract<CostState, { status: "ready" }>;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  useEffect(() => {
    setSnapshot(null);
    if (!api || !scope || !key || !online) return;
    let live = true;
    const loading: CostState = { status: "loading", key };
    void api.read(scope).then((answer) => {
      if (!live) return;
      const next = settleByScope(loading, answer);
      setSnapshot({ api, attempt, answer: next });
      if (next.status === "ready") setKept({ api, answer: next });
    });
    return () => {
      live = false;
    };
  }, [api, key, online, attempt, refreshKey]);

  let state: CostState | null = null;
  if (api && key) {
    state = !online
      ? { status: "failed", key, problem: "offline" }
      : snapshot?.api === api &&
          snapshot.attempt === attempt &&
          snapshot.answer.key === key
        ? snapshot.answer
        : { status: "loading", key };
    if (
      state.status === "loading" &&
      kept &&
      stripLoadingLook({
        online,
        elapsedMs: 0,
        hasEarlierAnswer: kept.api === api && kept.answer.key === key,
      }) === "earlier"
    )
      state = kept.answer;
  }
  return { state, retry };
}

const HOUR_MS = 3_600_000;

function tileDetail(tile: CostTile) {
  return tile.kind === "labour"
    ? t("mobile.cost.CostReadout.hours", {
        value: ((tile.ms ?? 0) / HOUR_MS).toFixed(1),
      })
    : t("mobile.cost.CostReadout.lines", { value: String(tile.lines) });
}

const KIND_NAME: Record<CostKindName, () => string> = {
  labour: () => t("mobile.cost.CostReadout.labour"),
  parts: () => t("mobile.cost.CostReadout.parts"),
  services: () => t("mobile.cost.CostReadout.services"),
  other: () => t("mobile.cost.CostReadout.other"),
};

const KIND_ICON: Record<CostKindName, IconName> = {
  labour: "person",
  parts: "part",
  services: "vendor",
  other: "note",
};

const SHARE_INK = [1, 0.7, 0.45, 0.25];

function CostTitle() {
  const { colors } = useShell();
  return (
    <HumText
      type="title-section"
      accessibilityRole="header"
      color={colors.textPrimary}
    >
      {t("mobile.cost.CostReadout.title")}
    </HumText>
  );
}

function LineRow({
  line,
  onCorrect,
}: {
  line: CostLine;
  onCorrect?: (line: CostLine) => void;
}) {
  const { colors, fontScale, look } = useShell();
  const next = look === "next";
  const detail =
    line.kind === "labour"
      ? [
          line.category,
          t("mobile.cost.CostReadout.hours", {
            value: (line.ms / HOUR_MS).toFixed(1),
          }),
        ]
          .filter(Boolean)
          .join(" · ")
      : line.category;
  const noRate =
    line.kind === "labour" &&
    line.noRate &&
    (line.amount === null || line.amount === "0.00");
  const amount = noRate
    ? t("mobile.cost.CostReadout.noRate")
    : (line.amount ?? t("mobile.cost.CostReadout.pending"));
  // Rule 5: a corrected line keeps what it was and why in view.
  const was =
    line.kind === "other" && line.corrected
      ? t("mobile.cost.CostReadout.corrected", {
          was: [
            line.corrected.was.description,
            line.corrected.was.category_name,
            line.corrected.was.amount,
          ].join(" · "),
          reason: line.corrected.reason,
          name: line.corrected.by_name,
        })
      : null;
  const row = (
    <View
      accessible
      accessibilityLabel={spokenParts(
        [line.title, detail, amount, was].filter((p): p is string => !!p),
      )}
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "flex-start",
        gap: 8,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
      }}
    >
      <View style={{ paddingTop: 2 }}>
        <Icon
          name={KIND_ICON[line.kind]}
          size={16}
          color={colors.textSecondary}
        />
      </View>
      <View
        style={{
          flexGrow: 1,
          flexShrink: 1,
          flexBasis: 132 * fontScale,
          gap: 2,
        }}
      >
        <HumText type="row-title" color={colors.textPrimary}>
          {line.title}
        </HumText>
        <HumText type="meta" color={colors.textSecondary}>
          {detail}
        </HumText>
        {was ? (
          <HumText type="meta" color={colors.textMuted}>
            {was}
          </HumText>
        ) : null}
      </View>
      {noRate ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <Icon name="warning" size={16} color={colors.amberText} />
          <HumText type="meta" color={colors.amberText}>
            {amount}
          </HumText>
        </View>
      ) : (
        <HumText
          type="body"
          mono={!next}
          tabular={next}
          color={colors.textPrimary}
          style={{
            fontVariant: ["tabular-nums"],
            maxWidth: "100%",
            marginLeft: "auto",
          }}
        >
          {amount}
        </HumText>
      )}
    </View>
  );
  if ("purchase" in line)
    return (
      <View>
        {row}
        <View style={{ paddingLeft: spacing.lg + 24 }}>
          <PurchaseOrderLink
            id={line.purchase.order_id}
            code={line.purchase.order_code}
            allocated={line.purchase.allocated}
          />
        </View>
      </View>
    );
  // Outside the row's own label, so the control stays reachable on its own.
  if (!onCorrect || line.kind !== "other" || !line.fix) return row;
  return (
    <View>
      {row}
      <Press
        label={spokenParts([t("mobile.cost.CostReadout.correct"), line.title])}
        onPress={() => onCorrect(line)}
        style={{
          alignSelf: "flex-start",
          minHeight: 44,
          justifyContent: "center",
          // Under the line's text: the row inset, the icon and its gap.
          paddingLeft: spacing.lg + 24,
        }}
      >
        <HumText
          type="body"
          color={colors.textPrimary}
          style={{ fontWeight: "600" }}
        >
          {t("mobile.cost.CostReadout.correct")}
        </HumText>
      </Press>
    </View>
  );
}

function Ledger({
  lines,
  kind,
  timeZone,
  onClear,
  onCorrect,
}: {
  lines: readonly CostLine[];
  kind: CostKindName | null;
  timeZone?: string;
  onClear: () => void;
  onCorrect?: (line: CostLine) => void;
}) {
  const { colors } = useShell();
  const shown = kind ? lines.filter((l) => l.kind === kind) : lines;
  const name = kind ? KIND_NAME[kind]() : "";
  const chip = kind
    ? t("mobile.cost.CostReadout.kindLines", {
        kind: name,
        value: String(shown.length),
      })
    : null;
  const days = timeZone
    ? costDays(shown, timeZone)
    : [{ day: "", label: "", lines: [...shown] }];
  return (
    <View style={{ gap: spacing.md }}>
      {chip ? (
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 8,
          }}
        >
          <Chip label={chip} chosen onPress={onClear} onClear={onClear} />
          {/* An empty kind shows `All` under its line instead (#822). */}
          {shown.length > 0 ? (
            <TextButton
              label={t("mobile.cost.CostReadout.all")}
              onPress={onClear}
              align="start"
            />
          ) : null}
        </View>
      ) : null}
      {shown.length === 0 ? (
        <View>
          <HumText type="body" color={colors.textSecondary}>
            {kind
              ? t("mobile.cost.CostReadout.emptyKind", {
                  kind: name.toLocaleLowerCase(),
                })
              : t("mobile.cost.CostReadout.empty")}
          </HumText>
          {kind ? (
            <SecondaryAction
              label={t("mobile.cost.CostReadout.all")}
              onPress={onClear}
            />
          ) : null}
        </View>
      ) : (
        // Each day is the shared inset section: its header, then its lines.
        days.map((day) => (
          <Section key={day.day || "all"} title={day.label || undefined}>
            {day.lines.map((line) => (
              <LineRow key={line.key} line={line} onCorrect={onCorrect} />
            ))}
          </Section>
        ))
      )}
    </View>
  );
}

/** Static: skeletons never pulse. */
function SkeletonBar({ width }: { width: `${number}%` }) {
  const { colors } = useShell();
  return (
    <View
      style={[styles.skeletonBar, { width, backgroundColor: colors.skeleton }]}
    />
  );
}

/** No cell has its own border, shadow or fill. */
function StripGroup({
  columns,
  cells,
}: {
  columns: 1 | 2;
  cells: readonly ReactNode[];
}) {
  const { colors, look } = useShell();
  const next = look === "next";
  const rows: ReactNode[][] = [];
  for (let i = 0; i < cells.length; i += columns)
    rows.push(cells.slice(i, i + columns));
  const line = { backgroundColor: colors.hairline };
  return (
    <View
      style={[
        styles.group,
        next && styles.nextGroup,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      {rows.map((row, r) => (
        <Fragment key={r}>
          {r > 0 ? (
            <View style={[styles.rowLine, next && styles.nextRowLine, line]} />
          ) : null}
          <View style={styles.row}>
            {row.map((cell, c) => (
              <Fragment key={c}>
                {c > 0 ? (
                  <View
                    style={[styles.cellLine, next && styles.nextCellLine, line]}
                  />
                ) : null}
                {cell}
              </Fragment>
            ))}
          </View>
        </Fragment>
      ))}
    </View>
  );
}

export function CostReadout({
  state,
  online,
  onRetry,
  timeZone,
  onCorrect,
}: {
  state: CostState | null;
  /** The live connection; only this decides offline, never the answer. */
  online: boolean;
  onRetry: () => void;
  /** The site's time zone, for the ledger's day headers. */
  timeZone?: string;
  /** Set only when this reader may correct other lines, online (rule 5). */
  onCorrect?: (line: CostLine) => void;
}) {
  const { colors, fontScale, platform, look } = useShell();
  const next = look === "next";
  const { width: windowWidth } = useWindowDimensions();
  const [selected, setSelected] = useState<CostKindName | null>(null);
  const key = state?.key;
  useEffect(() => setSelected(null), [key]);
  // The skeleton waits on a first load, so a quick answer never flashes one.
  const loading = state?.status === "loading";
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    if (!loading) return;
    const timer = setTimeout(() => setLate(true), STRIP_SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, [loading, key]);
  if (!state) return null;
  if (state.status === "loading") {
    const look = stripLoadingLook({
      online,
      elapsedMs: late ? STRIP_SKELETON_DELAY_MS : 0,
      // useCostReadout already swaps in the earlier answer for a refresh.
      hasEarlierAnswer: false,
    });
    if (look !== "skeleton")
      return (
        <View style={{ paddingVertical: 12 }}>
          <CostTitle />
        </View>
      );
    return (
      <View style={{ gap: 12, paddingVertical: 12 }}>
        <CostTitle />
        <View
          accessible
          accessibilityLabel={spokenText(t("mobile.cost.CostReadout.loading"))}
          accessibilityLiveRegion="polite"
          accessibilityState={{ busy: true }}
          style={{ gap: 12 }}
        >
          <HumText
            type="readout-total"
            mono={!next}
            tabular={next}
            color={colors.textSecondary}
          >
            —
          </HumText>
          <View
            style={[styles.shareBar, { backgroundColor: colors.surfaceSubtle }]}
          />
          <StripGroup
            columns={fontScale >= largeTextScale ? 1 : 2}
            cells={STRIP_KINDS.map((kind) => (
              <View key={kind} style={styles.cell}>
                <SkeletonBar width="50%" />
                <SkeletonBar width="80%" />
              </View>
            ))}
          />
        </View>
      </View>
    );
  }
  if (state.status === "failed")
    return (
      <View style={{ paddingVertical: 12, gap: 8 }}>
        <CostTitle />
        {/* Offline it reloads on reconnect, so there is no Try again.
            A connected `unreachable` answer is a server failure. */}
        {state.problem === "offline" && !online ? (
          <NoConnectionBanner
            inset
            body={t("mobile.cost.CostReadout.offline")}
          />
        ) : state.problem === "denied" ? (
          <HumText type="body" color={colors.textSecondary}>
            {t("mobile.cost.CostReadout.denied")}
          </HumText>
        ) : (
          <LoadFailedNote
            title={t("mobile.cost.CostReadout.loadFailedTitle")}
            action={{
              label: t("mobile.cost.CostReadout.retry"),
              onPress: onRetry,
            }}
          />
        )}
      </View>
    );
  const { readout, lines } = state;
  const visible = readout.shares.filter((s) => s.share > 0);
  const cells = stripCellsOf(readout, lines !== null);
  // A kind whose cell no longer filters (labour after access changed) clears,
  // so no hidden line can show.
  const active = cells.some((cell) => cell.kind === selected && cell.filters)
    ? selected
    : null;
  const amountOf = (cell: StripCell) =>
    cell.hidden
      ? t("mobile.cost.CostReadout.notShown")
      : `${readout.currency} ${cell.tile.amount}`;
  const columns = stripColumnsOf({
    fontScale,
    windowWidth,
    amounts: cells.map(amountOf),
    platform,
  });
  return (
    <View style={{ gap: 12, paddingVertical: 12 }}>
      <CostTitle />
      <View>
        <HumText
          type="readout-total"
          mono={!next}
          tabular={next}
          color={colors.textPrimary}
        >
          {`${readout.currency} ${readout.total}`}
        </HumText>
        {readout.excludes_labour ? (
          <HumText type="meta" color={colors.textSecondary}>
            {t("mobile.cost.CostReadout.excludingLabour")}
          </HumText>
        ) : null}
      </View>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.shareBar, { backgroundColor: colors.surfaceSubtle }]}
      >
        {visible.map((s, i) => (
          <View
            key={s.kind}
            style={{
              flex: s.share,
              backgroundColor: colors.textPrimary,
              opacity: SHARE_INK[i] ?? 0.25,
            }}
          />
        ))}
      </View>
      <StripGroup
        columns={columns}
        cells={cells.map((cell) => {
          const on = active === cell.kind;
          const name = KIND_NAME[cell.kind]();
          const amount = amountOf(cell);
          const share = costShareText(readout.shares, cell.kind);
          const detail = tileDetail(cell.tile);
          const label = share
            ? [name, amount, detail, share]
            : [name, amount, detail];
          const body = (
            <>
              {on ? (
                <View
                  pointerEvents="none"
                  style={[styles.ring, { borderColor: colors.textPrimary }]}
                />
              ) : null}
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
              >
                <Icon
                  name={
                    cell.hidden
                      ? "eye-off"
                      : on
                        ? "check"
                        : KIND_ICON[cell.kind]
                  }
                  size={16}
                  color={on ? colors.textPrimary : colors.textSecondary}
                />
                <HumText type="meta" color={colors.textSecondary}>
                  {name}
                </HumText>
              </View>
              <HumText
                type="body-large"
                mono={!next}
                tabular={next}
                color={cell.zero ? colors.textSecondary : colors.textPrimary}
              >
                {amount}
              </HumText>
              <HumText type="meta" color={colors.textSecondary}>
                {share ? `${detail} · ${share}` : detail}
              </HumText>
            </>
          );
          return !cell.filters ? (
            <View
              key={cell.kind}
              accessible
              accessibilityLabel={spokenParts(label)}
              style={styles.cell}
            >
              {body}
            </View>
          ) : (
            <Press
              key={cell.kind}
              label={spokenParts(label)}
              role="button"
              state={{ selected: on }}
              onPress={() =>
                setSelected((now) => toggleKind(now, cell.kind, readout))
              }
              style={styles.cell}
            >
              {body}
            </Press>
          );
        })}
      />
      {lines ? (
        <Ledger
          lines={lines}
          kind={active}
          timeZone={timeZone}
          onClear={() => setSelected(null)}
          onCorrect={onCorrect}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  shareBar: {
    flexDirection: "row",
    height: 6,
    borderRadius: 3,
    overflow: "hidden",
  },
  // Matches the inset group of Section in asset-types/ui.
  group: {
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  nextGroup: { borderRadius: nextPhoneSizes.card.radius, borderWidth: 1 },
  row: { flexDirection: "row" },
  rowLine: { height: StyleSheet.hairlineWidth },
  nextRowLine: { height: 1 },
  cellLine: { width: StyleSheet.hairlineWidth },
  nextCellLine: { width: 1 },
  cell: {
    flex: 1,
    minHeight: 48,
    padding: STRIP_CELL_PADDING,
    gap: 2,
  },
  ring: {
    position: "absolute",
    top: spacing.unit,
    left: spacing.unit,
    right: spacing.unit,
    bottom: spacing.unit,
    borderWidth: 2,
    borderRadius: radius.action,
  },
  skeletonBar: {
    height: skeletonBar.height,
    borderRadius: skeletonBar.radius,
    marginVertical: 2,
  },
});
