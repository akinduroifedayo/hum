import { t } from "@hum/i18n/web";
import { type Role, roleName, type WebhookAccount } from "@hum/session";
import { iconSize } from "@hum/tokens";
import { type Ref, useEffect, useId, useRef } from "react";
import { Select } from "@/select.tsx";
import { Row, Secondary } from "../asset-types/TypeDialogs.tsx";
import { SheetNote } from "../auth/Field.tsx";
import { focusFirstField } from "../modal-dialog.ts";
import { CopyButton, copyText, LinkField } from "../people/CopyLink.tsx";
import { WeekSheet } from "../planner/WeekSheet.tsx";
import { checksOnLeaving, focusFirstWrong } from "../shell/field-check.ts";
import { Icon } from "../shell/Icon.tsx";
import { useLeaveAsk } from "../shell/useLeaveAsk.tsx";
import { submitInPlace } from "../submit-in-place.ts";
import {
  sheetChanged,
  type WebhookSheetState,
  type WebhooksDesk,
  type WebhooksState,
} from "../webhooks-desk.ts";
import {
  accountOptions,
  draftRoles,
  OWN_ACCOUNT,
  oldSecretText,
  oldSecretUntil,
  testWaits,
  webhookRoles,
} from "../webhooks-model.ts";
import { EventPicker } from "./EventPicker.tsx";

/** Adding or changing one webhook, and its signing secret the one time it shows. */
export function WebhookSheet({
  sheet,
  accounts,
  results,
  sending,
  desk,
  online,
  now,
  timeZone,
  onPrivate,
}: {
  sheet: WebhookSheetState;
  accounts: readonly WebhookAccount[];
  results: WebhooksState["results"];
  sending: string | null;
  desk: WebhooksDesk;
  online: boolean;
  now: Date;
  timeZone: string;
  /** Leaves for Private addresses, keeping what was typed. */
  onPrivate: () => void;
}) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const secretBlock = useRef<HTMLElement>(null);
  const lostBlock = useRef<HTMLDivElement>(null);
  const { saved, draft, secret, busy, problems, note, lost } = sheet;
  const showsSecret = secret !== null;
  const hasForm = draft !== null;
  const dirty = sheetChanged(sheet);
  const leave = useLeaveAsk({ dirty, onClose: desk.close });
  const held = showsSecret || busy !== null;

  // WeekSheet opens the dialog in its own effect, which runs before this one.
  useEffect(() => {
    if (showsSecret) secretBlock.current?.focus();
    else if (hasForm) focusFirstField(form.current);
    else lostBlock.current?.focus();
  }, [showsSecret, hasForm]);
  useEffect(() => {
    if (sheet.wrong > 0) focusFirstWrong(form.current);
  }, [sheet.wrong]);
  // Chrome closes a dialog on a second Escape even when the first was refused.
  useEffect(() => {
    if (!held) return;
    const stay = (event: KeyboardEvent) => {
      if (event.key === "Escape") event.preventDefault();
    };
    document.addEventListener("keydown", stay, true);
    return () => document.removeEventListener("keydown", stay, true);
  }, [held]);

  const until = saved && oldSecretUntil(saved, now);
  const lostNote =
    lost && saved && !showsSecret ? (
      <SheetNote
        tone="redline"
        icon="alert"
        body={[
          t("web.webhooks.secret.lost", { name: saved.name }),
          until ? oldSecretText(until, timeZone) : null,
        ]
          .filter(Boolean)
          .join(" ")}
        action={
          <Secondary
            busy={busy !== null || !online || until !== null}
            label={t("web.webhooks.secret.issue")}
            onClick={() => void desk.issueLost()}
          />
        }
      />
    ) : null;
  const failure = note ? (
    <SheetNote
      tone="redline"
      icon="alert"
      body={note.text}
      action={
        note.theirs ? (
          <Secondary
            busy={busy !== null || !online}
            label={t("web.webhooks.showTheirs")}
            onClick={() => void desk.showTheirs()}
          />
        ) : undefined
      }
    />
  ) : null;

  const type = desk.type;
  const tested = saved ? results[saved.id] : undefined;
  const testWait =
    saved && (dirty ? t("web.webhooks.test.unsaved") : testWaits(saved));

  return (
    <WeekSheet
      labelledBy={`${id}-title`}
      busy={held}
      title={
        showsSecret || !draft
          ? t("web.webhooks.secret.title")
          : saved
            ? t("web.webhooks.edit")
            : t("web.webhooks.add")
      }
      onClose={leave.close}
      footer={
        showsSecret || !(draft || failure || !online) ? undefined : (
          <div className="webhook-foot">
            {draft ? lostNote : null}
            {failure}
            {online ? null : (
              <SheetNote
                tone="neutral"
                icon="wifi-off"
                title={t("web.webhooks.offline")}
                body={t("web.webhooks.offlineHelp")}
              />
            )}
            {draft ? (
              <div className="wk-row-actions">
                <Secondary
                  busy={busy !== null}
                  label={t("web.webhooks.cancel")}
                  onClick={leave.close}
                />
                <button
                  type="submit"
                  form={`${id}-form`}
                  className="hum-btn hum-btn--primary"
                  disabled={busy !== null || !online}
                  aria-busy={busy === "save" || undefined}
                >
                  {t("web.webhooks.save")}
                </button>
              </div>
            ) : null}
          </div>
        )
      }
    >
      {showsSecret && saved ? (
        <SecretOnce
          ref={secretBlock}
          name={saved.name}
          secret={secret}
          onDone={desk.done}
        />
      ) : draft ? (
        <>
          <form
            id={`${id}-form`}
            ref={form}
            className="webhook-form"
            noValidate
            onSubmit={submitInPlace(() => void desk.save())}
          >
            <Row label={t("web.webhooks.field.name")} error={problems.name}>
              {(control) => (
                <input
                  {...control}
                  className="hum-input"
                  autoComplete="off"
                  value={draft.name}
                  disabled={busy !== null}
                  onChange={(e) => type({ name: e.target.value })}
                  onBlur={(e) => {
                    if (checksOnLeaving(e.target.value, nextOf(e)))
                      desk.check("name");
                  }}
                />
              )}
            </Row>
            <div className="webhook-address-field">
              <Row
                label={t("web.webhooks.field.address")}
                error={
                  sheet.allowPrivate ? (
                    <button
                      type="button"
                      className="at-link"
                      onClick={onPrivate}
                    >
                      {problems.address}
                    </button>
                  ) : (
                    problems.address
                  )
                }
              >
                {(control) => (
                  <input
                    {...control}
                    type="url"
                    inputMode="url"
                    className="hum-input webhook-mono"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder={t("web.webhooks.addressExample")}
                    value={draft.address}
                    disabled={busy !== null}
                    onChange={(e) => type({ address: e.target.value })}
                  />
                )}
              </Row>
            </div>
            <Row
              label={t("web.webhooks.field.runsAs")}
              error={problems.runsAs}
              help={t("web.webhooks.runsAsHelp")}
            >
              {(control) => (
                <Select
                  {...control}
                  className="hum-input"
                  value={draft.runsAs}
                  disabled={busy !== null}
                  onChange={(e) => type({ runsAs: e.target.value })}
                >
                  {draft.runsAs ? null : (
                    <option value="">{t("web.webhooks.choose")}</option>
                  )}
                  {accountOptions(accounts, saved, draft.role).map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              )}
            </Row>
            {draft.runsAs === OWN_ACCOUNT ? (
              <Row label={t("web.webhooks.field.role")} error={problems.role}>
                {(control) => (
                  <Select
                    {...control}
                    className="hum-input"
                    value={draft.role}
                    disabled={busy !== null}
                    onChange={(e) => type({ role: e.target.value as Role })}
                  >
                    {draft.role ? null : (
                      <option value="">{t("web.webhooks.choose")}</option>
                    )}
                    {webhookRoles.map((role) => (
                      <option key={role} value={role}>
                        {roleName(role)}
                      </option>
                    ))}
                  </Select>
                )}
              </Row>
            ) : null}
            <EventPicker
              chosen={draft.events}
              roles={draftRoles(draft, accounts, saved)}
              makesRecords={draft.runsAs !== OWN_ACCOUNT}
              error={problems.events}
              disabled={busy !== null}
              onChange={(events) => type({ events })}
            />
          </form>
          {saved ? (
            <div className="webhook-test">
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={
                  busy !== null ||
                  !online ||
                  sending !== null ||
                  testWait !== null
                }
                aria-describedby={testWait ? `${id}-test` : undefined}
                aria-busy={sending === saved.id || undefined}
                onClick={() => void desk.test(saved.id)}
              >
                {t("web.webhooks.test.send")}
              </button>
              {testWait ? (
                <p id={`${id}-test`} className="at-help">
                  {testWait}
                </p>
              ) : null}
              <p role="status">{testWait ? null : tested?.text}</p>
            </div>
          ) : null}
        </>
      ) : (
        <div ref={lostBlock} tabIndex={-1} className="webhook-lost">
          {lostNote}
        </div>
      )}
      {leave.question}
    </WeekSheet>
  );
}

