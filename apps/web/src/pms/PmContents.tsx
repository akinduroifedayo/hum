import { t } from "@hum/i18n/web";
import {
  addPmPart,
  addPmStep,
  type ChecklistStepFields,
  type ChecklistTemplate,
  editPmPart,
  editPmStep,
  type InstructionRow,
  insertPmTemplate,
  MAX_PARTS,
  MAX_TEMPLATE_STEPS,
  movePmSection,
  movePmStep,
  normaliseStepFields,
  type OwnerDocuments,
  type PmCarriesRefusal,
  type PmPartDraft,
  pmChecklistLine,
  pmChecklistSections,
  pmInstructionsLine,
  pmPartsLine,
  removePmPart,
  removePmStep,
  templateNameProblem,
} from "@hum/session";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { checklistCopy as words } from "../checklist-copy.ts";
import { kindIcons, offeredTemplates } from "../checklist-model.ts";
import { closeOutCopy } from "../close-out-copy.ts";
import { AddDocument } from "../documents/AddDocument.tsx";
import { DocumentDialog } from "../documents/DocumentDialog.tsx";
import { ListError, SkeletonRows } from "../documents/DocumentsSection.tsx";
import { Instruction } from "../documents/WorkOrderDocuments.tsx";
import { words as documentWords } from "../documents-copy.ts";
import {
  type ListEvent,
  type ListState,
  latestRead,
  nextListState,
  shownList,
} from "../documents-model.ts";
import {
  pmInstructionLines,
  pmPartProblemText,
  pmStepProblemText,
  pmTemplateOffered,
} from "../pm-contents-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { SectionLoadFailed, TryAgain } from "../shell/States.tsx";
import type { IconId } from "../shell-model.ts";
import { statesCopy } from "../states-copy.ts";
import { approvalOf, sectionActions } from "../work-order-documents-model.ts";
import { StepEditor } from "../work-orders/ChecklistSection.tsx";
import { stepMeta } from "./PmVersions.tsx";
import type { Pms } from "./usePms.ts";

type Docs = OwnerDocuments<"pm">;
type Row = "checklist" | "instructions" | "parts";

function reducer(state: ListState<Docs>, event: ListEvent<Docs>) {
  return nextListState(state, event);
}

