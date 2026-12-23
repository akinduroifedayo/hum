import { t } from "@hum/i18n/web";
import {
  type AskDraft,
  type AssetDowntime,
  type ChecklistFollowUp,
  type CriticalityAnswers,
  calculatedLabourText,
  draftChanges,
  draftOf,
  emptyDraft,
  labourCopy,
  type MainPhoto,
  type MediaKind,
  moveFrom,
  type Priority,
  type PrioritySetting,
  planOf,
  priorities,
  type ReadinessCheckName,
  readinessCheckLabels,
  readinessChecks,
  type SiteCrew,
  type SitePerson,
  type SiteShift,
  startMoveNotice,
  subTypesFor,
  urgencies,
  urgencyLabels,
  urgencyLines,
  type WorkOrder,
  type WorkOrderDetail,
  type WorkOrderPlan,
  type WorkSubType,
  type WorkType,
  withWorkType,
  workTypeLabels,
  workTypes,
} from "@hum/session";
import {
  type FormEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Checkbox } from "@/checkbox.tsx";
import {
  Menu,
  MenuItem,
  MenuList,
  MenuReturnContext,
  MenuSection,
  MenuSeparator,
  MenuTrigger,
} from "@/menu.tsx";
import { Radio, RadioGroup } from "@/radio.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { Modal, Row } from "../asset-types/TypeDialogs.tsx";
import { critChip } from "../criticality-model.ts";
import { lookIsNext } from "../look.ts";
import { mediaCopy } from "../media-copy.ts";
import { markProblem, markReasonError } from "../media-model.ts";
import { readinessCopy } from "../readiness-copy.ts";
import {
  choiceChanges,
  choiceOf,
  noteError,
  startPrompt,
} from "../readiness-model.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { RecordPicker } from "../shell/RecordPicker.tsx";
import type { WorkOrdersResult } from "../work-orders-api.ts";
import { workOrdersCopy as words } from "../work-orders-copy.ts";
import {
  backIntroOf,
  clearedSchedule,
  codeOf,
  createInput,
  type FormProblems,
  finishLine,
  formProblems,
  humPriority,
  type MoveOption,
  newPriority,
  overrideOf,
  type PriorityCard,
  planContractors,
  planErrors,
  planFacts,
  planPeople,
  planSteps,
  priorityCard,
  reasonError,
  refusalReloads,
  refusalText,
  shiftChoices,
  shiftPatternHelp,
  toggleAssignee,
  type WorkOrderDialog,
  type WorkOrderForm,
  withLead,
} from "../work-orders-model.ts";
import { GuestInvite, type InviteGuest } from "./GuestInvite.tsx";
import type { WorkOrders } from "./useWorkOrders.ts";

export interface WorkPlace {
  id: string;
  name: string;
  code: string | null;
  path: string;
}

export interface WorkAsset {
  id: string;
  name: string;
  code: string | null;
  location_id: string;
  state: string;
  criticality: CriticalityAnswers | null;
  downtime?: AssetDowntime | null;
  asset_type_id?: string | null;
  main_photo?: MainPhoto | null;
}

/** The site's shifts, crews and people, to name and pick a plan (#157). */
export interface PlanContext {
  shifts: readonly SiteShift[];
  crews: readonly SiteCrew[];
  people: readonly SitePerson[];
  /** Inviting a contractor guest here (#176), for those who may; else absent. */
  inviteGuest?: InviteGuest;
  /** The site's today, the earliest guest end date. */
  today?: string;
}

interface Shared {
  works: WorkOrders;
  online: boolean;
  notify: (text: string, done?: boolean) => void;
  onClose: () => void;
  onRefused: () => void;
  /** The viewer may add a checklist (`buildChecklists`), for Hum's no-checklist refusal (#400). */
  mayBuildChecklists: boolean;
}

export function WorkOrderDialogs({
  dialog,
  detail,
  subTypes,
  assets,
  places,
  setting,
  mayOverride,
  mayPlanLabour,
  timeZone,
  plan,
  onCreated,
  onNext,
  ...shared
}: Shared & {
  plan: PlanContext;
  /** Opens the dialog that follows this one (the move-back reason after a day and shift pick). */
  onNext: (next: WorkOrderDialog) => void;
  dialog: WorkOrderDialog | null;
  detail: WorkOrderDetail | null;
  subTypes: readonly WorkSubType[];
  assets: readonly WorkAsset[];
  places: readonly WorkPlace[];
  setting: PrioritySetting | null;
  mayOverride: boolean;
  mayPlanLabour: boolean;
  timeZone: string;
  onCreated: (id: string) => void;
}) {
  if (!dialog) return null;
  const order = detail?.work_order ?? null;
  if (dialog.kind === "new")
    return (
      <FormDialog
        {...shared}
        order={null}
        source={dialog.source}
        stepFollowUp={dialog.stepFollowUp}
        asked={dialog.draft}
        subTypes={subTypes}
        assets={assets}
        places={places}
        setting={setting}
        mayOverride={mayOverride && !dialog.stepFollowUp}
        mayPlanLabour={mayPlanLabour}
        onCreated={onCreated}
      />
    );
  if (!order || !detail || order.id !== dialog.id) return null;
  if (dialog.kind === "edit")
    return (
      <FormDialog
        {...shared}
        order={order}
        subTypes={subTypes}
        assets={assets}
        places={places}
        setting={setting}
        mayOverride={false}
        mayPlanLabour={mayPlanLabour}
        onCreated={onCreated}
      />
    );
  if (dialog.kind === "priority")
    return setting ? (
      <PriorityDialog
        {...shared}
        detail={detail}
        setting={setting}
        timeZone={timeZone}
      />
    ) : null;
  if (dialog.kind === "plan")
    return (
      <PlanDialog
        {...shared}
        order={order}
        plan={plan}
        then={dialog.then}
        onNext={onNext}
      />
    );
  if (dialog.kind === "close") return <CloseDialog {...shared} order={order} />;
  if (dialog.kind === "start") return <StartDialog {...shared} order={order} />;
  if (dialog.kind === "readinessChoose")
    return <ChooseChecksDialog {...shared} order={order} />;
  if (dialog.kind === "readinessSetBack")
    return <SetBackDialog {...shared} order={order} check={dialog.check} />;
  if (dialog.kind === "deleteRecording")
    return (
      <DeleteRecordingDialog {...shared} order={order} media={dialog.media} />
    );
  if (dialog.kind === "markMissing")
    return (
      <MarkMissingDialog
        {...shared}
        order={order}
        media={dialog.media}
        kind={dialog.mediaKind}
      />
    );
  return (
    <ReasonDialog
      {...shared}
      order={order}
      kind={dialog.kind}
      to={dialog.to}
      shifts={plan.shifts}
    />
  );
}

