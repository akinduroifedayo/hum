import {
  type AssetMachineSignals,
  isMachineResult,
  type MachineEventPage,
  type MachineEventView,
  type MachineEvidenceReason,
  type MachineFeedCreate,
  type MachineFeedError,
  type MachineFeedState,
  type MachineFeedView,
  type MachineField,
  type MachineFieldProblem,
  type MachineMapping,
  type MachineMeaning,
  type MachineReading,
  type MachineReadWith,
  type MachineReason,
  type MachineResult,
  type MachineSender,
  type MachineSent,
  type MachineSignalCreate,
  type MachineSignalEdit,
  type MachineSignalView,
  type MachineTestView,
  type MachineTurn,
  type MachineWord,
  machineMeanings,
} from "@hum/session";
import * as api from "./api-call.ts";

export type MachineFailure = api.Failure<MachineFeedError>;
type Answer<T> = Promise<api.Result<T, MachineFeedError>>;

export interface MachineFeedsApi {
  list(): Answer<MachineFeedView[]>;
  senders(): Answer<MachineSender[]>;
  create(body: MachineFeedCreate): Answer<MachineFeedView>;
  rename(
    id: string,
    body: { version: number; name: string },
  ): Answer<MachineFeedView>;
  remove(id: string, version: number): Answer<null>;
  addSignal(id: string, body: MachineSignalCreate): Answer<MachineFeedView>;
  editSignal(
    id: string,
    signal: string,
    body: MachineSignalEdit,
  ): Answer<MachineFeedView>;
  removeSignal(
    id: string,
    signal: string,
    mapping: number,
  ): Answer<MachineFeedView>;
  turnOn(id: string, body: MachineTurn): Answer<MachineFeedView>;
  turnOff(id: string, body: MachineTurn): Answer<MachineFeedView>;
  events(
    id: string,
    ask: { result: MachineResult | null; before: string | null },
    signal?: AbortSignal,
  ): Answer<MachineEventPage>;
  event(
    id: string,
    event: string,
    signal?: AbortSignal,
  ): Answer<MachineEventView>;
  tests(id: string, signal?: AbortSignal): Answer<MachineTestView[]>;
  /** `event` goes as it was typed, so Hum judges what a gateway would send. */
  test(id: string, event: unknown): Answer<MachineTestView[]>;
}

// A parser throws on a wrong shape and never repeats the value.
type Fields = Record<string, unknown>;
function object(v: unknown): Fields {
  if (typeof v !== "object" || v === null || Array.isArray(v))
    throw new Error("expected fields");
  return v as Fields;
}
function text(v: unknown): string {
  if (typeof v !== "string") throw new Error("expected text");
  return v;
}
function count(v: unknown): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0)
    throw new Error("expected a count");
  return v;
}
function flag(v: unknown): boolean {
  if (typeof v !== "boolean") throw new Error("expected yes or no");
  return v;
}
function time(v: unknown): string {
  const at = text(v);
  if (Number.isNaN(Date.parse(at))) throw new Error("expected a time");
  return at;
}
const orNull =
  <T>(parse: (v: unknown) => T) =>
  (v: unknown): T | null =>
    v === null ? null : parse(v);
function list<T>(v: unknown, parse: (item: unknown) => T): T[] {
  if (!Array.isArray(v)) throw new Error("expected a list");
  return v.map(parse);
}
const oneOf =
  <T extends string>(...values: readonly T[]) =>
  (v: unknown): T => {
    const found = values.find((value) => value === v);
    if (found === undefined) throw new Error("expected a known word");
    return found;
  };

const meaning = oneOf<MachineMeaning>(...machineMeanings);
const machineState = oneOf("running", "stopped");
const feedState = oneOf<MachineFeedState>("testing", "on", "off", "restored");
const senderProblem = oneOf("no_key", "no_access", "read_only");

