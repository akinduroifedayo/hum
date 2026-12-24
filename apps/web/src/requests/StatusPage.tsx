import { t } from "@hum/i18n/web";
import {
  type EmailUpdates,
  LABEL_PATH_PREFIX,
  type RequestStatus,
  requestDescriptionProblem,
  requestLink,
} from "@hum/session";
import { iconSize } from "@hum/tokens";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Badge } from "@/badge.tsx";
import { CopyButton, copyText } from "../people/CopyLink.tsx";
import {
  photoUrl,
  type RequestChange,
  type RequestRefusal,
  type RequestRefusals,
  type RequestsApi,
} from "../requests-api.ts";
import { requestsCopy as words } from "../requests-copy.ts";
import {
  type RequestRefusalKind,
  requestRefusalView,
  shownLink,
  stampText,
  stopCard,
  timeline,
} from "../requests-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { Toast, type ToastMessage } from "../shell/Toast.tsx";
import { StatusPill } from "../work-orders/WorkOrderStatusPill.tsx";
import { Frame, Guard, PlaceCard } from "./Frame.tsx";
import { RequestTextField } from "./RequestForm.tsx";
import { RequestStatePill } from "./StatePill.tsx";

type Load =
  | { kind: "loading" }
  | { kind: "not_found" }
  | { kind: "failed"; offline: boolean }
  | { kind: "loaded"; status: RequestStatus };

/** `/r/<token>`: the requester's own request, its state and the work's status. */
export function StatusPage({
  api,
  token,
}: {
  api: RequestsApi;
  token: string | null;
}) {
  const [load, setLoad] = useState<Load>(
    token ? { kind: "loading" } : { kind: "not_found" },
  );
  const read = useCallback(() => {
    if (!token) return;
    api.status(token).then((result) => {
      if (result.ok) setLoad({ kind: "loaded", status: result.value });
      else if (result.error.error === "not_found")
        setLoad({ kind: "not_found" });
      else
        setLoad((was) =>
          was.kind === "loaded"
            ? was
            : {
                kind: "failed",
                offline: result.error.error === "no_connection",
              },
        );
    });
  }, [api, token]);
  useEffect(read, [read]);

  switch (load.kind) {
    case "loading":
      return (
        <Frame>
          <div className="req-skeleton" aria-busy="true">
            <span className="hum-skeleton is-card" />
            <span className="hum-skeleton is-field" />
            <p className="req-muted" role="status">
              {words.statusLoading}
            </p>
          </div>
        </Frame>
      );
    case "not_found":
      return (
        <Frame>
          <Guard
            icon="alert"
            title={words.notFoundTitle}
            body={[words.notFoundBody]}
          />
        </Frame>
      );
    case "failed":
      return (
        <Frame>
          <Guard
            icon="wifi-off"
            title={words.statusFailedTitle}
            body={[load.offline ? words.lookupOffline : words.lookupError]}
            action={{
              label: words.tryAgain,
              onClick: () => {
                setLoad({ kind: "loading" });
                read();
              },
            }}
          />
        </Frame>
      );
    case "loaded":
      return token ? (
        <Status status={load.status} token={token} api={api} onChanged={read} />
      ) : null;
  }
}

/**
 * The sender's own refused changes on this request (#304, Foundation rule
 * 14): only when they are signed in as its sender; the link alone shows
 * none. Correct and resend uses the form's own text field; Discard always.
 */