function useSend(shared: Shared, order: WorkOrder | null) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const sending = useRef(false);
  const send = async (
    call: () => Promise<WorkOrdersResult<{ work_order: WorkOrder }>>,
    done: (order: WorkOrder) => string,
  ): Promise<WorkOrder | null> => {
    if (sending.current) return null;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    const result = await call();
    sending.current = false;
    setBusy(false);
    if (result.ok) {
      shared.onClose();
      shared.notify(done(result.value.work_order), true);
      return result.value.work_order;
    }
    setProblem(
      refusalText(
        result.error,
        order ? codeOf(order) : words.thisWorkOrder,
        null,
        order
          ? {
              workType: order.work_type,
              mayAuthor: shared.mayBuildChecklists,
            }
          : undefined,
      ),
    );
    if (refusalReloads(result.error)) shared.onRefused();
    return null;
  };
  return { busy, problem, send };
}

function LabourFields({
  form,
  problems,
  busy,
  set,
}: {
  form: WorkOrderForm;
  problems: FormProblems;
  busy: boolean;
  set: (patch: Partial<WorkOrderForm>) => void;
}) {
  const override = useRef<HTMLInputElement>(null);
  return (
    <>
      <Row
        label={labourCopy.crewSize}
        help={labourCopy.crewSizeHelp}
        error={problems.headcount}
      >
        {(control) => (
          <div className="wo-hours">
            <input
              {...control}
              className="hum-input"
              inputMode="numeric"
              value={form.headcount}
              disabled={busy}
              onChange={(e) => set({ headcount: e.target.value })}
            />
          </div>
        )}
      </Row>
      <Row
        label={labourCopy.overrideLabel}
        help={labourCopy.overrideHelp(calculatedLabourText(form))}
        error={problems.labour_override}
      >
        {(control) => (
          <>
            <div className="wo-hours">
              <input
                {...control}
                ref={override}
                className="hum-input"
                inputMode="decimal"
                value={form.labour_override}
                disabled={busy}
                onChange={(e) => set({ labour_override: e.target.value })}
              />
              <span>{words.hours}</span>
            </div>
            {form.labour_override.trim() === "" ? null : (
              <button
                type="button"
                className="wo-link"
                disabled={busy}
                onClick={() => {
                  set({ labour_override: "" });
                  override.current?.focus();
                }}
              >
                {labourCopy.useCalculated}
              </button>
            )}
          </>
        )}
      </Row>
    </>
  );
}

