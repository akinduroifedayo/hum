import { t } from "@hum/i18n/web";
import {
  CHECKLIST_FROZEN_LINE,
  type ChecklistFollowUp,
  type ChecklistResultInput,
  type ChecklistStep,
  type ChecklistStepFields,
  type ChecklistTemplate,
  checklistStepKindLabels,
  checklistStepKinds,
  type FindingResponseInput,
  findingAnswers,
  findingWords,
  followUpFor,
  isLocked,
  linkableWork,
  orderedSteps,
  outsideLimitsLine,
  recheckWords,
  templateNameProblem,
  type WorkOrder,
} from "@hum/session";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Checkbox } from "@/checkbox.tsx";
import { Menu, MenuItem, MenuTrigger } from "@/menu.tsx";
import { RadioChoice, RadioDot, RadioGroup } from "@/radio.tsx";
import { Select } from "@/select.tsx";
import { checklistCopy as words } from "../checklist-copy.ts";
import {
  type ChecklistRecord,
  checklistAnchor,
  checklistRefusal,
  checklistSections,
  checklistSummary,
  checkStepDraft,
  draftOfStep,
  kindIcons,
  landInspection,
  type OrderWalk,
  offeredTemplates,
  orderAfterAdd,
  type ResultLine,
  refusalRereads,
  refusedField,
  resultOfDraft,
  type StepDraft,
  type StepDraftField,
  type StepRow,
  sectionNames,
  stateOf,
  stepAnchor,
  stepChanges,
  stepDraftChanged,
} from "../checklist-model.ts";
import { stepToAnswer, type Weight } from "../record-page-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { SectionLoadFailed, TryAgain } from "../shell/States.tsx";
import { statesCopy } from "../states-copy.ts";
import { useUnsavedDraft } from "../unsaved-draft.ts";
import type {
  WorkOrdersApi,
  WorkOrdersFailure,
  WorkOrdersResult,
} from "../work-orders-api.ts";
import { codeOf, refusalText } from "../work-orders-model.ts";
import { type AnswerProblem, FindingDialog } from "./FindingDialog.tsx";
import { useFocusBack } from "./finding-answer.ts";
import { OrderStatePill } from "./OrderApproval.tsx";
import { Recheck } from "./Recheck.tsx";
import type { ChecklistHandle } from "./useChecklist.ts";

type Editing = { kind: "step"; id: string } | { kind: "new" } | null;
type TemplatePanel = "save" | "use" | null;

/** A step whose kind changed takes a new answer. */
const answerKey = (step: ChecklistStep) => `${step.id} ${step.kind}`;

/**
 * The work order's checklist (#171; DESIGN "Checklists (#148)", "Quiet Flow
 * states"). Everyone who reads the work order sees the record: steps by
 * section, results, counts, the sign-off and linked follow-ups. A Planner
 * (Hum's `may.build`) adds and edits one step at a time in place, saves the
 * checklist as a site template and applies templates. The web never queues:
 * offline, an open form keeps its input and Save step waits.
 */
