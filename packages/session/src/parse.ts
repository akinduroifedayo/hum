import { t } from "@hum/i18n/session";
import { isRole, type Role } from "./roles.ts";

export class SessionViewError extends Error {
  override name = t("session.parse.SessionViewError.name");
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function str(value: unknown, path: string): string {
  if (typeof value !== "string")
    throw new SessionViewError(`${path} is not text`);
  return value;
}

export function unreadable(what: string): never {
  throw new SessionViewError(`${what} is not readable`);
}

export const list = (value: unknown, path: string): unknown[] =>
  Array.isArray(value) ? value : unreadable(path);
export const object = (value: unknown, path: string) =>
  isObject(value) ? value : unreadable(path);
export const amount = (value: unknown, path: string): number =>
  typeof value === "number" && Number.isFinite(value)
    ? value
    : unreadable(path);
export const strOrNull = (value: unknown, path: string) =>
  value === null ? null : str(value, path);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && UUID.test(value);

export function role(value: unknown, path: string): Role {
  if (typeof value !== "string" || !isRole(value))
    throw new SessionViewError(`${path} is not a role`);
  return value;
}

export function bool(value: unknown, path: string): boolean {
  if (typeof value !== "boolean")
    throw new SessionViewError(`${path} is not true or false`);
  return value;
}

export const oneOf = <T extends string>(
  known: readonly T[],
  value: unknown,
  path: string,
): T => known.find((word) => word === value) ?? unreadable(path);