function FormDialog({
  order,
  source,
  stepFollowUp,
  asked,
  subTypes,
  assets,
  places,
  setting,
  mayOverride,
  mayPlanLabour,
  onCreated,
  ...shared
}: Shared & {
  order: WorkOrder | null;
  source?: WorkOrder;
  stepFollowUp?: ChecklistFollowUp;
  /** Ask Hum's draft, which carries the job it follows. */
  asked?: AskDraft;
  subTypes: readonly WorkSubType[];
  assets: readonly WorkAsset[];
  places: readonly WorkPlace[];
  setting: PrioritySetting | null;
  mayOverride: boolean;
  mayPlanLabour: boolean;
  onCreated: (id: string) => void;
}) {
  const editing = order !== null;
  /** The job this one follows. */
  const origin =
    source ?? (asked && { ...asked.source, asset_id: asked.asset_id });
  const [form, setForm] = useState<WorkOrderForm>(() => {
    if (order) return draftOf(order);
    const place = source ?? asked;
    const draft = emptyDraft(
      place && {
        on: place.asset_id ? "asset" : "location",
        asset_id: place.asset_id,
        location_id: place.location_id,
        ...(asked ? { title: asked.title } : {}),
      },
    );
    if (!stepFollowUp) return draft;
    return {
      ...draft,
      work_type: stepFollowUp.work_type,
      title: stepFollowUp.title,
      description: stepFollowUp.description,
    };
  });
  const [tried, setTried] = useState(false);
  const [id] = useState(() => crypto.randomUUID());
  const urgencyName = useId();
  const { busy, problem, send } = useSend(shared, order);
  const made = !editing && setting ? newPriority(form, assets, setting) : null;
  const given = made?.given ?? null;
  const problems = tried ? formProblems(form, editing, given) : {};
  const set = (patch: Partial<WorkOrderForm>) =>
    setForm((was) => ({ ...was, ...patch }));
  const locations = places.map(({ id, code, path, name }) => ({
    id,
    code,
    name: [path, name].filter(Boolean).join(" › "),
  }));
  const paths = new Map(locations.map(({ id, name }) => [id, name]));
  const live = assets
    .filter((a) => a.state !== "retired")
    .map((asset) => ({
      id: asset.id,
      name: asset.name,
      code: asset.code,
      detail: paths.get(asset.location_id),
    }));
  const chosenAsset = assets.find((a) => a.id === form.asset_id);
  const subs = subTypesFor(subTypes, form.work_type);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!shared.online) return;
    if (Object.keys(formProblems(form, editing, given)).length > 0) {
      const fields = e.currentTarget;
      requestAnimationFrame(() => {
        const target = fields.querySelector<HTMLElement>(
          'input[aria-invalid="true"],textarea[aria-invalid="true"],[role="radiogroup"][aria-invalid="true"] input',
        );
        target?.focus({ preventScroll: true });
        target?.scrollIntoView({ block: "center" });
      });
      return;
    }
    if (order) {
      const changes = draftChanges(form, order);
      if (Object.keys(changes).length === 0) {
        shared.onClose();
        return;
      }
      void send(
        () => shared.works.update(order.id, changes),
        (saved) => words.saved(codeOf(saved)),
      );
    } else
      void send(
        () =>
          shared.works.create({
            ...createInput(form, id, given),
            ...(origin ? { follow_up_of: origin.id } : {}),
            ...(stepFollowUp
              ? { follow_up_step_id: stepFollowUp.follow_up_step_id }
              : {}),
          }),
        (made) => words.createdToast(codeOf(made)),
      ).then((made) => {
        if (made) onCreated(made.id);
      });
  };

  return (
    <Modal
      width={640}
      className="wo-compose"
      title={
        order
          ? words.editTitle(codeOf(order))
          : origin
            ? words.followUpTitle
            : words.newTitle
      }
      intro={
        order
          ? words.editIntro
          : origin
            ? words.followUpOf(codeOf(origin), origin.title)
            : words.newIntro
      }
      busy={busy}
      onClose={shared.onClose}
      onSubmit={onSubmit}
      body={
        <>
          {editing ? null : stepFollowUp && source ? (
            <p className="at-help">{stepFollowUp.line}</p>
          ) : (
            <div className="wo-target">
              <fieldset className="wo-fieldset">
                <legend className="hum-label">{words.workIsOn}</legend>
                <SegmentedControl
                  className="wo-on"
                  aria-label={words.workIsOn}
                  isDisabled={busy}
                  selectedKeys={[form.on]}
                  onSelectionChange={onChoice<"asset" | "location">((on) =>
                    set({ on }),
                  )}
                >
                  {(["asset", "location"] as const).map((on) => (
                    <SegmentedControlItem key={on} id={on}>
                      {on === "asset" ? words.anAsset : words.aLocation}
                    </SegmentedControlItem>
                  ))}
                </SegmentedControl>
              </fieldset>

              {form.on === "asset" ? (
                <RecordPicker
                  key="asset"
                  label={words.asset}
                  placeholder={words.chooseAsset}
                  options={live}
                  value={form.asset_id}
                  disabled={busy}
                  onChange={(asset_id) => set({ asset_id })}
                  error={problems.place}
                  hint={
                    chosenAsset ? (
                      <span className="wo-picked">
                        <span className="wo-crit">
                          {critChip(chosenAsset.criticality).text}
                        </span>
                        {paths.get(chosenAsset.location_id)}
                        {origin?.asset_id && origin.asset_id === form.asset_id
                          ? words.followUpAsset(codeOf(origin))
                          : null}
                      </span>
                    ) : undefined
                  }
                />
              ) : (
                <RecordPicker
                  key="location"
                  label={words.location}
                  placeholder={words.chooseLocation}
                  options={locations}
                  value={form.location_id}
                  disabled={busy}
                  error={problems.place}
                  onChange={(location_id) => set({ location_id })}
                  hint={words.locationNote}
                />
              )}
            </div>
          )}
          <Row label={words.title} error={problems.title}>
            {(control) => (
              <input
                {...control}
                className="hum-input"
                value={form.title}
                disabled={busy}
                onChange={(e) => set({ title: e.target.value })}
              />
            )}
          </Row>
          <div className="wo-estimate">
            <Row label={words.workType}>
              {(control) => (
                <select
                  {...control}
                  className="hum-input"
                  value={form.work_type}
                  disabled={busy || !!stepFollowUp}
                  onChange={(e) =>
                    setForm((was) =>
                      withWorkType(was, e.target.value as WorkType, subTypes),
                    )
                  }
                >
                  {workTypes.map((t) => (
                    <option key={t} value={t}>
                      {workTypeLabels[t]}
                    </option>
                  ))}
                </select>
              )}
            </Row>
            <Row label={words.subType}>
              {(control) => (
                <select
                  {...control}
                  className="hum-input"
                  value={form.sub_type_id ?? ""}
                  disabled={busy || subs.length === 0}
                  onChange={(e) => set({ sub_type_id: e.target.value || null })}
                >
                  <option value="">{words.noSubType}</option>
                  {subs.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
            </Row>
            <Row
              label={words.estimatedDuration}
              help={words.hoursHelp}
              error={problems.hours}
            >
              {(control) => (
                <div className="wo-hours">
                  <input
                    {...control}
                    className="hum-input"
                    inputMode="decimal"
                    value={form.hours}
                    disabled={busy}
                    onChange={(e) => set({ hours: e.target.value })}
                  />
                  <span>{words.hours}</span>
                </div>
              )}
            </Row>
            {mayPlanLabour ? (
              <LabourFields
                form={form}
                problems={problems}
                busy={busy}
                set={set}
              />
            ) : null}
          </div>
          {editing ? null : (
            <fieldset role="presentation" className="wo-fieldset">
              <legend id={`${urgencyName}-legend`} className="hum-label">
                {words.urgency}
              </legend>
              <RadioGroup
                aria-labelledby={`${urgencyName}-legend`}
                aria-describedby={
                  problems.urgency ? `${urgencyName}-error` : undefined
                }
                name={urgencyName}
                value={form.urgency ?? null}
                onChange={(u) =>
                  set({ urgency: u as (typeof urgencies)[number] })
                }
                isDisabled={busy}
                isInvalid={Boolean(problems.urgency)}
                optionsClassName="wo-urgency"
              >
                {urgencies.map((u) => (
                  <Radio key={u} className="wo-urgency-row" value={u}>
                    <span className="wo-urgency-text">
                      <span className="wo-urgency-name">
                        {urgencyLabels[u]}
                      </span>
                      <span className="at-help">{urgencyLines[u]}</span>
                    </span>
                  </Radio>
                ))}
              </RadioGroup>
              {problems.urgency ? (
                <p
                  id={`${urgencyName}-error`}
                  className="hum-field-error at-error"
                >
                  {problems.urgency}
                </p>
              ) : null}
            </fieldset>
          )}
          {made && given !== null ? (
            <PriorityFields
              card={made.card}
              from={given}
              given={given}
              picked={form.priority ?? given}
              picker={mayOverride}
              reason={form.priority_reason}
              error={problems.reason}
              busy={busy}
              onPick={(p) => set({ priority: p === given ? null : p })}
              onReason={(text) => set({ priority_reason: text })}
            />
          ) : null}
          <Row label={words.problemOptional} error={problems.description}>
            {(control) => (
              <textarea
                {...control}
                className="hum-input at-input wo-problem"
                value={form.description}
                disabled={busy}
                onChange={(e) => set({ description: e.target.value })}
              />
            )}
          </Row>
        </>
      }
      note={
        problem ??
        (shared.online
          ? editing
            ? words.editIntro
            : origin
              ? words.followUpLinks
              : words.startsApproved
          : words.noConnectionNote)
      }
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={shared.onClose}
          >
            {words.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={busy || !shared.online}
          >
            {busy
              ? words.saving
              : editing
                ? words.saveChanges
                : origin
                  ? words.raiseFollowUp
                  : words.createWorkOrder}
          </button>
        </>
      }
    />
  );
}

function PriorityTile({ card }: { card: PriorityCard }) {
  return (
    <div className="wo-priority-card">
      <span className="wo-priority-tile" aria-hidden="true">
        {card.priority}
      </span>
      <div className="wo-priority-text">
        <span className="wo-priority-name">
          {words.priority(card.priority)}
        </span>
        <span className="wo-priority-within">{card.within}</span>
        {card.rule ? <span className="at-help">{card.rule}</span> : null}
      </div>
    </div>
  );
}

/**
 * The priority card, the `1 | 2 | 3 | 4` control under it and, once another
 * level is picked, the override line, `Use Priority N` and the reason.
 */
function PriorityFields({
  card,
  from,
  given,
  picked,
  picker,
  reason,
  error,
  busy,
  onPick,
  onReason,
  children,
}: {
  card: PriorityCard;
  from: Priority;
  given: Priority | null;
  picked: Priority;
  picker: boolean;
  reason: string;
  error: string | null | undefined;
  busy: boolean;
  onPick: (p: Priority) => void;
  onReason: (text: string) => void;
  children?: ReactNode;
}) {
  const line = overrideOf(from, picked, given);
  const useGiven = line?.useGiven ?? null;
  return (
    <div className="wo-priority">
      <PriorityTile card={card} />
      {picker ? (
        <SegmentedControl
          className="wo-priority-pick"
          aria-label={words.priorityLevels}
          isDisabled={busy}
          selectedKeys={[picked]}
          onSelectionChange={onChoice<string>((p) =>
            onPick(Number(p) as Priority),
          )}
        >
          {priorities.map((p) => (
            <SegmentedControlItem key={p} id={p} aria-label={words.priority(p)}>
              {p}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      ) : null}
      {line ? (
        <>
          <div className="wo-override">
            <span className="wo-override-head">{line.heading}</span>
            {useGiven !== null ? (
              <button
                type="button"
                className="audit-link"
                disabled={busy}
                onClick={() => onPick(useGiven)}
              >
                {words.usePriority(useGiven)}
              </button>
            ) : null}
          </div>
          <Row label={words.reason} help={words.overrideHelp} error={error}>
            {(control) => (
              <textarea
                {...control}
                className="hum-input at-input asset-reason"
                value={reason}
                required
                disabled={busy}
                onChange={(e) => onReason(e.target.value)}
              />
            )}
          </Row>
          {children}
        </>
      ) : null}
    </div>
  );
}

function PriorityDialog({
  detail,
  setting,
  timeZone,
  ...shared
}: Shared & {
  detail: WorkOrderDetail;
  setting: PrioritySetting;
  timeZone: string;
}) {
  const order = detail.work_order;
  const { busy, problem, send } = useSend(shared, order);
  const [picked, setPicked] = useState<Priority>(order.priority);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const code = codeOf(order);
  const changed = picked !== order.priority;
  const blank = changed ? reasonError(reason) : null;
  const error =
    tried && blank
      ? blank === words.reasonBlank
        ? words.cancelReasonBlank(code)
        : blank
      : null;
  const finish = changed
    ? finishLine(order, setting.targets, picked, timeZone, new Date())
    : null;
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!changed) {
      shared.onClose();
      return;
    }
    if (blank || !shared.online) return;
    void send(
      () =>
        shared.works.changePriority(order.id, {
          from: order.priority,
          to: picked,
          reason,
        }),
      (saved) => words.priorityChangedToast(codeOf(saved), saved.priority),
    );
  };
  return (
    <Modal
      width={480}
      title={words.changePriorityTitle(code)}
      intro={words.changePriorityIntro}
      busy={busy}
      onClose={shared.onClose}
      onSubmit={onSubmit}
      body={
        <PriorityFields
          card={priorityCard(picked, setting.targets)}
          from={order.priority}
          given={humPriority(detail)}
          picked={picked}
          picker
          reason={reason}
          error={error}
          busy={busy}
          onPick={setPicked}
          onReason={setReason}
        >
          {finish ? (
            <p className="wo-finish-line">
              {finish.text}
              {finish.past ? (
                <span className="wo-finish-past"> {words.alreadyPast}</span>
              ) : null}
            </p>
          ) : null}
        </PriorityFields>
      }
      note={problem ?? (shared.online ? "" : words.noConnectionNote)}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={shared.onClose}
          >
            {words.keepPriority(order.priority)}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={busy || !shared.online}
          >
            {busy ? words.saving : words.changePriority}
          </button>
        </>
      }
    />
  );
}

function ReasonDialog({
  order,
  kind,
  to,
  shifts,
  ...shared
}: Shared & {
  order: WorkOrder;
  kind: "back" | "cancel" | "reopen";
  to: WorkOrder["status"];
  shifts: readonly SiteShift[];
}) {
  const { busy, problem, send } = useSend(shared, order);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const code = codeOf(order);
  const blank = reasonError(reason);
  const error = tried
    ? blank === words.reasonBlank && kind === "cancel"
      ? words.cancelReasonBlank(code)
      : blank
    : null;
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (blank || !shared.online) return;
    void send(
      () => shared.works.move(order.id, moveFrom(order.status, kind, reason)),
      (moved) =>
        kind === "cancel"
          ? words.cancelled(codeOf(moved))
          : kind === "reopen"
            ? words.reopened(codeOf(moved))
            : words.moved(codeOf(moved), moved.status),
    );
  };
  const text = {
    back: {
      title: words.backTitle(code, to),
      intro: backIntroOf(order, to, shifts),
      label: words.reason,
      keep: words.cancel,
      act: words.moveBack,
    },
    cancel: {
      title: words.cancelTitle(code),
      intro: words.cancelIntro,
      label: words.cancelReason,
      keep: words.keepWorkOrder,
      act: words.cancelWorkOrder,
    },
    reopen: {
      title: words.reopenTitle(code),
      intro: words.reopenIntro,
      label: words.reason,
      keep: words.keepClosed,
      act: words.reopenWorkOrder,
    },
  }[kind];
  return (
    <Modal
      width={480}
      title={text.title}
      intro={text.intro}
      busy={busy}
      onClose={shared.onClose}
      onSubmit={onSubmit}
      body={
        <Row label={text.label} error={error}>
          {(control) => (
            <textarea
              {...control}
              className="hum-input at-input asset-reason"
              value={reason}
              required
              disabled={busy}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Row>
      }
      note={problem ?? (shared.online ? "" : words.noConnectionNote)}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={shared.onClose}
          >
            {text.keep}
          </button>
          <button
            type="submit"
            className={`hum-btn ${kind === "cancel" ? "is-destructive" : "hum-btn--primary"}`}
            disabled={busy || !shared.online}
          >
            {busy ? words.saving : text.act}
          </button>
        </>
      }
    />
  );
}

function CloseDialog({ order, ...shared }: Shared & { order: WorkOrder }) {
  const { busy, problem, send } = useSend(shared, order);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!shared.online) return;
    void send(
      () => shared.works.move(order.id, { kind: "close", from: order.status }),
      (moved) => words.closed(codeOf(moved)),
    );
  };
  return (
    <Modal
      width={480}
      title={words.closeTitle(codeOf(order))}
      intro={words.closeIntro}
      busy={busy}
      onClose={shared.onClose}
      onSubmit={onSubmit}
      body={null}
      note={problem ?? (shared.online ? "" : words.noConnectionNote)}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={shared.onClose}
          >
            {words.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={busy || !shared.online}
          >
            {busy ? words.saving : words.closeWorkOrder}
          </button>
        </>
      }
    />
  );
}

