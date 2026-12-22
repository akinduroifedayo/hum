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
import { type ApiOptions, apiCaller } from "../auth/api.ts";
import { parseError } from "../pm-compliance/api.ts";

export function monitorApi(
  baseUrl: string,
  token: string,
  site: string,
  options: ApiOptions = {},
): MonitorReads {
  const call = apiCaller(baseUrl, parseError, options);
  async function read<T>(
    path: string,
    signal: AbortSignal,
    parse: (body: unknown) => MonitorReading<T>,
  ): Promise<MonitorRead<T>> {
    const res = await call(
      path,
      {
        method: "GET",
        secret: true,
        token,
        signal,
        fallbackHttpError: { error: "server_error" },
      },
      (body): MonitorRead<T> => {
        try {
          return { kind: "ok", value: parse(body) };
        } catch {
          return monitorRefusal("server_error");
        }
      },
    );
    if (res.kind === "ok") return res.value;
    return monitorRefusal(
      res.kind === "refused" ? res.error.error : "no_connection",
    );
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
