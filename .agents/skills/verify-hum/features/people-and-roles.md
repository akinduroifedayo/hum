# People and roles

Admins can invite people, change their roles and manage sign-in and access. The Roles tab explains the permissions.

## Sub-features

View a person, change multiple roles at one site, inspect effective permissions and manage invite/reset links.

## How to get to it (user POV)

Web: Ada opens `Manage` → `People & roles`. iPhone and Pixel: site sheet → `Manage` → `People & roles`. Open `Dana Reyes` at D02.

## Driving it with the browser and native controls

Preconditions: Ada online and Dana holding only Technician at D02.

1. Open Dana's roles for Dallas Plant 02. Activate `Change roles at Dallas Plant 02`, keep Technician selected and add Storekeeper. On web the roles open in the page, not in a dialog; click the role's label to tick it. Select `Save roles` on web or `Save` on phone.
2. Reopen Dana and verify both roles under Dallas Plant 02. Check the same membership with `GET /api/people/:id`, using Dana's ID from the list. Repeat the edit to remove only Storekeeper and confirm Technician remains.

## Gotchas

Company roles apply at every site. Use the site change control for this test. If another Admin already changed the membership, reopen the current version before repeating. Links for invites or resets are one-use credentials and do not belong in proof artifacts.