/**
 * Starting a Not ready work order (WO rule 24): a warning naming the unmet
 * checks, with Start anyway; or, while permit or lockout isn't met, only
 * the reason it can't start yet.
 */
function StartDialog({ order, ...shared }: Shared & { order: WorkOrder }) {
  const { busy, problem, send } = useSend(shared, order);
  const prompt = startPrompt(order, codeOf(order));
  if (prompt.kind === "ready") return null;
  const held = prompt.kind === "held";
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (held) {
      shared.onClose();
      return;
    }
    if (!shared.online) return;
    void send(
      () => shared.works.move(order.id, { kind: "start", from: order.status }),
      (moved) => readinessCopy.started(codeOf(moved)),
    );
  };
  return (
    <Modal
      width={480}
      title={prompt.title}
      intro={prompt.body}
      busy={busy}
      onClose={shared.onClose}
      onSubmit={onSubmit}
      body={null}
      note={problem ?? (shared.online || held ? "" : words.noConnectionNote)}
      actions={
        held ? (
          <button type="submit" className="hum-btn hum-btn--primary">
            {readinessCopy.close}
          </button>
        ) : (
          <>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={busy}
              onClick={shared.onClose}
            >
              {readinessCopy.dontStart}
            </button>
            <button
              type="submit"
              className="hum-btn hum-btn--primary"
              disabled={busy || !shared.online}
            >
              {busy ? readinessCopy.saving : readinessCopy.startAnyway}
            </button>
          </>
        )
      }
    />
  );
}

