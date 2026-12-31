import {
  fileSizeText,
  MAX_REQUEST_TEXT,
  type RequestForm,
  requestLink,
} from "@hum/session";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { CopyButton, copyText } from "../people/CopyLink.tsx";
import { type RequestsApi, type SendVia, sendDraft } from "../requests-api.ts";
import { requestsCopy as words } from "../requests-copy.ts";
import {
  blockedUntil,
  clockTime,
  type DraftPhoto,
  emailProblem,
  type FormEvent,
  type FormState,
  formReducer,
  type GuardOutcome,
  initialForm,
  maySend,
  photosToTake,
  type SendProblem,
  sentEmail,
  shownLink,
  textProblem,
} from "../requests-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { isReportDirty, useUnsavedDraft } from "../unsaved-draft.ts";
import { Frame, PlaceCard } from "./Frame.tsx";
import { preparePhoto } from "./photo.ts";
import { SimilarHelp, type SimilarPlace } from "./SimilarRequests.tsx";

const newId = () => crypto.randomUUID();
const locale = () => navigator.language || "en-US";

/** The request form (146-01) through to `Request sent` (146-08). */
export function FormPage({
  api,
  token,
  form,
  allowsAnonymous,
}: {
  api: RequestsApi;
  token: string;
  form: RequestForm;
  allowsAnonymous: boolean;
}) {
  return (
    <ReportForm
      api={api}
      token={token}
      form={form}
      via="link"
      sendHint={allowsAnonymous ? words.sendHint : words.followRequestHint}
      frame={(wide, children) => (
        <Frame site={form.site} wide={wide} showNoAccount={allowsAnonymous}>
          {children}
        </Frame>
      )}
    />
  );
}

/**
 * The same form and `Request sent`, inside whatever `frame` holds it: the
 * public page's, or an asset page's for a signed-in sender (#905), who
 * sends `via` the app route.
 */
