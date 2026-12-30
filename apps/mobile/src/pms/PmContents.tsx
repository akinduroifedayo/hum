import { t } from "@hum/i18n/mobile";
import {
  addPmStep,
  type ChecklistStepField,
  type ChecklistStepFields,
  type ChecklistTemplate,
  checklistStepKindLabels,
  checklistStepKinds,
  type DocumentDetail,
  editPmStep,
  fileViewOf,
  insertPmTemplate,
  MAX_TEMPLATE_STEPS,
  movePmSection,
  movePmStep,
  type OwnerDocuments,
  type PmCarriesRefusal,
  type PmIssuedInstruction,
  pmChecklistSections,
  pmInstructionState,
  removePmStep,
  renamePmSection,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  FormSheet,
  InfoRow,
  OptionSheet,
  SecondaryAction,
  Section,
} from "../asset-types/ui";
import {
  Field,
  FieldGroup,
  Footnote,
  Note,
  SegmentedField,
  TextButton,
} from "../auth/ui";
import { UploadDocumentForm } from "../documents/DocumentForms";
import { useDocumentsAccess } from "../documents/DocumentsEntry";
import { DocumentViewer } from "../documents/DocumentViewer";
import {
  type RenderedCopy,
  workOrderDocumentsCopy,
} from "../documents/work-order-documents.ts";
import { ActionButton } from "../shell/action-button";
import { useLeaveForm } from "../sites/leave-form.ts";
import type { PmDetail } from "./api.ts";
import {
  approvePmInstruction,
  linkedPmInstructions,
  listProblem,
  type PmInstructionItem,
  pmInstructionItems,
  remoteView,
  replacementWarning,
  type StepDraft,
  type StepDraftProblem,
  stepDraftOf,
  stepLine,
  stepOfDraft,
  stepProblemAt,
  stepProblemText,
} from "./contents.ts";
import { pmCopy } from "./copy.ts";
import {
  EmptyBlock,
  Layer,
  PushedPage,
  RemoteState,
  shown,
  usePad,
  useRemote,
} from "./PmPages";
import type { PhonePms } from "./PmsScreen";

type Back = { label: string; onPress: () => void };