/** A Planner or Supervisor ticks which readiness checks the work order needs (#159). */
function ChooseChecksDialog({
  order,
  ...shared
}: Shared & { order: WorkOrder }) {
  const [ticked, setTicked] = useState(() => choiceOf(order));
  const { busy, problem, send } = useSend(shared, order);
  const legendId = useId();
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!shared.online) return;
    const changes = choiceChanges(order, ticked);
    if (changes.length === 0) {
      shared.onClose();
      return;
    }
    void send(
      async () => {
        let last: Awaited<
          ReturnType<WorkOrders["setReadinessApplies"]>
        > | null = null;
        for (const change of changes) {
          last = await shared.works.setReadinessApplies(
            order.id,
            change.check,
            change.applies,
          );
          if (!last.ok) return last;
        }
        return last as NonNullable<typeof last>;
      },
      (saved) => readinessCopy.checksSaved(codeOf(saved)),
    );
  };
  return (
    <Modal
      width={480}
      title={readinessCopy.chooseTitle(codeOf(order))}
      intro={readinessCopy.chooseIntro}
      busy={busy}
      onClose={shared.onClose}
      onSubmit={onSubmit}
      body={
        <fieldset className="wo-checks" aria-labelledby={legendId}>
          <legend id={legendId} className="sr-only">
            {readinessCopy.chooseLegend}
          </legend>
          {readinessChecks.map((check) => (
            <Checkbox
              key={check}
              isSelected={ticked[check]}
              isDisabled={busy}
              onChange={(on) => setTicked((was) => ({ ...was, [check]: on }))}
            >
              {readinessCheckLabels[check]}
            </Checkbox>
          ))}
        </fieldset>
      }
      note={problem ?? (shared.online ? "" : readinessCopy.noConnection)}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={shared.onClose}
          >
            {readinessCopy.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={busy || !shared.online}
          >
            {busy ? readinessCopy.saving : readinessCopy.saveChecks}
          </button>
        </>
      }
    />
  );
}

