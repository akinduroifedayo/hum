import {
  LABEL_PATH_PREFIX,
  type RequestStatus,
  requestLink,
} from "@hum/session";
import { useCallback, useEffect, useState } from "react";
import { CopyButton, copyText } from "../people/CopyLink.tsx";
import { photoUrl, type RequestsApi } from "../requests-api.ts";
import { requestsCopy as words } from "../requests-copy.ts";
import { shownLink, stampText, timeline } from "../requests-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { StatusPill } from "../work-orders/WorkOrderStatusPill.tsx";
import { Frame, Guard, PlaceCard } from "./Frame.tsx";
import { RequestStatePill } from "./StatePill.tsx";

type Load =
  | { kind: "loading" }
  | { kind: "not_found" }
  | { kind: "failed"; offline: boolean }
  | { kind: "loaded"; status: RequestStatus };

const locale = () => navigator.language || "en-US";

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
            <span className="skeleton is-card" />
            <span className="skeleton is-field" />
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
      return token ? <Status status={load.status} token={token} /> : null;
  }
}

function Status({ status, token }: { status: RequestStatus; token: string }) {
  const { decision, site } = status;
  const zone = site.time_zone;
  const url = requestLink(window.location.origin, token);
  const stamp = (iso: string) => stampText(iso, locale(), zone);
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
      <section className="req-card" aria-labelledby="req-status-title">
        <RequestStatePill
          state={decision.state}
          label={words.states[decision.state]}
        />
        <h1 id="req-status-title" className="req-title">
          {words.headline[decision.state]}
        </h1>
        {decision.state === "rejected" ? (
          <div className="req-reason">
            <blockquote>{decision.reason}</blockquote>
            <p className="req-muted">
              {words.rejectedAt(stamp(decision.decided_at), site.name)}
            </p>
            <a
              className="hum-btn hum-btn--secondary"
              href={`${LABEL_PATH_PREFIX}${encodeURIComponent(status.label)}`}
            >
              {words.reportAgain}
            </a>
          </div>
        ) : decision.state === "approved" || decision.state === "merged" ? (
          <div className="req-work">
            <span className="req-label">{words.workStatus}</span>
            <StatusPill status={decision.work_order_status} />
          </div>
        ) : null}

        <p className="req-label">{words.requestAbout}</p>
        <PlaceCard place={status.place} />

        <p className="req-label">{words.youWrote}</p>
        <p className="hum-type-body req-description">{status.description}</p>

        {status.photos.length > 0 ? (
          <>
            <p className="req-label">{words.photos}</p>
            <ul className="req-photos">
              {status.photos.map((photo, i) => (
                <li key={photo.id} className="req-photo">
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
          </>
        ) : null}

        <h2 className="req-label">{words.timeline}</h2>
        <ol className="req-timeline">
          {timeline(status).map((step) => (
            <li
              key={step.state}
              className={`is-${step.state}${step.current ? " is-current" : ""}`}
              aria-current={step.current ? "step" : undefined}
            >
              <span className="req-dot" aria-hidden="true" />
              <span className="req-step">{words.states[step.state]}</span>
              <time dateTime={step.at}>{stamp(step.at)}</time>
            </li>
          ))}
        </ol>
        <p className="req-muted">{words.timesAre(site.name)}</p>
      </section>
    </Frame>
  );
}