export function ChecklistSetup({
  data,
  steps,
  refusal,
  back,
  onChange,
}: {
  data: PhonePms;
  steps: readonly ChecklistStepFields[];
  refusal: PmCarriesRefusal | null;
  back: Back;
  onChange: (steps: ChecklistStepFields[]) => void;
}) {
  const pad = usePad();
  const [editing, setEditing] = useState<{
    index: number | null;
    section: string;
  } | null>(null);
  const [section, setSection] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [templateNote, setTemplateNote] = useState<string | null>(null);
  const templates = useRemote<ChecklistTemplate[]>(
    data,
    "templates",
    data.api.templates,
  );
  const offered = shown(templates.view);
  const sections = pmChecklistSections(steps);
  const whole = listProblem(refusal, "checklist");
  const lastSection = sections.at(-1)?.name ?? "";

  return (
    <>
      <PushedPage title={pmCopy.checklist} back={back} done={back.onPress}>
        {whole ? (
          <View style={pad}>
            <Note tone="redline" icon="alert" body={whole} />
          </View>
        ) : null}
        {sections.length === 0 ? (
          <EmptyBlock title={pmCopy.noStepsTitle} body={pmCopy.noStepsBody} />
        ) : (
          sections.map((s, at) => (
            <Section
              key={s.name}
              title={
                s.name ||
                (sections.length > 1 || at > 0
                  ? pmCopy.noSection
                  : pmCopy.checklist)
              }
              count={s.steps.length}
              action={
                s.name
                  ? {
                      label: pmCopy.editSection,
                      onPress: () => setSection(s.name),
                    }
                  : undefined
              }
            >
              {s.steps.map(({ index, step }) => (
                <InfoRow
                  key={index}
                  label={step.title}
                  detail={stepProblemAt(refusal, index) ?? stepLine(step)}
                  onPress={() => setEditing({ index, section: s.name })}
                />
              ))}
            </Section>
          ))
        )}
        <View style={[styles.actions, pad]}>
          <SecondaryAction
            label={pmCopy.addStep}
            onPress={() => setEditing({ index: null, section: lastSection })}
          />
          {data.online || offered ? (
            <SecondaryAction
              label={pmCopy.fromTemplate}
              onPress={() => {
                setTemplateNote(null);
                if (offered && offered.length > 0) setPicking(true);
                else if (offered) setTemplateNote(pmCopy.templatesEmpty);
                else if (templates.view.kind === "failed") templates.retry();
              }}
            />
          ) : null}
        </View>
        {!data.online && !offered ? (
          <View style={pad}>
            <Footnote>{pmCopy.templatesOffline}</Footnote>
          </View>
        ) : templates.view.kind === "failed" ? (
          <View style={pad}>
            <Footnote>{pmCopy.templatesFailed}</Footnote>
          </View>
        ) : templateNote ? (
          <View style={pad}>
            <Footnote>{templateNote}</Footnote>
          </View>
        ) : null}
      </PushedPage>
      {editing ? (
        <StepSheet
          steps={steps}
          index={editing.index}
          section={editing.section}
          onChange={onChange}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {section !== null ? (
        <SectionSheet
          steps={steps}
          name={section}
          onChange={onChange}
          onRenamed={setSection}
          onClose={() => setSection(null)}
        />
      ) : null}
      {picking && offered ? (
        <OptionSheet
          title={pmCopy.fromTemplate}
          options={offered.map((tpl) => ({
            id: tpl.id,
            label: tpl.name,
            detail: pmCopy.sectionCount(tpl.steps.length),
          }))}
          selected=""
          onPick={(id) => {
            setPicking(false);
            const tpl = offered.find((o) => o.id === id);
            if (!tpl) return;
            const next = insertPmTemplate(steps, tpl);
            if (next) {
              onChange(next);
              setTemplateNote(pmCopy.templateAdded(tpl.steps.length, tpl.name));
            } else setTemplateNote(pmCopy.templateTooMany(MAX_TEMPLATE_STEPS));
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </>
  );
}

function StepSheet({
  steps,
  index,
  section,
  onChange,
  onClose,
}: {
  steps: readonly ChecklistStepFields[];
  index: number | null;
  section: string;
  onChange: (steps: ChecklistStepFields[]) => void;
  onClose: () => void;
}) {
  const step = index === null ? null : (steps[index] ?? null);
  const [draftAtOpen] = useState(() => stepDraftOf(step, section));
  const [draft, setDraft] = useState<StepDraft>(draftAtOpen);
  const [problem, setProblem] = useState<{
    field: ChecklistStepField;
    problem: StepDraftProblem;
  } | null>(null);
  const set = <K extends keyof StepDraft>(key: K, value: StepDraft[K]) => {
    setDraft((was) => ({ ...was, [key]: value }));
    setProblem(null);
  };
  const errorFor = (field: ChecklistStepField) =>
    problem?.field === field
      ? stepProblemText(problem.field, problem.problem)
      : undefined;
  const leaveForm = useLeaveForm(
    JSON.stringify(draft) !== JSON.stringify(draftAtOpen),
    step?.title ?? null,
  );
  const close = () => leaveForm(onClose);
  const confirm = () => {
    const result = stepOfDraft(draft);
    if (!result.ok) return setProblem(result);
    onChange(
      index === null
        ? addPmStep(steps, result.step)
        : editPmStep(steps, index, result.step),
    );
    onClose();
  };
  const neighbour = (by: -1 | 1) =>
    index !== null && steps[index + by]?.section === step?.section;
  const act = (next: ChecklistStepFields[]) => {
    onChange(next);
    onClose();
  };
  return (
    <FormSheet
      androidSystemInsets
      title={index === null ? pmCopy.newStep : pmCopy.editStep}
      confirm={{
        label: pmCopy.done,
        disabled: false,
        busy: false,
        onPress: confirm,
      }}
      onClose={close}
    >
      <View style={styles.sheetBody}>
        <SegmentedField
          label={pmCopy.stepType}
          value={draft.kind}
          onChange={(kind) => set("kind", kind)}
          choices={checklistStepKinds.map((kind) => ({
            value: kind,
            label: checklistStepKindLabels[kind],
          }))}
        />
        <FieldGroup>
          <Field
            label={pmCopy.stepLabel}
            value={draft.title}
            onChangeText={(text) => set("title", text)}
            error={errorFor("title")}
            autoCapitalize="sentences"
            autoFocus={index === null}
          />
        </FieldGroup>
        <SegmentedField
          label={pmCopy.requiredLabel}
          value={draft.required ? "required" : "optional"}
          onChange={(value) => set("required", value === "required")}
          choices={[
            { value: "required", label: pmCopy.required },
            { value: "optional", label: pmCopy.optional },
          ]}
        />
        <FieldGroup>
          <Field
            label={pmCopy.section}
            value={draft.section}
            onChangeText={(text) => set("section", text)}
            error={errorFor("section")}
            help={pmCopy.sectionHelp}
          />
        </FieldGroup>
        {draft.kind === "reading" ? (
          <FieldGroup>
            <Field
              label={pmCopy.minimum}
              value={draft.min}
              onChangeText={(text) => set("min", text)}
              error={errorFor("reading_min")}
              keyboardType="numbers-and-punctuation"
            />
            <Field
              label={pmCopy.maximum}
              value={draft.max}
              onChangeText={(text) => set("max", text)}
              error={errorFor("reading_max")}
              help={pmCopy.limitsHelp}
              keyboardType="numbers-and-punctuation"
            />
            <Field
              label={pmCopy.unit}
              value={draft.unit}
              onChangeText={(text) => set("unit", text)}
              error={errorFor("reading_unit")}
            />
          </FieldGroup>
        ) : null}
        {index !== null ? (
          <View>
            {neighbour(-1) ? (
              <TextButton
                align="start"
                label={pmCopy.moveUp}
                onPress={() => act(movePmStep(steps, index, -1))}
              />
            ) : null}
            {neighbour(1) ? (
              <TextButton
                align="start"
                label={pmCopy.moveDown}
                onPress={() => act(movePmStep(steps, index, 1))}
              />
            ) : null}
            <TextButton
              align="start"
              label={pmCopy.removeStep}
              onPress={() => act(removePmStep(steps, index))}
            />
          </View>
        ) : null}
      </View>
    </FormSheet>
  );
}

function SectionSheet({
  steps,
  name,
  onChange,
  onRenamed,
  onClose,
}: {
  steps: readonly ChecklistStepFields[];
  name: string;
  onChange: (steps: ChecklistStepFields[]) => void;
  onRenamed: (name: string) => void;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState(name);
  const sections = pmChecklistSections(steps);
  const at = sections.findIndex((s) => s.name === name);
  const tooLong = typed.trim().length > 120;
  const leaveForm = useLeaveForm(typed !== name, name);
  const close = () => leaveForm(onClose);
  const confirm = () => {
    if (tooLong) return;
    onChange(renamePmSection(steps, name, typed));
    onClose();
  };
  return (
    <FormSheet
      androidSystemInsets
      title={pmCopy.sectionSheet}
      confirm={{
        label: pmCopy.done,
        disabled: false,
        busy: false,
        onPress: confirm,
      }}
      onClose={close}
    >
      <View style={styles.sheetBody}>
        <FieldGroup>
          <Field
            label={pmCopy.renameSection}
            value={typed}
            onChangeText={setTyped}
            error={tooLong ? pmCopy.stepProblems.sectionTooLong : undefined}
            help={pmCopy.sectionHelp}
          />
        </FieldGroup>
        <View>
          {at > 0 ? (
            <TextButton
              align="start"
              label={pmCopy.moveUp}
              onPress={() => {
                onChange(movePmSection(steps, name, -1));
                onRenamed(name);
              }}
            />
          ) : null}
          {at >= 0 && at < sections.length - 1 ? (
            <TextButton
              align="start"
              label={pmCopy.moveDown}
              onPress={() => {
                onChange(movePmSection(steps, name, 1));
                onRenamed(name);
              }}
            />
          ) : null}
        </View>
      </View>
    </FormSheet>
  );
}

type InstructionRoute = { kind: "add" } | { kind: "view"; id: string };

export function InstructionsSetup({
  data,
  pmId,
  back,
  onChanged,
}: {
  data: PhonePms;
  pmId: string | null;
  back: Back;
  /** An upload or approval made the PM a newer version. */
  onChanged: () => void;
}) {
  const pad = usePad();
  if (!pmId)
    return (
      <PushedPage title={pmCopy.instructions} back={back} done={back.onPress}>
        <View style={pad}>
          <Note
            tone="neutral"
            icon="info"
            title={pmCopy.saveFirstTitle}
            body={pmCopy.saveFirstBody}
          />
        </View>
      </PushedPage>
    );
  return (
    <SavedInstructions
      data={data}
      pmId={pmId}
      back={back}
      onChanged={onChanged}
    />
  );
}

/** A PM's own instructions, waiting ones included where Hum shows them. */
export function usePmDocuments(data: PhonePms, pmId: string | null) {
  const api = useDocumentsAccess()?.api;
  const { reads, online, onLost } = data;
  const shared = api && pmId ? reads.documents(pmId) : null;
  const [, setChanges] = useState(0);
  const mounted = useRef(false);
  const retry = async () => {
    if (!shared || !api || !pmId) return null;
    const { value, lost } = await shared.read(() => api.pm(pmId));
    if (lost && mounted.current) onLost(lost);
    return value;
  };
  const retryNow = useRef(retry);
  retryNow.current = retry;
  useEffect(() => {
    mounted.current = true;
    const stop = shared?.watch(() => setChanges((n) => n + 1));
    return () => {
      mounted.current = false;
      stop?.();
    };
  }, [shared]);
  useEffect(() => {
    if (online && shared) void retryNow.current();
  }, [online, shared]);
  return {
    view:
      shared?.view(online) ??
      remoteView<OwnerDocuments<"pm">>(null, "loading", online),
    retry,
  };
}

function SavedInstructions({
  data,
  pmId,
  back,
  onChanged,
}: {
  data: PhonePms;
  pmId: string;
  back: Back;
  onChanged: () => void;
}) {
  const pad = usePad();
  const access = useDocumentsAccess();
  const api = access?.api ?? null;
  const [route, setRoute] = useState<InstructionRoute | null>(null);
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const documents = usePmDocuments(data, pmId);
  const detail = useRemote<PmDetail>(data, `detail:${pmId}`, () =>
    data.api.detail(pmId),
  );
  const list = shown(documents.view);
  const rows = list ? pmInstructionItems(list, data.timeZone) : [];
  const pm = shown(detail.view);
  const retry = data.facts.nodes.find(
    (node) => node.pm.id === pmId,
  )?.retryApproval;
  const linked =
    pm && documents.view.kind !== "gone" ? linkedPmInstructions(pm) : [];
  const count = rows.length + linked.length;
  const open =
    route?.kind === "view" ? rows?.find((r) => r.id === route.id) : undefined;
  const reload = () => {
    void documents.retry();
    void detail.retry();
  };
  const settled = (text: string | null) => {
    setRoute(null);
    setBusy(false);
    setMessage(text);
    reload();
  };

  const leaveForm = useLeaveForm(typed, null);
  return (
    <>
      {/* An open instruction archived since leaves the list, and its page with it. */}
      <Layer covered={route?.kind === "add" || open !== undefined}>
        <PushedPage title={pmCopy.instructions} back={back} done={back.onPress}>
          <View style={[styles.notes, pad]}>
            <Note tone="neutral" icon="info" body={pmCopy.saveOwn} />
            {!data.online ? (
              <Note
                tone="neutral"
                icon="no-connection"
                body={pmCopy.instructionsOffline}
              />
            ) : null}
            {message ? <Footnote>{message}</Footnote> : null}
          </View>
          <RemoteState
            view={documents.view}
            subject="instructions"
            timeZone={data.timeZone}
            retry={reload}
            rows={3}
          />
          {list && !pm ? (
            <RemoteState
              view={detail.view}
              subject="instructions"
              timeZone={data.timeZone}
              retry={reload}
              rows={3}
            />
          ) : null}
          {list && pm && count === 0 ? (
            <EmptyBlock
              title={pmCopy.noInstructionsTitle}
              body={pmCopy.noInstructionsBody}
            />
          ) : count > 0 ? (
            <Section title={pmCopy.instructions} count={count}>
              {rows.map((row) => (
                <InfoRow
                  key={row.id}
                  label={row.title}
                  detail={`${row.line}\n${row.file}`}
                  onPress={() => {
                    setMessage(null);
                    setRoute({ kind: "view", id: row.id });
                  }}
                />
              ))}
              {linked.map((row) => (
                <LinkedInstruction
                  key={row.document_id}
                  data={data}
                  row={row}
                />
              ))}
            </Section>
          ) : null}
          {rows.some((row) => row.issued === null) ? (
            <View style={pad}>
              <Note
                tone="amber"
                icon="alert"
                title={pmCopy.notIssuedTitle}
                body={pmCopy.notIssuedBody}
              />
            </View>
          ) : null}
          {!retry && data.online && list?.powers.edit ? (
            <View style={pad}>
              <SecondaryAction
                label={pmCopy.addInstruction}
                onPress={() => {
                  setMessage(null);
                  setRoute({ kind: "add" });
                }}
              />
            </View>
          ) : null}
        </PushedPage>
      </Layer>
      {route?.kind === "add" && api && list ? (
        <PushedPage
          title={pmCopy.addInstruction}
          back={{
            label: pmCopy.instructions,
            onPress: () => leaveForm(() => setRoute(null)),
            disabled: busy,
          }}
        >
          <View style={pad}>
            <UploadDocumentForm
              api={api}
              target={{ kind: "new", owner: list.owner }}
              maxBytes={list.max_file_bytes}
              online={data.online}
              onChanged={setTyped}
              onBusy={setBusy}
              onSaved={() => {
                settled(pmCopy.instructionAdded);
                onChanged();
              }}
            />
          </View>
        </PushedPage>
      ) : null}
      {route?.kind === "view" && api && open && list ? (
        <InstructionPage
          pmId={pmId}
          data={data}
          api={api}
          row={open}
          mayApprove={
            list.powers.approve && (!retry || retry === open.newest.id)
          }
          busy={busy}
          onBusy={setBusy}
          back={{ label: pmCopy.instructions, onPress: () => setRoute(null) }}
          reread={documents.retry}
          onChanged={onChanged}
          onSettled={settled}
        />
      ) : null}
    </>
  );
}

function LinkedInstruction({
  data,
  row,
}: {
  data: PhonePms;
  row: PmIssuedInstruction;
}) {
  const api = useDocumentsAccess()?.api;
  const { view } = useRemote<DocumentDetail>(
    data,
    api ? `linked-pm-document:${row.document_id}` : "",
    () =>
      api?.detail(row.document_id) ?? Promise.resolve({ kind: "unreachable" }),
  );
  const version = row.safety
    ? t("mobile.pms.copy.linkedInstructionApproved", { number: row.number })
    : pmInstructionState(row);
  const owner = shown(view)?.owner;
  const source = owner?.code ?? owner?.name;
  const sourceLine = source
    ? t("mobile.pms.copy.linkedInstructionFrom", { source })
    : t("mobile.pms.copy.linkedInstruction");
  return (
    <InfoRow label={row.title} detail={`${version} · ${sourceLine}`} plain />
  );
}

function InstructionPage({
  pmId,
  data,
  api,
  row,
  mayApprove,
  busy,
  onBusy,
  back,
  reread,
  onChanged,
  onSettled,
}: {
  data: PhonePms;
  api: NonNullable<ReturnType<typeof useDocumentsAccess>>["api"];
  pmId: string;
  row: PmInstructionItem;
  mayApprove: boolean;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  back: Back;
  /** Hum's instruction rows as they are now, or null without an answer. */
  reread: () => Promise<OwnerDocuments<"pm"> | null>;
  /** The approval changed the PM, or may have. */
  onChanged: () => void;
  /** Back to the list, with what happened, or null when nobody knows. */
  onSettled: (text: string | null) => void;
}) {
  const pad = usePad();
  const { online } = data;
  const [rendered, setRendered] = useState<RenderedCopy | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const approving =
    online &&
    mayApprove &&
    row.waiting &&
    fileViewOf(row.newest) !== "download";
  const history = useRemote<DocumentDetail>(
    data,
    approving ? `pm-document:${row.id}:${row.newest.id}` : "",
    () => api.detail(row.id),
  );
  const versions = shown(history.view)?.versions;
  const warning = versions ? replacementWarning(versions, row.newest.id) : null;
  const approve = async () => {
    if (!rendered || rendered.versionId !== row.newest.id || busy) return;
    onBusy(true);
    setProblem(null);
    try {
      const finish = warning?.switchesOff
        ? data.beginApproval(
            pmId,
            data.reads.get<PmDetail>(`detail:${pmId}`)?.value.pm.version,
            { document: row.id, id: row.newest.id },
          )
        : undefined;
      if (warning?.switchesOff && !finish) {
        return setProblem(workOrderDocumentsCopy.approveFailed);
      }
      const outcome = await approvePmInstruction(
        api,
        {
          id: row.newest.id,
          digest: rendered.digest,
          pm: pmId,
          document: row.id,
        },
        reread,
      );
      if (finish && !finish(outcome.status)) return;
      if (outcome.kind !== "refused" || !outcome.waiting) onChanged();
      if (outcome.kind === "refused") return setProblem(outcome.text);
      onSettled(
        outcome.kind === "approved"
          ? pmCopy.instructionApproved(row.newest.number)
          : null,
      );
    } catch {
      setProblem(workOrderDocumentsCopy.approveFailed);
    } finally {
      onBusy(false);
    }
  };
  return (
    <PushedPage
      title={row.title}
      detail={row.line}
      back={{ ...back, disabled: busy }}
    >
      {problem ? (
        <View style={pad}>
          <Note tone="redline" icon="alert" body={problem} />
        </View>
      ) : null}
      <View style={[styles.viewer, pad]}>
        <DocumentViewer
          key={`${row.newest.id}:${approving}`}
          api={api}
          online={online}
          file={row.newest}
          approving={approving}
          onShown={setRendered}
        />
        {approving && rendered && versions ? (
          <>
            {warning ? <Footnote align="start">{warning.note}</Footnote> : null}
            <ActionButton
              label={workOrderDocumentsCopy.approve(row.newest.number)}
              onPress={() => void approve()}
              disabled={busy}
            />
          </>
        ) : null}
      </View>
      {approving && !versions && history.view.kind !== "loading" ? (
        <RemoteState
          view={history.view}
          subject="instructions"
          timeZone={data.timeZone}
          retry={history.retry}
        />
      ) : null}
    </PushedPage>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  sheetBody: { gap: spacing.lg },
  notes: { gap: spacing.sm },
  viewer: { gap: spacing.lg },
});
