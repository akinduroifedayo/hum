import {
  type ChecklistStepFields,
  dayWithYear,
  isLinkedPlannedPart,
  type PlannedPart,
  PM_DEFAULT_SHARE,
  type PmIssuedInstruction,
  type PmSnapshot,
  type PmVersion,
  type PmVersionEntry,
  pmChecklistSections,
  pmInstructionState,
  pmPartLine,
  pmTolerance,
  urgencyLabels,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { type ReactNode, type Ref, useEffect, useRef, useState } from "react";
import {
  type HostInstance,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from "react-native";
import type { AskParts } from "../ask/AskHum";
import { InfoRow, Section, SkeletonRows } from "../asset-types/ui";
import type { Answer } from "../auth/api.ts";
import { Note, TextButton, useBackground } from "../auth/ui";
import { useBack } from "../shell/back-handler.ts";
import { SheetScrollView } from "../shell/DetentSheet";
import { useBottomInset } from "../shell/frame";
import { barShowsTitle } from "../shell/layout.ts";
import { LoadFailedNote } from "../shell/states";
import { HumText, LargeTitle, useShell } from "../shell/ui";
import { Banner, BarButton, ScreenBar } from "../sites/ui";
import type { PmDetail } from "./api.ts";
import {
  cachedNote,
  type RemoteStatus,
  type RemoteSubject,
  type RemoteView,
  readStatus,
  remoteView,
  versionByLine,
  versionRowLines,
} from "./contents.ts";
import { pmCopy } from "./copy.ts";
import {
  type MeterName,
  meterSettingRows,
  versionMeter,
} from "./meter-page.ts";
import { toleranceSource, toleranceText, workTypeText } from "./model.ts";
import { StepRow } from "./PmFacts";
import type { PhonePms } from "./PmsScreen";

/** A layer under a pushed page: still drawn, but out of reach and unread. */
export function Layer({
  covered,
  modal,
  children,
}: {
  covered: boolean;
  /** VoiceOver stays in it: nothing it was opened over can be read. */
  modal?: boolean;
  children: ReactNode;
}) {
  return (
    <View
      style={StyleSheet.absoluteFill}
      accessibilityViewIsModal={modal}
      pointerEvents={covered ? "none" : "auto"}
      accessibilityElementsHidden={covered}
      importantForAccessibility={covered ? "no-hide-descendants" : "auto"}
    >
      {children}
    </View>
  );
}

const swallowBack = () => {};

/**
 * A page pushed over the PM page or PM setup (board 06): Back names the page
 * underneath, and Android back steps back to it, one page at a time.
 */
export function PushedPage({
  title,
  titleRef,
  detail,
  back,
  done,
  trailing,
  underBar,
  hasField = false,
  scroll,
  scrollY,
  children,
}: {
  title: string;
  /** For moving screen reader focus to the title. */
  titleRef?: Ref<HostInstance>;
  detail?: string;
  /** For a page that goes to one of its rows. */
  scroll?: Ref<ScrollViewInstance>;
  /** How far down it is, and where it opens. */
  scrollY?: { current: number };
  /** iOS: scrolls a text field on the page clear of the keyboard. */
  hasField?: boolean;
  back: { label: string; onPress: () => void; disabled?: boolean };
  /** Setup pages: `Done` returns to the draft, as Back does. */
  done?: () => void;
  /** A control at the end of the bar, where there is no `done`. */
  trailing?: ReactNode;
  /** Stays under the bar while the page scrolls. */
  underBar?: ReactNode;
  children: ReactNode;
}) {
  const { colors, platform, fontScale } = useShell();
  const ios = platform === "ios";
  const bottomInset = useBottomInset();
  const background = useBackground();
  const titleInBar = !ios && barShowsTitle(platform, fontScale);
  useBack(back.disabled ? swallowBack : back.onPress);
  const [initialY] = useState(() => scrollY?.current ?? 0);
  return (
    <View
      accessibilityViewIsModal
      onAccessibilityEscape={back.onPress}
      style={[StyleSheet.absoluteFill, { backgroundColor: background }]}
    >
      <ScreenBar
        kind="screen"
        title={titleInBar ? title : null}
        titleRef={titleInBar ? titleRef : undefined}
        back={back}
        trailing={
          done ? (
            <BarButton
              label={pmCopy.done}
              strong
              link
              align="end"
              onPress={done}
            />
          ) : (
            trailing
          )
        }
      />
      {underBar}
      <SheetScrollView
        ref={scroll}
        automaticallyAdjustKeyboardInsets={hasField}
        keyboardShouldPersistTaps="handled"
        contentOffset={initialY ? { x: 0, y: initialY } : undefined}
        scrollEventThrottle={scrollY ? 16 : undefined}
        onScroll={
          scrollY
            ? (event) => {
                scrollY.current = event.nativeEvent.contentOffset.y;
              }
            : undefined
        }
        contentContainerStyle={[
          ios ? styles.iosBody : styles.androidBody,
          { paddingBottom: bottomInset + spacing["3xl"] },
        ]}
      >
        {titleInBar ? (
          detail ? (
            <View style={[styles.titleBlock, styles.margin]}>
              <HumText type="body" color={colors.textSecondary}>
                {detail}
              </HumText>
            </View>
          ) : null
        ) : (
          <View style={[styles.titleBlock, ios ? null : styles.margin]}>
            <LargeTitle
              kind="record"
              text={title}
              {...(titleRef ? { ref: titleRef } : {})}
            />
            {detail ? (
              <HumText type="body" color={colors.textSecondary}>
                {detail}
              </HumText>
            ) : null}
          </View>
        )}
        {children}
      </SheetScrollView>
    </View>
  );
}

/** Side padding for blocks that are not inset rows (Android rows run edge to edge). */
export function usePad() {
  const { platform } = useShell();
  return platform === "ios" ? null : styles.margin;
}

export function EmptyBlock({ title, body }: { title: string; body: string }) {
  const { colors } = useShell();
  const pad = usePad();
  return (
    <View style={[styles.empty, pad]}>
      <HumText type="body-large" color={colors.textPrimary}>
        {title}
      </HumText>
      <HumText type="body" color={colors.textSecondary}>
        {body}
      </HumText>
    </View>
  );
}

/**
 * A REST read the phone keeps in memory (versions, issued instructions,
 * templates are not synced): the kept copy at once, then a fresh one.
 */
export function useRemote<T>(
  data: Pick<PhonePms, "reads" | "online" | "onLost">,
  key: string,
  load: () => Promise<Answer<T, { error: string }>>,
  /** Reads again when it changes: a synced record the answer depends on. */
  since?: string,
): {
  view: RemoteView<T>;
  /** Reads again; null when that got no answer, or a newer read replaced it. */
  retry: () => Promise<T | null>;
  loaded: T | null;
} {
  const [status, setStatus] = useState<RemoteStatus>("loading");
  const loadNow = useRef(load);
  loadNow.current = load;
  const { reads, online, onLost } = data;
  const request = useRef(0);
  const run = useRef(async (): Promise<T | null> => null);
  run.current = async () => {
    const sequence = ++request.current;
    setStatus("loading");
    const answer = await loadNow.current();
    if (sequence !== request.current) return null;
    const next = readStatus(answer);
    if (answer.kind === "ok") reads.put(key, answer.value, new Date());
    if (next === "signed_out") {
      onLost(
        answer.kind === "refused" && answer.error.error === "session_ended"
          ? "session_ended"
          : "signed_out",
      );
      return null;
    }
    setStatus(next);
    return answer.kind === "ok" ? answer.value : null;
  };

  useEffect(() => {
    if (online && key) void run.current();
    return () => {
      request.current++;
    };
  }, [key, online, since]);

  const kept = reads.get<T>(key);
  return {
    view: remoteView(kept, status, online),
    retry: () => run.current(),
    loaded: kept?.value ?? null,
  };
}

/**
 * Every state of a REST read but `ready`: loading rows, the kept copy's
 * note, needs a connection, failed with retry, and access lost.
 */
export function RemoteState({
  view,
  subject,
  timeZone,
  retry,
  rows = 4,
}: {
  view: RemoteView<unknown>;
  subject: RemoteSubject;
  timeZone: string;
  retry: () => void;
  rows?: number;
}) {
  const { platform } = useShell();
  const pad = usePad();
  switch (view.kind) {
    case "ready":
      return null;
    case "loading":
      return <SkeletonRows rows={rows} />;
    case "cached": {
      const note = cachedNote(view, subject, timeZone);
      return (
        <View style={pad}>
          <Note
            tone="neutral"
            icon={view.offline ? "no-connection" : "alert"}
            title={note.title}
            body={note.body}
            action={
              view.offline ? undefined : (
                <TextButton
                  align="start"
                  label={pmCopy.tryAgain}
                  onPress={retry}
                />
              )
            }
          />
        </View>
      );
    }
    case "needs_connection":
      return (
        <Banner
          icon="no-connection"
          lead={pmCopy.needsConnectionTitle}
          body={pmCopy.needsConnectionBody}
          inset={platform === "ios"}
        />
      );
    case "failed":
      return (
        <View style={pad}>
          <LoadFailedNote
            title={pmCopy.loadFailedTitle}
            body={pmCopy.loadFailedBody}
            action={{ label: pmCopy.tryAgain, onPress: retry }}
          />
        </View>
      );
    case "gone":
      return (
        <View style={pad}>
          <Note
            tone="redline"
            icon="alert"
            body={subject === "stale" ? pmCopy.goneList : pmCopy.goneBody}
          />
        </View>
      );
  }
}

/** The value a view can show: ready, or an older copy under its note. */
export function shown<T>(view: RemoteView<T>): T | null {
  return view.kind === "ready" || view.kind === "cached" ? view.value : null;
}

function ChecklistRows({ steps }: { steps: readonly ChecklistStepFields[] }) {
  const sections = pmChecklistSections(steps);
  if (sections.length === 0)
    return (
      <Section title={pmCopy.checklist}>
        <InfoRow label={pmCopy.noChecklist} plain />
      </Section>
    );
  return (
    <>
      {sections.map((section, at) => (
        <Section
          key={section.name}
          title={
            section.name ||
            (sections.length > 1 || at > 0
              ? pmCopy.noSection
              : pmCopy.checklist)
          }
          count={section.steps.length}
        >
          {section.steps.map(({ index, step }) => (
            <StepRow key={index} number={index + 1} step={step} />
          ))}
        </Section>
      ))}
    </>
  );
}

function PartRows({ parts }: { parts: readonly PlannedPart[] }) {
  return (
    <Section title={pmCopy.parts} count={parts.length || undefined}>
      {parts.length === 0 ? (
        <InfoRow label={pmCopy.noParts} plain />
      ) : (
        parts
          .map((part, at) => ({ part, id: String(at) }))
          .map(({ part, id }) => (
            <InfoRow
              key={id}
              label={part.name}
              detail={
                isLinkedPlannedPart(part)
                  ? [
                      pmCopy.quantityLine(String(part.quantity)),
                      part.stock_unit,
                      part.part_code,
                    ].join(" · ")
                  : pmCopy.quantityLine(String(part.quantity))
              }
              spoken={pmPartLine(part)}
              plain
            />
          ))
      )}
    </Section>
  );
}

/** Issued instructions as plain rows: the exact version each order is given. */
function IssuedRows({
  instructions,
  empty,
}: {
  instructions: readonly PmIssuedInstruction[];
  empty: string;
}) {
  return (
    <Section
      title={pmCopy.instructions}
      count={instructions.length || undefined}
    >
      {instructions.length === 0 ? (
        <InfoRow label={empty} plain />
      ) : (
        instructions.map((item) => (
          <InfoRow
            key={item.document_id}
            label={item.title}
            detail={pmInstructionState(item)}
            plain
          />
        ))
      )}
    </Section>
  );
}

function ScheduleRows({
  snapshot,
  meter,
  data,
}: {
  snapshot: PmSnapshot;
  meter: MeterName | null;
  data: Pick<PhonePms, "subTypes" | "crews" | "facts">;
}) {
  const meterRows = meterSettingRows(snapshot, { meter, cycleStart: null });
  const subType = data.subTypes.find((s) => s.id === snapshot.sub_type_id);
  const crew = data.crews.find((c) => c.id === snapshot.default_crew_id);
  const tolerance = pmTolerance(
    snapshot,
    data.facts.siteShare ?? PM_DEFAULT_SHARE,
  );
  return (
    <Section title={pmCopy.scheduleAndDefaults}>
      <InfoRow label={pmCopy.titleLabel} value={snapshot.title} plain />
      {meterRows ? (
        meterRows.top.map((row) => (
          <InfoRow key={row.label} label={row.label} value={row.value} plain />
        ))
      ) : snapshot.interval_days !== null ? (
        <InfoRow
          label={pmCopy.interval}
          value={pmCopy.every(snapshot.interval_days)}
          plain
        />
      ) : null}
      <InfoRow
        label={pmCopy.mode}
        value={snapshot.mode === "fixed" ? pmCopy.fixed : pmCopy.floating}
        plain
      />
      {meterRows ? (
        meterRows.rest.map((row) => (
          <InfoRow key={row.label} label={row.label} value={row.value} plain />
        ))
      ) : snapshot.start_on !== null && snapshot.lead_days !== null ? (
        <>
          <InfoRow
            label={pmCopy.startDate}
            value={dayWithYear(snapshot.start_on)}
            plain
          />
          <InfoRow
            label={pmCopy.leadDays}
            value={pmCopy.days(snapshot.lead_days)}
            plain
          />
        </>
      ) : null}
      <InfoRow
        label={pmCopy.tolerance}
        value={toleranceText(tolerance, snapshot.interval_days !== null)}
        detail={toleranceSource(tolerance)}
        plain
      />
      <InfoRow
        label={pmCopy.workType}
        value={workTypeText(subType?.name ?? null)}
        plain
      />
      <InfoRow
        label={pmCopy.urgency}
        value={urgencyLabels[snapshot.urgency]}
        plain
      />
      <InfoRow
        label={pmCopy.estimatedHours}
        value={
          snapshot.estimated_hours === null
            ? pmCopy.none
            : pmCopy.hours(snapshot.estimated_hours)
        }
        plain
      />
      <InfoRow
        label={pmCopy.defaultCrew}
        value={crew?.name ?? pmCopy.none}
        plain
      />
    </Section>
  );
}

export type ContentsKind = "checklist" | "instructions" | "parts";

export function ContentsPage({
  data,
  pmId,
  kind,
  steps,
  parts,
  back,
  ask,
}: {
  data: PhonePms;
  pmId: string;
  kind: ContentsKind;
  steps: readonly ChecklistStepFields[];
  parts: readonly PlannedPart[];
  back: { label: string; onPress: () => void };
  ask?: AskParts | null;
}) {
  if (kind === "instructions")
    return <IssuedPage data={data} pmId={pmId} back={back} ask={ask} />;
  return (
    <PushedPage
      title={kind === "checklist" ? pmCopy.checklist : pmCopy.parts}
      back={back}
      trailing={ask?.trigger(true)}
      underBar={ask?.strip}
    >
      {kind === "checklist" ? (
        <ChecklistRows steps={steps} />
      ) : (
        <PartRows parts={parts} />
      )}
    </PushedPage>
  );
}

function IssuedPage({
  data,
  pmId,
  back,
  ask,
}: {
  data: PhonePms;
  pmId: string;
  back: { label: string; onPress: () => void };
  ask: AskParts | null | undefined;
}) {
  const { view, retry } = useRemote<PmDetail>(data, `detail:${pmId}`, () =>
    data.api.detail(pmId),
  );
  const detail = shown(view);
  return (
    <PushedPage
      title={pmCopy.instructions}
      back={back}
      trailing={ask?.trigger(true)}
      underBar={ask?.strip}
    >
      <RemoteState
        view={view}
        subject="instructions"
        timeZone={data.timeZone}
        retry={retry}
        rows={3}
      />
      {detail ? (
        <IssuedRows
          instructions={detail.instructions}
          empty={pmCopy.issuedNone}
        />
      ) : null}
    </PushedPage>
  );
}

export function VersionHistoryPage({
  data,
  pmId,
  back,
  ask,
  onOpen,
}: {
  data: PhonePms;
  pmId: string;
  back: { label: string; onPress: () => void };
  ask?: AskParts | null;
  onOpen: (number: number) => void;
}) {
  const { view, retry } = useRemote<PmVersionEntry[]>(
    data,
    `versions:${pmId}`,
    () => data.api.versions(pmId),
  );
  const versions = shown(view);
  const newest = versions?.[0]?.number;
  return (
    <PushedPage
      title={pmCopy.versionHistory}
      back={back}
      trailing={ask?.trigger(true)}
      underBar={ask?.strip}
    >
      <RemoteState
        view={view}
        subject="history"
        timeZone={data.timeZone}
        retry={retry}
      />
      {versions && versions.length === 0 ? (
        <EmptyBlock
          title={pmCopy.noVersionsTitle}
          body={pmCopy.noVersionsBody}
        />
      ) : versions ? (
        <Section
          foldable
          title={pmCopy.versionHistory}
          count={versions.length}
          foot={`${pmCopy.historyAsideTitle}. ${pmCopy.historyAsideBody}`}
        >
          {versions.map((v) => (
            <InfoRow
              key={v.id}
              label={
                v.number === newest
                  ? pmCopy.versionCurrent(v.number)
                  : pmCopy.version(v.number)
              }
              detail={versionRowLines(v, data.timeZone)}
              onPress={() => onOpen(v.number)}
            />
          ))}
        </Section>
      ) : null}
    </PushedPage>
  );
}

/** One version's read-only snapshot; also what a work order's version link opens. */
export function VersionPage({
  data,
  pmId,
  number,
  back,
  ask,
}: {
  data: Pick<
    PhonePms,
    | "api"
    | "reads"
    | "online"
    | "onLost"
    | "timeZone"
    | "subTypes"
    | "crews"
    | "facts"
  >;
  pmId: string;
  number: number;
  back: { label: string; onPress: () => void };
  ask?: AskParts | null;
}) {
  const { view, retry } = useRemote<PmVersion>(
    data,
    `version:${pmId}:${number}`,
    () => data.api.version(pmId, number),
  );
  const version = shown(view);
  return (
    <PushedPage
      title={pmCopy.version(number)}
      detail={version ? versionByLine(version, data.timeZone) : undefined}
      back={back}
      trailing={ask?.trigger(true)}
      underBar={ask?.strip}
    >
      <RemoteState
        view={view}
        subject="version"
        timeZone={data.timeZone}
        retry={retry}
        rows={8}
      />
      {version ? (
        <>
          <ScheduleRows
            snapshot={version.snapshot}
            meter={versionMeter(
              version.snapshot.meter_id,
              data.reads.get<PmDetail>(`detail:${pmId}`)?.value.pm.meter,
              data.facts.meters,
            )}
            data={data}
          />
          <ChecklistRows steps={version.snapshot.checklist} />
          <IssuedRows
            instructions={version.snapshot.instructions}
            empty={pmCopy.issuedNone}
          />
          <PartRows parts={version.snapshot.parts} />
        </>
      ) : null}
    </PushedPage>
  );
}

const styles = StyleSheet.create({
  iosBody: { paddingHorizontal: spacing.lg, gap: spacing.lg },
  androidBody: { paddingTop: spacing.sm, gap: spacing.md },
  titleBlock: { gap: spacing.unit },
  margin: { marginHorizontal: spacing.lg },
  empty: { gap: spacing.unit, paddingVertical: spacing.lg },
});
