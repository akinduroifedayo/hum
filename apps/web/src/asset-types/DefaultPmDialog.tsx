import {
  type AssetType,
  type AssetTypeCommand,
  addDefaultPmStep,
  type DefaultPm,
  type DefaultPmForm,
  type DefaultPmFormField,
  defaultPmChanges,
  defaultPmFieldLabels,
  defaultPmFormDirty,
  defaultPmFormOf,
  defaultPmFormProblems,
  defaultPmFormText,
  defaultPmInputOf,
  defaultPmProblemMessage,
  defaultPmProblemSummary,
  defaultPmRemoveLine,
  defaultPmStepsLine,
  defaultPmText,
  defaultPmTimingLine,
  editDefaultPmStep,
  moveDefaultPmStep,
  newDefaultPmForm,
  removeDefaultPmStep,
  showMore,
  undoDefaultPmStepRemoval,
} from "@hum/session";
import { type FormEvent, useId, useRef, useState } from "react";
import { ContextMenu, type MenuPoint } from "@/context-menu.tsx";
import { MenuItem } from "@/menu.tsx";
import { assetTypesCopy as words } from "../asset-types-copy.ts";
import { defaultPmsCopy as copy } from "../default-pms-copy.ts";
import { arrowDownOpens, underMore } from "../locations/menu-point.ts";
import { LeaveDialog } from "../priority/PrioritySettingsPage.tsx";
import { Icon } from "../shell/Icon.tsx";
import { TryAgain } from "../shell/States.tsx";
import {
  type DefaultPmFormAfter,
  defaultPmFormAfter,
} from "./default-pms-model.ts";
import { Modal, Row } from "./TypeDialogs.tsx";
import type { WriteOutcome } from "./useAssetTypes.ts";

/** Steps shown at first below 768px; the rest wait behind `Show N more steps`. */
const NARROW_STEPS = 3;

function Changes({ lines }: { lines: string[] }) {
  return (
    <div className="at-impact dpm-changes">
      <div>
        <p className="at-impact-title">{defaultPmText.whatChanges()}</p>
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
    </div>
  );
}