function word(v: unknown): MachineWord {
  const o = object(v);
  return "means" in o
    ? { value: text(o.value), means: machineState(o.means) }
    : { value: text(o.value), text: text(o.text) };
}
function reading(v: unknown): MachineReading {
  const o = object(v);
  if (o.kind === "state")
    return { kind: "state", state: machineState(o.state) };
  if (o.kind === "fault")
    return { kind: "fault", code: text(o.code), text: text(o.text) };
  if (o.kind !== "number" || typeof o.value !== "number")
    throw new Error("expected a reading");
  return { kind: "number", value: o.value, unit: text(o.unit) };
}
const mapping = (o: Fields): MachineMapping => ({
  asset_id: text(o.asset_id),
  meaning: meaning(o.meaning),
  measures: orNull(text)(o.measures),
  unit: orNull(text)(o.unit),
  words: list(o.words, word),
});
function signalView(v: unknown): MachineSignalView {
  const o = object(v);
  return {
    ...mapping(o),
    id: text(o.id),
    name: text(o.name),
    asset_code: text(o.asset_code),
    asset_name: text(o.asset_name),
    mapping: count(o.mapping),
    approved: flag(o.approved),
    last_good: orNull((good) => {
      const last = object(good);
      return {
        reading: reading(last.reading),
        observed_at: time(last.observed_at),
      };
    })(o.last_good),
  };
}
export function parseFeed(v: unknown): MachineFeedView {
  const o = object(v);
  const from = object(o.sender);
  return {
    id: text(o.id),
    name: text(o.name),
    version: count(o.version),
    state: feedState(o.state),
    state_since: time(o.state_since),
    state_by: orNull(text)(o.state_by),
    sender: {
      ...sender(from),
      problem: orNull(senderProblem)(from.problem),
    },
    signals: list(o.signals, signalView),
  };
}
function sender(v: unknown): MachineSender {
  const o = object(v);
  return { id: text(o.id), name: text(o.name), keys: list(o.keys, text) };
}
function sent(v: unknown): MachineSent {
  const o = object(v);
  const { value } = o;
  if (value !== null && !["string", "number", "boolean"].includes(typeof value))
    throw new Error("expected a value");
  return {
    signal: text(o.signal),
    observed_at: orNull(text)(o.observed_at),
    value: value as MachineSent["value"],
    unit: orNull(text)(o.unit),
    quality: orNull(text)(o.quality),
  };
}
function result(v: unknown): MachineResult {
  if (!isMachineResult(v)) throw new Error("expected a result");
  return v;
}
const evidence = oneOf(
  "live",
  "late",
  "unrecorded",
  "held",
  "rejected",
  "not_eligible",
);
// A reason a newer Hum gives is words this page lacks, so it reads as an error.
const reason = (v: unknown) => orNull(text)(v) as MachineReason | null;

function readWith(v: unknown): MachineReadWith {
  const m = object(v);
  return {
    ...mapping(m),
    number: count(m.number),
    created_at: time(m.created_at),
  };
}
function assetNamed(v: unknown): NonNullable<MachineEventView["asset"]> {
  const a = object(v);
  return { id: text(a.id), code: text(a.code), name: text(a.name) };
}

function eventView(v: unknown): MachineEventView {
  const o = object(v);
  return {
    id: text(o.id),
    event_id: text(o.event_id),
    sent: sent(o.sent),
    observed_at: orNull(time)(o.observed_at),
    received_at: time(o.received_at),
    result: result(o.result),
    reason: reason(o.reason),
    read_with: orNull(readWith)(o.read_with),
    asset: orNull(assetNamed)(o.asset),
    reading: orNull(reading)(o.reading),
    evidence: evidence(o.evidence),
    evidence_reason: orNull(text)(
      o.evidence_reason,
    ) as MachineEvidenceReason | null,
    original: orNull((read) => {
      const was = object(read);
      return {
        read_with: readWith(was.read_with),
        asset: assetNamed(was.asset),
        reading: orNull(reading)(was.reading),
      };
    })(o.original),
    times_sent: count(o.times_sent),
    conflicts: count(o.conflicts),
  };
}
function testView(v: unknown): MachineTestView {
  const o = object(v);
  return {
    id: text(o.id),
    sent: sent(o.sent),
    received_at: time(o.received_at),
    observed_at: orNull(time)(o.observed_at),
    result: result(o.result),
    evidence: oneOf("test")(o.evidence),
    reason: reason(o.reason),
    read_with: orNull((with_) => {
      const m = object(with_);
      return {
        ...mapping(m),
        number: count(m.number),
        asset_code: text(m.asset_code),
        asset_name: text(m.asset_name),
      };
    })(o.read_with),
    reading: orNull(reading)(o.reading),
  };
}