export function ChecklistSection({
  order,
  api,
  siteId,
  siteName,
  timeZone,
  online,
  checklist,
  orders,
  siteOrders,
  missingShown,
  readOnly,
  onOpenOrder,
  onFollowUp,
  nameOf,
  assetCode,
  walk,
  mayRaise,
  maySaveTemplate,
  onRefused,
  notify,
  templateWeight = "primary",
}: {
  order: WorkOrder;
  api: WorkOrdersApi;
  siteId: string;
  siteName: string;
  timeZone: string;
  online: boolean;
  checklist: ChecklistHandle;
  walk?: OrderWalk | null;
  /** Work orders raised from its steps or linked to its findings. */
  orders: readonly WorkOrder[];
  /** Every work order here the person can open, to link a finding to. */
  siteOrders: readonly WorkOrder[];
  missingShown: boolean;
  /** Pause authoring while close-out is open. */
  readOnly: boolean;
  onOpenOrder: (id: string) => void;
  onFollowUp: (draft: ChecklistFollowUp) => void;
  nameOf: (personId: string) => string | null | undefined;
  assetCode: string | null;
  mayRaise: boolean;
  maySaveTemplate: boolean;
  /** Reads the page again: Hum refused what it offered. */
  onRefused: () => void;
  notify: (message: string, done?: boolean) => void;
  templateWeight?: Weight;
}) {
  const base = useId();
  const { load } = checklist;
  const record =
    load.kind === "loaded"
      ? load.record
      : load.kind === "failed"
        ? load.record
        : null;
  useEffect(() => {
    if (record) {
      const frame = requestAnimationFrame(() => landInspection(order.id));
      return () => cancelAnimationFrame(frame);
    }
  }, [order.id, record]);
  const [editing, setEditing] = useState<Editing>(null);
  const [openPanel, setPanel] = useState<TemplatePanel>(null);
  const [announcement, setAnnouncement] = useState("");
  const [finding, setFinding] = useState<{
    kind: FindingResponseInput["kind"];
    stepId: string;
    resultId: string;
  } | null>(null);
  // Its button may be gone: answered, no connection, or no longer theirs.
  useFocusBack(finding?.stepId ?? null, (id) => {
    const step = document.getElementById(stepAnchor(id));
    if (!step?.contains(document.activeElement)) step?.focus();
  });
  const [answering, setAnswering] = useState<string | null>(null);
  // Kept here, so opening an editor or a template never drops a typed answer.
  const [answers, setAnswers] = useState<Readonly<Record<string, string>>>({});
  const type = (step: ChecklistStep, text: string) =>
    setAnswers((was) => ({ ...was, [answerKey(step)]: text }));
  const unlocked = !isLocked(order.status);
  const state = record && stateOf(record);
  const recordResults =
    record?.may.record === true && unlocked && state?.signoff === null;
  const stepStates = new Map(
    (state?.sections ?? []).flatMap((section) =>
      section.steps.map((step) => [step.step.id, step] as const),
    ),
  );
  useUnsavedDraft(
    "record",
    recordResults &&
      [...stepStates.values()].some(
        ({ step, counted }) => !counted && answers[answerKey(step)],
      ),
  );
  const addRef = useRef<HTMLButtonElement>(null);

  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [signoffId] = useState(() => crypto.randomUUID());

  const headingId = `${base}-heading`;

  if (!record || !state) {
    if (load.kind === "loading" && online)
      return (
        <section className="cl-section" aria-labelledby={headingId} aria-busy>
          <h2 id={headingId} className="hum-type-title-section">
            {words.heading}
          </h2>
          <p className="cl-meta" role="status">
            {words.loading}
          </p>
          <span className="hum-skeleton cl-skeleton" aria-hidden="true" />
          <span className="hum-skeleton cl-skeleton" aria-hidden="true" />
        </section>
      );
    return (
      <section className="cl-section" aria-labelledby={headingId}>
        <h2 id={headingId} className="hum-type-title-section">
          {words.heading}
        </h2>
        <SectionLoadFailed
          title={words.loadFailedTitle}
          body={statesCopy.serverBody}
          offlineBody={words.loadOfflineBody}
          offline={!online}
          onRetry={checklist.reload}
        />
      </section>
    );
  }

  const build = record.may.build && unlocked;
  const canWrite = online && load.kind === "loaded";
  const authoringAvailable = canWrite && !readOnly && !pending;
  const canSaveTemplate = maySaveTemplate && authoringAvailable;
  const canManage = build && authoringAvailable && state.signoff === null;
  const panel = state.signoff && openPanel === "use" ? null : openPanel;
  // Nothing to show someone who can't build an empty checklist.
  if (state.total === 0 && !build && load.kind === "loaded") return null;
  const summary = checklistSummary(state, timeZone);
  const sections = checklistSections(state, {
    timeZone,
    followUps: orders,
    missingShown,
    findings: record.findings,
    finished: order.status === "complete" || order.status === "closed",
    nameOf,
  });
  const frozen = state.started;
  const lastSection = orderedSteps(record.steps).at(-1)?.section ?? "";
  const sectionsList = sectionNames(record.steps);
  const stepById = new Map(record.steps.map((s) => [s.id, s]));
  const announce = (text: string) => setAnnouncement(text);
  const editorOpen =
    build &&
    state.signoff === null &&
    (editing?.kind === "new" ||
      (editing?.kind === "step" && !frozen && stepById.has(editing.id)));

  const canRun = recordResults && !editorOpen && panel === null;
  const firstMissing =
    canRun && state.total > 1 && state.first_missing_step_id
      ? stepStates.get(state.first_missing_step_id)
      : null;
  const answered = stepToAnswer(
    sections.flatMap((section) => section.steps),
    answering,
  );

  const focusRow = (id: string) =>
    requestAnimationFrame(() =>
      document.getElementById(stepAnchor(id))?.focus(),
    );

  const write = async (
    send: () => Promise<WorkOrdersResult<ChecklistRecord>>,
  ) => {
    if (!canWrite || pending) return false;
    setPending(true);
    setProblem(null);
    const result = await send();
    setPending(false);
    if (!result.ok) {
      setProblem(failureText(result.error, order));
      if (
        refusalRereads(result.error) ||
        result.error.error === "checklist_result_invalid"
      )
        checklist.reload();
      return false;
    }
    checklist.settle(result);
    return true;
  };

  const remove = async (row: StepRow) => {
    if (!(await write(() => api.removeChecklistStep(order.id, row.id)))) return;
    announce(words.removed(row.number));
    requestAnimationFrame(() => addRef.current?.focus());
  };

  const signOff = async () => {
    if (await write(() => api.signOffChecklist(order.id, signoffId))) {
      notify(words.signedOffToast, true);
    }
  };

  const reorder = async (id: string, otherId: string) => {
    const ids = orderedSteps(record.steps).map((step) => step.id);
    const from = ids.indexOf(id);
    const to = ids.indexOf(otherId);
    if (from === -1 || to === -1) return;
    ids[from] = otherId;
    ids[to] = id;
    if (await write(() => api.orderChecklist(order.id, ids))) focusRow(id);
  };

  const rowView = (
    row: StepRow,
    earlier: StepRow | undefined,
    later: StepRow | undefined,
  ) => {
    const step = stepById.get(row.id);
    const stop = step?.checkpoint_id
      ? walk?.get(step.checkpoint_id)
      : undefined;
    const stepState = stepStates.get(row.id);
    const abnormal = record.findings.find(
      (f) => f.step_id === row.id && f.kind === "reading",
    );
    const original = record.results.find((r) => r.id === abnormal?.id);
    const toAnswer = mayRaise ? row.answers : null;
    const followUp =
      stepState && row.unanswered && mayRaise
        ? followUpFor(order, assetCode, stepState)
        : null;
    return editing?.kind === "step" &&
      editing.id === row.id &&
      !frozen &&
      build &&
      state.signoff === null ? (
      <StepEditor
        key={row.id}
        number={row.number}
        step={step ?? null}
        section={lastSection}
        sections={sectionsList}
        online={canManage && !frozen}
        onCancel={() => {
          setEditing(null);
          focusRow(row.id);
        }}
        onSave={async (fields) => {
          if (!step) return null;
          const changes = stepChanges(step, fields);
          if (Object.keys(changes).length === 0) {
            setEditing(null);
            focusRow(row.id);
            return null;
          }
          const result = await api.editChecklistStep(order.id, row.id, changes);
          checklist.settle(result);
          if (!result.ok) {
            if (refusalRereads(result.error)) checklist.reload();
            return result.error;
          }
          setEditing(null);
          announce(words.saved(row.number));
          focusRow(row.id);
          return null;
        }}
        announce={announce}
      />
    ) : (
      <StepRowView
        key={row.id}
        row={abnormal ? { ...row, finding: [], followUps: [] } : row}
        checkpoint={
          stop
            ? [
                t("web.routes.orderCheckpoint", { number: stop.position }),
                stop.name,
                stop.code,
              ]
                .filter(Boolean)
                .join(" · ")
            : null
        }
        actions={canManage && !frozen && !editorOpen && panel === null}
        onEdit={() => setEditing({ kind: "step", id: row.id })}
        onRemove={() => void remove(row)}
        onMoveEarlier={
          earlier ? () => void reorder(row.id, earlier.id) : undefined
        }
        onMoveLater={later ? () => void reorder(row.id, later.id) : undefined}
        onOpenOrder={onOpenOrder}
        onFocus={canRun ? () => setAnswering(row.id) : undefined}
      >
        {canRun && step && !row.result ? (
          <ResultEntry
            key={step.kind}
            step={step}
            number={row.number}
            draft={answers[answerKey(step)] ?? ""}
            onDraft={(text) => type(step, text)}
            disabled={!canWrite || pending}
            onOpen={
              row.id !== answered
                ? () => {
                    setAnswering(row.id);
                    requestAnimationFrame(() =>
                      document
                        .getElementById(stepAnchor(row.id))
                        ?.querySelector<HTMLElement>(
                          ".cl-entry :is(input, textarea), .cl-detents button",
                        )
                        ?.focus(),
                    );
                  }
                : undefined
            }
            onRecord={async (input) => {
              if (
                await write(() => api.recordChecklistResult(order.id, input))
              ) {
                type(step, "");
                focusRow(row.id);
              }
            }}
          />
        ) : null}
        {abnormal && step && original?.value.kind === "reading" ? (
          <Recheck
            finding={abnormal}
            step={step}
            number={row.number}
            value={original.value.reading}
            nameOf={nameOf}
            orders={siteOrders}
            zone={timeZone}
            open={onOpenOrder}
            may={record.may}
            online={canWrite && !pending && !readOnly}
            send={async (input) => {
              const result = await api.recheckFinding(
                order.id,
                abnormal.id,
                input,
              );
              if (result.ok) {
                checklist.settle(result);
                return null;
              }
              const error = result.error.error;
              if (error === "no_connection" || error === "server_error")
                return "lost";
              checklist.reload();
              if (error === "checklist_finding_decided") {
                notify(recheckWords.race);
                return recheckWords.race;
              }
              return failureText(result.error, order);
            }}
          />
        ) : null}
        {(followUp || toAnswer) &&
        canWrite &&
        !pending &&
        !editorOpen &&
        panel === null ? (
          <div className="cl-follow cl-follow-prompt">
            {followUp ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                aria-describedby={`${stepAnchor(row.id)}-name`}
                onClick={() => onFollowUp(followUp)}
              >
                {words.raiseFollowUp}
              </button>
            ) : null}
            {toAnswer
              ? findingAnswers(toAnswer.kind).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    aria-describedby={`${stepAnchor(row.id)}-name`}
                    onClick={() =>
                      setFinding({
                        kind,
                        stepId: row.id,
                        resultId: toAnswer.id,
                      })
                    }
                  >
                    {kind === "link"
                      ? findingWords.link
                      : findingWords.noAction}
                  </button>
                ))
              : null}
            {followUp ? <span className="cl-meta">{followUp.line}</span> : null}
          </div>
        ) : null}
      </StepRowView>
    );
  };

  const answer = async (
    input: FindingResponseInput & { id: string },
  ): Promise<AnswerProblem | null> => {
    if (!finding) return null;
    const result = await api.answerChecklistFinding(
      order.id,
      finding.resultId,
      input,
    );
    if (!result.ok) {
      const { error } = result.error;
      if (error === "no_connection" || error === "server_error") {
        // Hum may have saved it: the checklist says, once it can be read.
        checklist.reload();
        return { text: findingWords.replyLost, lost: true };
      }
      onRefused();
      return {
        text:
          error === "role_refused" || error === "work_order_not_assigned"
            ? findingWords.mayNotAnswer
            : failureText(result.error, order),
        workGone: error === "checklist_finding_work_missing",
      };
    }
    checklist.settle(result);
    findingSaved(input.kind);
    return null;
  };
  const findingSaved = (kind: FindingResponseInput["kind"]) => {
    setFinding(null);
    notify(
      kind === "link" ? findingWords.linkSaved : findingWords.reasonSaved,
      true,
    );
  };
  const findingRow =
    finding &&
    sections.flatMap((s) => s.steps).find((s) => s.id === finding.stepId);

  return (
    <section
      id={checklistAnchor(order.id)}
      className={`cl-section${pending ? " is-busy" : ""}`}
      aria-labelledby={headingId}
      tabIndex={-1}
    >
      <div className="cl-head">
        <div className="cl-head-text">
          <h2 id={headingId} className="hum-type-title-section">
            {words.heading}
          </h2>
          {state.total > 0 ? <p className="cl-meta">{summary.count}</p> : null}
        </div>
        {firstMissing ? (
          <button
            className="hum-btn hum-btn--secondary"
            type="button"
            onClick={() => focusRow(firstMissing.step.id)}
          >
            {words.goToStep(firstMissing.number)}
            <Icon id="chevron-down" size={14} />
          </button>
        ) : null}
        {(canManage || (canSaveTemplate && state.total > 0)) &&
        !editorOpen &&
        panel === null ? (
          <MenuTrigger>
            {canManage ? (
              <button
                ref={addRef}
                type="button"
                className="hum-btn hum-btn--secondary"
              >
                <Icon id="plus" size={14} />
                {words.addStep}
              </button>
            ) : (
              <button
                type="button"
                className="nq-icon-button"
                aria-label={t("web.orderPage.checklistActions")}
              >
                <Icon id="more" size={18} />
              </button>
            )}
            <Menu
              aria-label={t("web.orderPage.checklistActions")}
              placement="bottom end"
            >
              {canManage ? (
                <MenuItem onAction={() => setEditing({ kind: "new" })}>
                  {t("web.orderPage.newStep")}
                </MenuItem>
              ) : null}
              {canManage ? (
                <MenuItem onAction={() => setPanel("use")}>
                  {words.useTemplate}
                </MenuItem>
              ) : null}
              {canSaveTemplate && state.total > 0 ? (
                <MenuItem onAction={() => setPanel("save")}>
                  {words.saveTemplate}
                </MenuItem>
              ) : null}
            </Menu>
          </MenuTrigger>
        ) : null}
      </div>

      {finding && findingRow ? (
        <FindingDialog
          key={finding.resultId + finding.kind}
          kind={finding.kind}
          number={findingRow.number}
          work={linkableWork(
            siteOrders,
            order,
            order.asset_id ??
              record.checkpoints.find(
                (c) => c.id === stepById.get(finding.stepId)?.checkpoint_id,
              )?.asset_id ??
              null,
          ).filter(
            (o) =>
              !record.findings
                .find((f) => f.step_id === finding.stepId)
                ?.repairs?.some((r) => r.id === o.id),
          )}
          online={online}
          mayAnswer={mayRaise}
          now={
            record.findings.find((f) => f.step_id === finding.stepId) ?? {
              decision: null,
              work_order_id: null,
              answer_id: null,
            }
          }
          answered={findingRow.answers === null}
          onSend={answer}
          onSaved={() => findingSaved(finding.kind)}
          onClose={() => setFinding(null)}
        />
      ) : null}
      {load.kind === "failed" ? (
        <div className="wo-note" role="status">
          <Icon id="alert" size={16} />
          <p>{words.failed}</p>
          {online ? <TryAgain onClick={checklist.reload} /> : null}
        </div>
      ) : null}
      {problem ? (
        <p className="co-error" role="alert">
          {problem}
        </p>
      ) : null}
      {summary.signedOff ? (
        <p className="cl-line">
          <Icon id="status-complete" size={16} />
          {summary.signedOff}
        </p>
      ) : null}

      {maySaveTemplate && panel === "save" ? (
        <SaveTemplate
          api={api}
          order={order}
          online={canSaveTemplate}
          onDone={(template) => {
            setPanel(null);
            if (template) notify(words.templateSaved(template.name), true);
          }}
        />
      ) : null}
      {build && panel === "use" ? (
        <UseTemplate
          api={api}
          order={order}
          siteId={siteId}
          siteName={siteName}
          online={canManage}
          weight={templateWeight}
          onApplied={(result, template) => {
            checklist.settle(result);
            if (result.ok) {
              setPanel(null);
              notify(words.applied(template.name, template.steps.length), true);
            } else if (refusalRereads(result.error)) {
              checklist.reload();
            }
          }}
          onCancel={() => setPanel(null)}
        />
      ) : null}

      {state.total === 0 && editing?.kind !== "new" ? (
        <p className="cl-meta">{words.empty}</p>
      ) : null}

      {sections.map((section) => (
        <div key={section.key} className="cl-group">
          {section.heading !== null || sections.length > 1 ? (
            <h3 className="cl-group-head">
              <span className="cl-group-name">
                {section.heading ?? words.noSection}
              </span>
              {section.steps.length > 1 && sections.length > 1 ? (
                <span className="cl-meta">{section.count}</span>
              ) : null}
            </h3>
          ) : null}
          <ol className="cl-steps">
            {section.steps.map((row, index) =>
              rowView(row, section.steps[index - 1], section.steps[index + 1]),
            )}
          </ol>
        </div>
      ))}

      {build && state.signoff === null && editing?.kind === "new" ? (
        <ol className="cl-steps">
          <StepEditor
            number={state.total + 1}
            step={null}
            section={lastSection}
            sections={sectionsList}
            online={canManage}
            onCancel={() => {
              setEditing(null);
              requestAnimationFrame(() => addRef.current?.focus());
            }}
            onSave={async (fields) => {
              const result = await api.addChecklistStep(order.id, fields);
              if (!result.ok) {
                if (refusalRereads(result.error)) checklist.reload();
                return result.error;
              }
              let answer: WorkOrdersResult<ChecklistRecord> = result;
              const unseen = result.value.steps.filter(
                (s) => !stepById.has(s.id),
              );
              const added = unseen.length === 1 ? unseen[0] : undefined;
              // A step for an earlier section goes to that section's end.
              const order2 =
                added && !result.value.results.length
                  ? orderAfterAdd(result.value.steps, added)
                  : null;
              if (order2) {
                const ordered = await api.orderChecklist(order.id, order2);
                if (ordered.ok) answer = ordered;
                else {
                  setProblem(words.addedOutOfOrder);
                }
              }
              checklist.settle(answer);
              setEditing(null);
              const number = answer.ok
                ? (stateOf(answer.value)
                    .sections.flatMap((s) => s.steps)
                    .find((s) => s.step.id === added?.id)?.number ??
                  state.total + 1)
                : state.total + 1;
              announce(words.added(number));
              if (added) focusRow(added.id);
              return null;
            }}
            announce={announce}
          />
        </ol>
      ) : null}

      {build && frozen && state.signoff === null ? (
        <p className="cl-meta">{CHECKLIST_FROZEN_LINE}</p>
      ) : null}

      {canRun && record.may.sign ? (
        <div className="cl-signoff">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={!canWrite || pending}
            onClick={() => void signOff()}
            aria-describedby={`${base}-signoff`}
          >
            {words.signOff}
          </button>
          <p id={`${base}-signoff`} className="cl-meta">
            {words.signOffHelp}
          </p>
        </div>
      ) : null}

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
    </section>
  );
}

