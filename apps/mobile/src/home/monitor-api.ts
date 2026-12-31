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
import { type ApiOptions, apiCaller } from "../auth/api.ts";
import { automaticReads, humFetch, readingStops } from "../auth/server.ts";
import { parseError } from "../pm-compliance/api.ts";

function reader(baseUrl: string, token: string, options: ApiOptions) {
  const call = apiCaller(baseUrl, parseError, {
    ...options,
    fetch: readingStops(options.fetch ?? humFetch),
  });
  return async function read<T>(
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
  };
}

/** The shell loads every widget, including ones the person never sees.
 * Refreshing or retrying these previews doesn't open any of their orders. */
export function homeMonitorReads(
  server: string,
  token: string,
  site: string,
  options: ApiOptions = {},
) {
  const preview = {
    ...options,
    fetch: automaticReads(options.fetch ?? humFetch),
  };
  return {
    monitor: monitorApi(server, token, site, preview),
    shortages: shortagesRead(server, token, site, preview),
  };
}

export function shortagesRead(
  baseUrl: string,
  token: string,
  site: string,
  options: ApiOptions = {},
) {
  const read = reader(baseUrl, token, options);
  return (signal: AbortSignal): Promise<MonitorRead<ShortageBoard>> =>
    read(shortagesPath(site), signal, (body) =>
      parseShortageReading(body, site),
    );
}

export function monitorApi(
  baseUrl: string,
  token: string,
  site: string,
  options: ApiOptions = {},
): MonitorReads {
  const read = reader(baseUrl, token, options);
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
