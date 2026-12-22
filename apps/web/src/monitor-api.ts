import {
  type MonitorRead,
  type MonitorReading,
  type MonitorReads,
  monitorPath,
  monitorPinPath,
  monitorRefusal,
  parseMonitorAnswer,
  parseMonitorPinAnswer,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createMonitorApi(
  site: string,
  fetchImpl: Fetch = humFetch,
): MonitorReads {
  const call = createCaller(fetchImpl, parseReportError);
  async function read<T>(
    path: string,
    signal: AbortSignal,
    parse: (body: unknown) => MonitorReading<T>,
  ): Promise<MonitorRead<T>> {
    const res = await call(path, { method: "GET", signal }, parse);
    return res.ok
      ? { kind: "ok", value: res.value }
      : monitorRefusal(res.error.error);
  }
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
