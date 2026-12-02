export interface HealthResponse {
  ok: boolean;
  service: "hum-server";
  server: "reachable";
  database: "reachable" | "unreachable";
  postgresVersion: string | null;
  checkedAt: string;
  error?: string;
}

export type DatabaseCheck = () => Promise<{ version: string }>;