export function ReportForm({
  api,
  token,
  form: info,
  via,
  frame,
  sendHint = words.followRequestHint,
  similar,
}: {
  api: RequestsApi;
  token: string;
  form: RequestForm;
  via: SendVia;
  sendHint?: string;
  /** For a staff member only: requests like the draft (#1693). */
  similar?: SimilarPlace;
  frame: (wide: boolean, children: ReactNode) => ReactNode;
}) {
  const [form, setForm] = useState<FormState>(() => initialForm(newId()));
  const [now, setNow] = useState(() => Date.now());
  const emails = via === "link" && info.emails;
  const formRef = useRef(form);
  formRef.current = form;
  useUnsavedDraft("report", isReportDirty(form));
  const update = useCallback((event: FormEvent) => {
    setForm((was) => formReducer(was, event));
  }, []);

  // A limit that frees later re-enables Send at that moment.
  const until = blockedUntil(form);
  useEffect(() => {
    if (until === null || until <= Date.now()) return;
    const timer = setTimeout(() => setNow(Date.now()), until - Date.now() + 50);
    return () => clearTimeout(timer);
  }, [until]);

  const send = async () => {
    const at = Date.now();
    setNow(at);
    const next = formReducer(formRef.current, {
      type: "send_started",
      newId,
      now: at,
    });
    if (next.kind !== "sending") return;
    formRef.current = next;
    setForm(next);
    const outcome = await sendDraft(
      api,
      next.draft,
      token,
      (progress) => update({ type: "progress", progress }),
      via,
    );
    update(
      outcome.ok
        ? { type: "send_done", token: outcome.token }
        : { type: "send_failed", ...outcome },
    );
  };

  const addPhotos = async (files: File[]) => {
    const { draft } = formRef.current;
    const { take } = photosToTake(
      draft.photos.length + draft.preparing,
      files.length,
      info.photo_limit,
    );
    update({
      type: "photos_picked",
      picked: files.length,
      limit: info.photo_limit,
    });
    const prepared = await Promise.all(
      files.slice(0, take).map((file) => preparePhoto(file, newId())),
    );
    const photos = prepared.filter((p): p is DraftPhoto => p !== null);
    update({
      type: "photos_ready",
      photos,
      unreadable: prepared.length - photos.length,
    });
  };

  if (form.kind === "sent")
    return frame(
      false,
      <SentCard
        site={info.site}
        token={form.token}
        email={emails ? sentEmail(form.draft) : null}
        onAnother={() => setForm(initialForm(newId()))}
      />,
    );

  return frame(
    true,
    <>
      <aside className="req-context">
        <ol className="req-steps">
          {words.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </aside>
      <DraftForm
        info={info}
        emails={emails}
        sendHint={sendHint}
        similarHelp={
          similar
            ? (fieldId) => (
                <SimilarHelp
                  api={api}
                  token={token}
                  place={similar}
                  about={info.place}
                  draft={form.draft}
                  fieldId={fieldId}
                  disabled={form.kind === "sending"}
                />
              )
            : undefined
        }
        token={token}
        form={form}
        now={now}
        onText={(text) => update({ type: "text_changed", text })}
        onEmail={(email) => update({ type: "email_changed", email })}
        onPhotos={addPhotos}
        onRemove={(id) => update({ type: "photo_removed", id })}
        onSend={send}
      />
    </>,
  );
}

/**
 * The request's `What's wrong?` field: the form's, and the one a sender
 * corrects a refused edit in on their request page (#304).
 */
export function RequestTextField({
  id,
  value,
  readOnly = false,
  help,
  onChange,
}: {
  id: string;
  value: string;
  readOnly?: boolean;
  /** The help line's place, under the field, in place of the example inside it. */
  help?: ReactNode;
  onChange: (text: string) => void;
}) {
  const tooLong = textProblem(value);
  const over = tooLong?.kind === "too_long" ? tooLong.over : 0;
  return (
    <div className="req-section">
      <label htmlFor={id} className="req-label">
        {words.whatsWrong} <span className="req-muted">{words.required}</span>
      </label>
      <textarea
        id={id}
        className="hum-input req-text"
        value={value}
        required
        readOnly={readOnly}
        rows={4}
        placeholder={help ? undefined : words.whatsWrongHint}
        aria-invalid={over > 0 || undefined}
        aria-describedby={
          over > 0 ? `${id}-error` : help ? `${id}-help` : undefined
        }
        onChange={(event) => onChange(event.target.value)}
      />
      {over > 0 ? (
        <p id={`${id}-error`} className="hum-field-error" role="alert">
          {words.tooLong(MAX_REQUEST_TEXT, over)}
        </p>
      ) : null}
      {help}
    </div>
  );
}

function DraftForm({
  info,
  emails,
  sendHint,
  similarHelp,
  token,
  form,
  now,
  onText,
  onEmail,
  onPhotos,
  onRemove,
  onSend,
}: {
  info: RequestForm;
  emails: boolean;
  sendHint: string;
  similarHelp?: (fieldId: string) => ReactNode;
  token: string;
  form: Exclude<FormState, { kind: "sent" }>;
  now: number;
  onText: (text: string) => void;
  onEmail: (email: string) => void;
  onPhotos: (files: File[]) => void;
  onRemove: (id: string) => void;
  onSend: () => void;
}) {
  const textId = useId();
  const fileId = useId();
  const { draft } = form;
  const sending = form.kind === "sending";
  const held = draft.photos.length + draft.preparing;
  const full = held >= info.photo_limit;
  const ready = maySend(form, now);
  const until = blockedUntil(form);
  const blocked = until !== null && now < until;
  const failed = form.kind === "failed" ? form.problem : null;

  return (
    <form
      className="req-card"
      noValidate
      aria-busy={sending}
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) onSend();
      }}
    >
      <h1 className="req-title">{words.title}</h1>
      <PlaceCard
        place={info.place}
        photoSrc={`/api/public/labels/${encodeURIComponent(token)}/photo`}
      />

      <RequestTextField
        id={textId}
        value={draft.text}
        readOnly={sending}
        help={similarHelp?.(textId)}
        onChange={onText}
      />

      <fieldset className="req-section" disabled={sending}>
        <legend className="req-label-row">
          <span className="req-label">{words.photos}</span>
          <span className="req-counter">
            {words.photoCount(draft.photos.length, info.photo_limit)}
          </span>
        </legend>
        <ul className="req-photos">
          {draft.photos.map((photo) => (
            <PhotoTile
              key={photo.id}
              photo={photo}
              onRemove={() => onRemove(photo.id)}
            />
          ))}
          {Array.from({ length: draft.preparing }, (_, i) => (
            <li
              key={i}
              className="req-photo is-preparing"
              aria-label={words.preparingPhoto}
            >
              <span className="hum-spinner" aria-hidden="true" />
            </li>
          ))}
          {full ? null : (
            <li>
              <label htmlFor={fileId} className="req-add-photo">
                <Icon id="plus" size={20} />
                {words.addPhoto}
              </label>
              <input
                id={fileId}
                className="sr-only"
                type="file"
                accept="image/*"
                multiple
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? []);
                  event.target.value = "";
                  if (files.length > 0) onPhotos(files);
                }}
              />
            </li>
          )}
        </ul>
        {draft.note ? (
          <p
            className={`req-note${draft.note.kind === "unreadable" ? "" : " is-amber"}`}
            role="status"
          >
            <Icon id="info" size={16} />
            {draft.note.kind === "capped"
              ? words.tooManyPhotos(
                  info.photo_limit,
                  draft.note.picked,
                  draft.note.kept,
                )
              : draft.note.kind === "full"
                ? words.photoLimitReached(info.photo_limit)
                : words.unreadablePhoto}
          </p>
        ) : null}
      </fieldset>

      {emails ? (
        <EmailField value={draft.email} readOnly={sending} onChange={onEmail} />
      ) : null}

      <div className="req-send">
        {failed ? <Problem problem={failed} info={info} /> : null}
        <button
          type="submit"
          className="hum-btn hum-btn--primary req-send-button"
          disabled={!ready && !sending}
          aria-busy={sending}
        >
          {sending
            ? words.sending
            : blocked && until !== null
              ? words.sendFrom(
                  clockTime(new Date(until).toISOString(), locale()),
                )
              : failed &&
                  (failed.kind === "no_connection" ||
                    failed.kind === "server_error")
                ? words.tryAgain
                : words.send}
          {!sending && !blocked && !failed ? (
            <span className="req-send-arrow">
              <Icon id="arrow-up" size={16} />
            </span>
          ) : null}
        </button>
        {form.kind === "sending" ? (
          <Progress progress={form.progress} />
        ) : (
          <p className="req-muted">
            {textProblem(draft.text)?.kind === "blank"
              ? words.emptyHint
              : sendHint}
          </p>
        )}
      </div>
    </form>
  );
}

