import { t } from "@hum/i18n/mobile";
import { spokenParts } from "@hum/session";
import { spacing } from "@hum/tokens";
import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { Section } from "../asset-types/ui";
import { TextButton } from "../auth/ui";
import { Icon, type IconName } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { LoadFailedNote, SkeletonBars } from "../shell/states";
import { HumText, Press, useShell } from "../shell/ui";
import { NoConnectionBanner } from "../sites/ui";
import type { CostApi } from "./api.ts";
import {
  type CostKindName,
  type CostLine,
  type CostScope,
  type CostState,
  type CostTile,
  costDays,
  scopeKey,
  settle,
  tileFilters,
  toggleKind,
} from "./model.ts";

// The one Cost readout for work order and asset detail (DESIGN.md #411): the
// currency and total first, a decorative share bar, and four kind tiles in a
// 2x2 grid that wrap to one column at large text sizes. On a work order the
// visible tiles filter the ledger of cost lines below them; an asset has no
// ledger yet, so its tiles are static.

/**
 * Reads the scope's cost while it stays on screen. A new record, site or
 * person starts over at loading; an answer for an old scope is dropped; with
 * no connection it fails closed without asking.
 */
export function useCostReadout(
  api: CostApi | null,
  scope: CostScope | null,
  online: boolean,
  refreshKey: string,
) {
  const key = scope ? scopeKey(scope) : null;
  const [snapshot, setSnapshot] = useState<{
    api: CostApi;
    attempt: number;
    answer: CostState;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  useEffect(() => {
    setSnapshot(null);
    if (!api || !scope || !key || !online) return;
    let live = true;
    const loading: CostState = { status: "loading", key };
    void api.read(scope).then((answer) => {
      if (live) setSnapshot({ api, attempt, answer: settle(loading, answer) });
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
  const { colors } = useShell();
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
            line.corrected.was.category,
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
      <View style={{ flex: 1, gap: 2 }}>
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
        <HumText type="body" mono color={colors.textPrimary}>
          {amount}
        </HumText>
      )}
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
          <Press
            label={t("mobile.cost.CostReadout.clearKind", { kind: chip })}
            onPress={onClear}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 4,
              paddingVertical: 6,
              paddingHorizontal: 10,
              borderRadius: 16,
              borderWidth: 1,
              borderColor: colors.hairline,
              backgroundColor: colors.surfaceElevated,
            }}
          >
            <HumText type="meta" color={colors.textPrimary}>
              {chip}
            </HumText>
            <Icon name="close" size={14} color={colors.textSecondary} />
          </Press>
          <TextButton
            label={t("mobile.cost.CostReadout.all")}
            onPress={onClear}
            align="start"
          />
        </View>
      ) : null}
      {shown.length === 0 ? (
        <HumText type="body" color={colors.textSecondary}>
          {kind
            ? t("mobile.cost.CostReadout.emptyKind", {
                kind: name.toLocaleLowerCase(),
              })
            : t("mobile.cost.CostReadout.empty")}
        </HumText>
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
  const { colors, fontScale } = useShell();
  const largeText = fontScale >= largeTextScale;
  const [selected, setSelected] = useState<CostKindName | null>(null);
  const key = state?.key;
  useEffect(() => setSelected(null), [key]);
  if (!state) return null;
  if (state.status === "loading")
    return (
      <View style={{ paddingVertical: 12, gap: 8 }}>
        <CostTitle />
        <SkeletonBars
          shape="cost"
          label={t("mobile.cost.CostReadout.loading")}
        />
      </View>
    );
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
  // A kind whose tile no longer filters (labour after access changed) clears,
  // so no hidden line can show.
  const active = readout.tiles.some(
    (tile) => tile.kind === selected && tileFilters(tile, lines !== null),
  )
    ? selected
    : null;
  return (
    <View style={{ gap: 12, paddingVertical: 12 }}>
      <CostTitle />
      <View>
        <HumText type="large-title" mono color={colors.textPrimary}>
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
        style={{
          flexDirection: "row",
          height: 6,
          borderRadius: 3,
          overflow: "hidden",
          backgroundColor: colors.surfaceSubtle,
        }}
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
      <View
        style={{
          flexDirection: largeText ? "column" : "row",
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        {readout.tiles.map((tile) => {
          const hidden = tile.amount === undefined;
          const filters = tileFilters(tile, lines !== null);
          const on = active === tile.kind;
          const name = KIND_NAME[tile.kind]();
          const amount = hidden
            ? t("mobile.cost.CostReadout.notShown")
            : `${readout.currency} ${tile.amount}`;
          const body = (
            <View
              style={{
                padding: 12,
                gap: 2,
                borderRadius: 8,
                borderWidth: on ? 2 : 1,
                borderColor: on ? colors.textPrimary : colors.hairline,
                backgroundColor: on ? colors.surfaceElevated : colors.surface,
              }}
            >
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
              >
                <Icon
                  name={
                    hidden ? "eye-off" : on ? "check" : KIND_ICON[tile.kind]
                  }
                  size={16}
                  color={on ? colors.textPrimary : colors.textSecondary}
                />
                <HumText type="meta" color={colors.textSecondary}>
                  {name}
                </HumText>
              </View>
              <HumText type="body-large" mono color={colors.textPrimary}>
                {amount}
              </HumText>
              <HumText type="meta" color={colors.textMuted}>
                {tileDetail(tile)}
              </HumText>
            </View>
          );
          const cell = largeText
            ? { width: "100%" as const }
            : { width: "48%" as const, flexGrow: 1 };
          return !filters ? (
            <View
              key={tile.kind}
              accessible
              accessibilityLabel={spokenParts([name, amount, tileDetail(tile)])}
              style={cell}
            >
              {body}
            </View>
          ) : (
            <Press
              key={tile.kind}
              label={`${name}, ${amount}, ${tileDetail(tile)}`}
              role="button"
              state={{ selected: on }}
              onPress={() =>
                setSelected((now) => toggleKind(now, tile.kind, readout))
              }
              style={cell}
            >
              {body}
            </Press>
          );
        })}
      </View>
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
