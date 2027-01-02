# API version 1: what every call with a key can rely on

For an outside agent's key, over the API and over MCP (`specs/hum-v1.md`, *API and MCP rules* 3 to 5). README.md, *Connect an outside agent*, says how to get a key. A person's own session keeps the answers the web and phone apps read.

Every Hum serves the full reference for its own version at `/api/docs`, and as OpenAPI at `/api/openapi.json`. It opens with the sections below, up to *Events and webhooks*, and `node scripts/api-docs.mjs` builds it from the code. [The changelog](api-changelog.md) starts with version 1.

## The promise

This is version 1 of Hum's API.

- **Additions come at any time.** A new call, a new optional value, a new field in an answer, a new error code or a new event needs no notice. Write your program so that something it doesn't know is no surprise.
- **Nothing is removed or changed without 90 days' notice** and an entry in the changelog.
- Event names, and the format of webhook deliveries once Hum sends them, are under the same promise.

## Version

Responses to calls that use an API key carry `X-Hum-Api-Version: 1`, including refusals. Over MCP, the server's own version is also `1`. The public health and reference pages are served before the key is read.

## Keys

An Admin adds an agent under Manage, then Agents, on the web, and gives it a key, which Hum shows once. An agent here is any outside program: an AI assistant, or an integration that isn't AI. Send the key with every call:

```sh
curl -H "Authorization: Bearer $HUM_AGENT_KEY" https://<your hum>/api/sites
```

A key has no end date. An Admin can revoke it at any time, and its next call is refused. Keep it out of code and links: whoever holds it can do all that the agent may.

## Roles

An agent holds roles at its sites, the same roles people hold, and its key can never do more than they allow. Each call names the roles that may make it. A record the agent's roles can't read answers 404 `not_found`, as if it weren't there. Some things a person always does, whatever the role, such as deciding a proposal or approving a safety procedure: those calls answer 403 `person_only`. A write that agents can't make yet answers 403 `not_yet_for_agents`.

## Proposals and direct writes

A change sent with a key is a **proposal**. Hum answers 202 with `proposal`, and nothing changes until a person confirms it. `GET /api/agent-proposals/mine` shows what became of each one. Every proposal needs a `reason`, and can name the records it rests on as `sources`.

An Admin can **grant** an agent direct writes, for one kind of change at one site. Hum then saves such a change at once and answers 200 with `written`. Each write names the grant that covers it. No grant covers a kind of change added later: an Admin turns that one on by itself. A new work order, a work order's title or description, and approving a request always wait for a person.

An Admin can also make an agent read-only. It still reads, and every change it sends answers 403 `agent_read_only`.

## Errors

An API key refusal has `error`, a stable code to act on, and `message`, plain words to show. Some carry more, such as `field`, `max` or `detail`. A public link used without a key can have just `error`. Over MCP a refused tool call has `isError: true` and the same JSON as its text. MCP's own protocol errors keep JSON-RPC's shape.

## Slow down

Each key may make 120 calls a minute, over the API and MCP together, unless whoever runs this Hum set another number (`HUM_AGENT_CALLS_PER_MINUTE`). Past that, Hum answers 429 `too_many_requests`. `retry_after` in the body and the `Retry-After` header both give the seconds to wait.

## Safe repeats

Every write needs your own request ID: 1 to 128 visible ASCII characters with no spaces, such as a new UUID. Send it as `X-Hum-Request-Id`, or as `call_id` in an MCP tool call. Hum refuses a write without one.

- **No answer came back?** Send the same request with the same ID. You get the first answer, and Hum makes no second change, even if both arrive at once.
- **Changed anything in the request?** Use a new ID. The same ID with other content is refused with `request_id_reused`.
- **Refused with 400, 409 or 422?** That answer is remembered too, so use a new ID once you have fixed the cause. Other refusals are judged again each time.
- Hum remembers an ID for **24 hours**, then forgets it, normally within the next hour. After that the same ID makes a new change.
- IDs belong to the agent, so any of its keys, over the API or MCP, can finish a retry.
- Before it repeats an answer, Hum checks that the agent may still have it. An agent that lost its site, role or grant, or was made read-only, gets that refusal instead.

