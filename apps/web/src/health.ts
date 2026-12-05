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
  return { status: "failed", error: `Server answered HTTP ${res.status}` };
}

export function summarizeHealth(state: HealthState): HealthSummary {
  switch (state.status) {
    case "checking":
      return {
        server: "Checking...",
        database: "Checking...",
        message: "Checking the Hum server.",
      };
    case "failed":
      return {
        server: "Unreachable",
        database: "Unknown",
        message: `Hum can't reach its server (${state.error}). Is pnpm dev running?`,
      };
    case "loaded":
      if (state.body.database === "reachable") {
        return {
          server: "Reachable",
          database: `Reachable (${shortVersion(state.body.postgresVersion)})`,
          message: "Server and database are both up.",
        };
      }
      return {
        server: "Reachable",
        database: "Unreachable",
        message: `The server is up but can't reach the database${state.body.error ? ` (${state.body.error})` : ""}.`,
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
  return version?.match(/^PostgreSQL [\d.]+/)?.[0] ?? "version unknown";
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