function failureText(failure: WorkOrdersFailure, order: WorkOrder): string {
  return checklistRefusal(failure) ?? refusalText(failure, codeOf(order), null);
}

function ResultText({ line }: { line: ResultLine }) {
  return (
    <p className={`cl-result is-${line.tone}`}>
      <Icon id={line.icon} size={16} />
      <span>
        <span className="cl-result-label">{line.label}</span>
        {line.detail ? (
          <span className="cl-result-detail"> · {line.detail}</span>
        ) : null}
      </span>
    </p>
  );
}

function StepRowView({
  row,
  checkpoint,
  actions,
  onEdit,
  onRemove,
  onMoveEarlier,
  onMoveLater,
  onOpenOrder,
  onFocus,
  children,
}: {
  row: StepRow;
  checkpoint: string | null;
  actions: boolean;
  onEdit: () => void;
  onRemove: () => void;
  onMoveEarlier?: () => void;
  onMoveLater?: () => void;
  onOpenOrder: (id: string) => void;
  /** The row itself took focus, from a click or a link to this step. */
  onFocus: (() => void) | undefined;
  children: ReactNode;
}) {
  return (
    <li
      id={stepAnchor(row.id)}
      className="cl-step"
      tabIndex={-1}
      onFocus={
        onFocus &&
        ((event) => {
          if (event.target === event.currentTarget) onFocus();
        })
      }
      data-state={row.missing ? "missing" : (row.result?.tone ?? "open")}
    >
      <span className="cl-num wo-mono" aria-hidden="true">
        {row.number}
      </span>
      <span className="cl-icon" aria-hidden="true">
        <Icon id={row.kindIcon} size={20} />
      </span>
      <div className="cl-body">
        <div className="cl-copy">
          {checkpoint ? (
            <p className="cl-meta wo-stop-label">{checkpoint}</p>
          ) : null}
          <p className="cl-title" id={`${stepAnchor(row.id)}-name`}>
            <span className="sr-only">{words.stepLabel(row.number)}: </span>
            {row.title}
            {row.required && !row.missing ? (
              <span className="cl-meta-word"> · {words.required}</span>
            ) : null}
          </p>
          <p className="cl-meta">
            {row.kindLabel}
            {row.limits ? ` · ${row.limits}` : ""}
          </p>
          {row.result ? <ResultText line={row.result} /> : null}
          {row.missing ? (
            <ResultText
              line={{
                icon: "alert",
                tone: "redline",
                label: words.required,
                detail: null,
              }}
            />
          ) : null}
          {row.by ? <p className="cl-meta">{row.by}</p> : null}
          {row.afterSignoff ? <ResultText line={row.afterSignoff} /> : null}
          {row.followUps.map((f) => (
            <p key={f.id} className="cl-follow">
              <Icon id="work-order" size={16} />
              <button
                type="button"
                className="wo-link"
                onClick={() => onOpenOrder(f.id)}
              >
                {f.label}
              </button>
              <OrderStatePill order={f} />
            </p>
          ))}
          {row.finding.map((line) => (
            <p key={line} className="cl-meta">
              {line}
            </p>
          ))}
        </div>
        {children}
      </div>
      {actions ? (
        <div className="cl-row-actions">
          <MenuTrigger>
            <button
              type="button"
              className="nq-icon-button"
              aria-label={t("web.orderPage.stepActions", { step: row.number })}
            >
              <Icon id="more" size={18} />
            </button>
            <Menu
              aria-label={t("web.orderPage.stepActions", { step: row.number })}
              placement="bottom end"
            >
              {onMoveEarlier ? (
                <MenuItem onAction={onMoveEarlier}>
                  {t("web.orderPage.moveUp")}
                </MenuItem>
              ) : null}
              {onMoveLater ? (
                <MenuItem onAction={onMoveLater}>
                  {t("web.orderPage.moveDown")}
                </MenuItem>
              ) : null}
              <MenuItem onAction={onEdit}>
                {words.editStep(row.number)}
              </MenuItem>
              <MenuItem onAction={onRemove}>
                {words.removeStep(row.number)}
              </MenuItem>
            </Menu>
          </MenuTrigger>
        </div>
      ) : null}
    </li>
  );
}

