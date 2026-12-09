import { type Fetch, humFetch, type Result } from "./api-call.ts";

export interface TimeSheetSelection {
  from: string;
  to: string;
  people: "everyone" | string[];
}

export interface TimeSheetPress extends TimeSheetSelection {
  pressId: string;
}

type RecordState =
  | { state: "counting"; count: null; finishedAt: null }
  | { state: "preparing"; count: number; finishedAt: null }
  | { state: "ready" | "empty" | "expired"; count: number; finishedAt: string }
  | { state: "failed"; count: number | null; finishedAt: string };

export type TimeSheetExportRecord = TimeSheetPress &
  RecordState & { version: string; startedAt: string };

type ExportFailure = {
  error: "access" | "expired" | "missing" | "press_reused";
};
type ExportResult<T> = Result<T, ExportFailure>;
type PressAnswer = {
  decision: "accepted" | "refused";
  record: TimeSheetExportRecord | null;
};

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const timestamp = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value));

function readRecord(value: unknown): TimeSheetExportRecord | null {
  if (value === null) return null;
  if (!object(value)) throw new Error();
  const {
    pressId,
    version,
    state,
    from,
    to,
    people,
    count,
    startedAt,
    finishedAt,
  } = value;
  if (
    typeof pressId !== "string" ||
    typeof version !== "string" ||
    !/^\d+$/.test(version) ||
    typeof from !== "string" ||
    typeof to !== "string" ||
    !timestamp(startedAt) ||
    (people !== "everyone" &&
      (!Array.isArray(people) ||
        people.length === 0 ||
        !people.every((id) => typeof id === "string")))
  )
    throw new Error();

  const common: TimeSheetPress & { version: string; startedAt: string } = {
    pressId,
    version,
    from,
    to,
    people,
    startedAt,
  };
  const hasCount =
    typeof count === "number" && Number.isSafeInteger(count) && count >= 0;

  switch (state) {
    case "counting":
      if (count === null && finishedAt === null)
        return { ...common, state, count, finishedAt };
      break;
    case "preparing":
      if (hasCount && finishedAt === null)
        return { ...common, state, count, finishedAt };
      break;
    case "ready":
    case "empty":
    case "expired":
      if (hasCount && timestamp(finishedAt))
        return { ...common, state, count, finishedAt };
      break;
    case "failed":
      if ((count === null || hasCount) && timestamp(finishedAt))
        return { ...common, state, count, finishedAt };
      break;
  }
  throw new Error();
}

function failure(status: number, body: unknown): ExportResult<never> {
  if (status === 401 || status === 403)
    return { ok: false, error: { error: "access" } };
  if (status === 404) return { ok: false, error: { error: "missing" } };
  if (status === 410) return { ok: false, error: { error: "expired" } };
  if (status === 409 && object(body) && body.error === "press_reused")
    return { ok: false, error: { error: "press_reused" } };
  return { ok: false, error: { error: "server_error", status } };
}

export function createTimeSheetExportApi(fetchImpl: Fetch = humFetch) {
  const path = (site: string) =>
    `/api/sites/${encodeURIComponent(site)}/time-sheet/exports`;

  async function request<T>(
    url: string,
    init: RequestInit,
    read: (response: Response) => Promise<ExportResult<T>>,
  ): Promise<ExportResult<T>> {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        ...init,
        credentials: "same-origin",
        cache: "no-store",
      });
    } catch {
      return { ok: false, error: { error: "no_connection" } };
    }
    try {
      return await read(response);
    } catch {
      return failure(response.status, null);
    }
  }

  return {
    latest(site: string, signal: AbortSignal) {
      return request<TimeSheetExportRecord | null>(
        path(site),
        { signal },
        async (response) =>
          response.ok
            ? { ok: true, value: readRecord(await response.json()) }
            : failure(response.status, null),
      );
    },
    press(site: string, press: TimeSheetPress) {
      return request<PressAnswer>(
        path(site),
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(press),
        },
        async (response) => {
          const body: unknown = await response.json();
          const decision =
            response.status === 202
              ? "accepted"
              : response.status === 409
                ? "refused"
                : null;
          if (decision === null || !object(body) || body.decision !== decision)
            return failure(response.status, body);
          const record = readRecord(body.record);
          if (decision === "accepted" && !record) throw new Error();
          return { ok: true, value: { decision, record } };
        },
      );
    },
    download(site: string, record: TimeSheetExportRecord, signal: AbortSignal) {
      return request<{ blob: Blob; name: string }>(
        `${path(site)}/${encodeURIComponent(record.pressId)}`,
        { signal },
        async (response) =>
          response.ok &&
          /^text\/csv(?:\s*;|$)/i.test(
            response.headers.get("content-type") ?? "",
          )
            ? {
                ok: true,
                value: {
                  blob: await response.blob(),
                  name: `hum-time-sheet-${record.from}-${record.to}.csv`,
                },
              }
            : failure(response.status, null),
      );
    },
  };
}