const nextOf = (event: { relatedTarget: EventTarget | null }) => {
  const next = event.relatedTarget;
  return next instanceof HTMLElement
    ? { tagName: next.tagName, role: next.getAttribute("role") }
    : null;
};

/** Escape, × and a press outside do nothing while it shows: only Done puts it away. */
function SecretOnce({
  ref,
  name,
  secret,
  onDone,
}: {
  ref: Ref<HTMLElement>;
  name: string;
  secret: string;
  onDone: () => void;
}) {
  const id = useId();
  return (
    <section
      ref={ref}
      tabIndex={-1}
      className="link-card agent-key-once webhook-secret"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-help`}
    >
      <h3 id={`${id}-title`} className="link-card-title agent-key-once-title">
        <Icon id="key" size={iconSize.compact} />
        {t("web.webhooks.secret.copyNow", { name })}
      </h3>
      <LinkField url={secret} />
      <div className="link-card-actions">
        <CopyButton
          label={t("web.webhooks.secret.copy")}
          onCopy={() => copyText(Promise.resolve(secret))}
        />
        <button
          type="button"
          className="hum-btn hum-btn--primary"
          onClick={onDone}
        >
          {t("web.webhooks.secret.done")}
        </button>
      </div>
      <p id={`${id}-help`} className="link-card-help">
        {t("web.webhooks.secret.help")}
      </p>
    </section>
  );
}
