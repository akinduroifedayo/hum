import {
  type MonitorRead,
  type MonitorReading,
  type MonitorReads,
  monitorPath,
  monitorPinPath,
  monitorRefusal,
  parseMonitorAnswer,
  parseMonitorPinAnswer,
  parseShortageReading,
  type ShortageBoard,
  shortagesPath,
} from "@hum/session";
import {
  createCaller,
  type Fetch,
  humFetch,
  readingStops,
} from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

function reader(fetchImpl: Fetch) {
  const call = createCaller(readingStops(fetchImpl), parseReportError);
  return async function read<T>(
    path: string,
    signal: AbortSignal,
    parse: (body: unknown) => MonitorReading<T>,
  ): Promise<MonitorRead<T>> {
    const res = await call(path, { method: "GET", signal }, parse);
    return res.ok
      ? { kind: "ok", value: res.value }
      : monitorRefusal(res.error.error);
  };
}

export function createShortagesRead(site: string, fetchImpl: Fetch = humFetch) {
  const read = reader(fetchImpl);
  return (signal: AbortSignal): Promise<MonitorRead<ShortageBoard>> =>
    read(shortagesPath(site), signal, (body) =>
      parseShortageReading(body, site),
    );
}

export function createMonitorApi(
  site: string,
  fetchImpl: Fetch = humFetch,
): MonitorReads {
  const read = reader(fetchImpl);
  return {
    widget: (widget, filters, signal) =>
      read(monitorPath(site, widget, filters), signal, (body) =>
        parseMonitorAnswer(widget, body, { site, filters }),
      ),
    pin: (id, signal) =>
      read(monitorPinPath(site, id), signal, (body) =>
        parseMonitorPinAnswer(body, { site, id }),
      ),
  };
}
