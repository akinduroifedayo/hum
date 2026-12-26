import type { Action } from "@hum/session";
import type { Context, Hono, MiddlewareHandler } from "hono";
import { matchedRoutes } from "hono/route";
import type { Pool } from "pg";
import {
  type HeldRoles,
  heldAt,
  heldList,
  mayDo,
  personRoles,
  siteVisibleTo,
} from "./access.ts";
import type { Identity } from "./auth.ts";
import { ROUTE_RULES, type RouteRule } from "./permissions.ts";

type Rules = typeof ROUTE_RULES;
type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** Every route but sync push: `sync.ts` judges each change by its table's `SYNC_REGISTRY` entry. */
export type GatedRoute = {
  [K in keyof Rules]: Rules[K] extends { kind: "sync" } ? never : K;
}[keyof Rules];

type PathOf<M extends Method, K = GatedRoute> = K extends `${M} ${infer P}`
  ? P
  : never;

/** The caller and, where the rule names a site, the roles they act with there. */
export interface SiteAuth {
  actor: string;
  siteId: string;
  heldRoles: HeldRoles;
}
export interface ActorAuth {
  actor: string;
  siteId: null;
  heldRoles: null;
}
export interface PublicAuth {
  actor: null;
  siteId: null;
  heldRoles: null;
}

type AuthFor<K> = K extends GatedRoute
  ? Rules[K] extends { kind: "public" }
    ? PublicAuth
    : Rules[K] extends { kind: "identity" | "endedGuest" }
      ? ActorAuth
      : SiteAuth
  : never;

/**
 * Rules the path alone can't settle: a role rule on a record with no
 * `:siteId`, or one a guest or a request's sender passes by the record
 * itself. The handler names the record's site and roles.
 */
type NeedsTarget<K> = K extends GatedRoute
  ? Rules[K] extends { guest: string } | { requestOwner: true }
    ? true
    : Rules[K] extends { kind: "action" | "anyOf" | "roles" }
      ? K extends `${string}/:siteId${string}`
        ? false
        : true
      : false
  : never;

/**
 * The site and roles a record route acts with (`rolesOnWorkOrder` for a
 * guest's work), or null when the record is out of the caller's reach.
 * `requestOwner`: the caller sent the request the record belongs to.
 */
export interface Target {
  siteId: string;
  heldRoles: HeldRoles;
  requestOwner?: true;
}
type ResolveTarget = (c: Context, actor: string) => Promise<Target | null>;

type Extra<K> =
  true extends NeedsTarget<K>
    ? [options: { resolveTarget: ResolveTarget }]
    : [];

type GateHandler<K> = (
  c: Context,
  auth: AuthFor<K>,
) => Response | Promise<Response>;

/** Registers a route under its `ROUTE_RULES` entry: the handler runs only once the rule lets the caller through. */
export interface RouteGate {
  get<P extends PathOf<"GET">>(
    path: P,
    handler: GateHandler<`GET ${P}`>,
    ...extra: Extra<`GET ${P}`>
  ): void;
  post<P extends PathOf<"POST">>(
    path: P,
    handler: GateHandler<`POST ${P}`>,
    ...extra: Extra<`POST ${P}`>
  ): void;
  put<P extends PathOf<"PUT">>(
    path: P,
    handler: GateHandler<`PUT ${P}`>,
    ...extra: Extra<`PUT ${P}`>
  ): void;
  patch<P extends PathOf<"PATCH">>(
    path: P,
    handler: GateHandler<`PATCH ${P}`>,
    ...extra: Extra<`PATCH ${P}`>
  ): void;
  delete<P extends PathOf<"DELETE">>(
    path: P,
    handler: GateHandler<`DELETE ${P}`>,
    ...extra: Extra<`DELETE ${P}`>
  ): void;
  /** One handler for several methods; the path must have a rule for each. */
  on<M extends Method, P extends string>(
    methods: readonly M[],
    path: P & ([`${M} ${P}`] extends [GatedRoute] ? unknown : never),
    handler: GateHandler<`${M} ${P}`>,
    ...extra: Extra<`${M} ${P}`>
  ): void;
  /** The same gate, refusing a call made with an agent's key before any rule. */
  forbidAgents(): RouteGate;
}

/** What the gate verified for this request, kept so a handler asks nothing again. */
export interface Permit {
  identity: Identity;
  agent: boolean;
  /** The one site of a guest whose access Hum ended (`kind: "endedGuest"`). */
  guestSite?: string;
  /** Set on a typed gate's `:siteId` route, once its role rule passed. */
  site?: SiteAuth;
}

