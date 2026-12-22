import { parseHomeFilterChanges, parseSaveHomeWidget } from "@hum/session";
import type { HomeFiltersService } from "./home-filters.ts";
import type { HomeWidgetsService } from "./home-widgets.ts";
import { answer, idAt, notFound, withBody } from "./report-routes.ts";
import type { RouteGate } from "./route-gate.ts";

export function mountHomeFilterRoutes(
  gate: RouteGate,
  filters: HomeFiltersService,
) {
  gate.get("/api/sites/:siteId/home-filters", async (c, { actor, siteId }) =>
    answer(c, await filters.read(actor, siteId)),
  );

  gate.patch("/api/sites/:siteId/home-filters", (c, { actor, siteId }) =>
    withBody(c, parseHomeFilterChanges, async (changes) =>
      answer(c, await filters.change(actor, siteId, changes)),
    ),
  );
}

export function mountHomeWidgetRoutes(
  gate: RouteGate,
  widgets: HomeWidgetsService,
) {
  gate.get("/api/sites/:siteId/home-widgets", async (c, { actor, siteId }) =>
    answer(c, await widgets.list(actor, siteId)),
  );

  gate.put(
    "/api/sites/:siteId/home-widgets/:id",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      return withBody(
        c,
        (body) => parseSaveHomeWidget(id, body),
        async (input) =>
          answer(c, await widgets.save(actor, siteId, id, input)),
      );
    },
  );
}