A small audit trail CSV is made afresh on a repeat, because Hum doesn't keep a copy. `POST /api/sync/pull` changes nothing and needs no ID.

## Pages

A list comes 100 items at a time (`HUM_API_PAGE_SIZE`). Ask for another number with `limit`, up to 500 (`HUM_API_PAGE_MAX`). Every answer with a list has `next_cursor` beside it: send it back as `cursor`, with the same path and filters, for the next page. `null` means that was the last one.

- Records added while you read appear only when you start again. One that was removed, or that you may no longer read, is left out, so a page can be short: read until `next_cursor` is `null`.
- A cursor works for one hour after its last use, then answers `cursor_expired`. One sent with another path or filter is refused with `cursor_invalid`. Nine lists, such as the audit trail, keep their own cursor, which doesn't expire unless another list beside them is still being paged, and which they refuse in their own way.
- The work orders and the moves behind a period's figures (`/api/sites/:siteId/work-movement/jobs` and `/moves`) come as one unchanged list or not at all. Every page has the whole list's figures and `total`, and keeps the first page's dates. If anything these pages say changes before you have it all, such as the name of an agent whose words a title quotes, the next page answers `records_changed`: start again from the first page.
- When an answer has several lists, all of them move on together and one cursor serves them. A list that ends before the others is empty from then on. A list inside an item always comes whole with it.

### Every read, and how it is paged

Checked on a running Hum on 2026-12-26, against the 141 reads a key can call with a role.

**The list's own query pages (6, with `/api/sites/:siteId/automation-rules/:ruleId/runs`, `/api/sites/:siteId/work-movement/jobs` and `/api/sites/:siteId/work-movement/moves`, added since and tested):** `/api/sites/:siteId/audit`, `/api/agent-proposals/mine`, `/api/sites/:siteId/delivery-log`, `/api/push/log`, `/api/sites/:siteId/parts/:partId/usage`, `/api/sites/:siteId/purchase-requests`. `people` on the audit trail and `schedules` on the delivery log are paged beside them, so an entry's schedule can be on another page.

**Paged from the whole answer, seen on the running server (65), or tested (`/api/assets/:id/cost/lines`, `/api/sites/:siteId/approval-rules`, `/api/sites/:siteId/automation-rules`):** `/api/sites/:siteId/pms`, `/api/sites/:siteId/pm-drafts`, `/api/sites/:siteId/routes`, `/api/sites/:siteId/backlog`, `/api/sites/:siteId/backlog/change`, `/api/sites/:siteId/performance`, `/api/sites/:siteId/home-defaults`, `/api/sites/:siteId/pm-compliance`, `/api/sites/:siteId/pm-compliance/cycles`, `/api/sites/:siteId/pm-compliance/recovery`, `/api/sites`, `/api/people/:id`, `/api/sites/:siteId/guests`, `/api/sites/:siteId/locations`, `/api/sites/:siteId/asset-types`, `/api/sites/:siteId/asset-types/:id`, `/api/sites/:siteId/assets`, `/api/assets/:id/photos`, `/api/sites/:siteId/assets/:id/meters`, `/api/assets/:id/activity`, `/api/locations/:id/activity`, `/api/sites/:siteId/conflicts`, `/api/sites/:siteId/flags`, `/api/assets/:id/flags`, `/api/sites/:siteId/work-orders`, `/api/work-orders/:id`, `/api/work-orders/:id/bin-count-assignment`, `/api/work-orders/:id/close-out-settings`, `/api/work-orders/:id/agent-proposals`, `/api/assets/:id/agent-proposals`, `/api/locations/:id/agent-proposals`, `/api/requests/:id/agent-proposals`, `/api/work-orders/:id/checklist`, `/api/sites/:siteId/checklist-templates`, `/api/sites/:siteId/close-out-settings`, `/api/sites/:siteId/part-suggestions`, `/api/sites/:siteId/hold-reasons`, `/api/sites/:siteId/time-categories`, `/api/sites/:siteId/labour`, `/api/work-orders/:id/labour`, `/api/sites/:siteId/other-cost-categories`, `/api/work-orders/:id/other-costs`, `/api/sites/:siteId/pick-list`, `/api/work-orders/:id/part-reservations`, `/api/work-orders/:id/part-kit`, `/api/sites/:siteId/schedule-setup`, `/api/assets/:id/work-orders`, `/api/sites/:siteId/ai-acceptance`, `/api/sites/:siteId/notification-defaults`, `/api/sites/:siteId/delivery-log/recipients`, `/api/assets/:id/documents`, `/api/locations/:id/documents`, `/api/asset-types/:id/documents`, `/api/work-orders/:id/documents`, `/api/phone-documents`, `/api/sites/:siteId/requests`, `/api/sites/:siteId/request-codes`, `/api/sites/:siteId/storerooms`, `/api/sites/:siteId/parts`, `/api/sites/:siteId/work-orders/:orderId/serial-repair`, `/api/sites/:siteId/part-issues`, `/api/sites/:siteId/assets/:assetId/parts`, `/api/sites/:siteId/asset-types/:assetTypeId/parts`, `/api/sites/:siteId/vendors`, `/api/sites/:siteId/parts/opening-balances`.