declare module "hono" {
  interface ContextVariableMap {
    permit: Permit;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Rows that read: someone refused one on a GET learns nothing is there. */
const READS: ReadonlySet<Action> = new Set([
  "readSiteRecords",
  "readPurchases",
]);

const refused = (c: Context) => c.json({ error: "role_refused" }, 403);
const notFound = (c: Context) => c.json({ error: "not_found" }, 404);

/** Whether `held` passes a role rule; any other kind never does. */
function allows(rule: RouteRule, held: HeldRoles): boolean {
  if (rule.kind === "roles")
    return !held.guest && heldList(held).some((r) => rule.roles.includes(r));
  if (rule.kind !== "action" && rule.kind !== "anyOf") return false;
  if (held.guest && !rule.guest) return false;
  return mayDo(held, rule.kind === "action" ? rule.action : rule.actions);
}

const hides = (reading: boolean, rule: RouteRule, held: HeldRoles) =>
  (reading && rule.kind === "action" && READS.has(rule.action)) ||
  !mayDo(held, "readSiteRecords");

/**
 * The answer to roles a rule refuses: someone who can't read the site's
 * records, or is refused a read they GET, learns nothing is there; anyone
 * else hears their role was refused.
 */
function refusal(c: Context, rule: RouteRule, held: HeldRoles): Response {
  const reading = c.req.method === "GET" || c.req.method === "HEAD";
  return hides(reading, rule, held) ? notFound(c) : refused(c);
}

/**
 * What a caller with these roles hears from a role-ruled route now, or null
 * when its rule lets them through. For a handler that waits, such as on an AI,
 * to ask again with the roles the caller holds by then.
 */
export function refusedOn(
  route: GatedRoute,
  held: HeldRoles,
): "not_found" | "role_refused" | null {
  const rule: RouteRule = ROUTE_RULES[route];
  if (allows(rule, held)) return null;
  return hides(route.startsWith("GET "), rule, held)
    ? "not_found"
    : "role_refused";
}

/** A role rule no guest or request sender passes by the record: the path's site settles it. */
function siteRule(rule: RouteRule): boolean {
  return (
    (rule.kind === "action" ||
      rule.kind === "anyOf" ||
      rule.kind === "roles") &&
    !("guest" in rule && rule.guest) &&
    !("requestOwner" in rule && rule.requestOwner)
  );
}

/** The `:siteId` segment, lower-cased; null when malformed, undefined when the route has none. */
function siteParam(c: Context, route: GatedRoute): string | null | undefined {
  const at = route.split(" ")[1]?.split("/").indexOf(":siteId") ?? -1;
  if (at < 0) return undefined;
  const value = c.req.path.split("/")[at];
  return value && UUID.test(value) ? value.toLowerCase() : null;
}

/** The rule-bearing route Hono matched (HEAD matches as GET); null for a route with no rule. */
function matchedRoute(c: Context): keyof Rules | null | undefined {
  const route = matchedRoutes(c).find((r) => r.method !== "ALL");
  if (!route) return undefined;
  const key = `${route.method} ${route.path}`;
  return key in ROUTE_RULES ? (key as keyof Rules) : null;
}

/**
 * Enforces `ROUTE_RULES` where a request enters. `middleware` guards every
 * `/api` route, inline ones too: a route with no rule is refused, `public`
 * and `sync` pass untouched, the rest need their session, and a `:siteId`
 * role rule needs a site the caller can reach. Routes registered on
 * `routes` also have their role rule checked here; an inline handler still
 * checks its own, since its refusal (404 for a record the caller can't see,
 * or its own error code) is part of its contract.
 */
export function createRouteGate(
  app: Hono,
  {
    pool,
    identify,
    endedGuest,
  }: {
    pool: Pool;
    /** The signed-in caller, or the refusal to send. */
    identify(
      c: Context,
      route: GatedRoute,
    ): Promise<{ identity: Identity; agent: boolean } | Response>;
    /** The session Hum ended with a guest's access, or the refusal to send. */
    endedGuest(
      c: Context,
    ): Promise<(Identity & { site_id: string }) | Response>;
  },
): { middleware: MiddlewareHandler; routes: RouteGate } {
  const agentFree = new Set<GatedRoute>();
  /** Routes registered on the typed gate: their role rules are checked at entry. */
  const typed = new Set<GatedRoute>();

  async function siteAuth(
    c: Context,
    rule: RouteRule,
    route: GatedRoute,
    actor: string,
  ): Promise<SiteAuth | Response | undefined> {
    const siteId = siteParam(c, route);
    if (siteId === undefined) return undefined;
    if (siteId === null) return notFound(c);
    const [visible, person] = await Promise.all([
      pool.query(
        `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
        [actor, siteId],
      ),
      typed.has(route) ? personRoles(pool, actor) : null,
    ]);
    if (visible.rows.length === 0) return notFound(c);
    if (!person) return undefined;
    const heldRoles = heldAt(person, siteId);
    return allows(rule, heldRoles)
      ? { actor, siteId, heldRoles }
      : refusal(c, rule, heldRoles);
  }

  /** The permit for `route`: null on a public route, a Response when refused. */
  async function admit(
    c: Context,
    route: GatedRoute,
  ): Promise<Permit | Response | null> {
    const held = c.get("permit");
    if (held) return held;
    const rule: RouteRule = ROUTE_RULES[route];
    if (rule.kind === "public") return null;
    let permit: Permit;
    const withNoStore = (res: Response) => {
      if (!res.headers.has("cache-control"))
        res.headers.set("cache-control", "no-store");
      return res;
    };
    if (rule.kind === "endedGuest") {
      const who = await endedGuest(c);
      if (who instanceof Response) return withNoStore(who);
      const { site_id, ...identity } = who;
      permit = { identity, agent: false, guestSite: site_id };
    } else {
      const who = await identify(c, route);
      if (who instanceof Response) return withNoStore(who);
      if (who.agent && agentFree.has(route)) return withNoStore(refused(c));
      permit = who;
      if (siteRule(rule) && typed.has(route)) {
        const site = await siteAuth(c, rule, route, who.identity.person_id);
        if (site instanceof Response) return withNoStore(site);
        if (site) permit = { ...permit, site };
      }
    }
    c.set("permit", permit);
    return permit;
  }

  const middleware: MiddlewareHandler = async (c, next) => {
    const route = matchedRoute(c);
    // No route answers: Hono's own 404.
    if (route === undefined) return next();
    if (route === null) return refused(c);
    if (ROUTE_RULES[route].kind === "sync") return next();
    const permit = await admit(c, route as GatedRoute);
    if (permit instanceof Response) return permit;
    await next();
  };

  function gate(forbidAgents: boolean): RouteGate {
    function add(
      method: Method,
      path: string,
      handler: (
        c: Context,
        auth: SiteAuth | ActorAuth | PublicAuth,
      ) => Response | Promise<Response>,
      options?: { resolveTarget: ResolveTarget },
    ) {
      const route = `${method} ${path}` as GatedRoute;
      typed.add(route);
      if (forbidAgents) agentFree.add(route);
      app.on(method, path, async (c) => {
        const permit = await admit(c, route);
        if (permit instanceof Response) return permit;
        if (!permit)
          return handler(c, { actor: null, siteId: null, heldRoles: null });
        const actor = permit.identity.person_id;
        const rule: RouteRule = ROUTE_RULES[route];
        const roleChecked =
          rule.kind === "action" ||
          rule.kind === "anyOf" ||
          rule.kind === "roles";
        if (!options || !roleChecked)
          return handler(
            c,
            permit.site ?? { actor, siteId: null, heldRoles: null },
          );
        const target = await options.resolveTarget(c, actor);
        if (!target) return notFound(c);
        const owner = target.requestOwner && "requestOwner" in rule;
        if (!owner && !allows(rule, target.heldRoles))
          return refusal(c, rule, target.heldRoles);
        return handler(c, {
          actor,
          siteId: target.siteId,
          heldRoles: target.heldRoles,
        });
      });
    }
    // The typed signatures above guard each call; inside, one shape serves all.
    type Loose = (
      path: string,
      handler: Parameters<typeof add>[2],
      options?: { resolveTarget: ResolveTarget },
    ) => void;
    const verb =
      (method: Method): Loose =>
      (path, handler, options) =>
        add(method, path, handler, options);
    const on = (
      methods: readonly Method[],
      path: string,
      handler: Parameters<typeof add>[2],
      options?: { resolveTarget: ResolveTarget },
    ) => {
      for (const method of methods) add(method, path, handler, options);
    };
    return {
      get: verb("GET"),
      post: verb("POST"),
      put: verb("PUT"),
      patch: verb("PATCH"),
      delete: verb("DELETE"),
      on,
      forbidAgents: () => gate(true),
    } as unknown as RouteGate;
  }

  return { middleware, routes: gate(false) };
}
