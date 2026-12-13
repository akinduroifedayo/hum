import type {
  Meter,
  MeterHistory,
  MeterSummary,
  ReadingDecision,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";

export interface MeterRefusal {
  error: string;
}

export interface StartingReading {
  id: string;
  value: number;
  source: "typed";
  recorded_at: string;
}

export interface MeterFields {
  name: string;
  kind?: Meter["kind"];
  unit?: string;
  flag_multiple?: number;
  starting_reading?: StartingReading;
}

export type MeterDecision =
  | { kind: "confirm"; reading_id: string }
  | { kind: "void"; reading_id: string; reason: string }
  | {
      kind: "rollover" | "replacement";
      reading_id?: string;
      old_final: number;
      new_start: number;
      effective_at: string;
    };

export type MeterAnswer<T> = Answer<T, MeterRefusal>;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const refusalOf = (body: unknown): MeterRefusal | null =>
  isObject(body) && typeof body.error === "string"
    ? { error: body.error }
    : null;

function parseList(body: unknown): MeterSummary[] {
  if (!isObject(body) || !Array.isArray(body.meters)) throw new Error("meters");
  return body.meters as MeterSummary[];
}

function parseDetail(body: unknown): MeterHistory {
  if (
    !isObject(body) ||
    !isObject(body.meter) ||
    !Array.isArray(body.readings) ||
    !Array.isArray(body.decisions)
  )
    throw new Error("meter");
  return body as unknown as MeterHistory;
}

export function metersApi(
  server: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
) {
  const call = apiCaller(server, refusalOf, options);
  const site = `/api/sites/${encodeURIComponent(siteId)}`;
  const onAsset = (asset: string) =>
    `${site}/assets/${encodeURIComponent(asset)}/meters`;
  const meter = (id: string) => `${site}/meters/${encodeURIComponent(id)}`;
  const done = () => null;
  return {
    list: (asset: string): Promise<MeterAnswer<MeterSummary[]>> =>
      call(onAsset(asset), { method: "GET", secret: true, token }, parseList),
    detail: (id: string): Promise<MeterAnswer<MeterHistory>> =>
      call(meter(id), { method: "GET", secret: true, token }, parseDetail),
    save: (
      asset: string,
      id: string | null,
      body: MeterFields,
    ): Promise<MeterAnswer<null>> =>
      call(
        id ? meter(id) : onAsset(asset),
        { method: id ? "PATCH" : "POST", secret: true, token, body },
        done,
      ),
    decide: (id: string, body: MeterDecision): Promise<MeterAnswer<null>> =>
      call(
        `${meter(id)}/decisions`,
        { method: "POST", secret: true, token, body },
        done,
      ),
  };
}

export type MetersApi = ReturnType<typeof metersApi>;

export function decisionLanded(
  decisions: readonly ReadingDecision[],
  decision: MeterDecision,
) {
  return decisions.some((d) => {
    if (
      d.kind !== decision.kind ||
      d.reading_id !== (decision.reading_id ?? null)
    )
      return false;
    if ("effective_at" in decision)
      return (
        Date.parse(d.effective_at) === Date.parse(decision.effective_at) &&
        d.old_final === decision.old_final &&
        d.new_start === decision.new_start
      );
    return decision.kind !== "void" || d.reason === decision.reason;
  });
}

export function meterSaved(meter: Meter, fields: MeterFields) {
  return Object.entries(fields).every(
    ([key, value]) => meter[key as keyof Meter] === value,
  );
}

export function meterAdded(list: readonly MeterSummary[], fields: MeterFields) {
  const start = fields.starting_reading?.id;
  return !!start && list.some((m) => m.last_confirmed?.id === start);
}

export type Recovery = "done" | "retry" | "unknown" | "unknown_add";

export function recoverDecision(
  api: Pick<MetersApi, "detail">,
  meterId: string,
  decision: MeterDecision,
) {
  return async (): Promise<Recovery> => {
    const read = await api.detail(meterId);
    if (read.kind !== "ok") return "unknown";
    return decisionLanded(read.value.decisions, decision) ? "done" : "retry";
  };
}

export function recoverMeter(
  api: Pick<MetersApi, "detail" | "list">,
  asset: string,
  id: string | null,
  fields: MeterFields,
) {
  return async (): Promise<Recovery> => {
    if (id) {
      const read = await api.detail(id);
      if (read.kind !== "ok") return "unknown";
      return meterSaved(read.value.meter, fields) ? "done" : "retry";
    }
    const read = await api.list(asset);
    if (read.kind !== "ok") return "unknown";
    return meterAdded(read.value, fields) ? "done" : "unknown_add";
  };
}

export type WriteProblem =
  | "failed"
  | "unknown"
  | "unknown_add"
  | "reading_changed"
  | "unit_locked";

export type WriteResult =
  | { kind: "done" }
  | { kind: "problem"; problem: WriteProblem };

const done: WriteResult = { kind: "done" };
const problem = (problem: WriteProblem): WriteResult => ({
  kind: "problem",
  problem,
});

export function meterWriter() {
  let recover: (() => Promise<Recovery>) | null = null;
  return {
    checksFirst: () => recover !== null,
    async run(
      write: () => Promise<MeterAnswer<null>>,
      check: () => Promise<Recovery>,
    ): Promise<WriteResult> {
      if (recover) {
        const answer = await recover();
        if (answer === "done") {
          recover = null;
          return done;
        }
        if (answer !== "retry") return problem(answer);
        recover = null;
      }
      const result = await write();
      if (result.kind === "ok") return done;
      if (result.kind === "unreachable") {
        recover = check;
        return problem("unknown");
      }
      switch (result.error.error) {
        case "meter_reading_changed":
          return problem("reading_changed");
        case "meter_unit_locked":
          return problem("unit_locked");
        default:
          return problem("failed");
      }
    },
  };
}