**Paged the same way, but the sample data had no such record or the call needed more (49):** `/api/sites/:siteId/pms/:id`, `/api/sites/:siteId/pms/:id/versions`, `/api/sites/:siteId/pms/:id/versions/:number`, `/api/sites/:siteId/pms/:id/interval-proposal`, `/api/sites/:siteId/pm-drafts/:id`, `/api/sites/:siteId/routes/:id`, `/api/sites/:siteId/performance/:measure`, `/api/sites/:siteId/home-defaults/:id`, `/api/comments`, `/api/people`, `/api/agents/:id`, `/api/sites/:siteId/meters/:id`, `/api/sites/:siteId/weeks/:weekStart/draft`, `/api/sites/:siteId/weeks/:weekStart/recovery-plan`, `/api/agent-proposals/:id`, `/api/sites/:siteId/time-sheet`, `/api/sites/:siteId/time-sheet/people`, `/api/assets/:id/cost`, `/api/locations/:id/cost`, `/api/sites/:siteId/weeks/:weekStart`, `/api/sites/:siteId/weeks/:weekStart/pms`, `/api/sites/:siteId/mail-service`, `/api/sites/:siteId/mail-service/waiting`, `/api/push/mode`, `/api/media/:id/parts`, `/api/pms/:id/documents`, `/api/parts/:id/documents`, `/api/documents/:id`, `/api/document-versions/:id/parts`, `/api/public/requests/:token/refusals`, `/api/sites/:siteId/part-bins/:binId/available-serials`, `/api/sites/:siteId/parts/:partId/serial-spares`, `/api/sites/:siteId/serial-spare-cycles/:cycleId`, `/api/sites/:siteId/part-issues/:issueId`, `/api/sites/:siteId/part-costs`, `/api/sites/:siteId/parts/:id`, `/api/sites/:siteId/stock-alerts/:alertId`, `/api/sites/:siteId/parts/:partId/stock-target-suggestion`, `/api/sites/:siteId/purchase-approval-settings`, `/api/sites/:siteId/purchase-requests/:requestId`, `/api/sites/:siteId/purchase-orders/receivable`, `/api/sites/:siteId/purchase-orders/:orderId`, `/api/sites/:siteId/purchase-orders/:orderId/receipts/:receiptId/held-amendment`, `/api/sites/:siteId/purchase-allocated-orders/:requestId`, `/api/sites/:siteId/purchase-allocated-orders/:requestId/lines/:lineId/receipts/:receiptId/held-amendment`, `/api/sites/:siteId/vendors/:id`, `/api/sites/:siteId/parts/:id/vendors`, `/api/sites/:siteId/part-transfers`, `/api/sites/:siteId/part-transfers/:id`. A few of these hold no list.

**Added since that check:** `/api/work-orders/:id/similar-fixes`, paged the same way, and `/api/work-orders/:id/similar-fixes/summary`, the AI lines already written over that list. `?sources=1` asks for another answer, which names the work orders and any manual page each line rests on, and counts only work with the same recorded problem where there is any. Without it the answer has the fields it always had. The list they come with is paged only if longer than `limit`. A key reads the lines where it reads the list, and never has the AI write them: `POST` to that address is refused with `not_yet_for_agents`, or `agent_read_only` for a read-only agent.

