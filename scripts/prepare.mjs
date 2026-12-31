// Once: Dallas Plant 02 has no storekeeper and counts reserved parts as kitted, so a source job is Ready and can lose it.
import { world } from "./api.mjs";
const w = await world();
const ppl = await w.admin("GET", `/api/people?site=${w.site}`);
const luis = (ppl.people ?? ppl.members ?? ppl).find((p) => p.name === "Luis Ortega");
await w.admin("PATCH", `/api/people/${luis.id}/roles`, { scope: "site", site_id: w.site, roles: ["Viewer"], from: ["Storekeeper"] });
console.log(await w.admin("PUT", `/api/sites/${w.site}/part-kitting`, { allow_reserved_as_kitted: true }));