function RefusedChanges({
  api,
  token,
  status,
  correcting,
  onCorrecting,
  onChanged,
}: {
  api: RequestsApi;
  token: string;
  status: RequestStatus;
  correcting: string | null;
  onCorrecting: (changeId: string | null) => void;
  onChanged: () => void;
}) {
  const [held, setHeld] = useState<RequestRefusals | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [connectionFailed, setConnectionFailed] = useState(false);
  const [told, setTold] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const textId = useId();
  const read = useCallback(() => {
    api.refusals(token).then((result) => {
      setHeld(result.ok ? result.value : null);
    });
  }, [api, token]);
  useEffect(read, [read]);
  if (!held || held.refusals.length === 0)
    return told ? (
      <p className="req-muted" role="status">
        {told}
      </p>
    ) : null;

  const act = async (
    refusal: RequestRefusal,
    change: Omit<RequestChange, "table" | "record_id" | "site_id">,
    done: string,
  ) => {
    setBusy(true);
    setConnectionFailed(false);
    const result = await api.push({
      table: refusal.table_name,
      record_id: refusal.record_id,
      site_id: held.site_id,
      ...change,
    });
    setBusy(false);
    if (!result.ok) {
      setConnectionFailed(result.error.error === "no_connection");
      if (result.error.error !== "no_connection") setTold(words.actionFailed);
      return;
    }
    if (result.value.outcome === "refused") {
      setTold(words.actionFailed);
      onCorrecting(null);
      read();
      return;
    }
    onCorrecting(null);
    setTold(done);
    read();
    onChanged();
  };

  return (
    <section className="req-refusals" aria-labelledby={`${textId}-title`}>
      <Toast message={toast} onDone={() => setToast(null)} />
      <div className="req-refusal-meta">
        <h2 id={`${textId}-title`} className="req-label">
          {words.notApplied}
        </h2>
        {held.refusals.length > 1 ? (
          <span>{words.notAppliedCount(held.refusals.length)}</span>
        ) : null}
      </div>
      {told ? (
        <p className="req-muted" role="status">
          {told}
        </p>
      ) : null}
      {[...held.refusals].reverse().map((refusal) => {
        const view = requestRefusalView(refusal, held.state);
        const typed = refusal.fields.description;
        const formId = `${textId}-${refusal.change_id}`;
        const state = status.decision.state;
        const reason =
          view.kind === "decided" && state !== "sent"
            ? words.decidedEdit[state]
            : refusalWords[view.kind];
        return (
          <article key={refusal.change_id} className="req-refusal">
            <div className="req-refusal-meta">
              <Badge color="redline">{words.needsReview}</Badge>
              <time dateTime={refusal.received_at}>
                {words.notSavedAt(
                  stampText(refusal.received_at, status.site.time_zone),
                )}
              </time>
            </div>
            <h2 className="req-refusal-title">
              {typed === undefined
                ? words.refusedPhotosTitle
                : words.refusedEditTitle}
            </h2>
            <p className="hum-type-body">{reason}</p>
            <div className="req-refusal-values">
              <p className="req-label">{words.whatYouEntered}</p>
              {typed !== undefined ? (
                <>
                  <p className="hum-type-body req-description">{typed}</p>
                  <button
                    type="button"
                    className="req-text-link copy-button"
                    onClick={() => {
                      copyText(Promise.resolve(typed)).then((done) => {
                        if (done)
                          setToast((last) => ({
                            id: (last?.id ?? 0) + 1,
                            text: words.copied,
                            done: true,
                          }));
                      });
                    }}
                  >
                    <span className="copy-label">
                      <Icon id="copy" size={iconSize.compact} />
                      {words.copyText}
                    </span>
                  </button>
                  <p className="req-label">{words.stillOnRequest}</p>
                  <p className="hum-type-body req-description">
                    {status.description}
                  </p>
                </>
              ) : (
                <p className="hum-type-body">
                  {refusal.fields.kind === "recording"
                    ? words.enteredRecording
                    : words.enteredPhoto}
                </p>
              )}
            </div>
            {view.newRequest ? (
              <p className="req-muted">
                {words.sendNewRequest}{" "}
                <a
                  className="req-text-link"
                  href={`${LABEL_PATH_PREFIX}${encodeURIComponent(status.label)}`}
                >
                  {words.sendNewRequestLink(status.place.name)}
                </a>
              </p>
            ) : null}
            {/* Hum keeps the refusal, so only an unsent correction is lost on leaving. */}
            {!view.correct ? (
              <p className="req-muted">{words.refusalPrivate}</p>
            ) : null}
            {correcting === refusal.change_id ? (
              <form
                id={formId}
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  const text = draft.trim();
                  if (requestDescriptionProblem(text) !== null) return;
                  void act(
                    refusal,
                    {
                      op: "update",
                      fields: { description: text },
                      base: { description: held.description_version },
                      resends: refusal.change_id,
                    },
                    words.resent,
                  );
                }}
              >
                <RequestTextField
                  id={`${formId}-description`}
                  value={draft}
                  readOnly={busy}
                  onChange={setDraft}
                />
                <p className="req-muted">{words.refusalLeaves}</p>
                {connectionFailed ? (
                  <p role="status" className="req-muted">
                    {words.refusedConnection}
                  </p>
                ) : null}
                <div className="req-actions">
                  <button
                    type="submit"
                    className="hum-btn hum-btn--primary"
                    disabled={busy || requestDescriptionProblem(draft) !== null}
                  >
                    {connectionFailed ? words.tryAgain : words.resend}
                  </button>
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={() => {
                      setConnectionFailed(false);
                      onCorrecting(null);
                    }}
                  >
                    {words.cancel}
                  </button>
                </div>
              </form>
            ) : (
              <div className="req-actions">
                {view.correct ? (
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    disabled={busy}
                    onClick={() => {
                      setDraft(typed ?? "");
                      setConnectionFailed(false);
                      onCorrecting(refusal.change_id);
                    }}
                  >
                    {words.correctAndResend}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={busy}
                  onClick={() =>
                    void act(
                      refusal,
                      {
                        op: "discard",
                        fields: { change_id: refusal.change_id },
                        base: {},
                      },
                      words.discarded,
                    )
                  }
                >
                  {words.discard}
                </button>
              </div>
            )}
          </article>
        );
      })}
    </section>
  );
}