function usePmDocuments(pms: Pms, id: string | null) {
  const api = pms.documentsApi;
  const [state, dispatch] = useReducer(reducer, { kind: "loading" });
  const read = useRef(latestRead(pms.online));
  useEffect(() => read.current.online(pms.online), [pms.online]);
  const refresh = useCallback(async () => {
    if (!api || !id) return;
    await read.current.refresh(() => api.forPm(id), dispatch);
  }, [api, id]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return { state, refresh, list: shownList(state) };
}

/**
 * The setup's `PM contents` (board 05): checklist, work instructions and
 * planned parts, each a row with its summary that opens to edit in the page.
 * The checklist and parts are part of the draft and go out with `Save PM`;
 * work instructions save on their own, and only on a saved PM.
 */
export function PmContents({
  pms,
  id,
  siteName,
  checklist,
  parts,
  savedChecklist,
  problem,
  stopped,
  disabled,
  notify,
  onChecklist,
  onParts,
  onInstructionChanged,
  emptySteps,
}: {
  pms: Pms;
  id: string | null;
  siteName: string;
  checklist: ChecklistStepFields[];
  parts: PmPartDraft[];
  /** The checklist Hum holds for this PM, or null for a new one. */
  savedChecklist: ChecklistStepFields[] | null;
  /** The checklist's or parts' problem to show, kept up to date as they change. */
  problem: PmCarriesRefusal | null;
  /** The problem a save stopped on; a new one opens its row and takes focus. */
  stopped: PmCarriesRefusal | null;
  disabled: boolean;
  notify: (message: string) => void;
  onChecklist: (steps: ChecklistStepFields[]) => void;
  onParts: (parts: PmPartDraft[]) => void;
  onInstructionChanged: () => void;
  /** New PM's empty checklist names drafting while it is open (#525). */
  emptySteps?: string;
}) {
  const base = useId();
  const [open, setOpen] = useState<ReadonlySet<Row>>(new Set());
  const docs = usePmDocuments(pms, id);
  const focusTo = useRef<string | null>(null);

  useEffect(() => {
    if (!stopped) return;
    setOpen((was) => new Set(was).add(stopped.field));
    focusTo.current =
      stopped.index === undefined
        ? null
        : stopped.field === "checklist"
          ? `pm-step-${stopped.index}`
          : `pm-part-${stopped.index}-${stopped.problem === "quantity" ? "quantity" : "name"}`;
  }, [stopped]);
  useEffect(() => {
    if (!focusTo.current) return;
    const target = document.getElementById(focusTo.current);
    if (!target) return;
    focusTo.current = null;
    target.focus();
  });

  const toggle = (row: Row) =>
    setOpen((was) => {
      const next = new Set(was);
      if (!next.delete(row)) next.add(row);
      return next;
    });

  const instructionsLine = !id
    ? t("web.pm-contents.instructionsNewPm")
    : docs.list
      ? pmInstructionsLine(pmInstructionLines(docs.list.instructions ?? []))
      : docs.state.kind === "failed"
        ? documentWords.loadFailedTitle
        : t("web.pm-contents.instructionsLoading");

  const row = (
    key: Row,
    icon: IconId,
    title: string,
    summary: string,
    panel: ReactNode,
  ) => {
    const shown = open.has(key);
    return (
      <div className={`pm-contents-row${shown ? " is-open" : ""}`}>
        <button
          type="button"
          className="pm-contents-head"
          aria-expanded={shown}
          aria-controls={`${base}-${key}`}
          onClick={() => toggle(key)}
        >
          <span className="pm-carry-icon" aria-hidden="true">
            <Icon id={icon} size={16} />
          </span>
          <span className="pm-carry-text">
            <span className="pm-carry-title">{title}</span>
            <span className="pm-meta">{summary}</span>
          </span>
          <span className="pm-contents-toggle">
            {shown ? t("web.pm-contents.close") : t("web.pm-contents.edit")}
          </span>
        </button>
        {shown ? (
          <div id={`${base}-${key}`} className="pm-contents-panel">
            {panel}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <fieldset className="pm-card pm-contents" disabled={disabled}>
      <legend className="hum-type-title-section">
        {t("web.pm-contents.contents")}
      </legend>
      <div className="pm-contents-rows">
        {row(
          "checklist",
          "checklist",
          t("web.pm-contents.checklist"),
          pmChecklistLine(checklist),
          <ChecklistPanel
            pms={pms}
            id={id}
            siteName={siteName}
            steps={checklist}
            saved={savedChecklist}
            problem={problem?.field === "checklist" ? problem : null}
            notify={notify}
            onChange={onChecklist}
            empty={emptySteps}
          />,
        )}
        {row(
          "instructions",
          "doc",
          t("web.pm-contents.instructions"),
          instructionsLine,
          <InstructionsPanel
            pms={pms}
            id={id}
            docs={docs}
            notify={notify}
            onChanged={onInstructionChanged}
          />,
        )}
        {row(
          "parts",
          "part",
          t("web.pm-contents.parts"),
          pmPartsLine(parts),
          <PartsPanel
            parts={parts}
            problem={problem?.field === "parts" ? problem : null}
            onChange={onParts}
          />,
        )}
      </div>
    </fieldset>
  );
}

type Editing = { index: number } | "new" | null;

function savedStepIndex(
  before: readonly ChecklistStepFields[],
  index: number | null,
  after: readonly ChecklistStepFields[],
  fields: ChecklistStepFields,
): number {
  const { section } = normaliseStepFields(fields);
  return index !== null && before[index]?.section === section
    ? index
    : after.map((s) => s.section).lastIndexOf(section);
}

export function ChecklistPanel({
  pms,
  id,
  siteName,
  steps,
  saved,
  problem,
  notify,
  onChange,
  empty,
  templates = true,
}: {
  pms: Pms;
  id: string | null;
  siteName: string;
  steps: ChecklistStepFields[];
  saved: ChecklistStepFields[] | null;
  problem: PmCarriesRefusal | null;
  notify: (message: string) => void;
  onChange: (steps: ChecklistStepFields[]) => void;
  empty?: string;
  /** A route's checkpoint has no template to use or save (#522). */
  templates?: boolean;
}) {
  const [editing, setEditing] = useState<Editing>(null);
  const [panel, setPanel] = useState<"use" | "save" | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const addRef = useRef<HTMLButtonElement>(null);
  const sections = pmChecklistSections(steps);
  const names = sections.map((s) => s.name).filter((n) => n !== "");
  const lastSection = sections.at(-1)?.name ?? "";
  const mayUse = templates && pms.workOrdersApi !== undefined;
  const maySave =
    templates &&
    id !== null &&
    pms.online &&
    pmTemplateOffered(steps, saved, pms.may);
  const announce = (text: string) => setAnnouncement(text);
  const focusStep = (index: number) =>
    requestAnimationFrame(() =>
      document.getElementById(`pm-step-${index}`)?.focus(),
    );

  const editor = (index: number | null) => (
    <StepEditor
      key={index ?? "new"}
      nested
      number={index === null ? steps.length + 1 : index + 1}
      step={index === null ? null : (steps[index] ?? null)}
      section={
        index === null ? lastSection : (steps[index]?.section ?? lastSection)
      }
      sections={names}
      online
      submitLabel={t("web.pm-contents.done")}
      announce={announce}
      onCancel={() => {
        setEditing(null);
        if (index === null)
          requestAnimationFrame(() => addRef.current?.focus());
        else focusStep(index);
      }}
      onSave={async (fields) => {
        const next =
          index === null
            ? addPmStep(steps, fields)
            : editPmStep(steps, index, fields);
        onChange(next);
        setEditing(null);
        const at = savedStepIndex(steps, index, next, fields);
        if (at >= 0) focusStep(at);
        return null;
      }}
    />
  );

  return (
    <div className="pm-checklist">
      {steps.length === 0 && editing !== "new" ? (
        <p className="pm-carry-empty">
          {empty ?? t("web.pm-contents.noSteps")}
        </p>
      ) : null}
      {sections.map((section, at) => (
        <div key={section.name} className="cl-group">
          {section.name !== "" || sections.length > 1 ? (
            <div className="pm-section-head">
              <h4 className="cl-group-head">
                <span className="cl-group-name">
                  {section.name || words.noSection}
                </span>
              </h4>
              {sections.length > 1 ? (
                <span className="cl-row-actions">
                  {at > 0 ? (
                    <button
                      type="button"
                      className="co-icon-button"
                      aria-label={t("web.pm-contents.moveSectionUp", {
                        name: section.name || words.noSection,
                      })}
                      onClick={() =>
                        onChange(movePmSection(steps, section.name, -1))
                      }
                    >
                      <Icon id="arrow-up" size={16} />
                    </button>
                  ) : null}
                  {at < sections.length - 1 ? (
                    <button
                      type="button"
                      className="co-icon-button"
                      aria-label={t("web.pm-contents.moveSectionDown", {
                        name: section.name || words.noSection,
                      })}
                      onClick={() =>
                        onChange(movePmSection(steps, section.name, 1))
                      }
                    >
                      <Icon id="arrow-down" size={16} />
                    </button>
                  ) : null}
                </span>
              ) : null}
            </div>
          ) : null}
          <ol className="cl-steps">
            {section.steps.map(({ index, step }, n) =>
              typeof editing === "object" && editing?.index === index ? (
                editor(index)
              ) : (
                <li
                  key={`${index}-${step.title}`}
                  id={`pm-step-${index}`}
                  className="cl-step"
                  tabIndex={-1}
                >
                  <span className="cl-num wo-mono" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span className="cl-icon" aria-hidden="true">
                    <Icon id={kindIcons[step.kind]} size={20} />
                  </span>
                  <div className="cl-body">
                    <p className="cl-title">
                      <span className="sr-only">
                        {words.stepLabel(index + 1)}:{" "}
                      </span>
                      {step.title}
                    </p>
                    <p className="cl-meta">{stepMeta(step)}</p>
                    {problem?.index === index ? (
                      <p className="co-error" role="alert">
                        {pmStepProblemText(problem.problem)}
                      </p>
                    ) : null}
                  </div>
                  {editing === null ? (
                    <div className="cl-row-actions">
                      {n > 0 ? (
                        <button
                          type="button"
                          className="co-icon-button"
                          aria-label={t(
                            "web.work-orders.ChecklistSection.StepRowView.aria-label",
                            { number: index + 1 },
                          )}
                          onClick={() => {
                            onChange(movePmStep(steps, index, -1));
                            focusStep(index - 1);
                          }}
                        >
                          <Icon id="arrow-up" size={16} />
                        </button>
                      ) : null}
                      {n < section.steps.length - 1 ? (
                        <button
                          type="button"
                          className="co-icon-button"
                          aria-label={t(
                            "web.work-orders.ChecklistSection.StepRowView.aria-label.2",
                            { number: index + 1 },
                          )}
                          onClick={() => {
                            onChange(movePmStep(steps, index, 1));
                            focusStep(index + 1);
                          }}
                        >
                          <Icon id="arrow-down" size={16} />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="co-icon-button"
                        aria-label={words.editStep(index + 1)}
                        onClick={() => {
                          setPanel(null);
                          setEditing({ index });
                        }}
                      >
                        <Icon id="pencil" size={16} />
                      </button>
                      <button
                        type="button"
                        className="co-icon-button"
                        aria-label={words.removeStep(index + 1)}
                        onClick={() => {
                          onChange(removePmStep(steps, index));
                          requestAnimationFrame(() => addRef.current?.focus());
                        }}
                      >
                        <Icon id="close" size={16} />
                      </button>
                    </div>
                  ) : null}
                </li>
              ),
            )}
          </ol>
        </div>
      ))}
      {problem && problem.index === undefined ? (
        <p className="co-error" role="alert">
          {pmStepProblemText(problem.problem)}
        </p>
      ) : null}
      {editing === "new" ? <ol className="cl-steps">{editor(null)}</ol> : null}
      {panel === "use" && pms.workOrdersApi ? (
        <UseTemplate
          api={pms.workOrdersApi}
          siteId={pms.siteId}
          siteName={siteName}
          steps={steps}
          onApplied={(next, template) => {
            onChange(next);
            setPanel(null);
            notify(
              t("web.pm-contents.templateCopied", { name: template.name }),
            );
          }}
          onCancel={() => setPanel(null)}
        />
      ) : null}
      {panel === "save" && id ? (
        <SaveTemplate
          pms={pms}
          id={id}
          onDone={(template) => {
            setPanel(null);
            if (template) notify(words.templateSaved(template.name));
          }}
        />
      ) : null}
      {editing === null && panel === null ? (
        <div className="cl-add">
          <button
            ref={addRef}
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={steps.length >= MAX_TEMPLATE_STEPS}
            onClick={() => setEditing("new")}
          >
            <Icon id="plus" size={14} />
            {words.addStep}
          </button>
          {mayUse ? (
            <button
              type="button"
              className="hum-btn pm-ghost"
              onClick={() => setPanel("use")}
            >
              {words.useTemplate}
            </button>
          ) : null}
          {maySave ? (
            <button
              type="button"
              className="hum-btn pm-ghost"
              onClick={() => setPanel("save")}
            >
              {words.saveTemplate}
            </button>
          ) : null}
        </div>
      ) : null}
      {pms.may.templates && id && steps.length > 0 && !maySave && pms.online ? (
        <p className="pm-meta">{t("web.pm-contents.templateAfterSave")}</p>
      ) : null}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
    </div>
  );
}

type TemplatesLoad =
  | { kind: "loading" }
  | { kind: "loaded"; templates: ChecklistTemplate[] }
  | { kind: "failed" };

function UseTemplate({
  api,
  siteId,
  siteName,
  steps,
  onApplied,
  onCancel,
}: {
  api: NonNullable<Pms["workOrdersApi"]>;
  siteId: string;
  siteName: string;
  steps: ChecklistStepFields[];
  onApplied: (
    steps: ChecklistStepFields[],
    template: ChecklistTemplate,
  ) => void;
  onCancel: () => void;
}) {
  const base = useId();
  const [load, setLoad] = useState<TemplatesLoad>({ kind: "loading" });
  const [chosen, setChosen] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const selectRef = useRef<HTMLSelectElement>(null);

  const read = useCallback(() => {
    setLoad({ kind: "loading" });
    void api.checklistTemplates(siteId).then((result) => {
      setLoad(
        result.ok
          ? { kind: "loaded", templates: offeredTemplates(result.value) }
          : { kind: "failed" },
      );
    });
  }, [api, siteId]);
  useEffect(read, [read]);
  useEffect(() => {
    if (load.kind === "loaded") selectRef.current?.focus();
  }, [load.kind]);

  const templates = load.kind === "loaded" ? load.templates : [];
  const template = templates.find((x) => x.id === chosen) ?? null;

  const apply = () => {
    if (!template) return;
    const next = insertPmTemplate(steps, template);
    if (!next)
      return setProblem(
        t("web.pm-contents.templateTooBig", {
          name: template.name,
          max: MAX_TEMPLATE_STEPS,
        }),
      );
    onApplied(next, template);
  };

  return (
    <div className="cl-panel">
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
          <select
            id={`${base}-template`}
            ref={selectRef}
            className="hum-input co-select"
            value={chosen}
            onChange={(e) => {
              setChosen(e.target.value);
              setProblem(null);
            }}
          >
            <option value="">{words.chooseTemplate}</option>
            {templates.map((x) => (
              <option key={x.id} value={x.id}>
                {words.templateOption(x.name, x.steps.length)}
              </option>
            ))}
          </select>
        </div>
      )}
      {problem ? (
        <p className="co-error" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="co-actions">
        {templates.length > 0 ? (
          <button
            type="button"
            className="hum-btn hum-btn--primary"
            disabled={!template}
            onClick={apply}
          >
            {words.applyTemplate}
          </button>
        ) : null}
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onCancel}
        >
          {words.cancel}
        </button>
      </div>
    </div>
  );
}

function SaveTemplate({
  pms,
  id,
  onDone,
}: {
  pms: Pms;
  id: string;
  onDone: (template: ChecklistTemplate | null) => void;
}) {
  const base = useId();
  const [name, setName] = useState("");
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

  const submit = async () => {
    if (!pms.online || busy) return;
    setShown(true);
    if (problem) return;
    setBusy(true);
    const result = await pms.api.saveTemplate(pms.siteId, id, name);
    setBusy(false);
    if (result.ok) return onDone(result.value);
    const known = words.refused as Record<string, string>;
    setRefused(
      known[result.error.error] ?? t("web.pm-contents.templateFailed"),
    );
  };

  return (
    <div className="cl-panel">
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
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            void submit();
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
          type="button"
          className="hum-btn hum-btn--primary"
          disabled={!pms.online || busy}
          aria-busy={busy ? true : undefined}
          onClick={() => void submit()}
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
    </div>
  );
}

type Opened = { id: string; version?: string; issued?: string | null };

function InstructionsPanel({
  pms,
  id,
  docs,
  notify,
  onChanged,
}: {
  pms: Pms;
  id: string | null;
  docs: ReturnType<typeof usePmDocuments>;
  notify: (message: string) => void;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState<Opened | null>(null);
  const [adding, setAdding] = useState(false);
  const api = pms.documentsApi;
  if (!id || !api)
    return <p className="pm-meta">{t("web.pm-contents.instructionsNewPm")}</p>;
  const { state, list, refresh } = docs;
  const actions = list ? sectionActions(list.powers, pms.online, false) : null;
  const instructions = list?.instructions ?? [];
  const unapproved = instructions.some((r) => r.state.kind === "unapproved");
  const approval = open ? approvalOf(state, open.id) : null;

  const approve = async (versionId: string, number: number, digest: string) => {
    const result = await api.approveOnPm(versionId, digest);
    void refresh();
    if (!result.ok) return result.error;
    notify(documentWords.approvedToast(number));
    setOpen(null);
    onChanged();
    return null;
  };

  const openRow = (row: InstructionRow, version?: { version_id: string }) =>
    setOpen({
      id: row.id,
      version: version?.version_id ?? row.open.id,
      issued: row.state.kind === "issued" ? row.state.issued.id : null,
    });

  return (
    <div className="pm-instructions">
      <p className="pm-meta">{t("web.pm-contents.instructionsOwn")}</p>
      {actions?.offlineNote ? (
        <div className="wo-note" role="status">
          <Icon id="wifi-off" size={16} />
          <p>{documentWords.offlineNote}</p>
        </div>
      ) : null}
      {state.kind === "loading" ? <SkeletonRows issued /> : null}
      {state.kind === "failed" && list === null ? (
        <SectionLoadFailed
          title={documentWords.loadFailedTitle}
          body={statesCopy.serverBody}
          offlineBody={documentWords.loadOfflineBody}
          offline={!pms.online}
          onRetry={() => void refresh()}
        />
      ) : null}
      {state.kind === "failed" && list !== null ? (
        <ListError kept onRetry={() => void refresh()} />
      ) : null}
      {list ? (
        instructions.length === 0 ? (
          <p className="pm-carry-empty">
            {t("web.pm-contents.noInstructions")}
          </p>
        ) : (
          <ul className="doc-rows">
            {instructions.map((row) => (
              <Instruction
                key={row.id}
                row={row}
                online={pms.online}
                code=""
                refused={null}
                confirm={null}
                onOpen={(version) => openRow(row, version)}
                onUse={() => {}}
                onConfirm={() => {}}
                onCancel={() => {}}
              />
            ))}
          </ul>
        )
      ) : null}
      {unapproved ? (
        <p className="pm-state-note" role="note">
          <Icon id="approval" size={16} />
          <span>{t("web.pm-contents.instructionsUnapproved")}</span>
        </p>
      ) : null}
      {actions?.add ? (
        <div className="cl-add">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => setAdding(true)}
          >
            <Icon id="plus" size={14} />
            {documentWords.addInstruction}
          </button>
        </div>
      ) : null}
      {/* Outside the setup form: a nested form's submit stops at itself, so
          React never sees it and the browser reloads the page. */}
      {open
        ? createPortal(
            <DocumentDialog
              api={api}
              documentId={open.id}
              online={pms.online}
              {...(open.version ? { version: open.version } : {})}
              issuedVersionId={open.issued ?? null}
              {...(approval
                ? {
                    approve: {
                      ...approval,
                      onApprove: (digest: string) =>
                        approve(approval.versionId, approval.number, digest),
                    },
                  }
                : {})}
              notify={notify}
              onClose={(changed) => {
                setOpen(null);
                if (changed) {
                  void refresh();
                  onChanged();
                }
              }}
            />,
            document.body,
          )
        : null}
      {adding && list
        ? createPortal(
            <AddDocument
              instruction
              ports={(title, safety) =>
                api.uploadTo({
                  kind: "new",
                  owner: { kind: "pm", id },
                  title,
                  safety,
                })
              }
              maxBytes={list.max_file_bytes}
              online={pms.online}
              onClose={(title) => {
                setAdding(false);
                if (title) {
                  notify(documentWords.added(title));
                  void refresh();
                  onChanged();
                }
              }}
            />,
            document.body,
          )
        : null}
    </div>
  );
}

function PartsPanel({
  parts,
  problem,
  onChange,
}: {
  parts: PmPartDraft[];
  problem: PmCarriesRefusal | null;
  onChange: (parts: PmPartDraft[]) => void;
}) {
  const addRef = useRef<HTMLButtonElement>(null);
  const focus = (index: number) =>
    requestAnimationFrame(() =>
      document.getElementById(`pm-part-${index}-name`)?.focus(),
    );

  return (
    <div className="pm-parts">
      {parts.length === 0 ? (
        <p className="pm-carry-empty">{t("web.pm-contents.noParts")}</p>
      ) : (
        <ol className="pm-part-list">
          {parts.map((part, index) => {
            const error =
              problem?.index === index
                ? pmPartProblemText(problem.problem)
                : null;
            const errorId = `pm-part-${index}-error`;
            const describe = error ? { "aria-describedby": errorId } : {};
            return (
              <li key={index} className="pm-part">
                <div className="pm-part-fields">
                  <div className="co-field">
                    <label
                      htmlFor={`pm-part-${index}-name`}
                      className="hum-label"
                    >
                      {closeOutCopy.partNameLabel(index + 1)}
                    </label>
                    <input
                      id={`pm-part-${index}-name`}
                      className="hum-input"
                      value={part.name}
                      aria-invalid={
                        error && problem?.problem !== "quantity"
                          ? true
                          : undefined
                      }
                      {...describe}
                      onChange={(e) =>
                        onChange(
                          editPmPart(parts, index, { name: e.target.value }),
                        )
                      }
                    />
                  </div>
                  <div className="co-field pm-part-quantity">
                    <label
                      htmlFor={`pm-part-${index}-quantity`}
                      className="hum-label"
                    >
                      {closeOutCopy.quantityLabel(index + 1)}
                    </label>
                    <input
                      id={`pm-part-${index}-quantity`}
                      className="hum-input wo-mono"
                      inputMode="decimal"
                      value={part.quantity}
                      aria-invalid={
                        error && problem?.problem === "quantity"
                          ? true
                          : undefined
                      }
                      {...describe}
                      onChange={(e) =>
                        onChange(
                          editPmPart(parts, index, {
                            quantity: e.target.value,
                          }),
                        )
                      }
                    />
                  </div>
                  <button
                    type="button"
                    className="co-icon-button pm-part-remove"
                    aria-label={t("web.pm-contents.removePart", {
                      n: index + 1,
                    })}
                    onClick={() => {
                      onChange(removePmPart(parts, index));
                      requestAnimationFrame(() => addRef.current?.focus());
                    }}
                  >
                    <Icon id="close" size={16} />
                  </button>
                </div>
                {error ? (
                  <p id={errorId} className="co-error" role="alert">
                    {error}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
      {problem && problem.index === undefined ? (
        <p className="co-error" role="alert">
          {pmPartProblemText(problem.problem)}
        </p>
      ) : null}
      <div className="cl-add">
        <button
          ref={addRef}
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={parts.length >= MAX_PARTS}
          onClick={() => {
            onChange(addPmPart(parts));
            focus(parts.length);
          }}
        >
          <Icon id="plus" size={14} />
          {t("web.pm-contents.addPart")}
        </button>
      </div>
    </div>
  );
}