function ResultEntry({
  step,
  number,
  draft,
  onDraft,
  disabled,
  onOpen,
  onRecord,
}: {
  step: ChecklistStep;
  number: number;
  draft: string;
  onDraft: (text: string) => void;
  disabled: boolean;
  /** Another step is being answered, and this opens this one instead. */
  onOpen: (() => void) | undefined;
  onRecord: (result: ChecklistResultInput & { id: string }) => Promise<void>;
}) {
  const inputId = useId();
  const [problem, setProblem] = useState<string | null>(null);
  const retry = useRef<{ value: string; id: string } | null>(null);
  const send = (input: ChecklistResultInput) => {
    const value = JSON.stringify(input);
    if (retry.current?.value !== value)
      retry.current = { value, id: crypto.randomUUID() };
    void onRecord({ ...input, id: retry.current.id });
  };

  // Typed text stays in view until it's saved or cleared.
  if (onOpen && draft === "")
    return (
      <button
        type="button"
        className="nq-link cl-answer"
        aria-label={t("web.orderPage.answerStep", { step: number })}
        disabled={disabled}
        onClick={onOpen}
      >
        {t("web.orderPage.answer")}
      </button>
    );

  if (step.kind === "pass_fail") {
    return (
      <fieldset
        className="cl-detents"
        aria-describedby={`${stepAnchor(step.id)}-name`}
      >
        <legend className="sr-only">{words.stepLabel(number)}</legend>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={disabled}
          onClick={() => send({ step_id: step.id, outcome: "pass" })}
        >
          <Icon id="status-complete" size={16} />
          {words.pass}
        </button>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={disabled}
          onClick={() => send({ step_id: step.id, outcome: "fail" })}
        >
          <Icon id="alert" size={16} />
          {words.fail}
        </button>
      </fieldset>
    );
  }

  const reading = step.kind === "reading";
  const value = resultOfDraft(step, draft);
  const outside =
    value?.reading == null ? null : outsideLimitsLine(step, value.reading);
  const props = {
    id: inputId,
    className: "hum-input",
    value: draft,
    "aria-invalid": problem ? true : undefined,
    "aria-describedby": [
      `${stepAnchor(step.id)}-name`,
      problem ? `${inputId}-error` : outside ? `${inputId}-outside` : null,
    ]
      .filter(Boolean)
      .join(" "),
    onChange: (
      e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => {
      onDraft(e.target.value);
      setProblem(null);
    },
  };
  return (
    <form
      className={reading ? "cl-entry cl-measure" : "cl-entry"}
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled) return;
        if (value) send(value);
        else setProblem(reading ? words.readingInvalid : words.noteInvalid);
      }}
      noValidate
    >
      <label htmlFor={inputId} className="hum-label">
        {reading
          ? [words.reading, step.reading_unit].filter(Boolean).join(" · ")
          : words.noted}
      </label>
      {reading ? (
        <input {...props} inputMode="decimal" />
      ) : (
        <textarea {...props} rows={2} />
      )}
      {outside ? (
        <div
          className="cl-reading-preview"
          id={`${inputId}-outside`}
          role="status"
        >
          <ResultText
            line={{
              icon: "warning",
              tone: "amber",
              label: words.outsideLimits,
              detail: outside,
            }}
          />
        </div>
      ) : null}
      {problem ? (
        <p id={`${inputId}-error`} className="co-error" role="alert">
          {problem}
        </p>
      ) : null}
      <button
        type="submit"
        className="hum-btn hum-btn--secondary"
        disabled={disabled}
      >
        {words.saveResult}
      </button>
    </form>
  );
}

