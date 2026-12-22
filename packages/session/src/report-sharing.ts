import { isObject, str } from "./parse.ts";
import { type ReportGrantAccess, reportParse } from "./report-builder.ts";
import { type Role, roles } from "./roles.ts";

const { exactly, oneOf, listOf, uuidOf, unique, grantAccessOf } = reportParse;

/** A group at the report's own site: whoever is in it now. */
export type ReportAudience =
  | { kind: "crew"; crew_id: string }
  | { kind: "role"; role: Role }
  | { kind: "site" };

export interface SaveReportAudience {
  audience: ReportAudience;
  /** Null takes the group's access away. */
  access: ReportGrantAccess | null;
}

export interface ReportAudienceGrant {
  audience: ReportAudience;
  /** The crew's name; null for a role or the site. */
  name: string | null;
  access: ReportGrantAccess;
}

/** Someone who can't open the report, whatever grants reach them. */
export interface ReportBlock {
  person_id: string;
  name: string;
}

/** One grant that reaches a reader: their own, or a group's they are in. */
export interface ReportReach {
  audience: ReportAudience | { kind: "person" };
  access: ReportGrantAccess;
}

/** Someone besides the owner who can open the report now; `access` is the most their grants give. */
export interface ReportReader {
  person_id: string;
  name: string;
  access: ReportGrantAccess;
  through: ReportReach[];
}

export interface ReportSharing {
  audiences: ReportAudienceGrant[];
  blocks: ReportBlock[];
  readers: ReportReader[];
}

function audienceOf(value: unknown): ReportAudience {
  if (isObject(value) && value.kind === "crew") {
    const { crew_id } = exactly(value, ["kind", "crew_id"], "audience");
    return { kind: "crew", crew_id: uuidOf(crew_id, "audience") };
  }
  if (isObject(value) && value.kind === "role") {
    const { role } = exactly(value, ["kind", "role"], "audience");
    return { kind: "role", role: oneOf(role, roles, "audience") };
  }
  const { kind } = exactly(value, ["kind"], "audience");
  return { kind: oneOf(kind, ["site"], "audience") };
}

export function parseSaveReportAudience(body: unknown): SaveReportAudience {
  const given = exactly(body, ["audience", "access"], "access");
  return {
    audience: audienceOf(given.audience),
    access: given.access === null ? null : grantAccessOf(given.access),
  };
}

function audienceGrantOf(value: unknown): ReportAudienceGrant {
  const given = exactly(value, ["audience", "name", "access"], "access");
  return {
    audience: audienceOf(given.audience),
    name: given.name === null ? null : str(given.name, "audience.name"),
    access: grantAccessOf(given.access),
  };
}

function blockOf(value: unknown): ReportBlock {
  const given = exactly(value, ["person_id", "name"], "access");
  return {
    person_id: uuidOf(given.person_id, "id"),
    name: str(given.name, "block.name"),
  };
}

function reachOf(value: unknown): ReportReach {
  const { audience, access } = exactly(value, ["audience", "access"], "access");
  return {
    audience:
      isObject(audience) && audience.kind === "person"
        ? { kind: "person" }
        : audienceOf(audience),
    access: grantAccessOf(access),
  };
}

function readerOf(value: unknown): ReportReader {
  const given = exactly(
    value,
    ["person_id", "name", "access", "through"],
    "access",
  );
  return {
    person_id: uuidOf(given.person_id, "id"),
    name: str(given.name, "reader.name"),
    access: grantAccessOf(given.access),
    through: listOf(given.through, reachOf, "access"),
  };
}

export function parseReportSharing(body: unknown): ReportSharing {
  const given = exactly(body, ["audiences", "blocks", "readers"], "access");
  return {
    audiences: unique(
      listOf(given.audiences, audienceGrantOf, "access"),
      ({ audience }) => JSON.stringify(audience),
      "audience",
    ),
    blocks: unique(
      listOf(given.blocks, blockOf, "access"),
      ({ person_id }) => person_id,
      "access",
    ),
    readers: unique(
      listOf(given.readers, readerOf, "access"),
      ({ person_id }) => person_id,
      "access",
    ),
  };
}