**Not paged:**

- No list in the answer: `/api/sites/:siteId/pm-tolerance`, `/api/sites/:siteId/work-movement`, `/api/sites/:siteId/backlog-limits`, `/api/sites/:siteId/metric-targets`, `/api/assets/:id`, `/api/sites/:siteId/nameplate-reads/availability`, `/api/sites/:siteId/audit/exports`, `/api/labels/:token`, `/api/work-orders/:id/cost`, `/api/sites/:siteId/time-sheet/exports`, `/api/sites/:siteId/part-kitting`, `/api/sites/:siteId/priority-setting`, `/api/sites/:siteId/ai`, `/api/sites/:siteId/requests/:id/email`. The lists inside `/api/assets/:id` and `/api/sites/:siteId/ai` are short fixed ones that belong to the record, and are paged only if longer than `limit`. The `series` in `/api/sites/:siteId/work-movement` is never paged, whatever `limit` says: its days, weeks and months belong with its totals, and it holds at most 500 of them and 14 quiet days.
- Files: `/api/assets/:id/main-photo/:photoId`, `/api/sites/:siteId/audit/exports/:id`, `/api/flag-photos/:id`, `/api/sites/:siteId/time-sheet/exports/:pressId`, `/api/media/:id/content`, `/api/media/:id/peaks`, `/api/document-versions/:id/content`. `peaks` is one waveform and comes whole.
- `POST /api/sync/pull`, the phone's protocol, keeps its own pages of 500 rows a site.

## MCP

`POST /api/mcp` is an MCP server over Streamable HTTP, for AI assistants that take one. It uses the same key, roles, proposals and grants. Each tool makes one API call and gives back its JSON, and a write's request ID goes in `call_id`.

## Events and webhooks

Hum keeps one list of events: the things that happen in it that someone may need to know about. The names are listed here because they are under the promise above. A site’s Admins can set up a webhook in Hum on the web, and Hum sends it the events they choose. **The format of a delivery isn’t described yet**, so don’t build on it. No agent’s key can set up a webhook.

Four events tell a webhook about a work order’s approval: `approval_waiting`, `approval_approved`, `approval_rejected` and `approval_reassigned`. No call with a key names them.

- **Who is sent them.** A webhook that picked the event, at the work order’s site, whose account can read that work order. Every role that reads the site’s records can, a Viewer included. A Requester, a contractor guest, an account with no role at the site and another site’s webhook are sent nothing. Hum checks this on every try: the role the account had when the delivery began and the one it has now must both allow it.
- **Being sent one is not being asked to decide.** The site’s approval rule says who may decide, and Hum notifies people separately. A webhook’s account needs to be neither the approver nor someone Hum notifies, and gets no say in the approval.
- **What it says of the approval.** What the event changed among `work_order_id`, `rule_id`, `rule_name`, `state`, `end_cause`, `approver_person_id`, `approver_role` and `backup_person_id`. An approval or a rejection also has the decision’s `approval_id`, `work_order_id` and `decision`.
- **What it says of the work order.** The work order as a key with the account’s role reads it now, without its approval. Its current `estimated_cost` is there when it has one.
- **What stays out.** The decision’s reason, the estimate it was decided on, and what the rule matched.

## Audit trail sources

An audit trail entry's `source` says what made the change. List the sources you can read in `X-Hum-Audit-Sources`, for example `Person,Import,Sensor feed,Agent,Integration,Automation rule,Hum`. Without the header, `Integration` comes as `Agent` and `Automation rule` as `Hum`, in entries, counts, filters and an export's filter. The CSV always gives the exact source. A repeated export request gets the names its first answer used.

## Work order status

Send `POST /api/work-orders/:id/:move` with `X-Hum-Request-Id`. The MCP tool `propose_work_order_status` takes the same fields plus `work_order_id`, `move` and `call_id`. Use the same ID and content to retry.

