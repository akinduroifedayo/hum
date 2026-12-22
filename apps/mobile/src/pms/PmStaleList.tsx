import {
  type PmRow,
  type PmRowOpenOrder,
  type PmStaleRow,
  pmControlText,
  pmNamed,
  pmStaleRows,
  pmStaleText,
  spokenParts,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { AskParts } from "../ask/AskHum";
import { SecondaryAction, Section } from "../asset-types/ui";
import { TextButton } from "../auth/ui";
import { RowPill } from "../locations/LocationRow";
import { Icon } from "../shell/icons";
import { HumText, Press, useShell } from "../shell/ui";
import type { PmRaised } from "./api.ts";
import { pmCopy } from "./copy.ts";
import { statePill } from "./model.ts";
import {
  EmptyBlock,
  PushedPage,
  RemoteState,
  shown,
  usePad,
  useRemote,
} from "./PmPages";
import { PmControlSheet, usePmControl } from "./PmSwitchSheet";
import type { PhonePms } from "./PmsScreen";
import {
  openOrderIn,
  type PmOrderLink,
  staleKey,
  staleLine,
  syncMark,
} from "./state-controls.ts";

export function PmStaleList({
  data,
  synced,
  covered,
  onOpenPm,
  onOpenWorkOrder,
  onRaised,
  onMessage,
  onBack,
  ask,
}: {
  data: PhonePms;
  ask?: AskParts | null;
  synced: ReadonlySet<string>;
  covered: boolean;
  onOpenPm: (id: string) => void;
  onOpenWorkOrder: (order: PmOrderLink) => void;
  onRaised: (pm: PmRow, open: PmRowOpenOrder | null) => void;
  onMessage: (text: string, order?: PmOrderLink | null) => void;
  onBack: () => void;
}) {
  const pad = usePad();
  const { view, retry } = useRemote<PmRow[]>(data, staleKey(data.siteId), () =>
    data.api.list(),
  );
  const [raising, setRaising] = useState<PmRow | null>(null);
  const [denied, setDenied] = useState(false);
  // Uncovered again, or a sync moved a PM or its order: the answer may be old.
  const mark = useMemo(() => syncMark(data.facts), [data.facts]);
  const read = useRef(mark);
  useEffect(() => {
    if (covered) read.current = "";
    else if (read.current !== mark) {
      read.current = mark;
      if (data.online) retry();
    }
  });
  const pms = shown(view);
  const rows =
    pms &&
    pmStaleRows(pms, {
      may: { apply: data.may.apply && !denied },
      online: data.online,
    });

  return (
    <>
      <PushedPage
        title={pmStaleText.title()}
        detail={rows && rows.length > 0 ? pmStaleText.intro() : undefined}
        back={{ label: pmCopy.back, onPress: onBack }}
        trailing={ask?.trigger(true)}
        underBar={ask?.strip}
      >
        <RemoteState
          view={view}
          subject="stale"
          timeZone={data.timeZone}
          retry={retry}
        />
        {rows && rows.length > 0 ? (
          <Section>
            {rows.map((row) => (
              <StaleRow
                key={row.pm.id}
                row={row}
                today={data.today}
                onOpen={
                  synced.has(row.pm.id) ? () => onOpenPm(row.pm.id) : undefined
                }
                onOpenWorkOrder={onOpenWorkOrder}
                onRaise={() => setRaising(row.pm)}
              />
            ))}
          </Section>
        ) : rows ? (
          <View style={pad}>
            <EmptyBlock
              title={pmStaleText.emptyTitle()}
              body={pmStaleText.emptyBody()}
            />
            <SecondaryAction label={pmStaleText.back()} onPress={onBack} />
          </View>
        ) : null}
      </PushedPage>
      {raising ? (
        <RaiseSheet
          data={data}
          pm={raising}
          onOpenWorkOrder={onOpenWorkOrder}
          onRaised={(pm, open) => {
            setRaising(null);
            onRaised(pm, open);
            onMessage(pmStaleText.raised(open?.code ?? null), open);
            retry();
          }}
          onRead={retry}
          onDenied={() => {
            setRaising(null);
            setDenied(true);
            onMessage(pmCopy.accessLost);
            data.refresh();
            retry();
          }}
          onClose={() => setRaising(null)}
        />
      ) : null}
    </>
  );
}

function StaleRow({
  row,
  today,
  onOpen,
  onOpenWorkOrder,
  onRaise,
}: {
  row: PmStaleRow;
  today: string;
  onOpen: (() => void) | undefined;
  onOpenWorkOrder: (order: PmOrderLink) => void;
  onRaise: () => void;
}) {
  const { colors, platform } = useShell();
  const { pm, action } = row;
  const line = staleLine(row, today);
  const pill = row.state === "on" ? null : statePill(row);
  const parts = [pm.title, line, ...(pill ? [pill.label] : [])];
  const facts = (
    <>
      <View style={styles.fill}>
        <HumText type="body-large" color={colors.textPrimary}>
          {pm.title}
        </HumText>
        <HumText type="body" color={colors.textSecondary}>
          {line}
        </HumText>
        {pill ? (
          <RowPill
            pill={{ label: pill.label, tone: pill.tone, reason: null }}
            icon={pill.icon}
            style={styles.pill}
            fit
          />
        ) : null}
      </View>
      {onOpen && platform === "ios" ? (
        <Icon name="chevron-right" size={14} color={colors.textMuted} />
      ) : null}
    </>
  );
  return (
    <View style={styles.row}>
      {onOpen ? (
        <Press label={spokenParts(parts)} onPress={onOpen} style={styles.facts}>
          {facts}
        </Press>
      ) : (
        <View
          accessible
          accessibilityLabel={spokenParts(parts)}
          style={styles.facts}
        >
          {facts}
        </View>
      )}
      {action.kind === "open_order" ? (
        <TextButton
          align="start"
          label={
            action.order.code
              ? pmStaleText.openOrder(action.order.code)
              : pmStaleText.openOrderNoCode()
          }
          onPress={() => onOpenWorkOrder(action.order)}
        />
      ) : action.kind === "raise" ? (
        <SecondaryAction
          label={pmStaleText.raise()}
          spoken={pmStaleText.raiseFor(pmNamed(pm))}
          onPress={onRaise}
        />
      ) : null}
    </View>
  );
}

function RaiseSheet({
  data,
  pm,
  onOpenWorkOrder,
  onRaised,
  onRead,
  onDenied,
  onClose,
}: {
  data: PhonePms;
  pm: PmRow;
  onOpenWorkOrder: (order: PmOrderLink) => void;
  onRaised: (pm: PmRow, open: PmRowOpenOrder | null) => void;
  onRead: () => void;
  onDenied: () => void;
  onClose: () => void;
}) {
  const { busy, notice, run } = usePmControl<PmRaised, PmRow[]>(
    data.online,
    (rows) => openOrderIn(rows, pm.id),
    (outcome) => {
      switch (outcome.kind) {
        case "done":
          return onRaised(outcome.value.pm, outcome.value.open);
        case "happened": {
          const now = outcome.fresh.find((row) => row.id === pm.id);
          return now ? onRaised(now, now.open_work_order ?? null) : undefined;
        }
        case "refused":
        case "uncertain":
          if (outcome.fresh)
            data.reads.put(staleKey(data.siteId), outcome.fresh, new Date());
          return onRead();
        case "access":
          return onDenied();
        case "signed_out":
          return data.onLost(outcome.error);
      }
    },
  );
  return (
    <PmControlSheet
      title={pmStaleText.raise()}
      heading={pmStaleText.raiseTitle()}
      named={pmNamed(pm)}
      body={[pmStaleText.raiseBody()]}
      footer
      busy={busy}
      notice={notice}
      offline={data.online ? null : pmControlText.offline("raise")}
      onConfirm={() =>
        run({
          send: () => data.api.raise(pm.id),
          reread: () => data.api.list(),
          happened: (rows) => openOrderIn(rows, pm.id) !== null,
        })
      }
      onOpenWorkOrder={onOpenWorkOrder}
      onClose={onClose}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: {
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  facts: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 48,
  },
  pill: { alignSelf: "flex-start", marginTop: spacing.unit },
});
