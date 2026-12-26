import {
  type BacklogChange,
  type BacklogChangeSection as BacklogJobs,
  type BacklogOrder,
  backlogCauseText,
  backlogChangeCopy,
  backlogChangeFacts,
  backlogChangeSections,
  backlogChangeText,
  backlogCopy,
  backlogFollowUpReply,
  backlogGapText,
  backlogOrderChangeText,
  backlogOrderFacts,
  backlogPlaceText,
  compareBacklog,
  MAX_BACKLOG_QUESTION_LENGTH,
  supportsBacklogCause,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Keyboard, View } from "react-native";
import { InfoRow, Section, SkeletonRows } from "../asset-types/ui";
import { Field, FieldGroup } from "../auth/ui";
import {
  LoadFailed,
  useComplianceStore,
} from "../pm-compliance/PmComplianceScreens";
import { usePad } from "../pms/PmPages";
import { ActionButton } from "../shell/action-button";
import { codeOf } from "../work-orders/model.ts";
import type { BacklogRange } from "./api.ts";
import type { BacklogChangeStore } from "./change-store.ts";

export function BacklogChangeSection({
  store,
  timeZone,
  online,
  covered,
  openable,
  onOpenOrder,
  onAskHum,
}: {
  store: BacklogChangeStore;
  timeZone: string;
  online: boolean;
  covered: boolean;
  openable: ReadonlySet<string> | null;
  onOpenOrder: (id: string) => void;
  /** Asks in the Ask Hum sheet, on the two dates shown, in place of the field here. */
  onAskHum?: (dates: BacklogRange) => void;
}) {
  useComplianceStore(store);
  const pad = usePad();
  useEffect(() => {
    if (online && !covered) void store.load();
  }, [store, online, covered]);
  const { saved, status } = store.read();
  const { view, work } = store.panel();
  if (status === "gone") return null;
  if (!saved) {
    if (!online) return null;
    return status === "failed" ? (
      <View style={pad}>
        <LoadFailed
          title={backlogChangeCopy.loadFailed}
          body={backlogCopy.errorBody}
          onRetry={() => void store.load()}
        />
      </View>
    ) : (
      <SkeletonRows rows={2} />
    );
  }

  const { before, after, insight } = saved.value;
  const compared =
    before.state === "available" ? compareBacklog(before, after) : null;
  const locked = !online || work === "busy";
  const lead =
    compared?.attribution.state === "complete"
      ? compared.attribution.places[0]
      : undefined;
  return (
    <>
      <Section
        title={backlogChangeCopy.title}
        foot={
          work === "failed" && view !== "ask"
            ? backlogChangeCopy.requestFailed
            : undefined
        }
      >
        {status === "failed" && online ? (
          <InfoRow
            label={backlogChangeCopy.loadFailed}
            detail={backlogCopy.refresh}
            onPress={() => void store.load()}
          />
        ) : null}
        {before.state === "unavailable" ? (
          <InfoRow plain label={backlogGapText(before, timeZone)} />
        ) : null}
        {compared && insight.offered ? (
          <InfoRow
            plain
            label={backlogChangeText(compared, timeZone)}
            detail={lead ? backlogPlaceText(lead) : undefined}
          />
        ) : null}
        {compared ? (
          <InfoRow
            label={
              view === "jobs"
                ? backlogChangeCopy.closeJobs
                : backlogChangeCopy.viewJobs
            }
            onPress={() => store.show(view === "jobs" ? null : "jobs")}
          />
        ) : null}
        {compared ? (
          <InfoRow
            label={
              view === "explain"
                ? backlogChangeCopy.closeExplain
                : backlogChangeCopy.explain
            }
            onPress={() => store.show(view === "explain" ? null : "explain")}
          />
        ) : null}
        {compared && view !== "priority" ? (
          <InfoRow
            label={backlogChangeCopy.byPriority}
            onPress={() => store.show("priority")}
          />
        ) : null}
        {compared && insight.ai && onAskHum ? (
          <InfoRow
            plain={!online}
            label={backlogChangeCopy.askHum}
            onPress={
              online
                ? () =>
                    onAskHum({ from: compared.before.as_of, to: after.as_of })
                : undefined
            }
          />
        ) : null}
        {compared && insight.ai && !onAskHum ? (
          <InfoRow
            label={
              view === "ask"
                ? backlogChangeCopy.closeAskHum
                : backlogChangeCopy.askHum
            }
            onPress={() => store.show(view === "ask" ? null : "ask")}
          />
        ) : null}
        {compared && insight.offered ? (
          <InfoRow
            plain={locked}
            label={backlogChangeCopy.dismiss}
            onPress={locked ? undefined : () => void store.dismiss()}
          />
        ) : null}
        {insight.ai ? (
          <InfoRow
            plain={locked}
            label={
              insight.hidden ? backlogChangeCopy.show : backlogChangeCopy.hide
            }
            onPress={
              locked ? undefined : () => void store.setHidden(!insight.hidden)
            }
          />
        ) : null}
      </Section>
      {compared && view === "explain" ? (
        <Section title={backlogChangeCopy.facts}>
          {backlogChangeFacts(compared, timeZone).map((fact) => (
            <InfoRow key={fact} plain label={fact} />
          ))}
        </Section>
      ) : null}
      {compared && view === "explain" ? (
        <Causes
          compared={compared}
          store={store}
          ai={insight.ai}
          locked={locked}
        />
      ) : null}
      {compared && insight.ai && view === "ask" && !onAskHum ? (
        <AskHum
          key={after.site_id}
          store={store}
          timeZone={timeZone}
          online={online}
          openable={openable}
          onOpenOrder={onOpenOrder}
        />
      ) : null}
      {compared && (view === "jobs" || view === "priority") ? (
        <Jobs
          compared={compared}
          sections={backlogChangeSections(compared, view, timeZone)}
          openable={openable}
          onOpenOrder={onOpenOrder}
        />
      ) : null}
    </>
  );
}

