import { labelToken } from "@hum/session";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { assetsCopy } from "../assets-copy.ts";
import type { AppLabel, RequestsApi } from "../requests-api.ts";
import { requestsCopy as words } from "../requests-copy.ts";
import { Guard } from "./Frame.tsx";
import { ReportForm } from "./RequestForm.tsx";
import type { SimilarPlace } from "./SimilarRequests.tsx";

type Lookup =
  | { kind: "loading" }
  | { kind: "failed"; offline: boolean }
  | { kind: "answered"; label: AppLabel };

/** The public form's page parts, inside the asset's sheet: no public header. */
const inSheet = (wide: boolean, children: ReactNode) => (
  <div className={`req-page req-in-sheet${wide ? " is-wide" : ""}`}>
    <div className="req-main">{children}</div>
  </div>
);

/**
 * `Report a problem` from an asset page (#905): the existing request form
 * with the asset and its location filled in, read and sent through the
 * signed-in routes the phone uses, so the request goes to Request Triage.
 */
export function AssetReport({
  assetId,
  api,
  similar,
}: {
  assetId: string;
  api: RequestsApi;
  /** For a sender who is staff, not a Requester (#1693). */
  similar?: Omit<SimilarPlace, "siteId">;
}) {
  const token = useMemo(
    () => labelToken({ kind: "asset", id: assetId }),
    [assetId],
  );
  const [lookup, setLookup] = useState<Lookup>({ kind: "loading" });
  const read = useCallback(() => {
    setLookup({ kind: "loading" });
    api.appLabel(token).then((result) =>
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

  if (lookup.kind === "loading")
    return inSheet(
      false,
      <div className="req-skeleton" aria-busy="true">
        <span className="hum-skeleton" style={{ width: "60%" }} />
        <span className="hum-skeleton is-card" />
        <span className="hum-skeleton is-field" />
        <p className="req-muted" role="status">
          {assetsCopy.reportLoading}
        </p>
      </div>,
    );
  if (lookup.kind === "failed")
    return inSheet(
      false,
      <Guard
        icon="wifi-off"
        title={assetsCopy.reportFailedTitle}
        body={[lookup.offline ? words.lookupOffline : words.lookupError]}
        action={{ label: words.tryAgain, onClick: read }}
      />,
    );
  const { label } = lookup;
  switch (label.outcome) {
    case "requester_form":
      return (
        <ReportForm
          api={api}
          token={token}
          form={label.form}
          via="app"
          frame={inSheet}
          similar={similar && { ...similar, siteId: label.site_id }}
        />
      );
    case "requester_paused":
      return inSheet(
        false,
        <Guard
          icon="pause"
          title={words.pausedTitle}
          body={[
            words.pausedBody(label.form.site, label.form.place.name),
            words.pausedOther,
          ]}
        />,
      );
    case "unknown":
      return inSheet(
        false,
        <Guard
          icon="clock"
          title={words.unknownTitle}
          body={[words.unknownBody]}
          action={{ label: words.tryAgain, onClick: read }}
        />,
      );
    case "no_access":
    case "public_form":
      return inSheet(
        false,
        <Guard
          icon="ban"
          title={words.noAccessTitle}
          body={[assetsCopy.reportNoAccessBody]}
        />,
      );
  }
}