- Send `from` (the current status), `reason` and optional `sources`. Moves are `plan`, `schedule`, `start`, `hold`, `resume`, `complete`, `back`, `cancel`, `close` and `reopen`. For example, send `{"from":"to_plan","reason":"Crew confirmed availability"}` to `/api/work-orders/:id/plan`.
- For `hold`, add a current `reason_key` from `list_hold_reasons` and an optional `note`. For `resume`, replace `from` with the open `hold_id` from `get_work_order`. Resume restores the previous status. Each person restarts their own timer.
- A `202` returns a `status_move` proposal. After a person confirms, Hum waits through Undo and checks the move again. A `200` with `written` uses the separate `moveWorkOrderStatus` grant. Planning and editing grants never cover a move.
- A schedule needs its day and shift already set. Complete and Close use the existing close-out and checklist. A person must sign the checklist and meet any permit or lockout check. The key cannot supply those checks or attestations.
- Work waiting for a person's approval can be planned, scheduled and put on hold, but not started. `start` is refused with `work_order_waiting_approval`, and so is `resume` when the work was put on hold before it ever started. Work a person rejected is refused the same way with `work_order_approval_rejected`, until it is submitted again and approved. Hum gives either answer again for the same request ID, so ask with a new ID once the approval is given or ends.

## Meter readings

`POST /api/sites/:siteId/meters/:id/readings`, or `propose_meter_reading` over MCP, sends one reading: `value` in the meter's unit, `recorded_at` with its time zone, `reason` and, optionally, `sources`. Anything else, such as a `source`, an author or a work order, is refused with `meter_input_invalid`. The answer is a `proposal` a person confirms or, under the *Record meter readings* grant, `written` with the reading's `id` and `flag`. Hum checks it as it checks a person's: a flagged reading is saved, but doesn't count towards PMs until a person confirms it.

## Comments on work orders

A key comments on a work order its role may comment on, and on no other record. Every comment shows as written by that agent or integration, even when a person edits its words before confirming.

| To | API | MCP |
| --- | --- | --- |
| Add a comment | `POST /api/work-orders/:id/comments` | `propose_work_order_comment` |
| Edit its own | `PATCH /api/work-orders/:id/comments/:commentId` | `propose_work_order_comment_edit` |
| Withdraw its own | `POST /api/work-orders/:id/comments/:commentId/withdraw` | `withdraw_work_order_comment` |

To add or edit, send `body`, `reason` and, optionally, `mentions` and `sources`. Anything else, such as an author, a photo or a requester, is refused with `comment_input_invalid`.

- **Mentions.** Each is `{ "kind", "id", "label", "at" }`: a `person` or `crew` from `mentionable` in `GET /api/comments`, the name as `body` writes it after the `@`, and the place of that `@` in `body`, counted in UTF-16 units from 0. A mention of anyone not in `mentionable` is refused with `mention_refused`, never left out. The people are told only once the comment is posted.
- **Answer.** A `proposal` that a person confirms or, under the *Comment on work orders* grant, `written` with `comment.id`. No earlier grant covers comments. Once a proposal is confirmed, its `comment_id` in `GET /api/agent-proposals/mine` is the comment's.
- **Editing.** For 15 minutes after the comment was posted. Without the grant, a person's confirm must also reach Hum in that time; Hum may post the edit a few seconds later, once the person's Undo is over. After that the proposal closes. Its `closed_reason` says why: the time ran out, the comment was withdrawn or, for a confirm that came in time but couldn't be saved, what stopped it.
- **Withdrawing.** At any time and at once, with no grant or proposal, unless the program is read-only. Send `{}` as JSON. It closes any waiting edit of that comment.

## New requests

`POST /api/sites/:siteId/requests`, or `propose_request` over MCP, reports a problem at a site where the key's role may send requests: `description`, up to 2,000 characters, `asset_id` or `location_id` but not both, `reason` and, optionally, `sources`. Anything else, such as an urgency, an email, a photo or an author, is refused with `bad_request`. The answer is a `proposal` a person confirms or, under the *Raise requests* grant, `written` with the request's id as `record_id`. Hum checks it as it checks a request a person sends, and again when a person confirms it: while requests are paused for the asset or location, or once it is removed or retired, the confirm is refused and the proposal keeps waiting. Either way the request shows as raised by the agent or integration, and a planner triages it like any other: only a person's approval makes it a work order. That work order carries `request_raised_by`, naming the program and who confirmed it, until someone changes its description. Wherever a title still quotes the request, `title_by` beside it (`name_by` beside a record's name) gives the program as `agent_name` and `kind`; it is left out for a person's words.

