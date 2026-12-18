import {
  type PartCostScope,
  type PartIssueScope,
  parseAssetsView,
  parsePartCost,
  parsePartIssueDetail,
  parsePartIssueError,
  parsePartIssueList,
  partCostPath,
  partIssuePath,
  readScannedLabel,
} from "@hum/session";
import { type ApiOptions, apiCaller } from "../auth/api.ts";
import { lookUpLabel } from "../labels/api.ts";
import {
  type PhoneMovementDevice,
  type PhoneMovementIntent,
  phoneMovementSnapshot,
  queuePartMovement,
} from "./part-issue-queue.ts";

export function phonePartIssues(
  base: string,
  token: string,
  options: ApiOptions & { movementDevice?: PhoneMovementDevice },
) {
  const call = apiCaller(base, parsePartIssueError, options);
  const device = options.movementDevice;
  return {
    detail: (site: string, issue: string, signal?: AbortSignal) =>
      call(
        `${partIssuePath(site)}/${encodeURIComponent(issue)}`,
        { method: "GET", secret: true, token, signal },
        (body) => parsePartIssueDetail(body, site, issue),
      ),
    async list(site: string, scope: PartIssueScope, signal?: AbortSignal) {
      return call(
        partIssuePath(site, scope),
        { method: "GET", token, secret: true, signal },
        (body) => parsePartIssueList(body, site, scope),
      );
    },
    cost: (site: string, scope: PartCostScope, signal?: AbortSignal) =>
      call(
        partCostPath(site, scope),
        { method: "GET", token, secret: true, signal },
        parsePartCost,
      ),
    assets: (site: string, signal?: AbortSignal) =>
      call(
        `/api/sites/${encodeURIComponent(site)}/assets`,
        { method: "GET", token, secret: true, signal },
        parseAssetsView,
      ),
    cachedAssets(site: string) {
      const store = device?.store();
      return (store?.confirmedRecords("asset") ?? []).flatMap(
        ({ id, site_id, data }) =>
          site_id === site &&
          data.state !== "retired" &&
          typeof data.name === "string"
            ? [{ id, name: data.name }]
            : [],
      );
    },
    async scan(
      site: string,
      scanned: string,
      offline = false,
      permitted: readonly { id: string; site_id: string | null }[] = [],
    ) {
      const ref = readScannedLabel(scanned, base);
      if (ref?.kind !== "part") return null;
      if (offline)
        return permitted.some(
          ({ id, site_id }) =>
            id === ref.id && (site_id === null || site_id === site),
        )
          ? ref.id
          : null;
      const reply = await lookUpLabel(base, token, ref, options);
      return reply.kind === "ok" &&
        reply.value.outcome === "found" &&
        reply.value.site_id === site &&
        reply.value.record.kind === "part"
        ? reply.value.record.id
        : null;
    },
    snapshot(site: string, scope: PartIssueScope) {
      const store = device?.store();
      return store ? phoneMovementSnapshot(store, site, scope) : null;
    },
    onHand(site: string, bin: string) {
      const row = device?.store()?.record("part_bin", bin);
      const value = row?.data.on_hand;
      return row?.site_id === site &&
        (typeof value === "number" || typeof value === "string") &&
        Number.isFinite(Number(value))
        ? Number(value)
        : null;
    },
    queue(site: string, intent: PhoneMovementIntent) {
      const store = device?.store();
      if (!device || !store || !queuePartMovement(store, site, intent))
        return false;
      device.onWrite();
      return true;
    },
  };
}

export type PhonePartIssuesApi = ReturnType<typeof phonePartIssues>;
