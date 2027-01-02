# AI settings

Site Admins can inspect the active provider and see which data each AI feature would send. The self-hosted fixture starts with AI off. Import matching is off at every site until an Admin turns it on, also with AI on. Every other feature starts on.

## Sub-features

Read the site mode, inspect per-feature data use, enable or disable a feature when a provider is configured, and choose provider setup.

## How to get to it (user POV)

Web: Ada opens `Manage` → `AI settings` at D02. If a Manager lands on `Labour and cost`, choose `Manage` in the breadcrumb to reach the read-only AI settings.

Phone (#407): an Admin or Manager opens the site sheet, then `Manage` → `AI settings`. It is a pushed screen with a `Manage` back button on iPhone and a back arrow on Pixel. Provider setup stays on the web.

On Web, iPhone and Pixel, check the Admin’s feature list and the Manager’s read-only list with a loopback provider and `Approver’s brief` on. Both lists and the Admin’s Web feature page say `Sends the work type, any action word Hum recognises at the start of the title, and fault words it recognises in the description.` Check that the sentence wraps in full at 200% text. Compare the [approval request](conflict-inbox.md) with the stub’s received data.

## Driving it with the browser

Preconditions: Ada signed in to the fresh self-hosted fixture. The default-off journey requires no provider, token or external service.

1. Verify `AI is off for this site`, the off state of `AI at this site`, and `Provider in use`. Open `Structured close-out`. Verify the disabled `Use AI for structured close-out` switch and the message `Sends nothing while AI is off at this site.`
2. Return, open `Provider setup` on the same page and verify the Off mode is selected. Reopen the settings page and compare its mode against `GET /api/sites/:siteId/ai`. Capture both the scoped UI and the mode.
   With the site off, `Import matching` alone also says what it would send: `Sends nothing while AI is off at this site. When on, it sends column names Hum recognises …`. Its own page says the same.
3. To verify a feature change, first supply a configured, approved disposable provider through the installation’s supported setup. With the site enabled, change the Structured close-out switch, choose `Save feature setting`, reopen it, verify the flag in the same GET, then restore it. Import matching starts off at every site, Hum Cloud included, and only its own switch turns it on. Turning site AI on, changing the provider or switching another feature leaves it off. Check that its row and page say `Off. Sends nothing. When on, it sends …` before you turn it on, and `Sends …` afterwards.

## Mixed versions

On Web and phone, try each client against each server. Check AI settings as an Admin and AI features as a Manager. Expect the ten original features, plus one row for each of import matching, rule drafts, first week suggestions and approver’s brief that both sides support, each on its own: fourteen when both support all four. Check the disclosures above. Check the acceptance request with no query, with each of `import_matching`, `rule_drafts`, `first_week_suggestions` and `approver_brief` alone in `?features=`, then with all four. Unknown names add no rows. An older server leaves the switches it doesn't support, and their disclosures, out of the page.

Save an original switch, reopen settings and check the stored choices. Confirm the save changed only that switch. A save leaves absent switches absent and preserves choices the client cannot see: a client that knows only import matching keeps the other three. Import matching starts off and explains what turning it on would send. With AI ready, first week suggestions starts on and discloses only the step and counts. With an older server the phone list still works without a suggestion. Check that a Manager can read the list but cannot change the switches.

## Driving it on a phone

Preconditions: Ada signed in on the phone at the fixture's site, online.

1. Open `Manage` → `AI settings`. Verify the status banner (`AI is off for this site` with `Every feature works with AI off. …` on the fresh fixture), the `AI at this site` switch, `Provider in use` with `Customer data is never used for model training.`, and the Provider group's foot `Provider setup is on the web. …`.
2. With AI off on self-host, turn `AI at this site` on: the switch stays off and the screen says provider setup is on the web. After a provider is set up on the web, turn AI off on the phone and compare with `GET /api/sites/:siteId/ai`. Restore the provider on the web. On a Hum Cloud fixture with managed AI configured, also verify turning managed AI back on from the phone.
3. Under `Features`, each switch is disabled while the site is off. The line under the list says nothing is sent, and `Import matching` also says what it would send. With the site on, each switch shows what it sends, or why it sends nothing. With the site on, switch one, hear or see `<feature> turned off.`, then restore it. With `Structured close-out` off, a work order whose draft nobody has decided shows the fields to type and no draft, and can be closed. Switched back on, the draft returns unless the work was closed meanwhile.
4. Under `Recording retention`, pick `Delete once the draft is confirmed` and Save. Then pick `For a set time`, type `0` and Save (`Enter whole days from 1 to 3650.` under the field), type `30` and Save (`Recording settings saved for <site>.`). Compare with the site's `media` in `GET /api/sites`. Change `Site language` through its picker and Save.
5. Turn on airplane mode: the no-connection banner says `Connect to change AI settings. You can still read them here.` and every switch, choice and Save is disabled. Back online, the screen reads Hum again within about 5 seconds.
6. `Provider in use` stacks the provider's full name and training disclosure under the label at every text size. At large text sizes, the switch sits below the full-width feature label and description, and nothing is clipped.
7. Delay the initial online reply. The banner, the two provider rows, and each feature row show static loading placeholders. Accessibility announces `Loading AI settings`. With no connection, the offline note appears in place of the placeholders.
8. On a restored server ([full-export.md](full-export.md)), open the screen at a site whose local model lost its access token. The banner says `AI provider must be set up again` and `Close-out and other work are still available by hand.`, with an alert icon and no `Try again`. The Provider group's foot is the only word about setup, and there is no setup button. Switch a feature: the banner stays. Turn AI off, then on: the switch stays off and the screen says provider setup is on the web. Set the provider up on the web, then leave the phone's screen and come back: it says `AI is on`. A provider with a saved setup that Hum can't reach still says `AI provider couldn’t be reached`, with `Try again`. A Manager's read-only screen shows none of this.

## Gotchas

The phone keeps nothing about AI settings on the device: leaving the screen and coming back reads them again. The default-off check exercises site settings only. A provider-change or egress test needs its own configured destination and observed traffic. Record a missing provider as an unmet prerequisite for those journeys.