What a key can read back, seen in a database test on 2026-12-26. It was the same for a confirmed request as for one sent under the grant, and the same through the API as over MCP:

| Read | Technician or Viewer key | Requester key (sign-in required) |
| --- | --- | --- |
| `GET /api/sites/:siteId/requests/:id`, `get_request`: `state` | `approved` or `rejected` | The same, for its own requests only |
| The same call: `reject_reason` | Yes | Yes |
| The same call: `work_order_id` | Yes | `null` |
| `GET /api/work-orders/:id`, `get_work_order`: `status` | Yes | `not_found` |
| `GET /api/comments?table=request&record=:id`, `list_comments` with `record_type` and `record_id`: comments sent to the requester | Yes, with every other comment on the request | Yes, those alone |

A Viewer key can't raise a request, but reads those of others. `GET /api/sites/:siteId/requests` (`list_requests`) follows the same rules. `GET /api/sites/:siteId/my-requests` answers any key `person_only`. A Requester key therefore learns that its request was approved, but not the work order or how far it is. `GET /api/agent-proposals/mine` says whether a proposed request was confirmed, not what triage decided; to a Requester key, `decided.by_name` is null for it.

## Later kinds of agent write

For a person's session. A screen lists the later kinds of proposal it can read in `X-Hum-Agent-Writes`, for example `meter_reading,comment,comment_edit,status_move,request_create`. Without the kind, Hum leaves out those proposals and their grant, and a reading's source `api` comes as `sensor`. A key gets every kind.

On a status proposal, `move.blocked` gives the current reason Confirm is unavailable and `move.blocked_code` identifies the failed check. When that check passes, `blocked` is null and the code is absent. `move.returned` records why the last confirmation returned to the queue when Undo expired. It can remain after the check passes.

## Error codes

