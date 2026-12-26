# People and roles

Admins can invite people, change their roles and manage sign-in and access. The Roles tab explains the permissions.

## Sub-features

View a person, change multiple roles at one site, inspect effective permissions and manage invite/reset links. On web, find people an import brought in, add an email, and invite one or many (#1483).

## How to get to it (user POV)

Web: Ada opens `Manage` → `People & roles`. iPhone and Pixel: site sheet → `Manage` → `People & roles`. Open `Dana Reyes` at D02.

## Driving it with the browser and native controls

Preconditions: Ada online and Dana holding only Technician at D02.

1. Open Dana's roles for Dallas Plant 02. Activate `Change roles at Dallas Plant 02`, keep Technician selected and add Storekeeper. On web the roles open in the page, not in a dialog; click the role's label to tick it. Select `Save roles` on web or `Save` on phone.
2. Reopen Dana and verify both roles under Dallas Plant 02. Check the same membership with `GET /api/people/:id`, using Dana's ID from the list. Repeat the edit to remove only Storekeeper and confirm Technician remains.

## Inviting people an import brought in (web, #1483)

The import screen can't bring people in yet: that waits for the common batch writer. Until then, seed them through the real store in one real batch, as Ada. Never insert `import_person` rows. From the checkout, after the fixture, with `DATABASE_URL` set to this run's own database:

```sh
node --input-type=module <<'SEED'
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
const at = (file) => pathToFileURL(`${process.cwd()}/${file}`).href;
const pg = createRequire(at("package.json"))("pg");
const { createRecord, withActor } = await import(at("packages/db/src/index.ts"));
const { previewPeople } = await import(at("apps/server/src/import-people.ts"));
const { storeReviewedPeople } = await import(at("apps/server/src/import-person-store.ts"));
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const id = async (sql) => (await pool.query(sql)).rows[0].id;
const site = await id("SELECT id FROM site WHERE code = 'D02'");
const ada = await id("SELECT person_id AS id FROM login WHERE email = 'ada.admin@example.test'");
const people = [["Birch Hale", "birch@example.test"], ["Cedar Moss", "cedar@example.test"], ["Fern Lowe", null], ["Heath Rowan", "heath@example.test"]];
const found = people.map(([name, email], i) => ({ name, email, source: "people.csv", row: i + 2, source_id: `${i}`, field: "person" }));
const stored = await withActor(pool, ada, async (tx) => {
  const batch = await createRecord(tx, "import_batch", { site_id: site, number: 1, kind: "asset", file_name: "people.csv", headers: "[]", columns: "[]", digest: "a".repeat(64) });
  return storeReviewedPeople(tx, site, batch.id, previewPeople(found, []).map((match) => ({ match })));
});
console.log(stored.map((person) => person.action));
await pool.end();
SEED
```

1. List and filter. As Ada, open `People & roles` at D02. In `Filter`, set `Access` to `Not invited`: only the four seeded people show. `GET /api/people?site=<id>` doesn't name them; with `&include=not_invited` it does. Note each `id`.
2. Add an email. Open Fern Lowe, type `birch@example.test` in `Add an email` and select `Save`: Hum says Birch Hale already uses it. Save `fern@example.test`: `Invite` takes the place of the field.
3. Invite one. Open Birch Hale, select `Invite`, tick Technician and select `Invite 1 person`. The result has a copy button and never shows the link. Select `Done`: Birch is `Invited`, under the same `id`.
4. Invite many. Tick Cedar Moss and Heath Rowan in the list, select `Invite 2`, tick a role and send. One result covers both. Both are `Invited`.
5. Lost role. Give Mei Tanaka Admin at D02 as well as Manager. In a second browser profile, sign in as Mei, open Fern Lowe, select `Invite` and tick a role. As Ada, take Mei's Admin away. Send as Mei: the dialog and the page close, and one message says `Your roles changed`, with what was refused and `OK`. Fern is still `Not invited`. If Mei loses Admin only at the site picked in the dialog, the page stays and the message is a banner on it.

Without mail set up, Hum gives links and queues nothing. Don't set up real mail for this.

## Gotchas

Company roles apply at every site. Use the site change control for this test. If another Admin already changed the membership, reopen the current version before repeating. Links for invites or resets are one-use credentials and do not belong in proof artifacts. Keep them out of screenshots, logs, traces and saved responses: cover the email fields and the invite results before a picture, and drop `link` from an answer before you save it. A person who isn't invited has no Activity, no sign-in and no place in a picker; that is right.