/** Sets a check back to not met, with an optional note (#159). */
function SetBackDialog({
  order,
  check,
  ...shared
}: Shared & { order: WorkOrder; check: ReadinessCheckName }) {
  const [note, setNote] = useState("");
  const { busy, problem, send } = useSend(shared, order);
  const label = readinessCheckLabels[check];
  const error = noteError(note);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!shared.online || error) return;
    void send(
      () =>
        shared.works.markReadiness(
          order.id,
          check,
          false,
          note.trim() === "" ? null : note.trim(),
        ),
      () => readinessCopy.setBackDone(label),
    );
  };
  return (
    <Modal
      width={480}
      title={readinessCopy.setBackTitle(label)}
      intro={readinessCopy.setBackIntro(codeOf(order))}
      busy={busy}
      onClose={shared.onClose}
      onSubmit={onSubmit}
      body={
        <Row
          label={readinessCopy.note}
          help={readinessCopy.noteHelp}
          error={error}
        >
          {(control) => (
            <textarea
              {...control}
              className="hum-input at-input asset-reason"
              value={note}
              disabled={busy}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </Row>
      }
      note={problem ?? (shared.online ? "" : readinessCopy.noConnection)}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={shared.onClose}
          >
            {readinessCopy.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={busy || !shared.online || error !== null}
          >
            {busy ? readinessCopy.saving : readinessCopy.confirmSetBack}
          </button>
        </>
      }
    />
  );
}

function DeleteRecordingDialog({
  order,
  media,
  ...shared
}: Shared & { order: WorkOrder; media: string }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !shared.online) return;
    setBusy(true);
    setProblem(null);
    const result = await shared.works.deleteRecording(media);
    setBusy(false);
    if (result.ok || result.error.error === "not_found") {
      shared.works.loadDetail(order.id);
      shared.onClose();
      if (result.ok) shared.notify(mediaCopy.deleted, true);
      return;
    }
    setProblem(
      result.error.error === "not_allowed"
        ? mediaCopy.deleteRefused
        : result.error.error === "no_connection"
          ? mediaCopy.noConnection
          : mediaCopy.deleteFailed,
    );
    if (result.error.error === "not_allowed") shared.onRefused();
  };
  return (
    <Modal
      width={480}
      title={mediaCopy.deleteTitle}
      intro={mediaCopy.deleteIntro}
      busy={busy}
      onClose={shared.onClose}
      onSubmit={(e) => void onSubmit(e)}
      body={null}
      note={problem ?? (shared.online ? "" : mediaCopy.noConnection)}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={shared.onClose}
          >
            {mediaCopy.keepRecording}
          </button>
          <button
            type="submit"
            className="hum-btn is-destructive"
            disabled={busy || !shared.online}
          >
            {busy ? mediaCopy.deleting : mediaCopy.confirmDelete}
          </button>
        </>
      }
    />
  );
}

function MarkMissingDialog({
  order,
  media,
  kind,
  ...shared
}: Shared & { order: WorkOrder; media: string; kind: MediaKind }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const blank = markReasonError(reason, codeOf(order));
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (busy || blank || !shared.online) return;
    setBusy(true);
    setProblem(null);
    const result = await shared.works.markMissing(media, reason);
    setBusy(false);
    if (result.ok || result.error.error === "not_found") {
      shared.works.loadDetail(order.id);
      shared.onClose();
      if (result.ok) shared.notify(mediaCopy.marked, true);
      return;
    }
    setProblem(markProblem(result.error.error));
    if (result.error.error === "not_allowed") shared.onRefused();
    else shared.works.loadDetail(order.id);
  };
  return (
    <Modal
      width={480}
      title={mediaCopy.markTitle(kind)}
      intro={mediaCopy.markIntro}
      busy={busy}
      onClose={shared.onClose}
      onSubmit={(e) => void onSubmit(e)}
      body={
        <Row
          label={mediaCopy.reason}
          help={mediaCopy.markReasonHelp(codeOf(order))}
          error={tried ? blank : null}
        >
          {(control) => (
            <textarea
              {...control}
              className="hum-input at-input asset-reason"
              value={reason}
              required
              disabled={busy}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Row>
      }
      note={problem ?? (shared.online ? "" : mediaCopy.markNoConnection)}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={shared.onClose}
          >
            {mediaCopy.keepWaiting}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={busy || !shared.online}
          >
            {busy ? mediaCopy.marking : mediaCopy.confirmMark}
          </button>
        </>
      }
    />
  );
}

/**
 * The header's `⋯`: actions that don't need a visible button. The menu
 * part places it under the trailing edge, keys it and hands focus back to
 * the `⋯` before a row runs, so a dialog a row opens returns there.
 */
export function MoreMenu({
  isOpen,
  onOpenChange,
  onEdit,
  editDisabled,
  onAssign,
  onFollowUp,
  onChangePriority,
  onAsk,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit?: () => void;
  editDisabled: boolean;
  onAssign?: () => void;
  onFollowUp?: () => void;
  onChangePriority?: () => void;
  onAsk?: () => void;
}) {
  return (
    <MenuTrigger isOpen={isOpen} onOpenChange={onOpenChange}>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        aria-label={words.moreActions}
      >
        <Icon id="more" size={14} />
      </button>
      <Menu placement="bottom end" aria-label={words.moreActions}>
        {onEdit ? (
          <MenuItem id="edit" isDisabled={editDisabled} onAction={onEdit}>
            {words.edit}
          </MenuItem>
        ) : null}
        {onAssign ? (
          <MenuItem id="assign" onAction={onAssign}>
            {words.assignAction}
          </MenuItem>
        ) : null}
        {onFollowUp ? (
          <MenuItem id="follow-up" onAction={onFollowUp}>
            {words.followUpAction}
          </MenuItem>
        ) : null}
        {onChangePriority ? (
          <MenuItem id="priority" onAction={onChangePriority}>
            {words.changePriorityAction}
          </MenuItem>
        ) : null}
        {onAsk ? (
          <MenuItem id="ask" onAction={onAsk}>
            {t("web.ask.switchJob")}
          </MenuItem>
        ) : null}
      </Menu>
    </MenuTrigger>
  );
}