/**
 * The inline editor (148-04–08): it takes the selected row's place and
 * keeps its number. Save step commits one step. Offline, what was typed
 * stays and Save step waits for a connection.
 */
export function StepEditor({
  number,
  step,
  section,
  sections,
  online,
  onCancel,
  onSave,
  announce,
  nested = false,
  submitLabel = words.saveStep,
}: {
  number: number;
  step: (ChecklistStepFields & { id?: string }) | null;
  section: string;
  sections: readonly string[];
  online: boolean;
  onCancel: () => void;
  /** Answers Hum's refusal, or null when saved. */
  onSave: (fields: ChecklistStepFields) => Promise<WorkOrdersFailure | null>;
  announce: (text: string) => void;
  /** Inside another form (a PM's setup): a group, so Enter saves only the step. */
  nested?: boolean;
  submitLabel?: string;
}) {
  const base = useId();
  const [opened] = useState<StepDraft>(() => draftOfStep(step, section));
  const [draft, setDraft] = useState(opened);
  useUnsavedDraft("record", !nested && stepDraftChanged(opened, draft));
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<{
    field: StepDraftField | null;
    message: string;
  } | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const check = checkStepDraft(draft);
  const fieldError = (field: StepDraftField): string | null => {
    if (refused?.field === field) return refused.message;
    if (!shown || check.ok) return null;
    return check.field === field ? check.message : null;
  };
  const id = (field: string) => `${base}-${field}`;
  const errorId = (field: string) => `${base}-${field}-error`;

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  const edit = (change: Partial<StepDraft>) => {
    setDraft((was) => ({ ...was, ...change }));
    setRefused(null);
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!online || busy) return;
    setShown(true);
    if (!check.ok) {
      announce(check.message);
      document.getElementById(id(check.field))?.focus();
      return;
    }
    setBusy(true);
    setRefused(null);
    const failure = await onSave(check.fields);
    setBusy(false);
    if (!failure) return;
    const field = refusedField(failure);
    const message =
      field?.message ??
      checklistRefusal(failure) ??
      refusalText(failure, "", null);
    setRefused({
      field: field && field.field !== "name" ? field.field : null,
      message,
    });
    announce(message);
  };

  const field = (
    name: StepDraftField,
    label: string,
    input: (props: {
      id: string;
      "aria-invalid"?: true;
      "aria-describedby"?: string;
    }) => ReactNode,
    optional = false,
  ) => {
    const error = fieldError(name);
    return (
      <div className="co-field">
        <label
          htmlFor={id(name)}
          className={`hum-label${error ? " is-invalid" : ""}`}
        >
          {optional ? words.optionalLabel(label) : label}
        </label>
        {input({
          id: id(name),
          ...(error
            ? { "aria-invalid": true, "aria-describedby": errorId(name) }
            : {}),
        })}
        {error ? (
          <p id={errorId(name)} className="co-error">
            {error}
          </p>
        ) : null}
      </div>
    );
  };

  const fields = (
    <>
      <h3 className="sr-only">{words.stepLabel(number)}</h3>
      {field("title", words.title, (props) => (
        <input
          {...props}
          ref={titleRef}
          type="text"
          className="hum-input"
          placeholder={words.titlePlaceholder}
          value={draft.title}
          disabled={busy}
          onChange={(e) => edit({ title: e.target.value })}
        />
      ))}
      <fieldset role="presentation" className="cl-kinds">
        <legend id={`${base}-kind-legend`} className="hum-label">
          {words.type}
        </legend>
        <RadioGroup
          aria-labelledby={`${base}-kind-legend`}
          name={`${base}-kind`}
          value={draft.kind}
          onChange={(kind) =>
            edit({ kind: kind as (typeof checklistStepKinds)[number] })
          }
          isDisabled={busy}
          optionsClassName="cl-kind-options"
        >
          {checklistStepKinds.map((kind) => (
            <RadioChoice
              key={kind}
              className="hum-choice-tile cl-kind"
              value={kind}
            >
              {({ isSelected, isFocusVisible }) => (
                <>
                  <RadioDot
                    selected={isSelected}
                    focusVisible={isFocusVisible}
                  />
                  <Icon id={kindIcons[kind]} size={20} />
                  {checklistStepKindLabels[kind]}
                </>
              )}
            </RadioChoice>
          ))}
        </RadioGroup>
      </fieldset>
      {draft.kind === "reading" ? (
        <div className="cl-limits">
          {field(
            "reading_min",
            words.minimum,
            (props) => (
              <input
                {...props}
                type="text"
                inputMode="decimal"
                className="hum-input wo-mono"
                value={draft.min}
                disabled={busy}
                onChange={(e) => edit({ min: e.target.value })}
              />
            ),
            true,
          )}
          {field(
            "reading_max",
            words.maximum,
            (props) => (
              <input
                {...props}
                type="text"
                inputMode="decimal"
                className="hum-input wo-mono"
                value={draft.max}
                disabled={busy}
                onChange={(e) => edit({ max: e.target.value })}
              />
            ),
            true,
          )}
          {field(
            "reading_unit",
            words.unit,
            (props) => (
              <input
                {...props}
                type="text"
                className="hum-input"
                placeholder={words.unitPlaceholder}
                value={draft.unit}
                disabled={busy}
                onChange={(e) => edit({ unit: e.target.value })}
              />
            ),
            true,
          )}
        </div>
      ) : null}
      <Checkbox
        isSelected={draft.required}
        isDisabled={busy}
        onChange={(on) => edit({ required: on })}
      >
        {words.requiredLabel}
      </Checkbox>
      {field(
        "section",
        words.section,
        (props) => (
          <>
            <input
              {...props}
              type="text"
              className="hum-input"
              list={`${base}-sections`}
              value={draft.section}
              disabled={busy}
              onChange={(e) => edit({ section: e.target.value })}
            />
            <datalist id={`${base}-sections`}>
              {sections.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </>
        ),
        true,
      )}
      {refused && refused.field === null ? (
        <div className="wo-note is-redline" role="alert">
          <Icon id="alert" size={16} />
          <p>{refused.message}</p>
        </div>
      ) : null}
      <div className="co-actions">
        <button
          type={nested ? "button" : "submit"}
          className="hum-btn hum-btn--primary"
          disabled={!online || busy}
          aria-busy={busy ? true : undefined}
          onClick={nested ? () => void submit() : undefined}
        >
          {busy ? words.saving : submitLabel}
        </button>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={busy}
          onClick={onCancel}
        >
          {words.cancel}
        </button>
        {!online ? <p className="co-after">{words.needsConnection}</p> : null}
      </div>
    </>
  );

  return (
    <li
      id={step?.id ? stepAnchor(step.id) : undefined}
      tabIndex={step?.id ? -1 : undefined}
      className="cl-step is-editing"
    >
      <span className="cl-num wo-mono" aria-hidden="true">
        {number}
      </span>
      {nested ? (
        <fieldset
          className={`cl-editor${busy ? " is-busy" : ""}`}
          aria-label={words.stepLabel(number)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement))
              return;
            e.preventDefault();
            void submit();
          }}
        >
          {fields}
        </fieldset>
      ) : (
        <form
          className={`cl-editor${busy ? " is-busy" : ""}`}
          onSubmit={(e) => void submit(e)}
          noValidate
        >
          {fields}
        </form>
      )}
    </li>
  );
}

