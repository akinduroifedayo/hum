import { t } from "@hum/i18n/web";
import type { HealthResponse } from "@hum/server/health";
import { type Fetch, humFetch } from "./api-call.ts";

export type HealthState =
  | { status: "checking" }
  | { status: "loaded"; body: HealthResponse }
  | { status: "failed"; error: string };

export interface HealthSummary {
  server: string;
  database: string;
  message: string;
}

export async function fetchHealth(
  fetchImpl: Fetch = humFetch,
): Promise<HealthState> {
  let res: Response;
  try {
    res = await fetchImpl("/api/health", { cache: "no-store" });
  } catch (err) {
    return { status: "failed", error: errorMessage(err) };
  }
  const body: unknown = await res.json().catch(() => null);
  if (isHealthResponse(body)) return { status: "loaded", body };
  return {
    status: "failed",
    error: t("web.health.fetchHealth.error", { status: res.status }),
  };
}

export function summarizeHealth(state: HealthState): HealthSummary {
  switch (state.status) {
    case "checking":
      return {
        server: t("web.health.summarizeHealth.server"),
        database: t("web.health.summarizeHealth.database"),
        message: t("web.health.summarizeHealth.message"),
      };
    case "failed":
      return {
        server: t("web.health.summarizeHealth.server.2"),
        database: t("web.health.summarizeHealth.database.2"),
        message: t("web.health.summarizeHealth.message.2", {
          error: state.error,
        }),
      };
    case "loaded":
      if (state.body.database === "reachable") {
        return {
          server: t("web.health.summarizeHealth.server.3"),
          database: t("web.health.summarizeHealth.database.3", {
            shortVersion: shortVersion(state.body.postgresVersion),
          }),
          message: t("web.health.summarizeHealth.message.3"),
        };
      }
      return {
        server: t("web.health.summarizeHealth.server.3"),
        database: t("web.health.summarizeHealth.database.4"),
        message: t("web.health.summarizeHealth.message.4", {
          value: state.body.error ? ` (${state.body.error})` : "",
        }),
      };
  }
}

function isHealthResponse(value: unknown): value is HealthResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { service?: unknown }).service === "hum-server"
  );
}

function shortVersion(version: string | null): string {
  return (
    version?.match(/^PostgreSQL [\d.]+/)?.[0] ?? t("web.health.shortVersion")
  );
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