/** Assign and schedule (#157; WO rules 7 and 8): a Planner's lead, others, crew, day and shift. */
function PlanDialog({
  order,
  plan: context,
  then,
  onNext,
  ...shared
}: Shared & {
  order: WorkOrder;
  plan: PlanContext;
  then?: "schedule" | "back";
  onNext: (next: WorkOrderDialog) => void;
}) {
  const { busy, problem, send } = useSend(shared, order);
  const [plan, setPlan] = useState<WorkOrderPlan>(planOf(order));
  const [tried, setTried] = useState(false);
  const code = codeOf(order);
  const leadPeople = planPeople(context.people, {
    lead_id: order.lead_id,
    assignee_ids: [],
  });
  const others = planPeople(context.people, {
    lead_id: null,
    assignee_ids: order.assignee_ids,
  }).filter((p) => p.id !== plan.lead_id);
  // Guests invited in this dialog join the list until the site reloads (#176).
  const [invited, setInvited] = useState<SitePerson[]>([]);
  const contractors = planContractors(
    [
      ...context.people,
      ...invited.filter((g) => !context.people.some((p) => p.id === g.id)),
    ],
    { assignee_ids: [...order.assignee_ids, ...plan.assignee_ids] },
  );
  const crews = context.crews.filter(
    (c) => c.archived_at === null || c.id === order.crew_id,
  );
  const choices = shiftChoices(context.shifts, plan.scheduled_day);
  const archivedShift = context.shifts.find(
    (s) => s.id === order.scheduled_shift_id && s.archived_at !== null,
  );
  const formRef = useRef<HTMLDivElement>(null);
  const [submits, setSubmits] = useState(0);
  useEffect(() => {
    if (submits === 0) return;
    formRef.current
      ?.querySelector<HTMLElement>('[aria-invalid="true"]')
      ?.focus();
  }, [submits]);
  // WO rule 7: picking for a move into Scheduled, or editing Scheduled work, needs both.
  const scheduling = then !== undefined || order.status === "scheduled";
  const errors = planErrors(
    plan,
    context.shifts,
    scheduling ? "scheduled" : order.status,
    context.crews,
    { changedFrom: order },
  );
  const shown = tried
    ? errors
    : planFacts(plan, context.shifts, context.crews, { changedFrom: order });
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (Object.keys(errors).length > 0) {
      setSubmits((n) => n + 1);
      return;
    }
    if (!shared.online) return;
    const { body, move } = planSteps(plan, order, then);
    const changed = Object.keys(body).length > 0;
    if (!changed && !move && then !== "back") {
      shared.onClose();
      return;
    }
    void send(
      async () => {
        const saved = changed
          ? await shared.works.update(order.id, body)
          : null;
        if (saved && !saved.ok) return saved;
        if (move) return shared.works.move(order.id, move);
        return saved ?? { ok: true, value: { work_order: order } };
      },
      (done) =>
        move
          ? words.moved(codeOf(done), done.status)
          : words.planned(codeOf(done)),
    ).then((done) => {
      if (done && then === "back")
        onNext({
          kind: "back",
          id: order.id,
          from: order.status,
          to: "scheduled",
        });
    });
  };
  const shiftOption = (s: SiteShift) => (
    <option key={s.id} value={s.id}>
      {s.name}
    </option>
  );
  return (
    <Modal
      width={560}
      title={
        then === "schedule"
          ? words.scheduleTitle(code)
          : words.assignTitle(code)
      }
      intro={
        then === "schedule"
          ? words.scheduleIntro
          : then === "back"
            ? words.backPlanIntro
            : words.assignIntro
      }
      busy={busy}
      onClose={shared.onClose}
      onSubmit={onSubmit}
      body={
        <div className="wo-plan-form" ref={formRef}>
          <Row label={words.lead}>
            {(control) => (
              <select
                {...control}
                className="hum-input at-input"
                value={plan.lead_id ?? ""}
                disabled={busy}
                onChange={(e) =>
                  setPlan(withLead(plan, e.target.value || null))
                }
              >
                <option value="">{words.noLead}</option>
                {leadPeople.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.gone && p.name !== words.noLongerHere
                      ? words.withNoLongerHere(p.name)
                      : p.name}
                  </option>
                ))}
              </select>
            )}
          </Row>
          <fieldset className="wo-plan-people">
            <legend className="hum-label">{words.otherTechnicians}</legend>
            {others.length === 0 ? (
              <p className="at-help">{words.noWorkers}</p>
            ) : (
              others.map((p) => (
                <Checkbox
                  key={p.id}
                  className="wo-plan-person"
                  isSelected={plan.assignee_ids.includes(p.id)}
                  isDisabled={busy}
                  isInvalid={"assignees" in shown && Boolean(shown.assignees)}
                  onChange={() => setPlan(toggleAssignee(plan, p.id))}
                >
                  {p.name}
                  {p.gone && p.name !== words.noLongerHere ? (
                    <span className="wo-plan-gone">{words.noLongerHere}</span>
                  ) : null}
                </Checkbox>
              ))
            )}
            {"assignees" in shown && shown.assignees ? (
              <p className="hum-field-error at-error wo-plan-error">
                <Icon id="alert" size={14} />
                {shown.assignees}
              </p>
            ) : null}
          </fieldset>
          <fieldset className="wo-plan-people">
            <legend className="hum-label">{words.contractors}</legend>
            {contractors.length === 0 ? (
              <p className="at-help">{words.noContractors}</p>
            ) : (
              contractors.map((p) => (
                <Checkbox
                  key={p.id}
                  className="wo-plan-person"
                  isSelected={plan.assignee_ids.includes(p.id)}
                  isDisabled={busy}
                  onChange={() => setPlan(toggleAssignee(plan, p.id))}
                >
                  {p.name}
                  <span className="wo-plan-guest">{words.guestBadge}</span>
                  {p.gone ? (
                    <span className="wo-plan-gone">{words.noLongerHere}</span>
                  ) : null}
                </Checkbox>
              ))
            )}
            {context.inviteGuest && context.today ? (
              <GuestInvite
                invite={context.inviteGuest}
                today={context.today}
                busy={busy}
                onInvited={(guest) => {
                  setInvited((was) => [
                    ...was,
                    {
                      id: guest.id,
                      name: guest.name,
                      roles: [],
                      active: true,
                      guest: true,
                    },
                  ]);
                  setPlan((was) =>
                    was.assignee_ids.includes(guest.id)
                      ? was
                      : toggleAssignee(was, guest.id),
                  );
                }}
              />
            ) : null}
          </fieldset>
          <Row label={words.crew} error={shown.crew ?? null} errorIcon>
            {(control) => (
              <select
                {...control}
                className="hum-input at-input"
                value={plan.crew_id ?? ""}
                disabled={busy}
                onChange={(e) =>
                  setPlan({ ...plan, crew_id: e.target.value || null })
                }
              >
                <option value="">{words.noCrew}</option>
                {crews.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </Row>
          <div className="wo-plan-when">
            <Row
              label={words.day}
              error={"day" in shown ? shown.day : null}
              errorIcon
            >
              {(control) => (
                <input
                  {...control}
                  type="date"
                  className="hum-input at-input wo-mono"
                  value={plan.scheduled_day ?? ""}
                  disabled={busy}
                  onChange={(e) =>
                    setPlan({ ...plan, scheduled_day: e.target.value || null })
                  }
                />
              )}
            </Row>
            <Row
              label={words.shift}
              help={shiftPatternHelp(plan.scheduled_shift_id, context.shifts)}
              error={shown.shift ?? null}
              errorIcon
            >
              {(control) => (
                <select
                  {...control}
                  className="hum-input at-input"
                  value={plan.scheduled_shift_id ?? ""}
                  disabled={busy}
                  onChange={(e) =>
                    setPlan({
                      ...plan,
                      scheduled_shift_id: e.target.value || null,
                    })
                  }
                >
                  <option value="">{words.chooseShift}</option>
                  {archivedShift ? shiftOption(archivedShift) : null}
                  {choices.off.length > 0 ? (
                    <>
                      <optgroup label={words.shiftsThatDay}>
                        {choices.working.map(shiftOption)}
                      </optgroup>
                      <optgroup label={words.otherShifts}>
                        {choices.off.map(shiftOption)}
                      </optgroup>
                    </>
                  ) : (
                    choices.working.map(shiftOption)
                  )}
                </select>
              )}
            </Row>
          </div>
          <Row
            label={words.startTimeOptional}
            error={"start" in shown ? shown.start : null}
            errorIcon
          >
            {(control) => (
              <input
                {...control}
                type="time"
                className="hum-input at-input wo-mono"
                value={plan.scheduled_start_time ?? ""}
                disabled={busy}
                onChange={(e) =>
                  setPlan({
                    ...plan,
                    scheduled_start_time: e.target.value || null,
                  })
                }
              />
            )}
          </Row>
          {!scheduling &&
          (plan.scheduled_day !== null || plan.scheduled_shift_id !== null) ? (
            <button
              type="button"
              className="audit-link wo-plan-clear"
              disabled={busy}
              onClick={() => setPlan(clearedSchedule(plan))}
            >
              {words.clearSchedule}
            </button>
          ) : null}
        </div>
      }
      note={problem ?? (shared.online ? "" : words.noConnectionNote)}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={shared.onClose}
          >
            {words.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={busy || !shared.online}
          >
            {busy
              ? words.saving
              : then === "schedule"
                ? words.scheduleAction
                : words.saveChanges}
          </button>
        </>
      }
    />
  );
}

