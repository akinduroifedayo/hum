import type { PublicLabel, RequestForm } from "@hum/session";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AuthApp } from "../auth/AuthApp.tsx";
import { createRequestsApi, type RequestsApi } from "../requests-api.ts";
import { requestsCopy as words } from "../requests-copy.ts";
import {
  clockTime,
  type GuardOutcome,
  type PublicRoute,
} from "../requests-model.ts";
import { Frame, Guard } from "./Frame.tsx";
import { FormPage } from "./RequestForm.tsx";
import { StatusPage } from "./StatusPage.tsx";

const locale = () => navigator.language || "en-US";

/** The page a person with no account sees at `/q/<label>` or `/r/<request>`. */
export function PublicApp({ route }: { route: PublicRoute }) {
  const api = useMemo(() => createRequestsApi(), []);
  return route.kind === "status" ? (
    <StatusPage api={api} token={route.token} />
  ) : (
    <LabelGate api={api} token={route.token} />
  );
}

type Lookup =
  | { kind: "loading" }
  | { kind: "failed"; offline: boolean }
  | { kind: "answered"; label: PublicLabel };

/**
 * Asks Hum what this label comes to. A signed-in person who reads the
 * site gets the app, which opens the record as `/q/` always has; anyone
 * else gets the request form or the guard that replaces it.
 */
function LabelGate({ api, token }: { api: RequestsApi; token: string }) {
  const [lookup, setLookup] = useState<Lookup>({ kind: "loading" });
  const [signingIn, setSigningIn] = useState(false);
  const read = useCallback(() => {
    setLookup({ kind: "loading" });
    api.label(token).then((result) =>
      setLookup(
        result.ok
          ? { kind: "answered", label: result.value }
          : {
              kind: "failed",
              offline: result.error.error === "no_connection",
            },
      ),
    );
  }, [api, token]);
  useEffect(read, [read]);

  const onSignedIn = useCallback(() => {
    setSigningIn(false);
    read();
  }, [read]);

  if (signingIn) return <AuthApp onSignedIn={onSignedIn} />;
  if (lookup.kind === "loading") return <LoadingPage />;
  if (lookup.kind === "failed")
    return (
      <Frame>
        <Guard
          icon="wifi-off"
          title={words.lookupFailedTitle}
          body={[lookup.offline ? words.lookupOffline : words.lookupError]}
          action={{ label: words.tryAgain, onClick: read }}
        />
      </Frame>
    );
  const { label } = lookup;
  switch (label.outcome) {
    case "open":
      return <AuthApp />;
    case "form":
      return (
        <FormPage
          api={api}
          token={token}
          form={label.form}
          allowsAnonymous={label.allows_anonymous}
        />
      );
    case "label_limit":
      return (
        <Frame site={label.form.site}>
          <Guard
            icon="clock"
            title={words.labelLimitTitle}
            body={[
              words.labelLimitBody(
                label.limit,
                clockTime(label.free_at, locale()),
              ),
              words.urgent,
            ]}
          />
        </Frame>
      );
    default:
      return (
        <Frame site={label.outcome === "paused" ? label.form.site : undefined}>
          <OutcomeGuard
            outcome={label.outcome}
            form={label.outcome === "paused" ? label.form : null}
            onSignIn={() => setSigningIn(true)}
          />
        </Frame>
      );
  }
}

/** The guard for a refusal that replaces the form (146-13, 146-14, 146-18, 146-19). */
function OutcomeGuard({
  outcome,
  form,
  onSignIn,
}: {
  outcome: GuardOutcome;
  form: RequestForm | null;
  onSignIn: () => void;
}) {
  switch (outcome) {
    case "sign_in_required":
      return (
        <Guard
          icon="lock"
          title={words.signInTitle}
          body={[words.signInBody]}
          action={{ label: words.signIn, onClick: onSignIn }}
          after={words.signInHelp}
        />
      );
    case "paused":
      return (
        <Guard
          icon="pause"
          title={words.pausedTitle}
          body={
            form
              ? [
                  words.pausedBody(form.site, form.place.name),
                  words.pausedOther,
                ]
              : [words.pausedOther]
          }
        />
      );
    case "no_access":
      return (
        <Guard
          icon="ban"
          title={words.noAccessTitle}
          body={[words.noAccessBody]}
          action={{
            label: words.openMySite,
            onClick: () => window.location.assign("/"),
          }}
        />
      );
    case "unknown":
      return (
        <Guard
          icon="clock"
          title={words.unknownTitle}
          body={[words.unknownBody]}
          action={{
            label: words.tryAgain,
            onClick: () => window.location.reload(),
          }}
        />
      );
  }
}

function LoadingPage() {
  return (
    <Frame>
      <div className="req-skeleton" aria-busy="true">
        <span className="hum-skeleton" style={{ width: "60%" }} />
        <span className="hum-skeleton is-card" />
        <span className="hum-skeleton is-tile" />
        <span className="hum-skeleton is-field" />
        <p className="req-muted" role="status">
          {words.finding}
        </p>
      </div>
    </Frame>
  );
}