| Code | Message |
| --- | --- |
| `checklist_not_signed` | The checklist isn’t signed off yet. |
| `work_order_permit_not_met` | A person must meet the permit or lockout check before work starts. |
| `work_order_closeout_no_checklist` | Attach a checklist before completing this work order. |
| `work_order_closeout_incomplete` | Fill in the required close-out fields and checklist steps first. |
| `work_order_closeout_unconfirmed` | Confirm the close-out before moving this work order. |
| `work_order_media_uploading` | Wait for the files to finish uploading before closing this work order. |
| `work_order_move_invalid` | This work order can’t move to that status from here. |
| `work_order_hold_changed` | The hold changed. Check the current hold. |
| `work_order_hold_reason_invalid` | Choose a current hold reason. |
| `work_order_checkpoints_undecided` | Finish the route checkpoints first. |
| `work_order_reason_required` | Give a reason for the move. |
| `key_refused` | This key isn’t valid: it was revoked or never issued. |
| `person_access_ended` | The person this agent acts for no longer has access to Hum. This key works again if an Admin restores their access. |
| `too_many_requests` | Slow down. Try again in 12 seconds. |
| `person_only` | A person always does this. |
| `not_yet_for_agents` | Not yet for agents. |
| `agent_read_only` | This agent is read-only, so it makes no new changes or proposals. Reads still work. |
| `role_refused` | This agent’s role can’t make this change at this site. |
| `reason_required` | Every proposal must say why. Send a reason. |
| `proposal_client_required` | HTTP 406. After a site opts into outside work-order review, send `accept_proposal: true` only if your client can handle a pending proposal. A client that omits this signal or sends false gets this refusal without a write. |
| `override_not_allowed` | A new work order can’t carry a priority override. Propose the override on the work order once it exists. |
| `source_refused` | A source isn’t a record you can read. |
| `bad_request` | Hum couldn’t read this request. Check its fields and send it again. |
| `forbidden` | This key may not make this call. |
| `not_found` | There is nothing here that this key can see. |
| `method_not_allowed` | This address doesn’t take that method. |
| `conflict` | This doesn’t fit what Hum holds now. Read the record again, then decide. |
| `gone` | This is no longer kept. |
| `payload_too_large` | This request is too large. |
| `unsupported_media_type` | Send the body as application/json. |
| `range_not_satisfiable` | The file has no bytes in that range. |
| `unavailable` | Hum can’t do this right now. Try again later. |
| `internal_error` | Something went wrong in Hum. Try again; a write sent with the same request ID is never made twice. |
| `request_id_required` | Every write needs your own request ID: send X-Hum-Request-Id, or call_id in an MCP tool call. |
| `request_id_invalid` | A request ID is 1 to 128 letters, digits or punctuation marks, with no spaces. |
| `request_id_reused` | This request ID was already used for a different request. Send a new ID. |
| `feed_off` | This machine feed isn’t turned on. An Admin at the site turns it on in Settings, Machine feeds. Until then, send to its test address. |
| `grant_ended` | The direct-write grant this request used has ended, so Hum won’t repeat its answer. |
| `page_limit_invalid` | limit is a whole number from 1 to 500. |
| `cursor_invalid` | This cursor isn’t for this list. Send next_cursor as Hum gave it, with the same address and filters. |
| `cursor_expired` | This cursor has expired. Start again from the first page. |
| `records_changed` | This list changed while it was being read. Start again from the first page. |
| `figures_changed` | These figures changed since they were read. Read them again, then open this list. |
| `too_many_buckets` | These dates have more than 500 days, weeks or months in these sizes. Ask for a larger size, one size or shorter dates. |
| `invalid` | The value of name isn’t allowed. |
| `not_allowed` | This agent’s role doesn’t allow this. |
| `id_taken` | That id already belongs to another record. |
| `expired` | This has expired and is no longer kept. |
| `export_running` | An export is already being prepared. Wait for it to finish. |
| `labels_missing` | Some of these records are no longer at the site, so no labels were printed. |
| `priority_setting_changed` | The site’s priority table changed. Read it again, then send the work order. |
| `code_taken` | Another record already has that code. |
| `location_cycle` | A location can’t be inside itself. |
| `location_parent_missing` | The parent location doesn’t exist. |
| `location_parent_other_site` | The parent location is at another site. |
| `asset_location_missing` | The asset’s location doesn’t exist. |
| `asset_location_other_site` | The asset’s location is at another site. |
| `asset_parent_missing` | The parent asset doesn’t exist. |
| `asset_parent_other_site` | The parent asset is at another site. |
| `asset_parent_other_location` | The parent asset is at another location. |
| `asset_parent_retired` | The parent asset is retired. |
| `asset_retired` | This asset is retired, so it takes no changes. |
| `asset_created_retired` | A new asset can’t start as retired. |
| `asset_type_archived` | That asset type is archived. |
| `asset_type_other_organisation` | That asset type doesn’t exist. |
| `asset_value_unknown_field` | The asset type has no such field. |
| `asset_value_field_removed` | That field was removed from the asset type. |
| `asset_value_invalid` | A field value doesn’t fit its field. |
| `work_order_status_changed` | The work order’s status changed. Read it again, then decide. |
| `work_order_priority_changed` | The work order’s priority changed. Read it again, then decide. |
| `work_order_locked` | This work order is closed or cancelled, so it takes no changes. |
| `work_order_asset_missing` | The work order’s asset doesn’t exist at this site. |
| `work_order_asset_retired` | The work order’s asset is retired. |
| `work_order_location_missing` | The work order’s location doesn’t exist at this site. |
| `work_order_sub_type_invalid` | That sub-type doesn’t belong to the work type. |
| `work_order_place_fixed` | A work order’s asset and location can’t change. |
| `work_order_follow_up_missing` | The work order this follows up doesn’t exist. |
| `work_order_follow_up_fixed` | A work order’s follow-up link can’t change. |
| `work_order_schedule_incomplete` | A schedule needs both a day and a shift, and a start time needs them too. |
| `work_order_needs_schedule` | A scheduled work order needs a day and a shift. |
| `work_order_waiting_approval` | The work order is waiting for a person to approve it, so work can’t start. |
| `work_order_approval_rejected` | A person rejected the work order, so work can’t start until it is submitted again and approved. |
| `work_order_shift_off` | That shift doesn’t run on that day. |
| `work_order_shift_invalid` | That shift doesn’t exist at this site. |
| `work_order_crew_invalid` | That crew doesn’t exist at this site. |
| `work_order_person_invalid` | One of these people can’t be assigned at this site. |
| `work_order_lead_twice` | The lead can’t also be listed as an assignee. |
| `work_order_not_assigned` | This agent isn’t assigned to the work order. |
| `meter_input_invalid` | Send only a number in value, and the date, time and time zone it was read in recorded_at. |
| `comment_input_invalid` | Send only the comment’s text in body, and each mention’s kind, id, label and place in the text. |
| `mention_refused` | Someone this mentions can’t be mentioned on this work order. Mention only people and crews from its comments’ mentionable list. |
| `comment_not_author` | Only its author can edit or withdraw a comment. |
| `comment_edit_window` | A comment can be edited for 15 minutes after it was posted. You can still withdraw it. |
| `comment_withdrawn` | This comment was withdrawn, so it can’t change. |
| `request_paused` | Requests are paused for this asset or location. |
| `request_place_missing` | The asset or location isn’t at this site, or it was removed or retired. |
| `request_limit_reached` | This place or this sender has reached the site’s limit of requests in an hour. Try again later. |
| `request_decided` | This request was already decided. |
| `request_reason_required` | A reject needs a reason for the requester. |
| `request_work_order_missing` | The work order to merge into doesn’t exist at this site. |
| `request_work_order_not_new` | That work order can’t take this request. |
| `request_work_order_locked` | The work order to merge into is closed or cancelled. |
| `related_request_unavailable` | A related request is no longer available. |