/**
 * Change status (DESIGN.md › Menus and action pop-ups (web)): a 360px menu
 * under the status button, each row with its effect line, `Cancel work
 * order…` last below a hairline. In the phone layout's pinned bar it is the
 * bottom sheet over the scrim instead, with the same rows: the menu part's
 * rows give it its keys and roles, and Escape or the scrim closes it.
 */
export function StatusPopover({
  order,
  options,
  anchor,
  busy,
  disabled,
  sheet,
  isOpen,
  onOpenChange,
  onPick,
  onPutOnHold,
}: {
  order: WorkOrder;
  options: readonly MoveOption[];
  anchor: RefObject<HTMLButtonElement | null>;
  busy: boolean;
  /** No connection: the status button can't be pressed. */
  disabled: boolean;
  /** The pinned bar's bottom sheet, below 600px of record width. */
  sheet: boolean;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (option: MoveOption) => void;
  onPutOnHold?: () => void;
}) {
  const head = words.moveHeader(codeOf(order), order.status);
  const start = startMoveNotice(order.readiness);
  const sheetOpen = sheet && isOpen;
  useEffect(() => {
    if (!sheetOpen) return;
    // The sheet's rows have no popover to close them on Escape.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      onOpenChange(false);
      anchor.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sheetOpen, onOpenChange, anchor]);
  const cancel = options.find((option) => option.kind === "cancel");
  // The sheet's 48px rows.
  const row = sheet ? "wo-status-row" : undefined;
  const rows = [
    <MenuSection key="moves" title={head}>
      {options
        .filter((option) => option !== cancel)
        .map((option) => {
          const notice = option.kind === "start" ? start : null;
          return (
            <MenuItem
              key={option.kind}
              id={option.kind}
              icon={
                notice
                  ? notice.kind === "blocked"
                    ? "lock"
                    : "warning"
                  : option.kind === "close"
                    ? undefined
                    : option.kind === "back"
                      ? "arrow-up"
                      : "chevron-right"
              }
              description={notice?.text ?? option.effect}
              isDisabled={busy || option.disabled || notice?.kind === "blocked"}
              className={row}
              onAction={() => onPick(option)}
            >
              {option.label}
            </MenuItem>
          );
        })}
      {onPutOnHold ? (
        <MenuItem
          id="hold"
          icon="hold"
          description={t("web.work-orders.WorkOrderDialogs.StatusPopover.2")}
          isDisabled={busy}
          className={row}
          onAction={onPutOnHold}
        >
          {t("web.work-orders.WorkOrderDialogs.StatusPopover")}
        </MenuItem>
      ) : null}
    </MenuSection>,
    ...(cancel
      ? [
          <MenuSeparator key="before-cancel" />,
          <MenuItem
            key="cancel"
            id="cancel"
            isDestructive
            description={cancel.effect}
            isDisabled={busy || cancel.disabled}
            className={row}
            onAction={() => onPick(cancel)}
          >
            {cancel.label}
          </MenuItem>,
        ]
      : []),
  ];
  const label = (
    <>
      {words.changeStatus}
      <Icon id="chevron-down" size={14} />
    </>
  );

  if (!sheet)
    return (
      <MenuTrigger isOpen={isOpen} onOpenChange={onOpenChange}>
        <button
          ref={anchor}
          type="button"
          className="hum-btn hum-btn--secondary"
          aria-busy={busy ? true : undefined}
          disabled={disabled}
        >
          {label}
        </button>
        <Menu
          // i18n-ignore: Menu placements.
          placement={lookIsNext() ? "bottom end" : "bottom start"}
          popoverClassName="wo-status-menu"
          aria-label={head}
        >
          {rows}
        </Menu>
      </MenuTrigger>
    );

  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="hum-btn hum-btn--secondary"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-busy={busy ? true : undefined}
        disabled={disabled}
        onClick={() => onOpenChange(!isOpen)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" || isOpen) return;
          e.preventDefault();
          onOpenChange(true);
        }}
      >
        {label}
      </button>
      {isOpen ? (
        <div className="wo-status-sheet">
          {/* A row hands focus back to the status button before it runs. */}
          <MenuReturnContext.Provider value={() => anchor.current}>
            <MenuList
              aria-label={head}
              autoFocus="first"
              onClose={() => onOpenChange(false)}
            >
              {rows}
            </MenuList>
          </MenuReturnContext.Provider>
        </div>
      ) : null}
    </>
  );
}