function SaveTemplate({
  api,
  order,
  online,
  onDone,
}: {
  api: WorkOrdersApi;
  order: WorkOrder;
  online: boolean;
  onDone: (template: ChecklistTemplate | null) => void;
}) {
  const base = useId();
  const [name, setName] = useState("");
  useUnsavedDraft("record", name !== "");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const problem = templateNameProblem(name);
  const error =
    refused ??
    (shown && problem
      ? problem === "blank"
        ? words.templateNameBlank
        : words.templateNameLong
      : null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!online || busy) return;
    setShown(true);
    if (problem) return;
    setBusy(true);
    const result = await api.saveChecklistTemplate(order.id, name);
    setBusy(false);
    if (result.ok) return onDone(result.value);
    setRefused(
      refusedField(result.error)?.message ?? failureText(result.error, order),
    );
  };

  return (
    <form
      className={`cl-panel${busy ? " is-busy" : ""}`}
      onSubmit={(e) => void submit(e)}
      noValidate
    >
      <div className="co-field">
        <label
          htmlFor={`${base}-name`}
          className={`hum-label${error ? " is-invalid" : ""}`}
        >
          {words.templateName}
        </label>
        <input
          id={`${base}-name`}
          ref={inputRef}
          type="text"
          className="hum-input"
          value={name}
          disabled={busy}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${base}-error` : undefined}
          onChange={(e) => {
            setName(e.target.value);
            setRefused(null);
          }}
        />
        {error ? (
          <p id={`${base}-error`} className="co-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <div className="co-actions">
        <button
          type="submit"
          className="hum-btn hum-btn--primary"
          disabled={!online || busy}
          aria-busy={busy ? true : undefined}
        >
          {busy ? words.saving : words.saveTemplateAction}
        </button>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={busy}
          onClick={() => onDone(null)}
        >
          {words.cancel}
        </button>
      </div>
    </form>
  );
}

type TemplatesLoad =
  | { kind: "loading" }
  | { kind: "loaded"; templates: ChecklistTemplate[] }
  | { kind: "failed" };

function UseTemplate({
  api,
  order,
  siteId,
  siteName,
  online,
  weight,
  onApplied,
  onCancel,
}: {
  api: WorkOrdersApi;
  order: WorkOrder;
  siteId: string;
  siteName: string;
  online: boolean;
  weight: Weight;
  onApplied: (
    result: WorkOrdersResult<ChecklistRecord>,
    template: ChecklistTemplate,
  ) => void;
  onCancel: () => void;
}) {
  const base = useId();
  const [load, setLoad] = useState<TemplatesLoad>({ kind: "loading" });
  const [chosen, setChosen] = useState("");
  useUnsavedDraft("record", chosen !== "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const selectRef = useRef<HTMLButtonElement>(null);

  const read = () => {
    setLoad({ kind: "loading" });
    void api.checklistTemplates(siteId).then((result) => {
      setLoad(
        result.ok
          ? { kind: "loaded", templates: offeredTemplates(result.value) }
          : { kind: "failed" },
      );
    });
  };
  useEffect(read, []);
  useEffect(() => {
    if (load.kind === "loaded") selectRef.current?.focus();
  }, [load.kind]);

  const templates = load.kind === "loaded" ? load.templates : [];
  const template = templates.find((t) => t.id === chosen) ?? null;

  const apply = async (e: FormEvent) => {
    e.preventDefault();
    if (!online || busy || !template) return;
    setBusy(true);
    setProblem(null);
    const result = await api.applyChecklistTemplate(order.id, template.id);
    setBusy(false);
    onApplied(result, template);
    if (!result.ok) setProblem(failureText(result.error, order));
  };

  return (
    <form
      className={`cl-panel${busy ? " is-busy" : ""}`}
      onSubmit={(e) => void apply(e)}
    >
      {load.kind === "loading" ? (
        <p className="cl-meta" role="status">
          {words.loadingTemplates}
        </p>
      ) : load.kind === "failed" ? (
        <div className="wo-note" role="alert">
          <Icon id="alert" size={16} />
          <p>{words.templatesFailed}</p>
          <TryAgain onClick={read} />
        </div>
      ) : templates.length === 0 ? (
        <p className="cl-meta">{words.noTemplates(siteName)}</p>
      ) : (
        <div className="co-field">
          <label htmlFor={`${base}-template`} className="hum-label">
            {words.template}
          </label>
          <Select
            id={`${base}-template`}
            ref={selectRef}
            className="hum-input co-select"
            value={chosen}
            disabled={busy}
            aria-describedby={`${base}-help`}
            onChange={(e) => setChosen(e.target.value)}
          >
            <option value="">{words.chooseTemplate}</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {words.templateOption(t.name, t.steps.length)}
              </option>
            ))}
          </Select>
          <p id={`${base}-help`} className="co-help">
            {words.applyHelp}
          </p>
        </div>
      )}
      {problem ? (
        <div className="wo-note is-redline" role="alert">
          <Icon id="alert" size={16} />
          <p>{problem}</p>
        </div>
      ) : null}
      <div className="co-actions">
        {templates.length > 0 ? (
          <button
            type="submit"
            className={`hum-btn hum-btn--${weight}`}
            disabled={!online || busy || !template}
            aria-busy={busy ? true : undefined}
          >
            {busy ? words.saving : words.applyTemplate}
          </button>
        ) : null}
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={busy}
          onClick={onCancel}
        >
          {words.cancel}
        </button>
      </div>
    </form>
  );
}