function Progress({
  progress,
}: {
  progress: Extract<FormState, { kind: "sending" }>["progress"];
}) {
  const share =
    progress.kind === "uploading" && progress.total > 0
      ? progress.sent / progress.total
      : 0;
  return (
    <div className="req-progress">
      <span className="req-progress-bar" aria-hidden="true">
        <span style={{ transform: `scaleX(${share})` }} />
      </span>
      <p className="req-muted" role="status">
        {progress.kind === "uploading"
          ? words.uploading(progress.photos, progress.sent, progress.total)
          : words.creating}
      </p>
    </div>
  );
}

/** Why the last send didn't go, over the kept draft (146-12, 146-16). */
function Problem({
  problem,
  info,
}: {
  problem: SendProblem;
  info: RequestForm;
}) {
  const at = (iso: string) => clockTime(iso, locale());
  switch (problem.kind) {
    case "no_connection":
    case "server_error":
      return (
        <div className="req-banner is-redline" role="alert">
          <Icon
            id={problem.kind === "no_connection" ? "wifi-off" : "alert"}
            size={16}
          />
          <div>
            <p className="req-banner-title">
              {problem.kind === "no_connection"
                ? words.noConnection
                : words.serverError}
            </p>
            <p>{words.browserKeeps}</p>
          </div>
        </div>
      );
    case "device_limit":
    case "network_limit":
    case "label_limit":
      return (
        <div className="req-banner is-amber" role="alert">
          <Icon id="clock" size={16} />
          <div>
            <p className="req-banner-title">
              {problem.kind === "device_limit"
                ? words.deviceLimitTitle(problem.limit)
                : problem.kind === "label_limit"
                  ? words.labelLimitTitle
                  : words.networkLimitTitle}
            </p>
            <p>
              {problem.kind === "device_limit"
                ? words.deviceLimitBody(at(problem.free_at))
                : problem.kind === "label_limit"
                  ? words.labelLimitBody(problem.limit, at(problem.free_at))
                  : words.networkLimitBody(at(problem.free_at))}
            </p>
            <p>{words.urgentShort}</p>
          </div>
        </div>
      );
    case "file_too_large":
      return (
        <div className="req-banner is-amber" role="alert">
          <Icon id="alert" size={16} />
          <p>{words.fileTooLarge(fileSizeText(problem.max_file_bytes))}</p>
        </div>
      );
    case "invalid":
      return (
        <div className="req-banner is-redline" role="alert">
          <Icon id="alert" size={16} />
          <p>{words.invalid}</p>
        </div>
      );
    case "guard":
      return (
        <div className="req-banner" role="alert">
          <Icon id="info" size={16} />
          <div>
            <p className="req-banner-title">{guardTitle(problem.outcome)}</p>
            {problem.outcome === "paused" ? (
              <p>{words.pausedBody(info.site, info.place.name)}</p>
            ) : problem.outcome === "sign_in_required" ? (
              <p>{words.signInHelp}</p>
            ) : null}
          </div>
        </div>
      );
  }
}

