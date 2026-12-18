import {
  type PartCostScope,
  type PartIssueInput,
  type PartIssueScope,
  type PartReturnInput,
  parsePartCost,
  parsePartIssueDetail,
  parsePartIssueError,
  parsePartIssueList,
  parsePartMovementAnswer,
  partCostPath,
  partIssuePath,
  partReturnPath,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "../api-call.ts";

export function createPartIssueApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parsePartIssueError);
  return {
    detail: (site: string, issue: string, signal?: AbortSignal) =>
      call(
        `${partIssuePath(site)}/${encodeURIComponent(issue)}`,
        { method: "GET", signal },
        (body) => parsePartIssueDetail(body, site, issue),
      ),
    list: (site: string, scope: PartIssueScope, signal?: AbortSignal) =>
      call(partIssuePath(site, scope), { method: "GET", signal }, (body) =>
        parsePartIssueList(body, site, scope),
      ),
    issue: (site: string, input: PartIssueInput) =>
      call(partIssuePath(site), { method: "POST", body: input }, (body) =>
        parsePartMovementAnswer(body, site, input.id),
      ),
    return: (site: string, issue: string, input: PartReturnInput) =>
      call(
        partReturnPath(site, issue),
        { method: "POST", body: input },
        (body) => parsePartMovementAnswer(body, site, input.id),
      ),
    cost: (site: string, scope: PartCostScope, signal?: AbortSignal) =>
      call(partCostPath(site, scope), { method: "GET", signal }, parsePartCost),
  };
}

export const partIssueApi = createPartIssueApi();