const plain = [
  "bad_request",
  "not_found",
  "role_refused",
  "name_taken",
  "id_taken",
  "changed",
  "no_signals",
  "sender_unavailable",
] as const;
const FIELDS: readonly string[] = [
  "name",
  "sender",
  "asset",
  "meaning",
  "measures",
  "unit",
  "words",
] satisfies MachineField[];
const PROBLEMS: readonly string[] = [
  "blank",
  "too_long",
  "unknown",
  "repeated",
] satisfies MachineFieldProblem[];

function parseError(v: unknown): MachineFeedError | null {
  if (typeof v !== "object" || v === null || !("error" in v)) return null;
  const o = v as Fields;
  if (
    o.error === "invalid" &&
    FIELDS.includes(String(o.field)) &&
    PROBLEMS.includes(String(o.problem))
  )
    return {
      error: "invalid",
      field: o.field as MachineField,
      problem: o.problem as MachineFieldProblem,
    };
  const error = plain.find((code) => code === o.error);
  return error === undefined ? null : ({ error } as MachineFeedError);
}

export function createMachineFeedsApi(
  siteId: string,
  fetchImpl: api.Fetch = api.humFetch,
): MachineFeedsApi {
  const call = api.createCaller(fetchImpl, parseError);
  const root = `/api/sites/${encodeURIComponent(siteId)}/machine-feeds`;
  const at = (id: string, rest = "") =>
    `${root}/${encodeURIComponent(id)}${rest}`;
  const signalAt = (id: string, signal: string) =>
    at(id, `/signals/${encodeURIComponent(signal)}`);
  const get = <T>(
    path: string,
    parse: (body: unknown) => T,
    signal?: AbortSignal,
  ) => call(path, { method: "GET", ...(signal && { signal }) }, parse);
  return {
    list: () => get(root, (v) => list(object(v).feeds, parseFeed)),
    senders: () =>
      get(`${root}/senders`, (v) => list(object(v).senders, sender)),
    create: (body) => call(root, { method: "POST", body }, parseFeed),
    rename: (id, body) => call(at(id), { method: "PUT", body }, parseFeed),
    remove: (id, version) =>
      call(at(id, `?version=${version}`), { method: "DELETE" }, () => null),
    addSignal: (id, body) =>
      call(at(id, "/signals"), { method: "POST", body }, parseFeed),
    editSignal: (id, signal, body) =>
      call(signalAt(id, signal), { method: "PUT", body }, parseFeed),
    removeSignal: (id, signal, seen) =>
      call(
        `${signalAt(id, signal)}?mapping=${seen}`,
        { method: "DELETE" },
        parseFeed,
      ),
    turnOn: (id, body) =>
      call(at(id, "/turn-on"), { method: "POST", body }, parseFeed),
    turnOff: (id, body) =>
      call(at(id, "/turn-off"), { method: "POST", body }, parseFeed),
    events(id, ask, signal) {
      const query = new URLSearchParams();
      if (ask.result) query.set("result", ask.result);
      if (ask.before) query.set("before", ask.before);
      return get(
        at(id, `/events?${query}`),
        (v) => {
          const o = object(v);
          return {
            events: list(o.events, eventView),
            next: orNull(text)(o.next),
          };
        },
        signal,
      );
    },
    event: (id, event, signal) =>
      get(at(id, `/events/${encodeURIComponent(event)}`), eventView, signal),
    tests: (id, signal) =>
      get(at(id, "/tests"), (v) => list(object(v).tests, testView), signal),
    test: (id, event) =>
      call(at(id, "/tests"), { method: "POST", body: event }, (v) =>
        list(object(v).tests, testView),
      ),
  };
}

/** A machine's accepted readings, for anyone who can read it. */
export function readAssetSignals(
  siteId: string,
  assetId: string,
  signal: AbortSignal,
  fetchImpl: api.Fetch = api.humFetch,
): Promise<api.Result<AssetMachineSignals, MachineFeedError>> {
  return api.createCaller(fetchImpl, parseError)(
    `/api/sites/${encodeURIComponent(siteId)}/assets/${encodeURIComponent(assetId)}/machine-signals`,
    { method: "GET", signal },
    (v) => ({
      signals: list(object(v).signals, (item) => {
        const o = object(item);
        return {
          signal_id: text(o.signal_id),
          meaning: meaning(o.meaning),
          measures: orNull(text)(o.measures),
          reading: reading(o.reading),
          observed_at: time(o.observed_at),
          sender_name: text(o.sender_name),
        };
      }),
    }),
  );
}