const refusalWords: Record<RequestRefusalKind, string> = {
  text: words.refusedText,
  decided: words.refusedDecided,
  role: words.refusedRole,
  gone: words.refusedGone,
  other: words.refusedOther,
};

function StopEmails({
  api,
  token,
  card,
  quiet,
  onStopped,
}: {
  api: RequestsApi;
  token: string;
  card: "ask" | "stopped";
  /** Another form on the page has the filled button. */
  quiet: boolean;
  onStopped: (updates: EmailUpdates) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const stop = async () => {
    setBusy(true);
    setFailed(false);
    const result = await api.stopEmails(token);
    setBusy(false);
    if (!result.ok) {
      setFailed(true);
      return;
    }
    onStopped(result.value);
    requestAnimationFrame(() => title.current?.focus());
  };
  if (card === "stopped")
    return (
      <section className="req-card" aria-labelledby={titleId} role="status">
        <h2
          id={titleId}
          ref={title}
          tabIndex={-1}
          className="req-refusal-title"
        >
          {words.emailsStoppedTitle}
        </h2>
        <p className="hum-type-body">{words.emailsStoppedBody}</p>
      </section>
    );
  return (
    <section className="req-card" aria-labelledby={titleId}>
      <h2 id={titleId} className="req-refusal-title">
        {words.stopEmailsTitle}
      </h2>
      <p className="hum-type-body">{words.stopEmailsBody}</p>
      {failed ? (
        <p className="req-muted" role="status">
          {words.actionFailed}
        </p>
      ) : null}
      <div className="req-actions">
        <button
          type="button"
          className={`hum-btn ${quiet ? "hum-btn--secondary" : "hum-btn--primary"}`}
          disabled={busy}
          aria-busy={busy}
          onClick={() => void stop()}
        >
          {words.stopEmails}
        </button>
      </div>
    </section>
  );
}

export function Status({
  status,
  token,
  api,
  onChanged,
}: {
  status: RequestStatus;
  token: string;
  api: RequestsApi;
  onChanged: () => void;
}) {
  const { decision, site } = status;
  const zone = site.time_zone;
  const url = requestLink(window.location.origin, token);
  const stamp = (iso: string) => stampText(iso, zone);
  const [hash] = useState(() => window.location.hash);
  const [emailUpdates, setEmailUpdates] = useState<EmailUpdates | null>(null);
  const [correcting, setCorrecting] = useState<string | null>(null);
  const card = stopCard(hash, emailUpdates ?? status.email_updates);
  return (
    <Frame site={site.name} wide>
      <aside className="req-context req-status-follow">
        <div className="req-follow">
          <p className="req-label">{words.keepLink}</p>
          <span className="req-link">{shownLink(url)}</span>
          <CopyButton
            label={words.copyLink}
            onCopy={() => copyText(Promise.resolve(url))}
          />
          <p className="req-muted">{words.anyoneWithLink}</p>
        </div>
      </aside>
      <div className="req-status-main">
        {card ? (
          <StopEmails
            api={api}
            token={token}
            card={card}
            quiet={correcting !== null}
            onStopped={setEmailUpdates}
          />
        ) : null}
        <RefusedChanges
          api={api}
          token={token}
          status={status}
          correcting={correcting}
          onCorrecting={setCorrecting}
          onChanged={onChanged}
        />
        <section className="req-card" aria-labelledby="req-status-title">
          <div className="req-stands">
            <RequestStatePill
              state={decision.state}
              label={words.states[decision.state]}
            />
            <h1 id="req-status-title" className="req-title">
              {words.headline[decision.state]}
            </h1>
            {decision.state === "rejected" ? (
              <>
                <blockquote className="req-reason">
                  {decision.reason}
                </blockquote>
                <p className="req-muted">
                  {words.rejectedAt(stamp(decision.decided_at), site.name)}
                </p>
                <a
                  className="hum-btn hum-btn--secondary"
                  href={`${LABEL_PATH_PREFIX}${encodeURIComponent(status.label)}`}
                >
                  {words.reportAgain}
                </a>
              </>
            ) : null}
          </div>
          {decision.state === "approved" || decision.state === "merged" ? (
            <div className="req-work">
              <span className="req-label">{words.workStatus}</span>
              <StatusPill status={decision.work_order_status} />
            </div>
          ) : null}

          <div className="req-section">
            <h2 className="req-label">{words.youWrote}</h2>
            <p className="req-words">{status.description}</p>
            {status.photos.length > 0 ? (
              <ul className="req-shots" aria-label={words.photos}>
                {status.photos.map((photo, i) => (
                  <li key={photo.id}>
                    {photo.verified ? (
                      <img
                        src={photoUrl(token, photo.id)}
                        alt={words.photoOf(i + 1, status.photos.length)}
                      />
                    ) : (
                      <span className="req-photo-pending">
                        <Icon id="clock" size={16} />
                        {words.photoUploading}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {status.messages?.length ? (
            <section className="req-section">
              <h2 className="req-label">{t("web.comments.messages")}</h2>
              {status.messages.map((message) => (
                <article key={message.id} className="req-message">
                  <p className="comment-text">{message.body}</p>
                  <p className="req-muted">
                    {stamp(message.sent_at)}
                    {message.edited ? ` · ${t("web.comments.edited")}` : ""}
                  </p>
                </article>
              ))}
            </section>
          ) : null}

          <div className="req-section">
            <p className="req-label">{words.requestAbout}</p>
            <PlaceCard place={status.place} />
          </div>

          <section className="req-section">
            <h2 className="req-label">{words.timeline}</h2>
            <ol className="req-timeline">
              {timeline(status).map((step) => (
                <li
                  key={step.state}
                  className={step.current ? "is-current" : undefined}
                  aria-current={step.current ? "step" : undefined}
                >
                  <span>{words.states[step.state]}</span>
                  <time dateTime={step.at}>{stamp(step.at)}</time>
                </li>
              ))}
            </ol>
            <p className="req-muted">{words.timesAre(site.name)}</p>
          </section>
        </section>
      </div>
    </Frame>
  );
}
