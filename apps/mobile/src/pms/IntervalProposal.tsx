import {
  type IntervalDialogWords,
  type IntervalProposalView,
  type IntervalShortRow,
  intervalApproveDialog,
  intervalDecisionButtons,
  intervalDismissDialog,
  intervalHeading,
  intervalLine,
  intervalLoadFailed,
  intervalNextDueLines,
  intervalOffline,
  intervalProposalHead,
  intervalShortRows,
  intervalSpoken,
  intervalWhy,
  pmDraftReviewCopy,
  pmNamed,
  type ReasonProblem,
  spokenText,
} from "@hum/session";
import { nativeLift, radius, spacing } from "@hum/tokens";
import { Fragment, useEffect, useRef, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import {
  FormSheet,
  InfoRow,
  OptionSheet,
  type SheetOption,
  WideButton,
} from "../asset-types/ui";
import { Field, FieldGroup, Note, TextButton } from "../auth/ui";
import { Icon } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import type { PmDetail, PmIntervalWaiting } from "./api.ts";
import { pmCopy } from "./copy.ts";
import { AiChip, DraftCard, RowButton } from "./drafts/ui";
import {
  decideInterval,
  type IntervalDecided,
  type IntervalMove,
  intervalCardView,
  intervalFoot,
  intervalKey,
  intervalNextDue,
  intervalRecordOptions,
  intervalRowLabel,
  keepDecided,
  rereadPm,
} from "./interval-proposal.ts";
import type { PmEntry } from "./model.ts";
import { usePad, useRemote } from "./PmPages";
import type { PhonePms } from "./PmsScreen";
import { reasonProblemText, switchReason } from "./state-controls.ts";

type Move = "approve" | "dismiss";

export function IntervalProposal({
  data,
  entry,
  onOpenWorkOrder,
  onApproved,
  onServerCopy,
  onMessage,
}: {
  data: PhonePms;
  entry: PmEntry;
  onOpenWorkOrder: (id: string) => void;
  onApproved: (detail: PmDetail) => void;
  onServerCopy: (detail: PmDetail) => void;
  onMessage: (text: string) => void;
}) {
  const pad = usePad();
  const { pm } = entry.node;
  const key = intervalKey(pm);
  const { view, retry } = useRemote<PmIntervalWaiting>(data, key, () =>
    data.api.intervalProposal(pm.id),
  );
  const [asking, setAsking] = useState<{
    move: Move;
    proposal: IntervalProposalView;
  } | null>(null);
  const [picking, setPicking] = useState<{
    title: string;
    options: SheetOption[];
  } | null>(null);
  const card = intervalCardView(view, data.online);

  const settle = (decided: IntervalDecided, proposal: IntervalProposalView) => {
    if (decided.kind === "note" || decided.kind === "reason") return;
    if (decided.kind === "signed_out") return data.onLost(decided.error);
    keepDecided(data.reads, key, decided, proposal);
    setAsking(null);
    if (decided.kind === "not_allowed") return onMessage(pmCopy.accessLost);
    retry();
    void rereadPm(data, pm.id).then((detail) => {
      if (detail && decided.kind !== "approved") onServerCopy(detail);
    });
    if (decided.kind === "approved") return onApproved(decided.detail);
    if (decided.kind === "dismissed") return;
    if (decided.body === null) return onMessage(decided.title);
    Alert.alert(decided.title, decided.body, [{ text: pmCopy.done }]);
  };
  const openRow = (row: IntervalShortRow, proposal: IntervalProposalView) => {
    const [only, ...more] = row.records;
    if (only && more.length === 0) return onOpenWorkOrder(only.id);
    setPicking({
      title: row.label,
      options: intervalRecordOptions(row, proposal.evidence),
    });
  };

  return (
    <>
      {card.kind === "waiting" ? (
        <View style={pad}>
          <WaitingCard
            data={data}
            entry={entry}
            proposal={card.proposal}
            onOpen={(row) => openRow(row, card.proposal)}
            onAsk={(move) => setAsking({ move, proposal: card.proposal })}
          />
        </View>
      ) : card.kind === "offline" ? (
        <View style={pad}>
          <OfflineCard proposal={card.proposal} />
        </View>
      ) : card.kind === "failed" ? (
        <View style={pad}>
          <LoadFailed onRetry={retry} />
        </View>
      ) : null}
      {asking ? (
        <DecisionSheet
          data={data}
          entry={entry}
          move={asking.move}
          proposal={asking.proposal}
          onDecided={(decided) => settle(decided, asking.proposal)}
          onClose={() => setAsking(null)}
        />
      ) : null}
      {picking ? (
        <OptionSheet
          title={picking.title}
          options={picking.options}
          onPick={(id) => {
            setPicking(null);
            onOpenWorkOrder(id);
          }}
          onClose={() => setPicking(null)}
        />
      ) : null}
    </>
  );
}

function WaitingCard({
  data,
  entry,
  proposal,
  onOpen,
  onAsk,
}: {
  data: PhonePms;
  entry: PmEntry;
  proposal: IntervalProposalView;
  onOpen: (row: IntervalShortRow) => void;
  onAsk: (move: Move) => void;
}) {
  const { colors, platform, scheme } = useShell();
  const { evidence } = proposal;
  const heading = intervalHeading(proposal);
  const next = intervalNextDue(proposal, entry, data);
  const buttons = intervalDecisionButtons();
  return (
    <View style={[styles.card, nativeLift(platform, scheme)]}>
      <View style={styles.text}>
        <View style={styles.head}>
          <AiChip label={pmDraftReviewCopy.aiChip} />
          <HumText
            type="body"
            color={colors.textSecondary}
            style={[styles.fill, styles.strong]}
          >
            {intervalProposalHead(proposal.proposed_at, proposal.time_zone)}
          </HumText>
        </View>
        <View
          accessible
          accessibilityRole="header"
          accessibilityLabel={spokenText(
            intervalSpoken(proposal, evidence.meter),
          )}
        >
          <HumText type="body" color={colors.textSecondary}>
            {heading.now}
          </HumText>
          <HumText type="title-section" color={colors.textPrimary}>
            {heading.proposed}
          </HumText>
        </View>
        {next
          ? intervalNextDueLines(next, evidence.meter).map((line) => (
              <HumText key={line} type="body-large" color={colors.textPrimary}>
                {line}
              </HumText>
            ))
          : null}
        <HumText type="body-large" color={colors.textPrimary}>
          {intervalWhy(proposal)}
        </HumText>
      </View>
      <View>
        {intervalShortRows(evidence).map((row) => (
          <Fragment key={row.kind}>
            <View style={[styles.line, { backgroundColor: colors.hairline }]} />
            <InfoRow
              label={intervalRowLabel(row)}
              value={row.short}
              onPress={row.count > 0 ? () => onOpen(row) : undefined}
              plain={row.count === 0}
            />
          </Fragment>
        ))}
      </View>
      {proposal.may_decide ? (
        <View style={styles.text}>
          <View style={styles.row}>
            <RowButton
              label={buttons.approve}
              leading={
                <Icon name="check" size={18} color={colors.textPrimary} />
              }
              onPress={() => onAsk("approve")}
            />
          </View>
          <View style={styles.row}>
            <RowButton
              label={buttons.dismiss}
              onPress={() => onAsk("dismiss")}
            />
          </View>
          <HumText type="meta" color={colors.textSecondary}>
            {intervalFoot(proposal)}
          </HumText>
        </View>
      ) : null}
    </View>
  );
}

function OfflineCard({ proposal }: { proposal: IntervalProposalView }) {
  const { colors } = useShell();
  const words = intervalOffline();
  const { meter } = proposal.evidence;
  return (
    <DraftCard>
      <View style={styles.head}>
        <Icon name="no-connection" size={18} color={colors.textSecondary} />
        <HumText
          type="body"
          color={colors.textPrimary}
          style={[styles.fill, styles.strong]}
        >
          {words.title}
        </HumText>
      </View>
      <HumText
        type="body-large"
        color={colors.textPrimary}
        accessibilityLabel={spokenText(intervalSpoken(proposal, meter))}
      >
        {intervalLine(proposal, meter)}
      </HumText>
      {proposal.may_decide ? (
        <HumText type="body" color={colors.textSecondary}>
          {words.body}
        </HumText>
      ) : null}
    </DraftCard>
  );
}

function LoadFailed({ onRetry }: { onRetry: () => void }) {
  const words = intervalLoadFailed();
  return (
    <Note
      tone="neutral"
      icon="alert"
      chip={words.chip}
      body={words.title}
      action={
        <TextButton align="start" label={words.retry} onPress={onRetry} />
      }
    />
  );
}

function DecisionSheet({
  data,
  entry,
  move,
  proposal,
  onDecided,
  onClose,
}: {
  data: PhonePms;
  entry: PmEntry;
  move: Move;
  proposal: IntervalProposalView;
  onDecided: (decided: IntervalDecided) => void;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const { online } = data;
  const approving = move === "approve";
  const [asked] = useState<IntervalDialogWords & { reason?: string }>(() =>
    approving
      ? intervalApproveDialog(proposal, intervalNextDue(proposal, entry, data))
      : intervalDismissDialog(proposal),
  );
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<ReasonProblem | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  useEffect(() => {
    if (!online) setNote(null);
  }, [online]);

  const confirm = () => {
    if (sending.current || !online) return;
    let decision: IntervalMove = { kind: "approve" };
    if (!approving) {
      const typed = switchReason(reason);
      if (!typed.ok) return setProblem(typed.problem);
      decision = { kind: "dismiss", reason: typed.reason };
    }
    sending.current = true;
    setBusy(true);
    setNote(null);
    void decideInterval({
      api: data.api,
      proposal,
      move: decision,
      timeZone: data.timeZone,
    }).then((decided) => {
      sending.current = false;
      setBusy(false);
      if (decided.kind === "reason") setProblem(decided.problem);
      if (decided.kind === "note") setNote(decided.text);
      onDecided(decided);
    });
  };

  return (
    <FormSheet
      title={intervalDecisionButtons()[move]}
      bottom
      footer={
        <>
          <WideButton
            label={asked.confirm}
            icon={approving ? "check" : undefined}
            busy={busy}
            disabled={!online || (!approving && reason.trim() === "")}
            onPress={confirm}
          />
          <WideButton
            label={asked.cancel}
            tone="text"
            disabled={busy}
            onPress={onClose}
          />
        </>
      }
      onClose={busy ? () => {} : onClose}
    >
      <View style={styles.sheet}>
        <View style={styles.sheetHead}>
          <HumText
            type="title-section"
            color={colors.textPrimary}
            accessibilityRole="header"
          >
            {asked.title}
          </HumText>
          <HumText type="body-large" color={colors.textPrimary}>
            {pmNamed(entry.node.pm)}
          </HumText>
        </View>
        <HumText type="body" color={colors.textSecondary}>
          {asked.body}
        </HumText>
        {asked.reason ? (
          <FieldGroup>
            <Field
              label={asked.reason}
              value={reason}
              onChangeText={(text) => {
                setReason(text);
                setProblem(null);
              }}
              error={problem ? reasonProblemText(problem) : undefined}
              editable={!busy}
              multiline
              autoFocus
            />
          </FieldGroup>
        ) : null}
        {online ? null : (
          <Note
            tone="neutral"
            icon="no-connection"
            body={intervalOffline().body}
          />
        )}
        {note ? <Note tone="redline" icon="alert" body={note} /> : null}
      </View>
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  strong: { fontWeight: "600" },
  card: {
    borderRadius: radius.sheet,
    paddingVertical: spacing.lg,
    gap: spacing.md,
  },
  text: { paddingHorizontal: spacing.lg, gap: spacing.md },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  row: { flexDirection: "row" },
  line: { height: StyleSheet.hairlineWidth, marginLeft: spacing.lg },
  sheet: { gap: spacing.lg },
  sheetHead: { gap: spacing.unit },
});
