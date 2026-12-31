import { parseSaveReportSnapshot } from "@hum/session";
import {
  answer,
  badRequest,
  idAt,
  limitAt,
  notFound,
  withBody,
  withEvidenceAsk,
} from "./report-routes.ts";
import type { ReportSnapshotsService } from "./report-snapshots.ts";
import type { RouteGate } from "./route-gate.ts";
import { evidenceFor, snapshotFor } from "./stop-shapes.ts";

export function mountReportSnapshotRoutes(
  gate: RouteGate,
  snapshots: ReportSnapshotsService,
) {
  gate.get(
    "/api/sites/:siteId/reports/:id/snapshots",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      return id
        ? answer(c, await snapshots.list(actor, siteId, id))
        : notFound(c);
    },
  );

  gate.put(
    "/api/sites/:siteId/report-snapshots/:id",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      return withBody(c, parseSaveReportSnapshot, async (input) =>
        answer(
          c,
          snapshotFor(c, await snapshots.capture(actor, siteId, id, input)),
        ),
      );
    },
  );

  gate.get(
    "/api/sites/:siteId/report-snapshots/:id",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      const limit = limitAt(c);
      return limit === null
        ? badRequest(c, "limit")
        : answer(
            c,
            snapshotFor(c, await snapshots.read(actor, siteId, id, limit)),
          );
    },
  );

  gate.get(
    "/api/sites/:siteId/report-snapshots/:id/evidence",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      return withEvidenceAsk(c, async (chart, ask) =>
        answer(
          c,
          evidenceFor(
            c,
            await snapshots.evidence(actor, siteId, id, chart, ask),
          ),
        ),
      );
    },
  );

  gate.get(
    "/api/sites/:siteId/report-snapshots/:id/readers",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      return id
        ? answer(c, await snapshots.readers(actor, siteId, id))
        : notFound(c);
    },
  );

  gate.put(
    "/api/sites/:siteId/report-snapshots/:id/readers/:personId",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      const person = idAt(c, "personId");
      return id && person
        ? answer(c, await snapshots.addReader(actor, siteId, id, person))
        : notFound(c);
    },
  );

  gate.delete(
    "/api/sites/:siteId/report-snapshots/:id/readers/:personId",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      const person = idAt(c, "personId");
      return id && person
        ? answer(c, await snapshots.removeReader(actor, siteId, id, person))
        : notFound(c);
    },
  );
}
