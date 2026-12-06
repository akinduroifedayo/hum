import {
  type CrewInput,
  parseScheduleError,
  parseScheduleSetup,
  type ScheduleError,
  type ScheduleSetup,
  SessionViewError,
  type ShiftInput,
  type SiteCrew,
  type SiteShift,
  siteCrewOf,
  siteShiftOf,
} from "@hum/session";
import * as api from "./api-call.ts";

export type ScheduleFailure = api.Failure<ScheduleError>;
export type ScheduleResult<T> = api.Result<T, ScheduleError>;

/** A PATCH: what changed, the version the person saw, and archive or restore. */
export type Versioned<T> = Partial<T> & { version: number; archived?: boolean };

/** A site's crews and shifts (#157): any reader at the site reads them; a Planner, Supervisor, Manager or Admin changes them. */
export interface ScheduleApi {
  setup(siteId: string): Promise<ScheduleResult<ScheduleSetup>>;
  createShift(
    siteId: string,
    input: ShiftInput,
  ): Promise<ScheduleResult<SiteShift>>;
  updateShift(
    siteId: string,
    id: string,
    change: Versioned<ShiftInput>,
  ): Promise<ScheduleResult<SiteShift>>;
  createCrew(
    siteId: string,
    input: CrewInput,
  ): Promise<ScheduleResult<SiteCrew>>;
  updateCrew(
    siteId: string,
    id: string,
    change: Versioned<CrewInput>,
  ): Promise<ScheduleResult<SiteCrew>>;
}

function parsed<T>(read: (body: unknown) => T | null) {
  return (body: unknown): T => {
    const value = read(body);
    if (!value) throw new SessionViewError("answer is not crews and shifts");
    return value;
  };
}

export function createScheduleApi(
  fetchImpl: api.Fetch = api.humFetch,
): ScheduleApi {
  const call = api.createCaller(fetchImpl, parseScheduleError);
  const site = (siteId: string) => `/api/sites/${encodeURIComponent(siteId)}`;
  const shift = parsed(siteShiftOf);
  const crew = parsed(siteCrewOf);
  return {
    setup: (siteId) =>
      call(
        `${site(siteId)}/schedule-setup`,
        { method: "GET" },
        parsed(parseScheduleSetup),
      ),
    createShift: (siteId, body) =>
      call(`${site(siteId)}/shifts`, { method: "POST", body }, shift),
    updateShift: (siteId, id, body) =>
      call(
        `${site(siteId)}/shifts/${encodeURIComponent(id)}`,
        { method: "PATCH", body },
        shift,
      ),
    createCrew: (siteId, body) =>
      call(`${site(siteId)}/crews`, { method: "POST", body }, crew),
    updateCrew: (siteId, id, body) =>
      call(
        `${site(siteId)}/crews/${encodeURIComponent(id)}`,
        { method: "PATCH", body },
        crew,
      ),
  };
}
