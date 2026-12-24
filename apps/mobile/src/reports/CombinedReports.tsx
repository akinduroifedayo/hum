import { t } from "@hum/i18n/mobile";
import {
  type CombinedRecordList,
  creditMethodText,
  type ReportCombination,
  type ReportCombinationAnswer,
  reportCoverageText,
  spokenText,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { FormSheet, InfoRow, Section, TextAction } from "../asset-types/ui";
import { Note } from "../auth/ui";
import { usePad } from "../pms/PmPages";
import { HumText, useShell } from "../shell/ui";
import { FIRST_ROWS, ReportCard } from "./CustomReportChart";
import type { CombinedReportSource } from "./combined-report-api.ts";
import {
  type CombinedProblem,
  type CombinedScope,
  combinedCautions,
  combinedFigureText,
  combinedName,
  combinedProblem,
  combinedScopes,
  combinedScopeTexts,
  creditNotes,
  missingText,
} from "./combined-report-model.ts";
import { ReportFigure } from "./ReportParts";

type CombinedRead =
  | { kind: "reading" }
  | { kind: "withheld" }
  | { kind: "failed"; problem: CombinedProblem }
  | { kind: "ready"; answer: ReportCombinationAnswer; updating: boolean };

interface SectionProps {
  source: CombinedReportSource;
  /** From the report as Hum last returned it: a new read asks for new figures. */
  items: readonly ReportCombination[];
  /** Whether Hum can confirm access now. Without that nothing is shown. */
  live: boolean;
  covered: boolean;
  timeZone: string;
  /** The work orders this phone holds. */
  openable: ReadonlySet<string> | null;
  onOpenOrder: (id: string) => void;
}

function useCombinedAnswer(
  source: CombinedReportSource,
  item: ReportCombination,
  live: boolean,
): { read: CombinedRead; retry: () => void } {
  const [read, setRead] = useState<CombinedRead>({ kind: "reading" });
  const asking = useRef<AbortController | null>(null);
  const ask = useCallback(async () => {
    asking.current?.abort();
    const mine = new AbortController();
    asking.current = mine;
    setRead((was) =>
      was.kind === "ready" ? { ...was, updating: true } : { kind: "reading" },
    );
    const reply = await source.answer(item, mine.signal);
    if (mine.signal.aborted) return;
    if (reply.kind === "ok") {
      setRead({ kind: "ready", answer: reply.value, updating: false });
      return;
    }
    setRead({ kind: "failed", problem: combinedProblem(reply) });
    if (reply.kind !== "refused") return;
    const { error } = reply.error;
    if (error === "signed_out" || error === "session_ended")
      source.onLost(error);
  }, [source, item]);
  useEffect(() => {
    if (!live) {
      setRead({ kind: "reading" });
      return;
    }
    void ask();
    return () => asking.current?.abort();
  }, [ask, live]);
  return {
    read: live ? read : { kind: "withheld" },
    retry: () => void ask(),
  };
}

/** A published report's combined records, apart from its charts and their filters. */
export function CombinedReports({ items, ...props }: SectionProps) {
  const { colors } = useShell();
  const pad = usePad();
  return (
    <View style={styles.section}>
      <View style={[pad, styles.head]}>
        <HumText
          type="title-section"
          color={colors.textPrimary}
          accessibilityRole="header"
        >
          {t("mobile.customReport.combined.title")}
        </HumText>
        <HumText type="body" color={colors.textSecondary}>
          {t("mobile.customReport.combined.separate")}
        </HumText>
      </View>
      {items.map((item) => (
        <CombinedCard key={JSON.stringify(item)} {...props} item={item} />
      ))}
    </View>
  );
}

function CombinedCard({
  source,
  item,
  live,
  covered,
  timeZone,
  openable,
  onOpenOrder,
}: Omit<SectionProps, "items"> & { item: ReportCombination }) {
  const { read, retry } = useCombinedAnswer(source, item, live);
  const [opened, setOpened] = useState<string | null>(null);
  // Its records go away under a job's page, and come back where they were.
  const place = useRef(0);
  const open = (scope: string) => {
    place.current = 0;
    setOpened(scope);
  };
  const answer = read.kind === "ready" ? read.answer : null;
  const scopes = answer && combinedScopes(answer);
  const scope =
    scopes && !covered
      ? [scopes.all, ...scopes.groups, ...scopes.credit].find(
          ({ key }) => key === opened,
        )
      : undefined;
  return (
    <ReportCard title={combinedName(item, answer?.words ?? null)}>
      <CombinedStatus read={read} onRetry={retry} />
      {answer ? (
        <CombinedAnswer
          item={item}
          answer={answer}
          timeZone={timeZone}
          onOpen={open}
        />
      ) : null}
      {scope ? (
        <CombinedRecords
          scope={scope}
          place={place}
          openable={openable}
          onOpenOrder={onOpenOrder}
          onClose={() => setOpened(null)}
        />
      ) : null}
    </ReportCard>
  );
}

function CombinedStatus({
  read,
  onRetry,
}: {
  read: CombinedRead;
  onRetry: () => void;
}) {
  const { colors } = useShell();
  const busy =
    read.kind === "reading"
      ? t("mobile.customReport.combined.loading")
      : read.kind === "ready" && read.updating
        ? t("mobile.customReport.combined.updating")
        : null;
  return (
    <View
      style={
        busy || read.kind === "withheld" || read.kind === "failed"
          ? styles.body
          : undefined
      }
      accessibilityLiveRegion="polite"
    >
      {busy ? (
        <HumText type="body" color={colors.textSecondary}>
          {busy}
        </HumText>
      ) : null}
      {read.kind === "withheld" ? (
        <Note
          tone="neutral"
          icon="no-connection"
          body={t("mobile.customReport.combined.withheld")}
        />
      ) : null}
      {read.kind === "failed" ? (
        <Note
          tone="redline"
          icon="alert"
          body={t(`mobile.customReport.combined.problem.${read.problem}`)}
          action={
            read.problem === "failed" ? (
              <TextAction
                label={t("mobile.customReport.tryAgain")}
                onPress={onRetry}
              />
            ) : undefined
          }
        />
      ) : null}
    </View>
  );
}

function CombinedAnswer({
  item,
  answer,
  timeZone,
  onOpen,
}: {
  item: ReportCombination;
  answer: ReportCombinationAnswer;
  timeZone: string;
  onOpen: (scope: string) => void;
}) {
  const { figures, words, credit } = answer;
  const coverage = reportCoverageText(figures.coverage);
  const scopes = combinedScopes(answer);
  const grouped = words.group !== null && item.chart !== "headline";
  return (
    <>
      <Lines texts={combinedScopeTexts(item, answer, timeZone)} />
      {coverage ? (
        <View style={styles.body}>
          <Note tone="neutral" icon="info" body={coverage} />
        </View>
      ) : null}
      {figures.state === "available" && scopes ? (
        <>
          <Totals measures={words.measures} figures={figures.totals} />
          {grouped && scopes.groups.length > 0 ? (
            <ScopeRows scopes={scopes.groups} onOpen={onOpen} />
          ) : null}
          {grouped && scopes.groups.length === 0 ? (
            <Lines texts={[t("mobile.customReport.empty")]} />
          ) : null}
          <Lines texts={combinedCautions(words, figures)} />
          {credit ? (
            <>
              <Lines
                title={t("mobile.customReport.combined.credit.by", {
                  method: creditMethodText(credit.method),
                })}
                texts={[
                  t("mobile.customReport.combined.credit.covered", {
                    credited: credit.credited.toLocaleString(),
                    total: credit.work_orders.toLocaleString(),
                  }),
                  ...creditNotes(credit),
                ]}
              />
              <ScopeRows scopes={scopes.credit} onOpen={onOpen} />
            </>
          ) : null}
          <View style={styles.actions}>
            <TextAction
              label={scopes.all.label}
              spoken={t("mobile.customReport.records.showFor", {
                chart: combinedName(item, words),
              })}
              onPress={() => onOpen(scopes.all.key)}
            />
          </View>
        </>
      ) : null}
    </>
  );
}

function Lines({ title, texts }: { title?: string; texts: readonly string[] }) {
  const { colors } = useShell();
  return (
    <View style={title || texts.length > 0 ? styles.body : undefined}>
      {title ? (
        <HumText
          type="row-title"
          color={colors.textPrimary}
          accessibilityRole="header"
        >
          {title}
        </HumText>
      ) : null}
      {texts.map((text) => (
        <HumText key={text} type="body" color={colors.textSecondary}>
          {text}
        </HumText>
      ))}
    </View>
  );
}

function Totals({
  measures,
  figures,
}: {
  measures: readonly string[];
  figures: Extract<
    ReportCombinationAnswer["figures"],
    { state: "available" }
  >["totals"];
}) {
  const { colors } = useShell();
  return (
    <View style={styles.body}>
      {measures.map((measure, at) => {
        const figure = figures[at];
        if (!figure) return null;
        const amount = combinedFigureText(figure);
        const missing = missingText(figure);
        return (
          <View
            key={`${at}/${measure}`}
            accessible
            accessibilityRole="text"
            accessibilityLabel={spokenText(
              [measure, amount, missing].filter(Boolean).join(", "),
            )}
          >
            <HumText type="body" color={colors.textSecondary}>
              {measure}
            </HumText>
            <ReportFigure value={amount} />
            {missing ? (
              <HumText type="body" color={colors.textSecondary}>
                {missing}
              </HumText>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function ScopeRows({
  scopes,
  onOpen,
}: {
  scopes: readonly CombinedScope[];
  onOpen: (scope: string) => void;
}) {
  const [all, setAll] = useState(false);
  const first = scopes.slice(0, FIRST_ROWS);
  return (
    <View>
      {(all ? scopes : first).map(({ key, label, detail }) => (
        <InfoRow
          key={key}
          label={label}
          detail={detail}
          onPress={() => onOpen(key)}
        />
      ))}
      {scopes.length > first.length ? (
        <View style={styles.actions}>
          <TextAction
            label={
              all
                ? t("mobile.customReport.showFewer")
                : t("mobile.customReport.showAll", { count: scopes.length })
            }
            onPress={() => setAll(!all)}
          />
        </View>
      ) : null}
    </View>
  );
}

function CombinedRecords({
  scope,
  place,
  openable,
  onOpenOrder,
  onClose,
}: {
  scope: CombinedScope;
  /** How far down it was read. */
  place: { current: number };
  openable: ReadonlySet<string> | null;
  onOpenOrder: (id: string) => void;
  onClose: () => void;
}) {
  const holds = (id: string) => openable?.has(id) ?? false;
  const { assets, work_orders: orders } = scope;
  const foot = ({ count, rows }: CombinedRecordList, notHere: boolean) =>
    [
      ...(count > rows.length
        ? [
            t("mobile.customReport.combined.records.more", {
              count: count - rows.length,
            }),
          ]
        : []),
      ...(notHere ? [t("mobile.customReport.records.notHere")] : []),
    ].join(" ") || undefined;
  const none = <InfoRow plain label={t("mobile.customReport.records.none")} />;
  return (
    <FormSheet
      title={scope.title}
      dismiss={{ label: t("mobile.customReport.records.close") }}
      onClose={onClose}
      scrollY={place}
      androidSystemInsets
    >
      {assets ? (
        <Section
          title={t("mobile.customReport.combined.records.assets")}
          count={assets.count}
          foot={foot(assets, false)}
        >
          {assets.count === 0
            ? none
            : assets.rows.map(({ id, code, name }) => (
                <InfoRow key={id} plain label={name || code} detail={code} />
              ))}
        </Section>
      ) : null}
      <Section
        title={t("mobile.customReport.combined.records.workOrders")}
        count={orders.count}
        foot={foot(
          orders,
          orders.rows.some(({ id }) => !holds(id)),
        )}
      >
        {orders.count === 0
          ? none
          : orders.rows.map(({ id, code, name }) => (
              <InfoRow
                key={id}
                plain={!holds(id)}
                label={name || code}
                detail={code}
                onPress={holds(id) ? () => onOpenOrder(id) : undefined}
              />
            ))}
      </Section>
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.lg },
  head: { gap: spacing.sm },
  body: {
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: spacing.sm,
  },
});