function guardTitle(outcome: GuardOutcome): string {
  switch (outcome) {
    case "paused":
      return words.pausedTitle;
    case "sign_in_required":
      return words.signInTitle;
    case "no_access":
      return words.noAccessTitle;
    case "unknown":
      return words.unknownTitle;
  }
}

function PhotoTile({
  photo,
  onRemove,
}: {
  photo: DraftPhoto;
  onRemove: () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const made = URL.createObjectURL(photo.file);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [photo.file]);
  return (
    <li className="req-photo">
      {url ? <img src={url} alt={photo.name} /> : null}
      <button
        type="button"
        className="req-photo-remove"
        aria-label={words.removePhoto(photo.name)}
        onClick={onRemove}
      >
        <Icon id="close" size={14} />
      </button>
    </li>
  );
}

function EmailField({
  value,
  readOnly,
  onChange,
}: {
  value: string;
  readOnly: boolean;
  onChange: (email: string) => void;
}) {
  const id = useId();
  const [left, setLeft] = useState(false);
  const bad = left && emailProblem(value);
  return (
    <div className="req-section">
      <div className="req-label-row">
        <label htmlFor={id} className="req-label">
          {words.emailLabel}
        </label>
        <span className="req-muted">{words.optional}</span>
      </div>
      <input
        id={id}
        className="hum-input req-email"
        type="email"
        inputMode="email"
        autoComplete="email"
        spellCheck={false}
        value={value}
        readOnly={readOnly}
        placeholder={words.emailHint}
        aria-invalid={bad || undefined}
        aria-describedby={`${id}-help`}
        aria-errormessage={bad ? `${id}-error` : undefined}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => setLeft(true)}
      />
      {bad ? (
        <p id={`${id}-error`} className="hum-field-error" role="alert">
          {words.emailBad}
        </p>
      ) : null}
      <p id={`${id}-help`} className="req-muted">
        {words.emailHelper}
      </p>
    </div>
  );
}

/** `Request sent` and the link to keep (146-08). */
export function SentCard({
  site,
  token,
  email,
  onAnother,
}: {
  site: string;
  token: string;
  email: string | null;
  onAnother: () => void;
}) {
  const url = requestLink(window.location.origin, token);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  return (
    <section className="req-card" aria-labelledby="req-sent-title">
      <div className="req-sent-head">
        <span className="req-sent-tick" aria-hidden="true">
          <Icon id="check" size={24} />
        </span>
        <h1 id="req-sent-title" ref={title} tabIndex={-1} className="req-title">
          {words.sentTitle}
        </h1>
      </div>
      <p className="hum-type-body">{words.sentBody(site)}</p>
      <div className="req-follow">
        <p className="req-label">{words.keepLink}</p>
        <a className="req-link" href={url}>
          {shownLink(url)}
        </a>
        <CopyButton
          label={words.copyLink}
          onCopy={() => copyText(Promise.resolve(url))}
        />
        <p className="req-muted">{words.anyoneWithLink}</p>
        {email ? (
          <p className="req-updates-to">
            <Icon id="mail" size={16} />
            <span>
              <span className="req-muted">{words.updatesAlsoGoTo}</span>
              <span className="req-updates-email">{email}</span>
            </span>
          </p>
        ) : null}
      </div>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        onClick={onAnother}
      >
        {words.reportAnother}
      </button>
    </section>
  );
}
