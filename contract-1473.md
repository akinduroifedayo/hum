# The agent-write contract after #1473, for #1474 and #1525

Taken from the code at `48be37ed9c09c440c57ae23588395aff4131b50a`, whose base is main `9269127379144d3cf212281c9d88b9df0dc44c90` (#1472 landed there as `65abb625`, undoing an import as #1624). Every `file:line` was looked up at `9b478bc5` and carried to this commit by comparing the files. The columns and checks were read from a database made from the migrations at `9b478bc5`; main's `0169` since adds none to `agent_proposal` or `comment`. The JSON came from a running server at `df50d3b`, not by hand; the merges since change no answer's shape. **(#1473)** marks what main doesn't have. Names and IDs are invented.

## 1. What is stored

`agent_proposal` columns:

| Column | Type | Null | |
|---|---|---|---|
| `id` | uuid | no |  |
| `site_id` | uuid | no |  |
| `agent_id` | uuid | no |  |
| `agent_key_id` | uuid | no |  |
| `acting_role` | text | no |  |
| `acting_company` | boolean | no |  |
| `kind` | text | no |  |
| `work_order_id` | uuid | yes |  |
| `proposed` | jsonb | no |  |
| `base` | jsonb | no |  |
| `base_versions` | jsonb | no |  |
| `reason` | text | no |  |
| `sources` | jsonb | no |  |
| `status` | text | no |  |
| `pending` | text | yes |  |
| `decided_by` | uuid | yes |  |
| `decided_at` | timestamp with time zone | yes |  |
| `decision` | jsonb | yes |  |
| `decision_reason` | text | yes |  |
| `closed_as` | text | yes |  |
| `undo_until` | timestamp with time zone | yes |  |
| `undo_held_until` | timestamp with time zone | yes |  |
| `saved_versions` | jsonb | yes |  |
| `version` | integer | no |  |
| `field_versions` | jsonb | no |  |
| `sync_seq` | bigint | no |  |
| `sync_txid` | xid8 | no |  |
| `deleted_at` | timestamp with time zone | yes |  |
| `created_at` | timestamp with time zone | no |  |
| `created_by` | text | no |  |
| `updated_at` | timestamp with time zone | no |  |
| `updated_by` | text | no |  |
| `asset_id` | uuid | yes |  |
| `location_id` | uuid | yes |  |
| `request_id` | uuid | yes |  |
| `meter_id` | uuid | yes | #1472 |
| `returned_as` | text | yes | #1472 |
| `comment_id` | uuid | yes | **(#1473)** |
| `confirm_reached_at` | timestamp with time zone | yes | **(#1473)** |

- `proposed` for a comment or an edit: `{"comment": "<text>", "mentions": [{kind,id,label,at}]}`; `base` holds the same two keys for an edit, `{}` for a new comment; `base_versions` is `{"comment": <version number>}` for an edit (`apps/server/src/agent-comments.ts:63`, `apps/server/src/agent-proposals.ts:3442`). In the server's code `proposed`, `base` and a confirm's saved values are `StoredValues` (`apps/server/src/agent-fields.ts:26`): a list is only ever `mentions`. Give a new kind's values their own typed reader and writer there, as `commentValues` and `commentWordsOf` do, not a cast. **(#1473)**
- `proposed` for a reading: `meter_id`, `value`, `recorded_at`.
- The proposal's `id` becomes the `id` of what a confirm makes: the `comment` and its first `comment_version`, the edit's `comment_version` **(#1473)**, or the `meter_reading`.
- `comment_id` is only on `comment_edit`, set at insert and never changed (`packages/db/migrations/0173_work_order_comments_from_keys.sql:51`). **(#1473)**
- `confirm_reached_at` is only on `comment_edit` while a confirm stands. The database stamps it from its own clock and refuses `comment_edit_window` past `comment.created_at + 15 minutes`. Undo or a return clears it. **(#1473)**

Checks:

| Name | Rule |
|---|---|
| `agent_proposal_acting_role_check` | `CHECK ((acting_role = ANY (ARRAY['Requester'::text, 'Viewer'::text, 'Technician'::text, 'Team lead'::text, 'Planner'::text, 'Storekeeper'::text, 'Supervisor'::text, 'Manager'::text, 'Admin'::text])))` |
| `agent_proposal_base_check` | `CHECK ((jsonb_typeof(base) = 'object'::text))` |
| `agent_proposal_base_versions_check` | `CHECK ((jsonb_typeof(base_versions) = 'object'::text))` |
| `agent_proposal_check` | `CHECK (((returned_as IS NULL) OR ((returned_as ~ '^[a-z_]{1,64}$'::text) AND (status = 'waiting'::text) AND (pending IS NULL))))` |
| `agent_proposal_closed_as` | `CHECK (((closed_as IS NOT NULL) = (status = 'closed'::text)))` |
| `agent_proposal_closed_as_check` **(#1473)** | `CHECK ((closed_as = ANY (ARRAY['closed'::text, 'cancelled'::text, 'retired'::text, 'request_decided'::text, 'comment_withdrawn'::text, 'comment_edit_window'::text, 'comment_changed'::text, 'role_refused'::text, 'mention_refused'::text, 'not_saved'::text])))` |
| `agent_proposal_comment` **(#1473)** | `CHECK ( CASE kind WHEN 'comment'::text THEN ((comment_id IS NULL) AND (work_order_id IS NOT NULL) AND (asset_id IS NULL) AND (location_id IS NULL) AND (request_id IS NULL)) WHEN 'comment_edit'::text THEN ((comment_id IS NOT NULL) AND (work_order_id IS NOT NULL) AND (asset_id IS NULL) AND (location_id IS NULL) AND (request_id IS NULL)) ELSE (comment_id IS NULL) END)` |
| `agent_proposal_confirm_reached` **(#1473)** | `CHECK (((confirm_reached_at IS NOT NULL) = ((kind = 'comment_edit'::text) AND (decision IS NOT NULL))))` |
| `agent_proposal_decided` | `CHECK ((((decided_by IS NULL) = (decided_at IS NULL)) AND ((decided_by IS NULL) = ((status = 'waiting'::text) AND (pending IS NULL)))))` |
| `agent_proposal_decision` | `CHECK (((decision IS NOT NULL) = ((NOT (pending IS DISTINCT FROM 'confirm'::text)) OR (status = 'confirmed'::text))))` |
| `agent_proposal_decision_check` | `CHECK (((decision IS NULL) OR (jsonb_typeof(decision) = 'object'::text)))` |
| `agent_proposal_decision_reason_check` | `CHECK (((decision_reason IS NULL) OR ((decision_reason = btrim(decision_reason)) AND ((char_length(decision_reason) >= 1) AND (char_length(decision_reason) <= 500)))))` |
| `agent_proposal_kind_check` **(#1473)** | `CHECK ((kind = ANY (ARRAY['create'::text, 'change'::text, 'priority'::text, 'asset_create'::text, 'asset_change'::text, 'location_create'::text, 'location_change'::text, 'triage'::text, 'meter_reading'::text, 'comment'::text, 'comment_edit'::text])))` |
| `agent_proposal_meter` | `CHECK ( CASE kind WHEN 'meter_reading'::text THEN ((meter_id IS NOT NULL) AND (asset_id IS NOT NULL) AND (work_order_id IS NULL) AND (location_id IS NULL) AND (request_id IS NULL)) ELSE (meter_id IS NULL) END)` |
| `agent_proposal_pending` | `CHECK (((pending IS NULL) OR (status = 'waiting'::text)))` |
| `agent_proposal_pending_check` | `CHECK ((pending = ANY (ARRAY['confirm'::text, 'reject'::text])))` |
| `agent_proposal_proposed_check` | `CHECK ((jsonb_typeof(proposed) = 'object'::text))` |
| `agent_proposal_reason_check` | `CHECK (((reason = btrim(reason)) AND ((char_length(reason) >= 1) AND (char_length(reason) <= 500))))` |
| `agent_proposal_reject_reason` | `CHECK (((decision_reason IS NOT NULL) = ((NOT (pending IS DISTINCT FROM 'reject'::text)) OR (status = 'rejected'::text))))` |
| `agent_proposal_saved` | `CHECK (((saved_versions IS NULL) OR (status = 'confirmed'::text)))` |
| `agent_proposal_sources_check` | `CHECK ((jsonb_typeof(sources) = 'array'::text))` |
| `agent_proposal_status_check` | `CHECK ((status = ANY (ARRAY['waiting'::text, 'confirmed'::text, 'rejected'::text, 'closed'::text])))` |
| `agent_proposal_undo` | `CHECK ((((pending IS NULL) = (undo_until IS NULL)) AND ((undo_held_until IS NULL) OR (undo_until IS NOT NULL))))` |
| `agent_proposal_work_order` | `CHECK ( CASE kind WHEN 'create'::text THEN (((work_order_id IS NULL) = (status <> 'confirmed'::text)) AND (asset_id IS NULL) AND (location_id IS NULL) AND (request_id IS NULL)) WHEN 'change'::text THEN ((work_order_id IS NOT NULL) AND (asset_id IS NULL) AND (location_id IS NULL) AND (request_id IS NULL)) WHEN 'priority'::text THEN ((work_order_id IS NOT NULL) AND (asset_id IS NULL) AND (location_id IS NULL) AND (request_id IS NULL)) WHEN 'asset_create'::text THEN (((asset_id IS NULL) = (status <> 'confirmed'::text)) AND (work_order_id IS NULL) AND (location_id IS NULL) AND (request_id IS NULL)) WHEN 'asset_change'::text THEN ((asset_id IS NOT NULL) AND (work_order_id IS NULL) AND (location_id IS NULL) AND (request_id IS NULL)) WHEN 'location_create'::text THEN (((location_id IS NULL) = (status <> 'confirmed'::text)) AND (work_order_id IS NULL) AND (asset_id IS NULL) AND (request_id IS NULL)) WHEN 'location_change'::text THEN ((location_id IS NOT NULL) AND (work_order_id IS NULL) AND (asset_id IS NULL) AND (request_id IS NULL)) WHEN 'triage'::text THEN ((request_id IS NOT NULL) AND (asset_id IS NULL) AND (location_id IS NULL) AND ((work_order_id IS NOT NULL) = ((status = 'confirmed'::text) AND ((proposed ->> 'decision'::text) = 'approve'::text)))) ELSE NULL::boolean END)` |

Grants: `agent_grant_action_check` = `CHECK ((action = ANY (ARRAY['planWorkOrders'::text, 'editWorkOrders'::text, 'overridePriority'::text, 'editAssetsAndLocations'::text, 'triageRequests'::text, 'recordMeterReading'::text, 'commentOnWorkOrders'::text])))`; `commentOnWorkOrders` is new. **(#1473)**

## 2. Every value

| | Values | Where |
|---|---|---|
| `kind` | `create`, `change`, `priority`, `asset_create`, `asset_change`, `location_create`, `location_change`, `triage`, `meter_reading` (#1472), `comment`, `comment_edit` **(#1473)** | `packages/session/src/agent-proposals.ts:59` |
| `state` in answers | `waiting`, `confirmed`, `edited`, `rejected`, `closed` | `packages/session/src/agent-proposals.ts:320` |
| stored `status` + `pending` | `waiting` + null / `confirm` / `reject` (inside Undo); `confirmed`, `rejected`, `closed` | table above |
| `closed_as` | `closed`, `cancelled`, `retired`, `request_decided`; **(#1473)**, edits only: `comment_withdrawn`, `comment_edit_window`, `comment_changed`, `role_refused`, `mention_refused`, `not_saved` | `packages/session/src/agent-proposals.ts:416` |
| `returned_as` | `role_refused`, `flag_changed`, `not_saved` (#1472); `mention_refused` **(#1473)**. The column takes any `^[a-z_]{1,64}$` | `packages/session/src/agent-proposals.ts:507` |
| `outcome` of a field | `unchanged`, `edited`, `kept_now` | `packages/session/src/agent-proposals.ts:328` |
| grant action | `planWorkOrders`, `editWorkOrders`, `overridePriority`, `editAssetsAndLocations`, `triageRequests`, `recordMeterReading` (#1472), `commentOnWorkOrders` **(#1473)** | `packages/session/src/agent-grants.ts:35` |
| the role a grant needs | the action itself, except `commentOnWorkOrders` → `commentOnRecords` **(#1473)** | `packages/session/src/agent-grants.ts:51` |

- A new comment never closes: it can be confirmed on a Closed or Cancelled work order, as a person can comment there. It is returned instead. **(#1473)**
- An edit still inside its 15 minutes is **returned** when the save fails; past them it **closes** with the reason, since nobody could confirm it again. **(#1473)**
- An edit takes no edits by the person and no `mentions`; a new comment takes both (section 4). **(#1473)**

## 3. The JSON

`X-Hum-Agent-Writes` named every kind in these calls. New on a view: `comment` (`mentions`, `now_mentions`, `tells`, `confirm_until`) **(#1473)**; `reading`, `returned_as` (#1472).

### A meter reading

Queue row, waiting (`AgentProposalQueueRow`):

```json
{
  "id": "bd71fe93-cba1-41e3-8f8c-5c2ce2429012",
  "kind": "meter_reading",
  "record": {
    "id": "c055259a-3a81-418f-bfc7-f8a63021a54a",
    "code": "AST-0001",
    "title": "Sample Pump P-7"
  },
  "place_name": null,
  "fields": [
    "meter_id",
    "value",
    "recorded_at"
  ],
  "meter_name": "Run hours",
  "agent": {
    "id": "43749783-d11d-4173-a11a-4aabaa09001c",
    "name": "Plant Copilot",
    "kind": "agent"
  },
  "created_at": "2026-12-26T12:14:55.864Z"
}
```

View, waiting (`AgentProposalView`, whole):

```json
{
  "id": "bd71fe93-cba1-41e3-8f8c-5c2ce2429012",
  "kind": "meter_reading",
  "site_id": "eb28542a-844c-45e8-9275-69e59d5aac5a",
  "agent": {
    "id": "43749783-d11d-4173-a11a-4aabaa09001c",
    "name": "Plant Copilot",
    "kind": "agent",
    "acting_role": "Technician",
    "acting_company": false,
    "site_code": "S1",
    "key_ending": "6G3Y",
    "key_revoked_at": null,
    "read_only": null,
    "key_off": null
  },
  "record": {
    "id": "c055259a-3a81-418f-bfc7-f8a63021a54a",
    "code": "AST-0001",
    "title": "Sample Pump P-7",
    "status": "in_service",
    "target": "asset"
  },
  "place": null,
  "rows": [
    {
      "field": "meter_id",
      "base": null,
      "now": null,
      "proposed": {
        "value": "d428ec93-533d-4f2f-b72c-9f9a29d3cbae",
        "names": [
          "Run hours"
        ]
      },
      "changed_since": null,
      "saved": null,
      "outcome": null
    },
    {
      "field": "value",
      "base": null,
      "now": null,
      "proposed": {
        "value": 1004,
        "names": []
      },
      "changed_since": null,
      "saved": null,
      "outcome": null
    },
    {
      "field": "recorded_at",
      "base": null,
      "now": null,
      "proposed": {
        "value": "2026-12-26T12:14:54.633Z",
        "names": []
      },
      "changed_since": null,
      "saved": null,
      "outcome": null
    }
  ],
  "reason": "The run log shows the same fault twice",
  "sources": [],
  "cited": false,
  "created_at": "2026-12-26T12:14:55.864Z",
  "may_decide": true,
  "needs": {
    "roles": [
      "Technician",
      "Team lead",
      "Planner",
      "Supervisor"
    ],
    "site_code": "S1"
  },
  "waits_for": {
    "names": [
      "Dana Sample",
      "Tess Sample"
    ],
    "more": 0
  },
  "state": "waiting",
  "final": false,
  "decided": null,
  "undo_until": null,
  "reject_reason": null,
  "closed_as": null,
  "seen": {
    "history": 74
  },
  "urgency": null,
  "reading": {
    "meter": {
      "id": "d428ec93-533d-4f2f-b72c-9f9a29d3cbae",
      "name": "Run hours",
      "kind": "hours",
      "unit": "hr",
      "flag_multiple": 2,
      "recent_confirmed": [
        {
          "id": "f0aff1f9-a884-4346-9931-f058ac3638f3",
          "value": 1000,
          "at": "2026-12-26T12:14:54.633Z",
          "adjustment": 0,
          "reset": false
        }
      ]
    },
    "last": {
      "value": 1000,
      "at": "2026-12-26T12:14:54.633Z"
    },
    "changed": false
  }
}
```

The other states, **only the keys whose value differs from the waiting view of the same proposal**:

Confirmed, inside Undo (to the person who confirmed):

```json
{
  "rows": [
    {
      "field": "meter_id",
      "base": null,
      "now": null,
      "proposed": {
        "value": "d428ec93-533d-4f2f-b72c-9f9a29d3cbae",
        "names": [
          "Run hours"
        ]
      },
      "changed_since": null,
      "saved": {
        "value": "d428ec93-533d-4f2f-b72c-9f9a29d3cbae",
        "names": [
          "Run hours"
        ]
      },
      "outcome": "unchanged"
    },
    {
      "field": "value",
      "base": null,
      "now": null,
      "proposed": {
        "value": 1004,
        "names": []
      },
      "changed_since": null,
      "saved": {
        "value": 1004,
        "names": []
      },
      "outcome": "unchanged"
    },
    {
      "field": "recorded_at",
      "base": null,
      "now": null,
      "proposed": {
        "value": "2026-12-26T12:14:54.633Z",
        "names": []
      },
      "changed_since": null,
      "saved": {
        "value": "2026-12-26T12:14:54.633Z",
        "names": []
      },
      "outcome": "unchanged"
    }
  ],
  "state": "confirmed",
  "decided": {
    "by_name": "Tess Sample",
    "at": "2026-12-26T12:15:05.634Z"
  },
  "undo_until": "2026-12-26T12:15:16.634Z"
}
```

Confirmed:

```json
{
  "rows": [
    {
      "field": "meter_id",
      "base": null,
      "now": null,
      "proposed": {
        "value": "d428ec93-533d-4f2f-b72c-9f9a29d3cbae",
        "names": [
          "Run hours"
        ]
      },
      "changed_since": null,
      "saved": {
        "value": "d428ec93-533d-4f2f-b72c-9f9a29d3cbae",
        "names": [
          "Run hours"
        ]
      },
      "outcome": "unchanged"
    },
    {
      "field": "value",
      "base": null,
      "now": null,
      "proposed": {
        "value": 1004,
        "names": []
      },
      "changed_since": null,
      "saved": {
        "value": 1004,
        "names": []
      },
      "outcome": "unchanged"
    },
    {
      "field": "recorded_at",
      "base": null,
      "now": null,
      "proposed": {
        "value": "2026-12-26T12:14:54.633Z",
        "names": []
      },
      "changed_since": null,
      "saved": {
        "value": "2026-12-26T12:14:54.633Z",
        "names": []
      },
      "outcome": "unchanged"
    }
  ],
  "state": "confirmed",
  "final": true,
  "decided": {
    "by_name": "Tess Sample",
    "at": "2026-12-26T12:15:05.634Z"
  },
  "seen": {
    "history": 88
  },
  "reading": {
    "meter": {
      "id": "d428ec93-533d-4f2f-b72c-9f9a29d3cbae",
      "name": "Run hours",
      "kind": "hours",
      "unit": "hr",
      "flag_multiple": 2,
      "recent_confirmed": [
        {
          "id": "f0aff1f9-a884-4346-9931-f058ac3638f3",
          "value": 1000,
          "at": "2026-12-26T12:14:54.633Z",
          "adjustment": 0,
          "reset": false
        },
        {
          "id": "bd71fe93-cba1-41e3-8f8c-5c2ce2429012",
          "value": 1004,
          "at": "2026-12-26T12:14:54.633Z",
          "adjustment": 0,
          "reset": false
        }
      ]
    },
    "last": {
      "value": 1000,
      "at": "2026-12-26T12:14:54.633Z"
    },
    "changed": false
  }
}
```

Returned (`role_refused`: the person lost the role inside Undo):

```json
{
  "returned_as": "role_refused"
}
```

Closed (`retired`):

```json
{
  "record": {
    "id": "b69ba15c-899b-431b-ab65-1c16cadc16eb",
    "code": "AST-0002",
    "title": "Sample Pump P-8",
    "status": "retired",
    "target": "asset"
  },
  "state": "closed",
  "final": true,
  "decided": {
    "by_name": "Tess Sample",
    "at": "2026-12-26T12:16:00.639Z"
  },
  "closed_as": "retired"
}
```

### A comment (#1473)

Queue row, waiting (`AgentProposalQueueRow`):

```json
{
  "id": "a85c8a6e-d8e1-4920-a658-30253a02cabe",
  "kind": "comment",
  "record": {
    "id": "930fcd80-28ef-4d0f-9262-f01b7a420a7b",
    "code": "WO-0001",
    "title": "Belt slips on start"
  },
  "place_name": null,
  "fields": [
    "comment"
  ],
  "agent": {
    "id": "43749783-d11d-4173-a11a-4aabaa09001c",
    "name": "Plant Copilot",
    "kind": "agent"
  },
  "created_at": "2026-12-26T12:14:56.365Z"
}
```

View, waiting (`AgentProposalView`, whole):

```json
{
  "id": "a85c8a6e-d8e1-4920-a658-30253a02cabe",
  "kind": "comment",
  "site_id": "eb28542a-844c-45e8-9275-69e59d5aac5a",
  "agent": {
    "id": "43749783-d11d-4173-a11a-4aabaa09001c",
    "name": "Plant Copilot",
    "kind": "agent",
    "acting_role": "Technician",
    "acting_company": false,
    "site_code": "S1",
    "key_ending": "6G3Y",
    "key_revoked_at": null,
    "read_only": null,
    "key_off": null
  },
  "record": {
    "id": "930fcd80-28ef-4d0f-9262-f01b7a420a7b",
    "code": "WO-0001",
    "title": "Belt slips on start",
    "status": "approved",
    "target": "work_order"
  },
  "place": null,
  "rows": [
    {
      "field": "comment",
      "base": null,
      "now": null,
      "proposed": {
        "value": "Same fault as last week. @Dana Sample please look",
        "names": []
      },
      "changed_since": null,
      "saved": null,
      "outcome": null
    }
  ],
  "reason": "The run log shows the same fault twice",
  "sources": [],
  "cited": false,
  "created_at": "2026-12-26T12:14:56.365Z",
  "may_decide": true,
  "needs": {
    "roles": [
      "Technician",
      "Team lead",
      "Planner",
      "Storekeeper",
      "Supervisor",
      "Manager",
      "Admin"
    ],
    "site_code": "S1"
  },
  "waits_for": {
    "names": [
      "Ada Admin",
      "Dana Sample",
      "Tess Sample"
    ],
    "more": 0
  },
  "state": "waiting",
  "final": false,
  "decided": null,
  "undo_until": null,
  "reject_reason": null,
  "closed_as": null,
  "seen": {},
  "urgency": null,
  "comment": {
    "mentions": [
      {
        "kind": "person",
        "id": "95b5076f-2a31-428e-8959-c432ff48579a",
        "label": "Dana Sample",
        "at": 25
      }
    ],
    "now_mentions": null,
    "tells": [
      "Dana Sample"
    ],
    "confirm_until": null
  }
}
```

The other states, **only the keys whose value differs from the waiting view of the same proposal**:

Confirmed, inside Undo (to the person who confirmed):

```json
{
  "rows": [
    {
      "field": "comment",
      "base": null,
      "now": null,
      "proposed": {
        "value": "Same fault as last week. @Dana Sample please look",
        "names": []
      },
      "changed_since": null,
      "saved": {
        "value": "Same fault as last week. @Dana Sample please look",
        "names": []
      },
      "outcome": "unchanged"
    }
  ],
  "state": "confirmed",
  "decided": {
    "by_name": "Tess Sample",
    "at": "2026-12-26T12:15:27.636Z"
  },
  "undo_until": "2026-12-26T12:15:38.636Z"
}
```

Confirmed:

```json
{
  "rows": [
    {
      "field": "comment",
      "base": null,
      "now": null,
      "proposed": {
        "value": "Same fault as last week. @Dana Sample please look",
        "names": []
      },
      "changed_since": null,
      "saved": {
        "value": "Same fault as last week. @Dana Sample please look",
        "names": []
      },
      "outcome": "unchanged"
    }
  ],
  "state": "confirmed",
  "final": true,
  "decided": {
    "by_name": "Tess Sample",
    "at": "2026-12-26T12:15:27.636Z"
  }
}
```

Returned (`role_refused`: the person lost the role inside Undo):

```json
{
  "returned_as": "role_refused"
}
```

Rejected:

```json
{
  "id": "684a43f3-0bc9-4bac-97f8-1c6d3f1b7e3c",
  "rows": [
    {
      "field": "comment",
      "base": null,
      "now": null,
      "proposed": {
        "value": "Not this one",
        "names": []
      },
      "changed_since": null,
      "saved": null,
      "outcome": null
    }
  ],
  "created_at": "2026-12-26T12:14:57.666Z",
  "state": "rejected",
  "final": true,
  "decided": {
    "by_name": "Tess Sample",
    "at": "2026-12-26T12:16:00.639Z"
  },
  "reject_reason": "Already known",
  "comment": {
    "mentions": [],
    "now_mentions": null,
    "tells": [],
    "confirm_until": null
  }
}
```

A new comment has no closed state.

### A comment edit (#1473)

Queue row, waiting (`AgentProposalQueueRow`):

```json
{
  "id": "017d57ed-919c-4c86-957b-62857b4791a9",
  "kind": "comment_edit",
  "record": {
    "id": "930fcd80-28ef-4d0f-9262-f01b7a420a7b",
    "code": "WO-0001",
    "title": "Belt slips on start"
  },
  "place_name": null,
  "fields": [
    "comment"
  ],
  "agent": {
    "id": "43749783-d11d-4173-a11a-4aabaa09001c",
    "name": "Plant Copilot",
    "kind": "agent"
  },
  "created_at": "2026-12-26T12:14:56.815Z"
}
```

View, waiting (`AgentProposalView`, whole):

```json
{
  "id": "017d57ed-919c-4c86-957b-62857b4791a9",
  "kind": "comment_edit",
  "site_id": "eb28542a-844c-45e8-9275-69e59d5aac5a",
  "agent": {
    "id": "43749783-d11d-4173-a11a-4aabaa09001c",
    "name": "Plant Copilot",
    "kind": "agent",
    "acting_role": "Technician",
    "acting_company": false,
    "site_code": "S1",
    "key_ending": "6G3Y",
    "key_revoked_at": null,
    "read_only": null,
    "key_off": null
  },
  "record": {
    "id": "930fcd80-28ef-4d0f-9262-f01b7a420a7b",
    "code": "WO-0001",
    "title": "Belt slips on start",
    "status": "approved",
    "target": "work_order"
  },
  "place": null,
  "rows": [
    {
      "field": "comment",
      "base": {
        "value": "First words, better",
        "names": []
      },
      "now": {
        "value": "First words, better",
        "names": []
      },
      "proposed": {
        "value": "Same fault as last week. @Dana Sample please look",
        "names": []
      },
      "changed_since": null,
      "saved": null,
      "outcome": null
    }
  ],
  "reason": "The run log shows the same fault twice",
  "sources": [],
  "cited": false,
  "created_at": "2026-12-26T12:14:56.815Z",
  "may_decide": true,
  "needs": {
    "roles": [
      "Technician",
      "Team lead",
      "Planner",
      "Storekeeper",
      "Supervisor",
      "Manager",
      "Admin"
    ],
    "site_code": "S1"
  },
  "waits_for": {
    "names": [
      "Ada Admin",
      "Dana Sample",
      "Tess Sample"
    ],
    "more": 0
  },
  "state": "waiting",
  "final": false,
  "decided": null,
  "undo_until": null,
  "reject_reason": null,
  "closed_as": null,
  "seen": {
    "comment": 2
  },
  "urgency": null,
  "comment": {
    "mentions": [
      {
        "kind": "person",
        "id": "95b5076f-2a31-428e-8959-c432ff48579a",
        "label": "Dana Sample",
        "at": 25
      }
    ],
    "now_mentions": [],
    "tells": [
      "Dana Sample"
    ],
    "confirm_until": "2026-12-26T12:29:55.662Z"
  }
}
```

The other states, **only the keys whose value differs from the waiting view of the same proposal**:

Confirmed, inside Undo (to the person who confirmed):

```json
{
  "rows": [
    {
      "field": "comment",
      "base": {
        "value": "First words, better",
        "names": []
      },
      "now": {
        "value": "First words, better",
        "names": []
      },
      "proposed": {
        "value": "Same fault as last week. @Dana Sample please look",
        "names": []
      },
      "changed_since": null,
      "saved": {
        "value": "Same fault as last week. @Dana Sample please look",
        "names": []
      },
      "outcome": "unchanged"
    }
  ],
  "state": "confirmed",
  "decided": {
    "by_name": "Tess Sample",
    "at": "2026-12-26T12:15:49.638Z"
  },
  "undo_until": "2026-12-26T12:16:00.638Z"
}
```

Confirmed:

```json
{
  "rows": [
    {
      "field": "comment",
      "base": null,
      "now": null,
      "proposed": {
        "value": "Same fault as last week. @Dana Sample please look",
        "names": []
      },
      "changed_since": null,
      "saved": {
        "value": "Same fault as last week. @Dana Sample please look",
        "names": []
      },
      "outcome": "unchanged"
    }
  ],
  "state": "confirmed",
  "final": true,
  "decided": {
    "by_name": "Tess Sample",
    "at": "2026-12-26T12:15:49.638Z"
  },
  "seen": {
    "comment": 3
  },
  "comment": {
    "mentions": [
      {
        "kind": "person",
        "id": "95b5076f-2a31-428e-8959-c432ff48579a",
        "label": "Dana Sample",
        "at": 25
      }
    ],
    "now_mentions": null,
    "tells": [
      "Dana Sample"
    ],
    "confirm_until": "2026-12-26T12:29:55.662Z"
  }
}
```

Returned (`role_refused`: the person lost the role inside Undo):

```json
{
  "returned_as": "role_refused"
}
```

Closed (`comment_withdrawn`):

```json
{
  "rows": [],
  "state": "closed",
  "final": true,
  "decided": {
    "by_name": "Plant Copilot",
    "at": "2026-12-26T12:16:00.639Z"
  },
  "closed_as": "comment_withdrawn",
  "seen": {
    "comment": 4
  },
  "comment": {
    "mentions": [],
    "now_mentions": null,
    "tells": [],
    "confirm_until": "2026-12-26T12:29:55.662Z"
  }
}
```

The queue row is the same after a return, and there is none inside Undo or once decided.

### What the program reads back (`mine`, and the 202 answer's `proposal`)

`AgentOwnProposal`, `packages/session/src/agent-proposals.ts:621`. Inside an Undo it still reads `waiting`, and a return isn't told to it. `comment_id` is the edited comment, or once confirmed the new one; it is absent on every other kind. **(#1473)**

A comment, waiting:

```json
{
  "id": "a85c8a6e-d8e1-4920-a658-30253a02cabe",
  "kind": "comment",
  "site_id": "eb28542a-844c-45e8-9275-69e59d5aac5a",
  "target": "work_order",
  "record": {
    "id": "930fcd80-28ef-4d0f-9262-f01b7a420a7b",
    "code": "WO-0001"
  },
  "work_order_id": "930fcd80-28ef-4d0f-9262-f01b7a420a7b",
  "work_order_code": "WO-0001",
  "comment_id": null,
  "state": "waiting",
  "created_at": "2026-12-26T12:14:56.365Z",
  "reason": "The run log shows the same fault twice",
  "sources": [],
  "fields": [
    {
      "field": "comment",
      "proposed": "Same fault as last week. @Dana Sample please look",
      "saved": null,
      "outcome": null
    }
  ],
  "urgency": null,
  "decided": null,
  "reject_reason": null,
  "closed_reason": null
}
```

Confirmed (keys that differ): 

```json
{
  "comment_id": "a85c8a6e-d8e1-4920-a658-30253a02cabe",
  "state": "confirmed",
  "fields": [
    {
      "field": "comment",
      "proposed": "Same fault as last week. @Dana Sample please look",
      "saved": "Same fault as last week. @Dana Sample please look",
      "outcome": "unchanged"
    }
  ],
  "decided": {
    "by_name": "Tess Sample",
    "at": "2026-12-26T12:15:27.636Z"
  }
}
```

A closed edit:

```json
{
  "id": "69b6f33f-8184-4eba-ace4-f381342b0630",
  "kind": "comment_edit",
  "site_id": "eb28542a-844c-45e8-9275-69e59d5aac5a",
  "target": "work_order",
  "record": {
    "id": "930fcd80-28ef-4d0f-9262-f01b7a420a7b",
    "code": "WO-0001"
  },
  "work_order_id": "930fcd80-28ef-4d0f-9262-f01b7a420a7b",
  "work_order_code": "WO-0001",
  "comment_id": "cb82c663-2556-42c4-a5ff-18f03af73575",
  "state": "closed",
  "created_at": "2026-12-26T12:14:57.479Z",
  "reason": "The run log shows the same fault twice",
  "sources": [],
  "fields": [
    {
      "field": "comment",
      "proposed": "Again",
      "saved": null,
      "outcome": null
    }
  ],
  "urgency": null,
  "decided": {
    "by_name": "Plant Copilot",
    "at": "2026-12-26T12:16:00.639Z"
  },
  "reject_reason": null,
  "closed_reason": "The comment was withdrawn, so this edit can’t be confirmed. Nothing changed."
}
```

### Written at once under a grant (200)

A reading, a new comment **(#1473)**, and a withdrawal **(#1473)** (`fields` and `under_grants` are empty: it needs no grant):

```json
[
  {
    "written": {
      "target": "asset",
      "record_id": "c055259a-3a81-418f-bfc7-f8a63021a54a",
      "work_order_id": null,
      "code": "AST-0001",
      "fields": [
        "meter_id",
        "value",
        "recorded_at"
      ],
      "under_grants": [
        "recordMeterReading"
      ],
      "reading": {
        "id": "f0aff1f9-a884-4346-9931-f058ac3638f3",
        "meter_id": "d428ec93-533d-4f2f-b72c-9f9a29d3cbae",
        "flag": null
      }
    }
  },
  {
    "written": {
      "target": "work_order",
      "record_id": "930fcd80-28ef-4d0f-9262-f01b7a420a7b",
      "work_order_id": "930fcd80-28ef-4d0f-9262-f01b7a420a7b",
      "code": "WO-0001",
      "fields": [
        "comment"
      ],
      "under_grants": [
        "commentOnWorkOrders"
      ],
      "comment": {
        "id": "cb82c663-2556-42c4-a5ff-18f03af73575",
        "withdrawn": false
      }
    }
  },
  {
    "written": {
      "target": "work_order",
      "record_id": "930fcd80-28ef-4d0f-9262-f01b7a420a7b",
      "work_order_id": "930fcd80-28ef-4d0f-9262-f01b7a420a7b",
      "code": "WO-0001",
      "fields": [],
      "under_grants": [],
      "comment": {
        "id": "cb82c663-2556-42c4-a5ff-18f03af73575",
        "withdrawn": true
      }
    }
  }
]
```

An edit's answer is the new comment's shape, with the comment's own ID. **(#1473)**

## 4. Calls

### A program's (API key)

| Call | Body | 202 / 200 | Refusals (generated API reference) |
|---|---|---|---|
| `POST /api/sites/:siteId/meters/:id/readings` `apps/server/src/app.ts:2466` | `value`, `recorded_at`, `reason`, `sources?` | `{proposal}` / `{written}` | 400: `reason_required`, `meter_input_invalid`, `source_refused`, `request_id_required`, `request_id_invalid`; 403: `not_yet_for_agents`, `role_refused`, `agent_read_only`, `person_only`, `grant_ended`; 404: `not_found`; 409: `asset_retired`, `request_id_reused`; 415: `unsupported_media_type` |
| `POST /api/work-orders/:id/comments` **(#1473)** `apps/server/src/app.ts:2481` | `body`, `mentions?`, `reason`, `sources?` | `{proposal}` / `{written}` | 400: `reason_required`, `comment_input_invalid`, `source_refused`, `request_id_required`, `request_id_invalid`; 403: `not_yet_for_agents`, `role_refused`, `agent_read_only`, `person_only`, `grant_ended`; 404: `not_found`; 409: `mention_refused`, `request_id_reused`; 415: `unsupported_media_type` |
| `PATCH /api/work-orders/:id/comments/:commentId` **(#1473)** | the same | `{proposal}` / `{written}` | 400: `reason_required`, `comment_input_invalid`, `source_refused`, `request_id_required`, `request_id_invalid`; 403: `not_yet_for_agents`, `role_refused`, `agent_read_only`, `person_only`, `comment_not_author`, `grant_ended`; 404: `not_found`; 409: `mention_refused`, `comment_edit_window`, `comment_withdrawn`, `request_id_reused`; 415: `unsupported_media_type` |
| `POST /api/work-orders/:id/comments/:commentId/withdraw` **(#1473)** `apps/server/src/app.ts:2509` | empty | – / `{written}` | 400: `request_id_required`, `request_id_invalid`; 403: `role_refused`, `agent_read_only`, `comment_not_author`; 404: `not_found`; 409: `comment_withdrawn`, `request_id_reused`; 415: `unsupported_media_type` |
| `GET /api/agent-proposals/mine` `apps/server/src/app.ts:2739` | `before`, `limit` or `cursor` | 200 `{proposals, next}` | 400: `bad_request`, `page_limit_invalid`, `cursor_invalid`, `cursor_expired`; 403: `role_refused` |

Any call: 401 `key_refused`, `person_access_ended`; 429 `too_many_requests`; 500 `internal_error`. Every error to a key is `{error, message}` (`apps/server/src/key-errors.ts:60`). A person's session on the three comment calls gets 404: a person uses `/api/comments`. **(#1473)** The unknown body key, an author, an ID, a requester flag or a photo is `comment_input_invalid` (`apps/server/src/agent-comments.ts:52`). **(#1473)**

**Request IDs** (`apps/server/src/key-requests.ts:20`, `apps/server/src/key-requests.ts:110`): `X-Hum-Request-Id` on every write, 1 to 128 printable ASCII characters with no space; kept 24 hours; it belongs to the program, not the key.
- none: 400 `request_id_required`; malformed: 400 `request_id_invalid`.
- the same ID and request again: the first answer, byte for byte, and nothing is written. The answer is saved in the write's own transaction.
- the same ID with another method, path or body (key order and spacing don't count): 409 `request_id_reused`.
- a repeat is judged again first: 404 `not_found`, 403 `role_refused`, `agent_read_only`, or `grant_ended` when the first answer was `written` under a grant since removed. A repeated 202 stays a proposal whatever grant came later.
- 200, 201, 202, 400, 409 and 422 are kept; 401, 403, 404, 429 and 5xx are judged afresh.

**MCP tools** (`apps/server/src/mcp.ts:558`, `apps/server/src/mcp.ts:590`): `propose_meter_reading` (#1472); `propose_work_order_comment`, `propose_work_order_comment_edit`, `withdraw_work_order_comment` **(#1473)**. Each makes the call above. Its `call_id` argument is the request ID. The text result is the API's own JSON, `isError` for a refusal. Only the withdrawal has `destructiveHint: true`. `list_my_proposals` is `mine`, `list_comments` gives `mentionable`.

### A person's (session; a key gets 403 `person_only`, except the reads of one record or proposal)

| Call | Body | Answer |
|---|---|---|
| `GET /api/sites/:siteId/agent-proposals` `apps/server/src/app.ts:2754` | – | `{proposals: AgentProposalQueueRow[]}`, oldest first |
| `GET /api/agent-proposals/:id` `apps/server/src/app.ts:2765` | – | `{proposal, earlier}` |
| `GET /api/{work-orders,assets,locations,requests}/:id/agent-proposals` | – | `{proposals: AgentProposalView[]}`; a comment is on its work order, a reading on its meter's asset |
| `POST /api/agent-proposals/:id/confirm` `apps/server/src/app.ts:2794` | `seen` (the view's), `edits?` (`{value}` for a reading, `{comment}` for a new comment **(#1473)**), `mentions?` with an edited new comment **(#1473)** | `{proposal}` in its Undo |
| `POST /api/agent-proposals/:id/reject` | `reason` | `{proposal}` in its Undo |
| `POST /api/agent-proposals/:id/undo` | – | `{proposal}`, waiting again; an edit whose 15 minutes passed meanwhile answers closed **(#1473)** |
| `POST /api/agent-proposals/:id/undo-hold` | `{hold: boolean}` | `{left_ms, held}` |

Refusals and statuses, `apps/server/src/app.ts:666`: 400 `bad_request`, `invalid`, `meter_input_invalid`, `comment_input_invalid` **(#1473)**; 401 `signed_out`, `session_ended`; 403 `role_refused`, `person_only`, `comment_not_author` **(#1473)**; 404 `not_found`; 409 `already_decided` (with `state`, `decided`, and `closed_as` when it closed **(#1473)**), `proposal_changed` (with `proposal`), `asset_retired` (with `proposal`), `undo_too_late`, `undo_unavailable`, `mention_refused` **(#1473)**, and `comment_withdrawn` / `comment_edit_window` with the closed `proposal` **(#1473)**.

- A new comment confirmed as it is takes no `mentions` (400 `bad_request`) and keeps the program's. With `edits.comment` and no `mentions`, nobody is mentioned: `@Name` alone tells no one. An edit takes no `edits`, `mentions` or `choices` (400). **(#1473)**
- An edit's confirm must **reach** Hum inside the 15 minutes, by the database's clock. Undo may then run past them and the edit still saves. **(#1473)**
- `undo` on an edit that closed is `undo_unavailable`, not `undo_too_late`. **(#1473)**

A confirm on a proposal that had already closed:

```json
{
  "error": "already_decided",
  "state": "closed",
  "decided": {
    "by_name": "Plant Copilot",
    "at": "2026-12-26T12:16:00.639Z"
  },
  "closed_as": "comment_withdrawn"
}
```

## 5. `X-Hum-Agent-Writes`

- A person's client sends `x-hum-agent-writes: meter_reading,comment,comment_edit`: comma-separated kinds, spaces allowed, unknown names ignored (`packages/session/src/agent-proposals.ts:105`). The web sends its whole list on every call (`apps/web/src/api-call.ts:96`). A key's calls read every kind and need no header (`apps/server/src/app.ts:1038`).
- A kind not named is left out of: the queue, the record's proposals, `earlier`, the `Agent proposals` row and count of Waiting for you, and Last activity; `GET /api/agent-proposals/:id` answers 404. A grant shows on the agent's page and in counts when at least one of its kinds is named, so either comment kind shows `commentOnWorkOrders` (`packages/session/src/agent-proposals.ts:121`). **(#1473)**
- The queue and the count go by each kind on its own. Last activity shows a comment written at once to a client that names `comment`. **(#1473)**
- Without `meter_reading`, a reading's `source` reads `sensor` instead of `api` (#1472).

**#1525.** The phone sends no such header today, so it gets no later kind. To show them it must:
1. send the header on every call, with exactly the kinds its build can draw;
2. parse with `@hum/session` (`parseAgentProposalQueue`, `parseAgentProposalDetail`, `parseRecordProposals`): these refuse a whole answer over one kind they don't know, which is why the header exists;
3. draw `reading`; draw `comment`: `mentions`, `now_mentions`, `tells`, `confirm_until`;
4. on a confirm send `seen` as given, and `mentions` beside an edited comment;
5. handle `closed_as`, `returned_as`, and the two 409s that carry a closed `proposal`.

It already gets the saved records by sync, with no header:

| | Program | Confirmer |
|---|---|---|
| `meter_reading` (`apps/server/src/sync/pms.ts:47`) | `program_name`; `source: "sensor"`, `stored_source: "api"` | not sent |
| `comment` **(#1473)** (`apps/server/src/comments.ts:197`) | `program_name`, `program_kind`; `author_name` = `Agent Plant Copilot` for an older app | on its version: `confirmed: {by_name, edited}` |

## 6. For #1474: adding a status move

A confirmed move should be the **person's** write, as `change` and `priority` are, and a granted one the program's. Decide the kind's name (below `status_move`) and its grant.

1. **Migration**, a new number after 0173. Drop and make again, **in full**: `agent_proposal_kind_check` (all 11 kinds above and the new one), `agent_grant_action_check` (all 7 and the new one, if it has its own), and `agent_proposal_closed_as_check` (all 10) only if it adds a reason. Copy the lists from `packages/db/migrations/0173_work_order_comments_from_keys.sql:9`, `packages/db/migrations/0173_work_order_comments_from_keys.sql:15`, `packages/db/migrations/0173_work_order_comments_from_keys.sql:21`, not from 0172: the last file to run wins. No new column is needed, but **add a check that ties the kind to its `work_order_id` and to no other record**, as 0172 and 0173 each did: `agent_proposal_work_order` has no branch for a later kind, so its CASE is null there and a CHECK accepts null. `agent_proposal_meter` and `agent_proposal_comment` already refuse a meter or comment on it.
2. **Session, kinds** (`packages/session/src/agent-proposals.ts`): `AgentProposalKind` and `agentProposalKinds` (`packages/session/src/agent-proposals.ts:74`); `laterWrites` with its grant (`packages/session/src/agent-proposals.ts:94`), which gives the header its new name; `proposalTarget` defaults to `work_order`; `proposalFieldsOf` (`packages/session/src/agent-proposals.ts:254`) with a new `status` field list, the `AgentProposalField` union and `FIELD_LABELS`; `proposalActions` (`packages/session/src/agent-proposals.ts:760`), which decides who may confirm; `proposalHeading`-style words near `packages/session/src/agent-proposals.ts:960`; the parser's per-kind parts.
3. **Session, grant** (`packages/session/src/agent-grants.ts`): `GRANT_ACTIONS`, `grantNeeds` if it is only part of a Role table row, `KINDS` (`packages/session/src/agent-grants.ts:80`), `GRANT_GROUPS` (`packages/session/src/agent-grants.ts:119`), `agentRowLabel`, and the two switches of on and off words (`packages/session/src/agent-grants.ts:630` and the one after it).
4. **Server, propose**: a `ProposeCall` member (`apps/server/src/agent-proposals.ts:1372`), a case in `propose` (`apps/server/src/agent-proposals.ts:4099`), and its refusals in `TargetError` (`apps/server/src/agent-proposals.ts:1404`). Follow `proposeComment`: `lockAgent`, the record's lock, `dryRun`, `checkSources`, `liveGrants`, then `underGrant` or `insertProposal`, all in `writeOnce` so the answer is saved with the write. Since #1624 `writeOnce` runs the write a second time when it raises `agent_proposal_wrong_site`: everything the first run did is rolled back, so keep every change inside its transaction.
5. **Server, decide**: `confirmableSql` (`apps/server/src/agent-proposals.ts:510`) and its two callers' lists, the queue's (`apps/server/src/agent-proposals.ts:4134`) and `ConfirmSites` in `apps/server/src/notification-inbox.ts:691`; a case in `confirm` (`apps/server/src/agent-proposals.ts:4286`); a line in `finalize` (`apps/server/src/agent-proposals.ts:3997`) before the fall-through, which treats every other work order kind as fields; `viewOf` for the row it shows.
6. **Routes**: `ROUTE_RULES` (`apps/server/src/permissions.ts:428`), `WRITES_ALLOWED` (`apps/server/src/agent-policy.ts:57`), `app.ts` statuses if a code is new, `MESSAGES` in `key-errors.ts`, and a tool in `mcp.ts`. A person's own `/start`, `/complete` and `/hold` must stay as they are for a session.
7. **API reference**: `PROPOSALS` (`scripts/api-docs.mjs:122`) and words in `scripts/api-docs/words.mjs`, `docs/api-changelog.md`, then `node scripts/api-docs.mjs`.
8. **Web**: `agent-proposals-model.ts`, `agent-proposals-copy.ts`, `ProposalBlock.tsx` for the row; `agent-grants-model.ts` for the switch. `agentWrites` reaches the header by itself.
9. **Last activity**: a direct `work_order` write already shows; add `status` to its field names in `apps/server/src/agent-activity.ts:63`.

## 7. Full export and restore

True for a comment today. What #1474 and #1525 have to keep, and what #1475 can say.

- **Nothing to register.** `agent_proposal`, `comment`, `comment_version` and `audit_entry` were already exported whole, so a new column of theirs goes out by itself. A new **table** needs an entry in `EXPORT_RECORDS` or `LEFT_OUT` (`apps/server/src/full-export-records.ts:35`, `apps/server/src/full-export-records.ts:255`), and a column whose name looks like a credential goes in `NOT_CREDENTIALS` or stays out. `agent_proposal.agent_key_id` is an id and is exported. `api_request`, with its kept answers, never is.
- **Who wrote it.** `comment.created_by` and `comment_version.author_name` are the program's. Its kind is in `agent`.
- **Who confirmed it.** The `agent_proposal` whose `id` is the version's `id`: `decided_by`, and `edited` in `decision.outcomes` when the person changed the words. No such proposal means a grant (`audit_entry.grant_actions`) or a withdrawal (neither).
- **#1474.** A confirmed move is the person's write, so the package names the program only by the proposal's `work_order_id` and the shared transaction. `sync_txid` alone isn't enough after a restore: match `hum_sync_era(sync_seq)` too, as the trail does. Its export test should join only what is in the package.
- **A closed edit** that had been confirmed loses `decided_by`, `decision` and `confirm_reached_at` on its row. Who confirmed it is then only in the audit trail.
- **Undoing an import (#1478).** `hum_undone_link` runs on `agent_proposal` and `comment`, but reads only asset and location links, so a comment on a work order passes. A new kind that names an asset or location is guarded by it and must be counted in `DEPENDENTS` (`apps/server/src/import-undo.ts`).
- **Restore.** `pg_dump` and `pg_restore` into an empty database load every row and check of 0173. Its functions run only as triggers, which `pg_restore` makes after the rows, so none runs with the empty `search_path` of a load. A new CHECK or generated column must not call a function by bare name, or it will. After the new `sync_epoch` id a confirm still inside Undo saves once with its first stamp, and the 15 minutes still count from `comment.created_at`.
- **#1475.** There is no restore screen yet. A client keeps working after a restore, but a request ID sent before it may be new to the restored database, so a repeat can propose again.
- **#1525.** A phone that sees a new `sync_epoch` downloads again; a program's comment comes back with the same `program_name`, `program_kind` and `confirmed`.

## 8. How the audit names the grant or the confirmer

- **Grant.** `underGrant` (`apps/server/src/agent-proposals.ts:1563`) sets `hum.grant_actions` for its savepoint; the trigger stores it on every entry written there as `audit_entry.grant_actions`. The trail turns it into `Under grant: …` (`apps/server/src/audit.ts:3348`), the CSV into its own row, Last activity finds direct writes by it. Nothing to add for a new kind but its label.
- **Confirmer, when the program is the author** (readings, and comments **(#1473)**): the one `confirmed_by` case (`apps/server/src/audit.ts:988`) finds the proposal whose ID is the record's own; shown as `Confirmed by` or `Edited and confirmed by` (`apps/server/src/audit.ts:1861`).
- **Confirmer, when the person is the author** (create, change, priority, assets, locations, triage, and so #1474): the entry is the person's, and `proposed_by` (`apps/server/src/audit.ts:982`) names the program, matched on the transaction **and** `hum_sync_era` (0185). It needs the proposal's `work_order_id` and its save in the same transaction as the move. **Don't add `work_order` to `confirmed_by`**, or one entry would name a person twice.
- One entry never has both a grant and a confirmer: a grant is read when the program calls, a confirm only acts on a proposal, and a proposal stays one whatever grant comes later.
