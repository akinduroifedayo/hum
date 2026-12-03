import { normaliseSiteCode } from "@hum/session";
import { type FormEvent, useEffect, useId, useReducer, useRef } from "react";
import { Field, SheetNote, TimeZoneInput } from "../auth/Field.tsx";
import { Icon } from "../shell/Icon.tsx";
import { currencyText, type SiteChoices } from "../site-fields.ts";
import type { SitesApi } from "../sites-api.ts";
import { siteFieldMessage, sitesCopy } from "../sites-copy.ts";
import {
  openSiteForm,
  type SiteFormMode,
  type SiteFormStatus,
  siteFormReducer,
  siteRequest,
} from "../sites-model.ts";

export type SiteFormOutcome = Exclude<
  SiteFormStatus,
  { kind: "editing" } | { kind: "saving" }
>;

/** New site and Edit site (DESIGN.md "Site form"): a `520px` dialog, sites change online only. */
export function SiteForm({
  mode,
  organisation,
  online,
  api,
  choices,
  locale,
  defaults,
  onDone,
  onCancel,
}: {
  mode: SiteFormMode;
  organisation: string;
  online: boolean;
  api: SitesApi;
  choices: SiteChoices;
  locale: string;
  defaults: { timeZone: string; currency: string };
  onDone: (outcome: SiteFormOutcome) => void;
  onCancel: () => void;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, dispatch] = useReducer(siteFormReducer, null, () =>
    openSiteForm(mode, defaults),
  );
  const { values, status } = state;
  const isNew = mode.kind === "new";
  const saving = status.kind === "saving";
  const problem = status.kind === "editing" ? status.problem : null;
  const note = status.kind === "editing" ? status.note : null;
  const offline = !online || note === "no_connection";

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    if (problem)
      formRef.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
  }, [problem]);

  useEffect(() => {
    if (status.kind !== "editing" && status.kind !== "saving") onDone(status);
  }, [status, onDone]);

  // The reducer decides whether to send; the handler sends what it asked for.
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const event = { type: "submitted", online } as const;
    const next = siteFormReducer(state, event);
    dispatch(event);
    if (next.status.kind !== "saving") return;
    const request = siteRequest(next);
    const call =
      mode.kind === "new"
        ? api.create({
            name: request.name ?? "",
            code: request.code ?? "",
            time_zone: request.time_zone ?? "",
            currency: request.currency ?? "",
          })
        : api.edit(mode.site.id, request);
    call.then((result) => dispatch({ type: "answered", result }));
  };
  const errorFor = (field: keyof typeof values) =>
    problem?.field === field ? siteFieldMessage(problem) : null;
  const edit = (field: keyof typeof values) => (value: string) =>
    dispatch({ type: "edited", field, value });
  const previewCode = normaliseSiteCode(values.code);

  return (
    <dialog
      ref={dialogRef}
      className="site-form"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) onCancel();
      }}
    >
      <form ref={formRef} onSubmit={submit} noValidate>
        <header className="site-form-head">
          <div>
            <h2 id={titleId} className="hum-type-title-page">
              {isNew ? sitesCopy.newSiteTitle : sitesCopy.editSiteTitle}
            </h2>
            <p className="hum-type-body site-form-intro">
              {mode.kind === "new"
                ? sitesCopy.newSiteIntro(organisation)
                : mode.site.name}
            </p>
          </div>
          <button
            type="button"
            className="site-form-close"
            aria-label={sitesCopy.close}
            disabled={saving}
            onClick={onCancel}
          >
            <Icon id="close" size={16} />
          </button>
        </header>
        <div className={`site-form-body${saving ? " is-busy" : ""}`}>
          {offline ? (
            <SheetNote
              tone="neutral"
              icon="wifi-off"
              title={sitesCopy.offlineTitle}
              body={sitesCopy.offlineBody}
            />
          ) : note === "server_error" ? (
            <SheetNote
              tone="neutral"
              title={sitesCopy.serverErrorTitle}
              body={sitesCopy.serverErrorBody}
            />
          ) : null}
          <Field label={sitesCopy.name} error={errorFor("name")}>
            {(control) => (
              <input
                {...control}
                className="hum-input auth-input"
                autoComplete="off"
                spellCheck={false}
                autoFocus
                readOnly={saving}
                value={values.name}
                onChange={(e) => edit("name")(e.target.value)}
              />
            )}
          </Field>
          <Field
            label={sitesCopy.shortCode}
            help={isNew ? sitesCopy.shortCodeHelp : undefined}
            error={errorFor("code")}
          >
            {(control) => (
              <div className="site-code-row">
                <input
                  {...control}
                  className="hum-input auth-input is-code site-code-input"
                  placeholder={isNew ? sitesCopy.shortCodeExample : undefined}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  maxLength={4}
                  readOnly={saving}
                  value={values.code}
                  onChange={(e) => edit("code")(e.target.value.toUpperCase())}
                />
                {isNew && previewCode ? (
                  <span className="site-code-preview" data-theme="dark">
                    <span className="sr-only">
                      {sitesCopy.codePreview(previewCode)}
                    </span>
                    <span className="dock-badge" aria-hidden="true">
                      {previewCode}
                    </span>
                  </span>
                ) : null}
              </div>
            )}
          </Field>
          <Field
            label={sitesCopy.timeZone}
            help={isNew ? sitesCopy.timeZoneHelp : undefined}
            error={errorFor("time_zone")}
          >
            {(control) => (
              <div className="auth-input-wrap auth-chevron is-search">
                <Icon id="search" size={14} />
                <TimeZoneInput
                  control={control}
                  value={values.time_zone}
                  options={choices.timeZones}
                  readOnly={saving}
                  onChange={edit("time_zone")}
                />
                <Icon id="chevron-down" size={14} />
              </div>
            )}
          </Field>
          <Field
            label={sitesCopy.currency}
            help={isNew ? sitesCopy.currencyHelp : undefined}
            error={errorFor("currency")}
          >
            {(control) => (
              <div className="auth-input-wrap auth-chevron">
                <select
                  {...control}
                  className="hum-input auth-input has-trailing"
                  disabled={saving}
                  value={values.currency}
                  onChange={(e) => edit("currency")(e.target.value)}
                >
                  {values.currency === "" ? (
                    <option value="">{sitesCopy.chooseCurrency}</option>
                  ) : null}
                  {choices.currencies.map((c) => (
                    <option key={c.code} value={c.code}>
                      {currencyText(c.code, locale)}
                    </option>
                  ))}
                </select>
                <Icon id="chevron-down" size={14} />
              </div>
            )}
          </Field>
        </div>
        <footer className="site-form-foot">
          {isNew ? (
            <p className="site-form-note">{sitesCopy.adminFooter}</p>
          ) : null}
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={saving}
            onClick={onCancel}
          >
            {sitesCopy.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            aria-busy={saving}
            disabled={offline}
          >
            {saving ? (
              <>
                <span className="hum-spinner" aria-hidden="true" />
                {isNew ? sitesCopy.creatingSite : sitesCopy.saving}
              </>
            ) : isNew ? (
              sitesCopy.createSite
            ) : (
              sitesCopy.saveChanges
            )}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
