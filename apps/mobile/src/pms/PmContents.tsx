import {
  addPmPart,
  addPmStep,
  type ChecklistStepField,
  type ChecklistStepFields,
  type ChecklistTemplate,
  checklistStepKindLabels,
  checklistStepKinds,
  documentViewOf,
  editPmPart,
  editPmStep,
  insertPmTemplate,
  MAX_PARTS,
  MAX_TEMPLATE_STEPS,
  movePmSection,
  movePmStep,
  type OwnerDocuments,
  type PmCarriesRefusal,
  type PmPartDraft,
  pmChecklistSections,
  removePmPart,
  removePmStep,
  renamePmSection,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useRef, useState } from "react";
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
import { DocumentAction } from "../documents/ui";
import {
  approveProblem,
  type RenderedCopy,
  workOrderDocumentsCopy,
} from "../documents/work-order-documents.ts";
import type { PmDetail } from "./api.ts";
import {
  carriedProblemText,
  listProblem,
  type PmInstructionRow,
  partRefusalAt,
  partRowProblem,
  pmInstructionRows,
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

// Checklist (board 06): sections, steps, and a site template copied in.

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
  const problem =
    refusal?.field === "checklist" ? carriedProblemText(refusal) : null;
  const lastSection = sections.at(-1)?.name ?? "";

  return (
    <>
      <PushedPage title={pmCopy.checklist} back={back} done={back.onPress}>
        {problem ? (
          <View style={pad}>
            <Note
              tone="redline"
              icon="alert"
              body={listProblem(refusal, "checklist") ?? problem}
            />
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
  /** null for a new step. */
  index: number | null;
  section: string;
  onChange: (steps: ChecklistStepFields[]) => void;
  onClose: () => void;
}) {
  const step = index === null ? null : (steps[index] ?? null);
  const [draft, setDraft] = useState<StepDraft>(() =>
    stepDraftOf(step, section),
  );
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
      title={index === null ? pmCopy.newStep : pmCopy.editStep}
      confirm={{
        label: pmCopy.done,
        disabled: false,
        busy: false,
        onPress: confirm,
      }}
      onClose={onClose}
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
              help={pmCopy.limitsHelp}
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
  const confirm = () => {
    if (tooLong) return;
    onChange(renamePmSection(steps, name, typed));
    onClose();
  };
  return (
    <FormSheet
      title={pmCopy.sectionSheet}
      confirm={{
        label: pmCopy.done,
        disabled: false,
        busy: false,
        onPress: confirm,
      }}
      onClose={onClose}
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

// Planned parts: name and quantity (#559 owns stock and units).

export function PartsSetup({
  parts,
  refusal,
  attempted,
  back,
  onChange,
}: {
  parts: readonly PmPartDraft[];
  refusal: PmCarriesRefusal | null;
  /** A save was tried: each row shows its own problem. */
  attempted: boolean;
  back: Back;
  onChange: (parts: PmPartDraft[]) => void;
}) {
  const pad = usePad();
  // Rows have no id of their own; these keep each input with its row.
  const counter = useRef(0);
  const [ids, setIds] = useState(() => parts.map(() => counter.current++));
  const whole = listProblem(refusal, "parts");
  return (
    <PushedPage title={pmCopy.parts} back={back} done={back.onPress}>
      {whole ? (
        <View style={pad}>
          <Note tone="redline" icon="alert" body={whole} />
        </View>
      ) : null}
      {parts.length === 0 ? (
        <EmptyBlock title={pmCopy.noPartsTitle} body={pmCopy.noPartsBody} />
      ) : (
        parts.map((part, i) => {
          const problem =
            partRefusalAt(refusal, i) ??
            (attempted ? partRowProblem(part) : null);
          return (
            <View key={ids[i]} style={[styles.part, pad]}>
              <FieldGroup>
                <Field
                  label={pmCopy.partName}
                  value={part.name}
                  onChangeText={(name) =>
                    onChange(editPmPart(parts, i, { name }))
                  }
                  error={problem?.field === "name" ? problem.text : undefined}
                  autoCapitalize="sentences"
                />
                <Field
                  label={pmCopy.quantity}
                  value={part.quantity}
                  onChangeText={(quantity) =>
                    onChange(editPmPart(parts, i, { quantity }))
                  }
                  error={
                    problem?.field === "quantity" ? problem.text : undefined
                  }
                  keyboardType="decimal-pad"
                />
              </FieldGroup>
              <TextButton
                align="start"
                label={
                  part.name.trim()
                    ? pmCopy.removePart(part.name.trim())
                    : pmCopy.removeThisPart
                }
                onPress={() => {
                  setIds((was) => was.filter((_, at) => at !== i));
                  onChange(removePmPart(parts, i));
                }}
              />
            </View>
          );
        })
      )}
      <View style={[styles.actions, pad]}>
        {parts.length < MAX_PARTS ? (
          <SecondaryAction
            label={pmCopy.addPart}
            onPress={() => {
              setIds((was) => [...was, counter.current++]);
              onChange(addPmPart(parts));
            }}
          />
        ) : null}
      </View>
      <View style={pad}>
        <Footnote>{pmCopy.partsHelp(MAX_PARTS)}</Footnote>
      </View>
    </PushedPage>
  );
}

// Work instructions: the documents machinery on the saved PM (#149).

type InstructionRoute = { kind: "add" } | { kind: "view"; id: string };

export function InstructionsSetup({
  data,
  pmId,
  back,
  onChanged,
}: {
  data: PhonePms;
  /** null on a new PM, which is saved first. */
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
  const [message, setMessage] = useState<string | null>(null);
  const documents = useRemote<OwnerDocuments<"pm">>(
    data,
    api ? `pm-documents:${pmId}` : "",
    () =>
      api ? api.pm(pmId) : Promise.resolve({ kind: "unreachable" as const }),
  );
  const detail = useRemote<PmDetail>(data, `detail:${pmId}`, () =>
    data.api.detail(pmId),
  );
  const list = shown(documents.view);
  const issued = shown(detail.view);
  const rows =
    list && issued
      ? pmInstructionRows(list.documents, issued.instructions)
      : null;
  const open =
    route?.kind === "view" ? rows?.find((r) => r.id === route.id) : undefined;
  const reload = () => {
    documents.retry();
    detail.retry();
  };
  const changed = (text: string) => {
    setRoute(null);
    setBusy(false);
    setMessage(text);
    reload();
    onChanged();
  };
  const loading =
    documents.view.kind !== "ready" ? documents.view : detail.view;

  return (
    <>
      <Layer covered={route !== null}>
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
            view={loading}
            subject="instructions"
            timeZone={data.timeZone}
            retry={reload}
            rows={3}
          />
          {rows && rows.length === 0 ? (
            <EmptyBlock
              title={pmCopy.noInstructionsTitle}
              body={pmCopy.noInstructionsBody}
            />
          ) : rows ? (
            <Section title={pmCopy.instructions} count={rows.length}>
              {rows.map((row) => (
                <InfoRow
                  key={row.id}
                  label={row.title}
                  detail={row.line}
                  onPress={() => {
                    setMessage(null);
                    setRoute({ kind: "view", id: row.id });
                  }}
                />
              ))}
            </Section>
          ) : null}
          {rows?.some((row) => row.issued === null) ? (
            <View style={pad}>
              <Note
                tone="amber"
                icon="alert"
                title={pmCopy.notIssuedTitle}
                body={pmCopy.notIssuedBody}
              />
            </View>
          ) : null}
          {data.online && list?.powers.edit ? (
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
            onPress: () => setRoute(null),
            disabled: busy,
          }}
        >
          <View style={pad}>
            <UploadDocumentForm
              api={api}
              target={{ kind: "new", owner: list.owner }}
              maxBytes={list.max_file_bytes}
              online={data.online}
              onBusy={setBusy}
              onSaved={() => changed(pmCopy.instructionAdded)}
            />
          </View>
        </PushedPage>
      ) : null}
      {route?.kind === "view" && api && open && list ? (
        <InstructionPage
          api={api}
          row={open}
          online={data.online}
          mayApprove={list.powers.approve}
          busy={busy}
          onBusy={setBusy}
          back={{ label: pmCopy.instructions, onPress: () => setRoute(null) }}
          onApproved={(n) => changed(pmCopy.instructionApproved(n))}
          onRefused={reload}
        />
      ) : null}
    </>
  );
}

function InstructionPage({
  api,
  row,
  online,
  mayApprove,
  busy,
  onBusy,
  back,
  onApproved,
  onRefused,
}: {
  api: NonNullable<ReturnType<typeof useDocumentsAccess>>["api"];
  row: PmInstructionRow;
  online: boolean;
  mayApprove: boolean;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  back: Back;
  onApproved: (number: number) => void;
  onRefused: () => void;
}) {
  const pad = usePad();
  const [rendered, setRendered] = useState<RenderedCopy | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const approving =
    online &&
    mayApprove &&
    row.waiting &&
    documentViewOf(row.newest.mime_type) !== "download";
  const approve = async () => {
    if (!rendered || busy) return;
    onBusy(true);
    setProblem(null);
    const answer = await api.approvePm(row.newest.id, rendered.digest);
    onBusy(false);
    if (answer.kind === "ok") return onApproved(row.newest.number);
    setProblem(approveProblem(answer).text);
    onRefused();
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
        {approving && rendered ? (
          <DocumentAction
            label={workOrderDocumentsCopy.approve(row.newest.number)}
            onPress={() => void approve()}
            disabled={busy}
            primary
          />
        ) : null}
      </View>
    </PushedPage>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  sheetBody: { gap: spacing.lg },
  part: { gap: spacing.unit },
  notes: { gap: spacing.sm },
  viewer: { gap: spacing.lg },
});