/** The jobs of a change in their groups. One not on this phone shows without a link. */
export function Jobs({
  compared,
  sections,
  openable,
  onOpenOrder,
}: {
  compared: BacklogChange;
  sections: BacklogJobs[];
  openable: ReadonlySet<string> | null;
  onOpenOrder: (id: string) => void;
}) {
  return (
    <>
      {sections.map((section) => (
        <Section key={section.key} title={section.title}>
          {section.orders.map((order) => {
            const opens = openable?.has(order.id) ?? false;
            return (
              <InfoRow
                key={order.id}
                plain={!opens}
                label={order.title}
                by={order.title_by}
                detail={jobDetail(compared, order)}
                onPress={opens ? () => onOpenOrder(order.id) : undefined}
              />
            );
          })}
        </Section>
      ))}
    </>
  );
}

function AskHum({
  store,
  timeZone,
  online,
  openable,
  onOpenOrder,
}: {
  store: BacklogChangeStore;
  timeZone: string;
  online: boolean;
  openable: ReadonlySet<string> | null;
  onOpenOrder: (id: string) => void;
}) {
  const pad = usePad();
  const [question, setQuestion] = useState("");
  const { followUp, work } = store.panel();
  const reply = followUp ? backlogFollowUpReply(followUp, timeZone) : null;
  const said =
    reply?.text ??
    (work === "failed" ? backlogChangeCopy.requestFailed : undefined);
  useEffect(() => {
    if (said) AccessibilityInfo.announceForAccessibility(said);
  }, [said]);
  const blocked = !online || !question.trim();
  const ask = () => {
    if (blocked || work === "busy") return;
    Keyboard.dismiss();
    void store.askFollowUp(question);
  };
  return (
    <>
      <View style={[pad, { gap: spacing.md }]}>
        <FieldGroup>
          <Field
            label={backlogChangeCopy.question}
            help={backlogChangeCopy.questionHelp}
            value={question}
            onChangeText={setQuestion}
            onSubmitEditing={ask}
            maxLength={MAX_BACKLOG_QUESTION_LENGTH}
            autoFocus={followUp === null}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="send"
          />
        </FieldGroup>
        <ActionButton
          label={backlogChangeCopy.ask}
          busy={work === "busy"}
          disabled={blocked}
          onPress={ask}
        />
      </View>
      {said ? (
        <Section>
          <InfoRow plain label={said} />
        </Section>
      ) : null}
      {followUp && reply ? (
        <Jobs
          compared={followUp.about}
          sections={reply.sections}
          openable={openable}
          onOpenOrder={onOpenOrder}
        />
      ) : null}
    </>
  );
}

function jobDetail(compared: BacklogChange, order: BacklogOrder): string {
  const note = backlogOrderChangeText(compared, order.id);
  return [
    codeOf(order),
    ...(note ? [note] : []),
    ...backlogOrderFacts(order),
  ].join(" · ");
}

function Causes({
  compared,
  store,
  ai,
  locked,
}: {
  compared: BacklogChange;
  store: BacklogChangeStore;
  ai: boolean;
  locked: boolean;
}) {
  const { causes } = store.panel();
  if (!ai && !causes) return null;
  const supported =
    causes?.state === "answered"
      ? causes.causes.filter((cause) => supportsBacklogCause(compared, cause))
      : [];
  return (
    <Section
      title={backlogChangeCopy.causes}
      foot={supported.length > 0 ? backlogChangeCopy.causesNote : undefined}
    >
      {supported.map((cause) => (
        <InfoRow
          key={cause.kind}
          plain
          label={backlogCauseText(compared, cause)}
        />
      ))}
      {causes && supported.length === 0 ? (
        <InfoRow
          plain
          label={
            causes.state === "ai_off"
              ? backlogChangeCopy.causesOff
              : causes.state === "unavailable"
                ? backlogChangeCopy.causesFailed
                : backlogChangeCopy.noCauses
          }
        />
      ) : null}
      {causes === null || causes.state === "unavailable" ? (
        <InfoRow
          plain={locked}
          label={backlogChangeCopy.findCauses}
          onPress={locked ? undefined : () => void store.findCauses()}
        />
      ) : null}
    </Section>
  );
}