function CurrentPm({ pm }: { pm: DefaultPm }) {
  return (
    <section className="dpm-current" aria-label={copy.current()}>
      <p className="at-impact-title">{copy.current()}</p>
      <p className="dpm-current-title">{pm.title}</p>
      <p>{defaultPmTimingLine(pm)}</p>
      {pm.steps.length > 0 ? (
        <ol className="dpm-read-steps">
          {pm.steps.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}

/**
 * Add or edit one of a type's default PMs (#527). Saves go straight to the
 * type, so a failure, a conflict or a refusal stays in this form with what
 * was typed.
 */
export function DefaultPmFormDialog({
  type,
  organisation,
  pm,
  online,
  narrow,
  send,
  onSaved,
  onRemove,
  onClose,
}: {
  type: AssetType;
  organisation: string;
  /** Null when adding. */
  pm: DefaultPm | null;
  /** The catalog can be reached and the person may still change it. */
  online: boolean;
  narrow: boolean;
  send: (command: AssetTypeCommand) => Promise<WriteOutcome>;
  onSaved: (title: string, adding: boolean) => void;
  onRemove: (pm: DefaultPm) => void;
  onClose: () => void;
}) {
  const adding = pm === null;
  const [form, setForm] = useState<DefaultPmForm>(() =>
    pm ? defaultPmFormOf(pm) : newDefaultPmForm(),
  );
  const [tried, setTried] = useState(false);
  const [after, setAfter] = useState<DefaultPmFormAfter | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [stepsShown, setStepsShown] = useState(NARROW_STEPS);
  const [stepMenu, setStepMenu] = useState<{
    key: string;
    at: MenuPoint;
  } | null>(null);
  const sending = useRef(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const stepsRef = useRef<HTMLOListElement>(null);
  const ids: Record<DefaultPmFormField, string> = {
    title: useId(),
    interval: useId(),
    lead: useId(),
    steps: useId(),
  };

  const typed = defaultPmInputOf(form);
  const local = tried
    ? defaultPmFormProblems(form, {
        typeName: type.name,
        others: type.defaultPms,
        ...(pm ? { currentId: pm.id } : {}),
      })
    : [];
  const server =
    after?.kind === "invalid" && after.field
      ? [
          {
            field: after.field,
            message: defaultPmProblemMessage(after.problem, {
              typeName: type.name,
              intervalDays: typed.interval_days,
            }),
          },
        ]
      : [];
  const problems = [
    ...local,
    ...server.filter((s) => !local.some((p) => p.field === s.field)),
  ];
  const errorAt = (field: DefaultPmFormField) =>
    problems.find((p) => p.field === field)?.message ?? null;
  const blocked =
    after?.kind === "refused" ||
    after?.kind === "stale" ||
    (after?.kind === "conflict" && after.gone);
  const mayPress = online && !blocked;

  const edit = (next: DefaultPmForm) => {
    setForm(next);
    if (after?.kind === "invalid") setAfter(null);
  };

  const focusStep = (key: string) =>
    requestAnimationFrame(() =>
      stepsRef.current
        ?.querySelector<HTMLInputElement>(`[data-step="${key}"]`)
        ?.focus(),
    );

  const save = async () => {
    setTried(true);
    const found = defaultPmFormProblems(form, {
      typeName: type.name,
      others: type.defaultPms,
      ...(pm ? { currentId: pm.id } : {}),
    });
    if (found.length > 0) {
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    if (!mayPress || sending.current) return;
    sending.current = true;
    setBusy(true);
    const input = defaultPmInputOf(form);
    const outcome = await send(
      pm
        ? { kind: "edit-default-pm", defaultPmId: pm.id, pm: input }
        : { kind: "add-default-pm", pm: input },
    ).finally(() => {
      sending.current = false;
      setBusy(false);
    });
    const next = defaultPmFormAfter(outcome, pm?.id ?? null);
    if (next.kind === "close") {
      if (outcome.kind === "saved") onSaved(input.title, adding);
      else onClose();
      return;
    }
    setAfter(next);
    if (next.kind === "invalid")
      requestAnimationFrame(() => summaryRef.current?.focus());
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save();
  };

  const close = () => {
    if (busy) return;
    if (defaultPmFormDirty(form, pm)) setLeaving(true);
    else onClose();
  };

  const steps = narrow
    ? showMore(form.steps, stepsShown, Number.POSITIVE_INFINITY)
    : { visible: form.steps, more: 0 };
  const menuStep = stepMenu
    ? form.steps.findIndex((s) => s.key === stepMenu.key)
    : -1;

  const note =
    after?.kind === "failed" ? (
      <div className="at-banner is-redline dpm-form-note" role="alert">
        <Icon id="alert" size={18} />
        <div>
          <p className="at-banner-title">
            {words.saveFailedTitle(
              typed.title || pm?.title || defaultPmText.heading(),
              type.name,
            )}
          </p>
          <p>{words.saveFailedBody}</p>
        </div>
        {mayPress ? <TryAgain busy={busy} onClick={() => void save()} /> : null}
      </div>
    ) : after?.kind === "conflict" ? (
      <div className="at-banner dpm-form-note" role="alert">
        <Icon id="alert" size={18} />
        <div>
          <p className="at-banner-title">
            {after.gone
              ? copy.goneTitle()
              : adding
                ? words.conflictTitle(type.name)
                : copy.changedTitle()}
          </p>
          <p>
            {after.gone
              ? copy.goneBody()
              : adding
                ? words.conflictBody
                : copy.changedBody()}
          </p>
        </div>
      </div>
    ) : after?.kind === "refused" || after?.kind === "stale" ? (
      <div className="at-banner dpm-form-note" role="alert">
        <Icon id="lock" size={18} />
        <div>
          <p className="at-banner-title">
            {after.kind === "refused" ? words.refusedTitle : words.goneTitle}
          </p>
          <p>{after.kind === "refused" ? words.refusedBody : words.goneBody}</p>
        </div>
      </div>
    ) : !online ? (
      <div className="at-note dpm-form-note" role="status">
        <Icon id="wifi-off" size={16} />
        <div>
          <p className="at-note-title">{defaultPmFormText.offlineTitle()}</p>
          <p>{defaultPmFormText.offlineBody()}</p>
        </div>
      </div>
    ) : null;

  const primary = (
    <button
      type="submit"
      className="hum-btn hum-btn--primary"
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      disabled={!mayPress}
    >
      {busy ? (
        <>
          <span className="hum-spinner" aria-hidden="true" />
          {adding ? words.addingField : words.savingField}
        </>
      ) : !online ? (
        defaultPmFormText.connectToSave()
      ) : adding ? (
        defaultPmFormText.saveAdd()
      ) : (
        defaultPmFormText.saveEdit()
      )}
    </button>
  );

  return (
    <>
      <Modal
        width={480}
        className={`dpm-form${narrow ? " is-narrow" : ""}`}
        title={
          adding ? defaultPmFormText.addTitle() : defaultPmFormText.editTitle()
        }
        intro={defaultPmFormText.forType(type.name, organisation)}
        cancel={narrow ? defaultPmFormText.cancel() : undefined}
        busy={busy}
        onClose={close}
        onSubmit={submit}
        body={
          <div className="at-dialog-stack">
            {note}
            {problems.length > 0 ? (
              <div
                ref={summaryRef}
                className="at-summary"
                role="alert"
                tabIndex={-1}
              >
                <Icon id="alert" size={16} />
                <div>
                  <p className="at-impact-title">
                    {defaultPmProblemSummary(problems)}
                  </p>
                  <ul>
                    {problems.map((p) => (
                      <li key={p.field}>
                        <a href={`#${ids[p.field]}`}>
                          {defaultPmFieldLabels[p.field]}: {p.message}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : null}
            <Row
              id={ids.title}
              label={defaultPmFieldLabels.title}
              error={errorAt("title")}
            >
              {(control) => (
                <input
                  {...control}
                  className="hum-input at-input"
                  autoComplete="off"
                  placeholder={defaultPmFormText.titlePlaceholder()}
                  readOnly={busy}
                  value={form.title}
                  onChange={(e) => edit({ ...form, title: e.target.value })}
                />
              )}
            </Row>
            <div className="dpm-timing">
              <Row
                id={ids.interval}
                label={defaultPmFieldLabels.interval}
                error={errorAt("interval")}
              >
                {(control) => (
                  <span className="dpm-days">
                    <input
                      {...control}
                      className="hum-input at-input dpm-number"
                      inputMode="numeric"
                      autoComplete="off"
                      readOnly={busy}
                      value={form.interval}
                      onChange={(e) =>
                        edit({ ...form, interval: e.target.value })
                      }
                    />
                    <span className="dpm-unit">{defaultPmFormText.days()}</span>
                  </span>
                )}
              </Row>
              <Row
                id={ids.lead}
                label={defaultPmFieldLabels.lead}
                error={errorAt("lead")}
              >
                {(control) => (
                  <span className="dpm-days">
                    <input
                      {...control}
                      className="hum-input at-input dpm-number"
                      inputMode="numeric"
                      autoComplete="off"
                      readOnly={busy}
                      value={form.lead}
                      onChange={(e) => edit({ ...form, lead: e.target.value })}
                    />
                    <span className="dpm-unit">
                      {defaultPmFormText.daysBefore()}
                    </span>
                  </span>
                )}
              </Row>
            </div>
            {narrow ? null : (
              <p className="at-help dpm-meter-note">
                {defaultPmText.meterNote()}
              </p>
            )}
            <fieldset className="dpm-steps-field" disabled={busy}>
              <legend className="hum-label">
                {defaultPmFieldLabels.steps}
                <span className="at-count">
                  {words.number(form.steps.length)}
                </span>
              </legend>
              <ol
                ref={stepsRef}
                id={ids.steps}
                className="dpm-steps"
                tabIndex={-1}
              >
                {steps.visible.map((step, i) => (
                  <li key={step.key}>
                    <span className="dpm-step-place" aria-hidden="true">
                      {words.number(i + 1)}
                    </span>
                    <input
                      className="hum-input dpm-step-input"
                      data-step={step.key}
                      aria-label={defaultPmFormText.stepPlace(i + 1)}
                      aria-invalid={errorAt("steps") ? true : undefined}
                      autoComplete="off"
                      value={step.text}
                      onChange={(e) =>
                        edit(editDefaultPmStep(form, step.key, e.target.value))
                      }
                    />
                    <button
                      type="button"
                      className="loc-row-more at-more dpm-more"
                      aria-label={copy.stepActions(i + 1)}
                      aria-haspopup="menu"
                      onClick={(e) =>
                        setStepMenu({
                          key: step.key,
                          at: underMore(e.currentTarget),
                        })
                      }
                      onKeyDown={arrowDownOpens((at) =>
                        setStepMenu({ key: step.key, at }),
                      )}
                    >
                      <Icon id="more" size={14} />
                    </button>
                  </li>
                ))}
              </ol>
              {steps.more > 0 ? (
                <button
                  type="button"
                  className="at-link dpm-show-more"
                  onClick={() => setStepsShown(form.steps.length)}
                >
                  {defaultPmText.showMoreSteps(steps.more)}
                </button>
              ) : null}
              {errorAt("steps") ? (
                <p className="hum-field-error at-error">{errorAt("steps")}</p>
              ) : null}
              <div className="dpm-step-actions">
                <button
                  type="button"
                  className="at-link dpm-add-step"
                  onClick={() => {
                    const next = addDefaultPmStep(form);
                    const added = next.steps.at(-1);
                    edit(next);
                    setStepsShown(next.steps.length);
                    if (added) focusStep(added.key);
                  }}
                >
                  {defaultPmFormText.addStep()}
                </button>
                {form.removed.length > 0 ? (
                  <button
                    type="button"
                    className="at-link"
                    onClick={() => {
                      const back = form.removed.at(-1)?.step.key;
                      edit(undoDefaultPmStepRemoval(form));
                      setStepsShown(form.steps.length + 1);
                      if (back) focusStep(back);
                    }}
                  >
                    {defaultPmFormText.undo()}
                  </button>
                ) : null}
              </div>
            </fieldset>
            <Changes
              lines={defaultPmChanges(adding ? "add" : "edit", {
                type: type.name,
                organisation,
                assets: type.totalCount,
              })}
            />
            {after?.kind === "conflict" && after.current ? (
              <CurrentPm pm={after.current} />
            ) : null}
          </div>
        }
        note=""
        actions={
          narrow ? (
            <>
              {pm && online ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={busy}
                  onClick={() => onRemove(pm)}
                >
                  {defaultPmText.remove()}
                </button>
              ) : null}
              {primary}
            </>
          ) : (
            <>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={busy}
                onClick={close}
              >
                {defaultPmFormText.cancel()}
              </button>
              {primary}
            </>
          )
        }
      />
      {stepMenu && menuStep >= 0 ? (
        <ContextMenu
          at={stepMenu.at}
          onClose={() => setStepMenu(null)}
          aria-label={copy.stepActions(menuStep + 1)}
        >
          <MenuItem
            id="up"
            icon="arrow-up"
            isDisabled={menuStep === 0}
            onAction={() => {
              edit(moveDefaultPmStep(form, stepMenu.key, "up"));
              focusStep(stepMenu.key);
            }}
          >
            {defaultPmFormText.moveUp()}
          </MenuItem>
          <MenuItem
            id="down"
            icon="arrow-down"
            isDisabled={menuStep === form.steps.length - 1}
            onAction={() => {
              edit(moveDefaultPmStep(form, stepMenu.key, "down"));
              focusStep(stepMenu.key);
            }}
          >
            {defaultPmFormText.moveDown()}
          </MenuItem>
          <MenuItem
            id="remove"
            icon="close"
            onAction={() => {
              const next = removeDefaultPmStep(form, stepMenu.key);
              const neighbour =
                next.steps[menuStep] ?? next.steps[menuStep - 1] ?? null;
              edit(next);
              if (neighbour) focusStep(neighbour.key);
              else stepsRef.current?.focus();
            }}
          >
            {defaultPmFormText.removeStep()}
          </MenuItem>
        </ContextMenu>
      ) : null}
      {leaving ? (
        <LeaveDialog
          intro={copy.leaveIntro()}
          onStay={() => setLeaving(false)}
          onLeave={() => {
            setLeaving(false);
            onClose();
          }}
        />
      ) : null}
    </>
  );
}

/** A default PM for someone who can't change it, or while offline: plain text and `Close`. */
export function DefaultPmReadDialog({
  type,
  organisation,
  pm,
  onClose,
}: {
  type: AssetType;
  organisation: string;
  pm: DefaultPm;
  onClose: () => void;
}) {
  return (
    <Modal
      width={480}
      className="dpm-form dpm-read"
      title={pm.title}
      intro={defaultPmFormText.forType(type.name, organisation)}
      busy={false}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        onClose();
      }}
      body={
        <div className="at-dialog-stack">
          <dl className="dpm-read-facts">
            <div>
              <dt>{defaultPmFieldLabels.interval}</dt>
              <dd>{defaultPmTimingLine(pm)}</dd>
            </div>
            <div>
              <dt>{defaultPmFieldLabels.steps}</dt>
              <dd>
                {pm.steps.length === 0 ? (
                  defaultPmStepsLine(0)
                ) : (
                  <ol className="dpm-read-steps">
                    {pm.steps.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                )}
              </dd>
            </div>
          </dl>
        </div>
      }
      note=""
      actions={
        <button
          type="submit"
          className="hum-btn hum-btn--secondary"
          // biome-ignore lint/a11y/noAutofocus: the dialog's one action
          autoFocus
        >
          {defaultPmFormText.close()}
        </button>
      }
    />
  );
}

/** Remove confirm: never a direct delete, and not red, because no asset loses anything. */
export function RemoveDefaultPmDialog({
  type,
  organisation,
  pm,
  online,
  onRemove,
  onClose,
}: {
  type: AssetType;
  organisation: string;
  pm: DefaultPm;
  online: boolean;
  onRemove: () => Promise<unknown>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      width={480}
      className="dpm-remove"
      title={defaultPmText.removeTitle(pm.title, type.name)}
      intro={defaultPmRemoveLine(pm, organisation)}
      busy={busy}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        if (busy || !online) return;
        setBusy(true);
        void onRemove().finally(() => setBusy(false));
      }}
      body={
        <Changes
          lines={defaultPmChanges("remove", {
            type: type.name,
            organisation,
            assets: type.totalCount,
          })}
        />
      }
      note={online ? "" : words.noConnectionNote}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={onClose}
          >
            {defaultPmText.keep()}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            aria-busy={busy || undefined}
            disabled={!online}
          >
            {busy ? words.removing : defaultPmText.remove()}
          </button>
        </>
      }
    />
  );
}