## Measured limits

Measured on 2026-12-26 to test the proposed numbers (`specs/hum-v1.md`, Open questions 10).

**Method.** One Hum server and PostgreSQL 16 on one 4-core, 15 GB Linux machine that also ran the caller. The site had 2,504 invented work orders, 2,504 assets and 2,504 locations, with only 50 different names, so most sort values tie. 20 calls each, one at a time, over HTTP with a key. The rate limit was raised for the test. No call failed.

| Call | Median | 95th percentile | Size |
| --- | --- | --- | --- |
| Work orders, whole list, as a person | 150 ms | 265 ms | 2,038 KB |
| Work orders, first page of 100 | 196 ms | 248 ms | 85 KB |
| Work orders, later page of 100 | 178 ms | 249 ms | 82 KB |
| Work orders, later page of 500 | 173 ms | 237 ms | 406 KB |
| Assets, later page of 100 | 42 ms | 60 ms | 35 KB |
| Assets, later page of 500 | 45 ms | 64 ms | 174 KB |
| Locations, later page of 100 | 54 ms | 64 ms | 19 KB |
| Locations, later page of 500 | 51 ms | 63 ms | 97 KB |
| A new write | 48 ms | 59 ms | under 1 KB |
| The same write repeated | 11 ms | 28 ms | under 1 KB |

- **Reading everything.** All 2,504 work orders took 26 calls and 4.6 s at 100 a page, or 6 calls and 1.2 s at 500. Each came exactly once.
- **Under load.** With 8 callers at once for 4 s, the server answered 272 calls a second for the site list (1,091 calls) and 8 a second for a page of work orders (37 calls at 100, 40 at 500).
- **Purchase requests** (520 invented ones, 10 calls to the service without HTTP): 761 ms for 100 and 2,995 ms for 500. This list runs several queries for each row.

**Recommendation: keep 120 calls a minute, 100 by default and 500 at most.**

- 120 a minute reads up to 12,000 records at 100 a page, or 60,000 at 500.
- One key at its limit makes 2 calls a second. That is under 1% of what this server managed for a small read, but about a quarter for a page of 2,504 work orders. So raising the limit would let one key slow a large site down for people.
- A page costs the server as much as the whole list, because the routes read all of it. A bigger page is therefore cheaper overall, and 500 stays affordable.
- Don't raise 500 until purchase requests reads its rows together.

**Limits of this test.** One machine, one data size, short runs, and no phones or people working at the same time. The audit trail wasn't timed: with about 7,600 entries its existing query took over 25 seconds, for a person too.
