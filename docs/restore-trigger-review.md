# Restore trigger review

This list covers all 1,029 user triggers on 187 public tables through migration 0279. It uses the names from PostgreSQL, grouped by table. The 12 exported tables without user triggers are `fixed_reading_event`, `machine_event_repeat`, `machine_heartbeat`, `machine_heartbeat_sent`, `mail_delivery`, `notification`, `notification_item`, `pm_interval_look`, `restore_off`, `webhook_delivery`, `webhook_try` and `work_order_approval_told`.

## Safety boundary

Restore accepts an entire installation from a trusted source. File verification detects damage. It cannot prove who authorized historical permissions, approvals or balances. A deliberately altered package could change access lists or misstate business facts. Only use a package whose origin the operator trusts.

The loader keeps primary keys, unique indexes, CHECK constraints and generated columns. It validates foreign keys after loading. The two insert guards for shift patterns and asset type definitions stay enabled because they only validate the incoming row. It rechecks selected enduring relationships after migration. The table below explains what remains unchecked and why repeating the live operation would be wrong. Live triggers are back on before handoff. No attempt is made to replay the original actors, recompute all derived values or reconcile the stock and financial ledgers.

## Common rules

- **Record** covers `hum_record_stamp`, `hum_record_audit`, `hum_record_no_delete` and `hum_record_no_truncate`. Reissuing stamps and audits would change the original versions, times and authors. Replay never deletes or truncates records.
- **Append** covers `hum_add_only_stamp`, `hum_add_only_no_change` and `hum_add_only_no_truncate`. Keep the original stamp. No prior fact is edited or removed by a user. Restore substitutes withheld bytes and settles interrupted work separately.
- Other audit and version triggers would duplicate the exported history. Hooks reacting to a change of ownership, membership, status or settings would process a change that already happened.

## Upload functions (0180)

There are no new triggers. The private `restore_staging.upload` and `upload_part` tables are outside `public`. Never replay them. Reapplying 0180 leaves an existing store untouched. The public functions for entering, starting, checking, appending, stopping, claiming, reading and sweeping uploads run with a fixed search path. The app can call these functions but cannot open the staging schema.

The private helpers `room`, `closed`, `enter`, `ended`, `answer`, `piece` and `read` check space, coordinate first run and serve parts. Only the owner calls `finish` in the restore transaction or `release` outside it. The sweep leaves a claim alone. After success other browsers can have expired status rows for a day, with no parts.

## Updated functions

0169 adds `hum_undone_link` on `agent_proposal`, `approval_rule`, `asset`, `asset_downtime`, `asset_event`, `asset_part`, `comment`, `document`, `equipment_flag`, `location`, `meter`, `part_movement`, `pm`, `pm_ai_draft`, `request`, `work_order` and `work_order_checkpoint`. Each guard checks a new link under lock. Existing links may predate removal. Keep those links and the `undone_at` of assets and locations during replay. After handoff the guards refuse new links to removed or hidden records. 0258 adds the same guard on `stop_observation`. 0262 adds it on both for the component a stop names, as `hum_undone_component`.

0171 adds no trigger. It replaces `hum_undone_link` so a location an undone import kept is refused too, and adds `location.undone_at`, `import_batch.sources`, and `kind` and `origins` on `import_batch_row`. Keep all four as stored.

0172 adds the meter to `hum_a_agent_proposal_rules`. 0173 adds `hum_agent_proposal_comment` on `agent_proposal` and `hum_comment_program_scope` on `comment`, and lets `hum_a_comment_version_rules` save a program's edit that a person confirmed in time. They stamp the confirm and refuse a late one, so replaying them would change when a person confirmed. The loader checks what must still hold: a proposal's meter is on its asset and site, a `comment_edit` names a comment by that program on that work order, and a program's comments are on work orders only. After handoff an edit that came back open can be confirmed only within its comment's 15 minutes.

0195 fixes the search path for the close-out, time category and PM checkpoint validators at `public, pg_temp`. CHECKs stay on and resolve helpers in the new public schema.

0176 changes only how `hum_location_tree` and `hum_asset_code` find the next code. Keep the original codes and rebuild both lookup indexes. 0185 makes `hum_record_event`, `hum_work_order_time_rules` and `hum_request_rules` distinguish a new write from a restored one with the same transaction ID. Do not emit events, replay timer decisions or approve requests again. After handoff `hum_sync_era(seq)` groups rows by the greatest boundary strictly below their sequence.

0177, 0186 and 0197 add approvals. Their triggers stamp who was asked, copy the work as it was decided on and move the approval when someone decides, so replaying them would decide again. The loader checks what must still hold: an approval, its rule and its work order are at one site, a decided state has its matching decision, a start and an earlier rejection are on the same work order. `work_order_approval_asked_order` continues after the highest `asked_order`. 0210 lets `hum_a_agent_proposal_rules` set the request a confirm made, once. The loader checks that request is at the proposal’s site. 0182 and 0213 bring people in by import, with nothing to replay.

0191, 0214 and 0225 bring in PMs and meters by import (#1484). Their three triggers read the audit trail to hold an imported PM to its approved safety texts. Replay keeps the texts, approvals, issued copies, switch state and audit entries as stored, so a switch-on or work order that already happened is not judged again. After handoff the same checks answer from the restored audit trail.

0227 adds `hum_undone_work_order` to the 35 tables that could then refer to a work order, 0256 adds it to `work_order_part_fill`, 0257 to `checklist_finding_response` and 0258 to `stop_observation`, which makes 38. Restore keeps links that existed before Undo. Once the site is live the guard refuses new links to hidden orders. 0231 allows a later import to bring back the same cancelled order. 0260 adds no trigger. It changes the function behind `hum_a_checklist_finding_response_rules`, so no later answer takes over from a reason. Keep the answers as stored, also a link that took over before 0260. 0265 adds it to `temporary_fix_record`, which makes 39. 0261 adds `pm_coverage_exception`, with the `hum_undone_link` guard of 0169. Keep each reason and withdrawal as stored, also on a machine that has since been removed.

0267 adds `hum_planner_work_time` on `work_order`. It writes nothing and refuses nothing: it holds a week, or the people on work under way, until the write commits, so that filling an opening can't miss it (#1705). Nobody plans during a restore, so skip it. After handoff it holds for new writes.

0245 adds two triggers on `work_order_closeout` for the failed component. `hum_b_work_order_closeout_component` keeps a component asset at the close-out's own site, and `hum_undone_link` refuses one an undone import removed. Replay keeps the component and its words as recorded, since the asset may have moved or been removed since. The loader doesn't check the asset's site again. The CHECK on the component's shape stays on. After handoff both guards judge new writes.

0262 adds `hum_b_stop_answers` and `hum_b_stop_component` on `asset_downtime` and `stop_observation`. The first stamps an answer with the person writing it, so replaying it would name the restore. Keep each stop's reason, words, failure, component and `answered` as stored. The CHECKs on their shape stay on. The loader doesn't check the component's site again, as for a close-out. After handoff both judge new writes.

0267 adds `hum_planner_work_time` on `work_order`. It only holds locks while live work changes, so that filling an opening judges people's time as it stands. Replay writes nothing it guards. After handoff it runs for every change.

0277 adds `stop_answer`, with the `hum_undone_link` guard of 0169, which keeps each answer under the report it was given under, and `hum_stop_first_answers` on `asset_downtime`, which copies a new stop's own answers there. Replaying that one would add each of them twice. Keep the answers, their stamps and the stop's own columns as stored. An older package without `stop_answer` goes through 0277 itself, which attributes what its history proves. It also changes the function behind `hum_b_stop_answers`. After handoff a stop can take back a stamp Hum kept for it, and nobody else's.

0279 adds no trigger. Keep `failed_correction_version` with the stop and preserve its audit history. Older stops leave it null.

0278 adds no trigger. Keep `failed_evidence` as stored: its revisions are `sync_seq` values, which a restore keeps. The CHECK on its shape stays on.

0259 adds machine feeds, and `hum_undone_link` on `machine_signal` and `machine_mapping`. Keep a signal's or a mapping's link to equipment that was removed since. After handoff the guard refuses new ones.

0263 adds `machine_period`, `machine_heartbeat` and `machine_heartbeat_sent`. Keep each as stored: with the last, a heartbeat sent again after a restore still shows nothing new. 0270 adds no trigger. It changes how long a heartbeat is remembered. When a feed was on, and a mapping approved, is read from the audit trail, and a restore's own entry there ends both at the time the backup was made. So nothing after the backup is covered, or read, until an Admin turns the feed on again.

After the last migration the loader holds open work from before approvals as an upgrade does (`holdRestoredWork`), with live triggers on and in quiet mode.

## After a restore (0200)

There are no new triggers. The loader fills `restore_off` as the owner. The app can read it and settle an open row, and row security stops anything else. `hum_close_restored_list` runs with a fixed search path and only sets `closed_at` on the receipt it is given the ID of.

## Webhooks (0183, 0194, 0196, 0206 and 0233)

`webhook_secret`, `webhook_event` and `webhook_command` aren't exported. A webhook comes back off, with no address or secret, and a delivery that was still to go reads as skipped by the restore. The loader checks what the triggers would have: a webhook's account is in the same organisation, acts for nobody, belongs to that webhook alone when it was made for it, and has no key or grant. An event that has a delivery gets a `webhook_event` row with no subscribers, so nothing offers it to a webhook again. No event loaded from a package registers the `webhooks` reader. The first new event does. Whether an automation rule asked for a delivery, and which runs did (`by_rule`, `rule_runs`), isn’t exported either. For one with no try written down, the settling step finds those runs again: the ones of its event whose `did` still says they called that webhook. It may have been sent just before the export, whatever its state says. So the webhook worker, which knows it by its event’s epoch, corrects them to `restore`, never to a reason that says it wasn’t called. That tells nobody and sends nothing.

## By table

| Table | Trigger names or common rules | Replay decision |
| --- | --- | --- |
| `agent` | Record, `hum_a_agent_read_only_rules`, `hum_a_agent_rules` | Person, staff principal and login separation are checked. The original switch actor cannot be reconstructed. Restore makes an agent with a live key read-only. |
| `agent_grant` | Record, `hum_a_agent_grant_rules`, `hum_a_not_webhook_account` | One organisation and the agent and site foreign keys bind scope. The original grantor is historical. Keys are revoked and writes disabled. |
| `agent_key` | Record, `hum_a_agent_key_rules`, `hum_a_not_webhook_account` | The agent and organisation must match. Old revocations must survive, so the start-active rule cannot run. All keys are unusable. |
| `agent_proposal` | Record, `hum_a_agent_proposal_rules`, `hum_agent_proposal_comment` | Key, agent, work-order site, meter and comment must agree. Past choices need no new author or initial state, and keep `confirm_reached_at`. Pending choices reopen for human review with no decision or confirm time. |
| `approval_rule` | Record, `hum_a_approval_rule_site` | Keep the rule, its position and `site.approval_rules_on`. Recheck location and asset site and the single organisation for all people. The fixed-site update guard has no previous row to compare. |
| `asset` | Record, `hum_a_asset_rules`, `hum_asset_nameplate_ai`, `hum_asset_tree_check`, `hum_b_asset_main_photo`, `hum_b_asset_place`, `hum_c_asset_code`, `hum_c_asset_criticality` | Check site, location, parent and acyclicity. Keep codes, nameplate results, photos and scores. An asset may since have retired or its fields changed. No new scoring or AI call runs. |
| `asset_downtime` | Record, `hum_a_asset_downtime_rules`, `hum_b_stop_answers`, `hum_b_stop_component`, `hum_stop_first_answers`, `hum_undone_component` | These facts describe earlier stops, with or without a work order (0258). A work order that was linked, unlinked or has gone, or an asset since retired, would fail the live checks. No new downtime is started. |
| `asset_event` | Append, `hum_a_asset_event_site` | These facts describe earlier equipment links. Requiring a live original target would lose history. No new downtime is started. |
| `asset_part` | Record, `hum_a_asset_part_rules` | The compatibility list is data, not a stock transaction. Present sharing or retirement rules could exclude an old pairing. |
| `asset_type` | Record, `hum_a_asset_type_rules` | Keep the insert guard for field shapes and default PMs. Archive, starter and field removal rules compare successive edits. No edit takes place. |
| `asset_type_part` | Record, `hum_a_asset_type_part_rules` | The compatibility list is data, not a stock transaction. Present sharing or retirement rules could exclude an old pairing. |
| `audit_entry` | Append, `hum_audit_context`, `hum_audit_organisation`, `hum_record_event` | Keep the original actor, source and source ID. Replay disables the deferred event trigger from 0164. Its function turns selected live changes into events. The migration step sets transaction-local quiet mode, so `hum_is_quiet()` also suppresses events during forward migration and settlement. The restore entry is outside the trigger’s record kinds. Set fresh Admin and person context for it after migrations, with no named source or device. |
| `audit_export` | Record | Only the common rules apply. |
| `auth_session` | Record | Sessions are excluded. No original token or session is installed. |
| `automation_rule` | Record, `hum_a_automation_rule_site` | Keep the rule as it was left. The single organisation covers its author. The fixed-site update guard has no previous row to compare. Its `state_seq` is at or below the new `base_seq`, so it reads as off until an Admin switches it on. |
| `automation_rule_draft_decision` | Record | Only the common rules apply. |
| `automation_rule_run` | Record | Only the common rules apply. |
| `backlog_insight_dismissal` | Record | Only the common rules apply. |
| `backlog_view` | Record, `hum_a_backlog_view_rules` | Personal views and dismissals keep their owner. No interactive actor edits them or gains underlying report access here. |
| `chart_insight_dismissal` | Record, `hum_a_report_rules` | Personal views and dismissals keep their owner. No interactive actor edits them or gains underlying report access here. |
| `checklist_finding_response` | Append, `hum_a_checklist_finding_response_rules`, `hum_undone_work_order`, `hum_checklist_finding_response_audit` | An answer can predate the end of the linked work, or its cancellation and the next answer. Keep every answer, its step, author and audit. The rules would refuse the ones that were superseded. No answer is judged again. |
| `checklist_result` | Append, `hum_a_checklist_result_rules`, `hum_checklist_result_audit` | Answers and signatures can predate closure or a changed checklist. Preserve their authors and audits. No new signature, completion or result is issued. |
| `checklist_signoff` | Append, `hum_a_checklist_signoff_rules`, `hum_checklist_signoff_audit` | Answers and signatures can predate closure or a changed checklist. Preserve their authors and audits. No new signature, completion or result is issued. |
| `checklist_step` | Record, `hum_a_checklist_step_rules`, `hum_b_checklist_step_checkpoint`, `hum_b_checklist_step_pm_origin` | A signed, frozen or removed step can be valid history. Keep its checkpoint and PM origin references. No step is added to a live order by a user. |
| `checklist_template` | Record, `hum_a_checklist_template_rules` | A signed, frozen or removed step can be valid history. Keep its checkpoint and PM origin references. No step is added to a live order by a user. |
| `checkpoint_result` | Append, `hum_a_checkpoint_result_rules`, `hum_checkpoint_result_audit` | Answers and signatures can predate closure or a changed checklist. Preserve their authors and audits. No new signature, completion or result is issued. |
| `closeout_ai_field` | Append, `hum_a_closeout_ai_field_rules`, `hum_closeout_ai_field_audit` | Draft attribution and confirmation are historical. Restore cancels interrupted drafting. It never adopts AI output or confirms a close-out. |
| `closeout_draft` | Record, `hum_a_closeout_draft_rules` | Draft attribution and confirmation are historical. Restore cancels interrupted drafting. It never adopts AI output or confirms a close-out. |
| `comment` | Append, `hum_a_comment_rules`, `hum_comment_audit`, `hum_comment_has_post`, `hum_comment_program_scope` | Keep the stored thread and revisions, including withdrawals. No new post, editor, delivery or edit window is created. |
| `comment_version` | Append, `hum_a_comment_version_rules`, `hum_comment_version_audit` | Keep the stored thread and revisions, including withdrawals. No new post, editor, delivery or edit window is created. |
| `document` | Record, `hum_a_document_rules`, `hum_b_document_retitled`, `hum_document_main_photo_gone`, `hum_z_pm_version` | The owner may have been removed or the order locked. Preserve archive, version, title, note and photo references. Avoid issuing PM revisions again. |
| `document_note` | Record, `hum_a_document_note_rules` | The owner may have been removed or the order locked. Preserve archive, version, title, note and photo references. Avoid issuing PM revisions again. |
| `document_part` | Record, `hum_a_document_part_rules` | Replay checks ownership, part boundaries, size and hashes. An already verified or archived upload must accept its original parts. |
| `document_version` | Record, `hum_a_document_version_rules`, `hum_b_document_version_replaces`, `hum_z_document_version_copy_issues`, `hum_z_document_version_issues`, `hum_z_document_version_settles`, `hum_zz_pm_version` | Check document scope and file integrity. Keep approvals, issuance, settlement, copies and PM history as recorded. Current upload limits and live approval rights can differ. |
| `equipment_flag` | Record, `hum_a_equipment_flag_rules` | A handled or withdrawn flag is historical. The photo is decoded and stored again under its own ID with the base64 CHECK. No fresh flag is raised. |
| `equipment_flag_photo` | Record, `hum_a_equipment_flag_photo_fixed` | A handled or withdrawn flag is historical. The photo is decoded and stored again under its own ID with the base64 CHECK. No fresh flag is raised. |
| `fixed_reading_approval` | Record, `hum_a_fixed_reading_approval_rules` | Preserve the reviewed configuration and history. Every approval is revoked during restore along with its dedicated credential. |
| `fixed_reading_event` | Durable receipt | Preserve the signed event identity and the recorded reading reference so a re-approved device cannot replay that event. |
| `first_week_list` | Record, `hum_a_first_week_list_rules` | Keep the skipped steps, whether it is hidden or was seen finished, and every first occurrence as the package has them. The rules compare successive edits and check the person who makes one. The steps CHECK stays on, and one organisation and the site and person foreign keys bind the row. An install that had no list gets none. |
| `home_default` | Record, `hum_a_home_default_rules` | Keep saved views, audience and preferences. They do not themselves authorize reading records. Current ownership and open-report tests apply when editing. |
| `home_filter` | Record, `hum_a_home_filter_rules` | Keep saved views, audience and preferences. They do not themselves authorize reading records. Current ownership and open-report tests apply when editing. |
| `home_layout` | Record, `hum_a_home_layout_rules` | Keep saved views, audience and preferences. They do not themselves authorize reading records. Current ownership and open-report tests apply when editing. |
| `home_layout_name` | Record, `hum_a_home_layout_name_rules` | Keep saved views, audience and preferences. They do not themselves authorize reading records. Current ownership and open-report tests apply when editing. |
| `home_pin` | Record, `hum_a_home_pin_rules` | Keep saved views, audience and preferences. They do not themselves authorize reading records. Current ownership and open-report tests apply when editing. |
| `home_start_choice` | Record, `hum_a_home_start_choice_rules` | Keep saved views, audience and preferences. They do not themselves authorize reading records. Current ownership and open-report tests apply when editing. |
| `home_starting_layout` | Record, `hum_a_home_starting_layout_rules` | Keep saved views, audience and preferences. They do not themselves authorize reading records. Current ownership and open-report tests apply when editing. |
| `hum_event` | `hum_event_seen`, `hum_event_to_readers`, `hum_reading_confirmed`, `hum_webhook_subscribers` | Keep `rules_on` and `facts` as stored. Rechecking a confirmed reading against later decisions could suppress its event or replace its original meter details. The package’s readers aren’t restored, and this install’s own come back only after settlement, so no loaded event waits for one. Mark old events dispatched without queuing deliveries. |
| `import_proposal_set` | Append | Keep the original answer and digests. Restore never asks a provider to answer again. |
| `import_proposal_decision` | Append, `hum_import_proposal_decision_audit` | Keep the recorded decision, person and row count. The original audit entry returns with it. |
| `import_matches` | Record | Keep each saved mapping and its version without applying it to a file. |
| `import_batch_missing` | Append | Preserve the source ID and visibility recorded when a refresh found a record absent. |
| `import_batch_refresh` | Append | Keep the earlier values and editing history alongside the batch and its `continues` links. Restore does not undo a refresh. |
| `import_batch_kept` | Append | Preserve the original author, stamp, batch, site, record and reason. A later import can change the asset without changing this history. |
| `import_person` | Record | Keep the waiting email and rate of someone not invited yet, under their person’s ID. No login, invitation or labour rate is made. |
| `import_batch` | Record | Preserve `undone_at` and `undone_by` together.  Keep every column from 0166, including site and number, kind, file name, headers, mapping, identifier, digest, versions, stamps and deletion state, and `sources` from 0171. The digest identifies a preview. It grants no access. The original audit source refers to this ID. |
| `import_batch_row` | Append | Keep all IDs, site, position, rows, source ID, name, result, reason, parent, location, record ID, failed cells, stamps, and `kind` and `origins` from 0171. Validate the batch and site together. A historical target need no longer be live. Never rerun the import. |
| `label_print` | Record, `hum_a_label_print_rules` | The row records a past print. No label job is submitted. |
| `labour_rate` | Append, `hum_a_labour_rate_not_agent`, `hum_a_labour_rate_rules`, `hum_labour_rate_audit` | Keep the original rate, effective date and audit. Applying current actor and backdating restrictions would rule out past entries. No new labour is booked. |
| `location` | Record, `hum_a_location_tree`, `hum_b_location_holds_assets`, `hum_b_location_renamed` | The loader checks parent site and loops, including removed locations. Occupancy, rename and removal gates apply to transitions, not to an existing historical link. |
| `login` | Record, `hum_a_login_kind_rules`, `hum_a_login_not_agent` | Check live Admin eligibility, guest roles and agent exclusion. No prior password or invitation works. Login kind is never edited by the replay. |
| `machine_event` | Append | Keep each event as it came in, with its result. No event is judged again. |
| `machine_feed` | Record, `hum_a_machine_feed_rules` | A new feed must start in testing, so the rule would refuse one that had moved on. Check that its integration is an integration in the site's organisation. A feed that was on comes back `restored`, and an Admin turns it on again. |
| `machine_mapping` | Append, `hum_undone_link` | Keep every mapping a signal has had, also to equipment removed since. |
| `machine_period` | Append | Keep what each sender said of a period. It covers nothing after the backup. |
| `machine_signal` | Record, `hum_a_machine_signal_rules`, `hum_undone_link` | The rule compares successive edits, and no edit takes place. Keep the mapping and which one an Admin approved. |
| `media` | Record, `hum_a_media_rules`, `hum_b_media_peaks_rules`, `hum_media_main_photo_gone` | The reader checks digests and part boundaries. The loader checks ownership, file size and purge state. Preserve historical limits, locked owners, peaks and main-photo choices. Do not verify uploads again. |
| `media_part` | Record, `hum_a_media_part_rules` | The reader checks digests and part boundaries. The loader checks ownership, file size and purge state. Preserve historical limits, locked owners, peaks and main-photo choices. Do not verify uploads again. |
| `meter` | Record, `hum_meter_place` | Keep meter placement, units, order links, readings and decisions as recorded, including on retired assets. Replay creates no reading and does not revisit a decision. |
| `meter_decision` | Append, `meter_fact_audit` | Keep meter placement, units, order links, readings and decisions as recorded, including on retired assets. Replay creates no reading and does not revisit a decision. |
| `meter_reading` | Append, `hum_meter_reading_work_order`, `meter_fact_audit` | Keep meter placement, units, order links, readings and decisions as recorded, including on retired assets. Replay creates no reading and does not revisit a decision. |
| `organisation` | Record, `hum_a_organisation_scope` | Enforce one live organisation and self-scope. The ID is supplied, not generated again. |
| `part` | Record, `hum_a_part_rules` | Codes, scope and vendor links are historical and may predate deactivation. No live sourcing or code assignment occurs. |
| `part_bin` | Record, `hum_a_part_bin_rules`, `hum_b_part_bin_count_flag` | Keep stored placement and count flags. Reapplying live bin choices could reject a closed storeroom. No stock movement is requested here. |
| `part_bin_count` | Record, `hum_a_part_bin_count_rules` | Keep count assignments, results and reversals with their audit. A completed count is not a new assignment or an open count. |
| `part_bin_count_movement` | Append | Only the common rules apply. |
| `part_bin_count_reversal` | Append, `hum_a_part_bin_count_reversal_rules`, `hum_part_bin_count_reversal_audit` | Keep count assignments, results and reversals with their audit. A completed count is not a new assignment or an open count. |
| `part_issue_hole` | Record, `hum_a_part_issue_hole_rules` | Preserve existing ledger facts and amounts. Reposting costs, openings, serial movements or issues would double count. No ledger reconciliation is inferred. |
| `part_movement` | Record, `hum_a_part_movement_rules`, `hum_z_serial_spare_stock_movement` | Preserve existing ledger facts and amounts. Reposting costs, openings, serial movements or issues would double count. No ledger reconciliation is inferred. |
| `part_opening_balance` | Record, `hum_a_part_opening_balance_rules` | Preserve existing ledger facts and amounts. Reposting costs, openings, serial movements or issues would double count. No ledger reconciliation is inferred. |
| `part_site_cost` | Record, `hum_a_part_site_cost_rules` | Preserve existing ledger facts and amounts. Reposting costs, openings, serial movements or issues would double count. No ledger reconciliation is inferred. |
| `part_stock_alert` | Record | Only the common rules apply. |
| `part_stock_target` | Record, `hum_a_part_stock_target_scope` | Keep stored placement and count flags. Reapplying live bin choices could reject a closed storeroom. No stock movement is requested here. |
| `part_transfer` | Record, `hum_a_part_transfer_rules`, `hum_a_part_transfer_serials_fixed` | Keep transfer sites, serial selections and status. The receiving site may already have posted receipt. Do not run either leg again. |
| `part_transfer_site` | Record, `hum_a_part_transfer_site_rules` | Keep transfer sites, serial selections and status. The receiving site may already have posted receipt. Do not run either leg again. |
| `part_vendor` | Record, `hum_a_part_vendor_rules` | Codes, scope and vendor links are historical and may predate deactivation. No live sourcing or code assignment occurs. |
| `person` | Record, `hum_a_person_guest_rules`, `hum_z_end_report_runs`, `hum_z_pause_report_schedules` | Reject live guest memberships and guest company roles. This is not a membership change. Historical access changes already affected runs and schedules. Pending runs stop and due schedules pause. |
| `person_insight_setting` | Record | Only the common rules apply. |
| `person_notification_setting` | Record, `person_notification_setting_rules` | Stored preferences do not send anything. Current role eligibility can differ from when the person chose them. |
| `planner_week` | Record, `hum_a_planner_week_rules`, `hum_planner_week_event` | The recorded lock, baseline and events are restored together. Recomputing against today's week would change the baseline or duplicate changes. |
| `planner_week_baseline` | Append, `hum_a_planner_week_baseline_fill` | The recorded lock, baseline and events are restored together. Recomputing against today's week would change the baseline or duplicate changes. |
| `planner_week_change` | Append | The recorded lock, baseline and events are restored together. Recomputing against today's week would change the baseline or duplicate changes. |
| `planner_week_event` | Append | The recorded lock, baseline and events are restored together. Recomputing against today's week would change the baseline or duplicate changes. |
| `pm` | Record, `hum_a_pm_code`, `hum_a_pm_import_state`, `hum_a_pm_meter`, `hum_a_pm_route_rules`, `hum_b_pm_part_links_rules`, `hum_b_pm_switch`, `hum_c_pm_procedures_approved`, `hum_z_pm_version` | Check site, asset and basic schedule and grid validity. Restore the existing code, meter, route, planned parts, switch state and versions. Do not import or switch the plan again. Live scheduling continues. |
| `pm_ai_draft` | Record, `hum_a_pm_ai_draft_rules` | These are saved advice and decisions. A historic decision need not satisfy a new draft's initial state. No generation or acceptance runs during replay. |
| `pm_ai_field` | Append, `hum_a_pm_ai_field_rules`, `hum_pm_ai_field_audit` | These are saved advice and decisions. A historic decision need not satisfy a new draft's initial state. No generation or acceptance runs during replay. |
| `pm_compliance_view` | Record, `hum_a_pm_compliance_view_rules` | Personal views and dismissals keep their owner. No interactive actor edits them or gains underlying report access here. |
| `pm_coverage_exception` | Record, `hum_a_pm_coverage_exception_rules`, `hum_undone_link` | A withdrawn reason, or one on a machine since retired or removed, is valid history. Keep its author, machine and audit. No exception is made or withdrawn. |
| `pm_cycle_outcome` | Append, `hum_a_pm_outcome_switch`, `pm_cycle_outcome_audit` | Keep recorded outcomes and audit. Do not change switch state again for an already recorded cycle. |
| `pm_interval_proposal` | Record, `hum_a_pm_interval_proposal_rules` | These are saved advice and decisions. A historic decision need not satisfy a new draft's initial state. No generation or acceptance runs during replay. |
| `pm_procedure` | Record, `hum_a_pm_procedure_rules`, `hum_z_pm_version` | A procedure can point at a superseded approval. Preserve its reference and recorded versions without creating another PM revision. |
| `pm_version` | Append | Only the common rules apply. |
| `purchase_allocated_order` | Record, `hum_a_purchase_allocated_order_code` | Orders and requests may already be approved or closed. Keep their codes, terms, job links and history without starting a new approval or allocating a number. |
| `purchase_authority` | Record | Only the common rules apply. |
| `purchase_balance_closure` | Record, `purchase_balance_closure_immutable` | These guards prevent rewriting a posted resolution or receipt. Replay inserts each original once and posts no inventory. |
| `purchase_held_amendment` | Record | Only the common rules apply. |
| `purchase_held_return` | Record, `purchase_held_return_immutable` | These guards prevent rewriting a posted resolution or receipt. Replay inserts each original once and posts no inventory. |
| `purchase_history` | Record, `hum_a_purchase_history_keep` | Orders and requests may already be approved or closed. Keep their codes, terms, job links and history without starting a new approval or allocating a number. |
| `purchase_order` | Record, `hum_a_purchase_order_code`, `hum_a_purchase_order_keep` | Orders and requests may already be approved or closed. Keep their codes, terms, job links and history without starting a new approval or allocating a number. |
| `purchase_order_allocation` | Record | Only the common rules apply. |
| `purchase_order_allocation_job` | Record | Only the common rules apply. |
| `purchase_receipt` | Record, `purchase_receipt_immutable` | These guards prevent rewriting a posted resolution or receipt. Replay inserts each original once and posts no inventory. |
| `purchase_request` | Record, `hum_a_purchase_request_code`, `hum_a_purchase_request_keep` | Orders and requests may already be approved or closed. Keep their codes, terms, job links and history without starting a new approval or allocating a number. |
| `purchase_request_job` | Record, `hum_a_purchase_request_job_keep` | Orders and requests may already be approved or closed. Keep their codes, terms, job links and history without starting a new approval or allocating a number. |
| `purchase_service_date` | Record | Only the common rules apply. |
| `purchase_terms` | Record, `hum_a_purchase_terms_keep` | Orders and requests may already be approved or closed. Keep their codes, terms, job links and history without starting a new approval or allocating a number. |
| `report` | Record, `hum_a_report_rules`, `hum_report_transfer_revision`, `hum_z_end_report_runs`, `hum_z_end_trashed_report_runs`, `hum_z_pause_report_schedules` | Ownership and definitions are snapshot data. No interactive transfer, new revision or deletion occurs. Interrupted runs stop and schedule senders are checked. |
| `report_audience` | Record, `hum_a_report_sharing_rules`, `hum_z_end_report_runs` | The original owner's authorization cannot be reenacted. Preserve access lists, including historical scope. They are effective data, so their provenance must be trusted. No transfer or new share notification runs. |
| `report_block` | Record, `hum_a_report_sharing_rules`, `hum_z_end_report_runs` | The original owner's authorization cannot be reenacted. Preserve access lists, including historical scope. They are effective data, so their provenance must be trusted. No transfer or new share notification runs. |
| `report_delivery` | Record, `hum_a_report_delivery_rules` | Delivery records stay historical. No outbound queue or retry is recreated. |
| `report_draft` | Record, `hum_a_report_rules` | Ownership and definitions are snapshot data. No interactive transfer, new revision or deletion occurs. Interrupted runs stop and schedule senders are checked. |
| `report_export` | Record, `hum_a_report_export_rules` | Match export person and site to the run. A completed run need not be in its starting state, and its handover may now be closed. Cancel work still running without invalidating completed files. |
| `report_folder` | Record, `hum_a_report_rules` | Ownership and definitions are snapshot data. No interactive transfer, new revision or deletion occurs. Interrupted runs stop and schedule senders are checked. |
| `report_folder_share` | Record, `hum_a_report_folder_share_rules` | The original owner's authorization cannot be reenacted. Preserve access lists, including historical scope. They are effective data, so their provenance must be trusted. No transfer or new share notification runs. |
| `report_formula` | Record, `hum_a_report_rules` | Ownership and definitions are snapshot data. No interactive transfer, new revision or deletion occurs. Interrupted runs stop and schedule senders are checked. |
| `report_grant` | Record, `hum_a_report_grant_rules`, `hum_z_end_report_runs` | The original owner's authorization cannot be reenacted. Preserve access lists, including historical scope. They are effective data, so their provenance must be trusted. No transfer or new share notification runs. |
| `report_handover` | Record, `hum_a_report_rules`, `hum_b_report_handover_rules` | Keep final and draft commentary and decisions. Requiring an open report and undecided lines would lose completed handovers. No delivery runs. |
| `report_handover_line` | Record, `hum_a_report_rules`, `hum_b_report_handover_line_rules` | Keep final and draft commentary and decisions. Requiring an open report and undecided lines would lose completed handovers. No delivery runs. |
| `report_library_entry` | Record, `hum_a_report_rules` | Ownership and definitions are snapshot data. No interactive transfer, new revision or deletion occurs. Interrupted runs stop and schedule senders are checked. |
| `report_overview_view` | Record, `hum_a_report_overview_view_rules` | Personal views and dismissals keep their owner. No interactive actor edits them or gains underlying report access here. |
| `report_run` | Record, `hum_a_report_rules`, `hum_z_end_report_exports` | Match export person and site to the run. A completed run need not be in its starting state, and its handover may now be closed. Cancel work still running without invalidating completed files. |
| `report_schedule` | Record, `hum_a_report_schedule_rules` | Check active sender against report owner. Pause due schedules only. A fresh edit checks the editor, and a later run checks access again. |
| `report_snapshot` | Append, `hum_a_report_rules`, `hum_a_report_snapshot_rules` | Require a published run with matching site, person and report. Preserve the reader list as trusted snapshot permissions. No new capture or grant is made. |
| `report_snapshot_reader` | Record, `hum_a_report_snapshot_reader_rules` | Require a published run with matching site, person and report. Preserve the reader list as trusted snapshot permissions. No new capture or grant is made. |
| `report_template` | Record, `hum_a_report_rules` | Ownership and definitions are snapshot data. No interactive transfer, new revision or deletion occurs. Interrupted runs stop and schedule senders are checked. |
| `report_view` | Record, `hum_a_report_rules` | Ownership and definitions are snapshot data. No interactive transfer, new revision or deletion occurs. Interrupted runs stop and schedule senders are checked. |
| `request` | Record, `hum_a_request_rules`, `hum_b_request_from_staff` | A sent or decided request may outlive its original sender and location. Check asset and location site. Rebuild the link and replace device and address hashes without sending anything. |
| `request_email` | Record | Only the common rules apply. |
| `request_suggestion` | Append | Only the common rules apply. |
| `serial_spare_action` | Record, `hum_a_serial_spare_action_fixed`, `hum_serial_spare_release_posted` | Generated outcomes must match. Keep posted releases, repair costs and original issue links as history. No spare is issued or released again. |
| `serial_spare_repair_cycle` | Record, `hum_a_serial_spare_repair_scope` | Generated outcomes must match. Keep posted releases, repair costs and original issue links as history. No spare is issued or released again. |
| `sign_in_failure` | Append, `hum_sign_in_failure_audit` | Keep original failed attempts without generating another audit event. A locked chosen Admin receives the normal password-change clearance. |
| `site` | Record, `hum_a_site_checks`, `hum_a_site_currency_change` | Check organisation and time zone. There is no currency transition to propagate. |
| `site_ai_setting` | Record | Keep the active mode unless it uses a personal key or agent. Turn those sites off and remember which setup to resume. Clear saved key and agent slots, including unused ones. Local profiles stay without tokens. |
| `site_closeout_setting` | Record, `hum_a_site_closeout_setting_rules`, `hum_b_starter_keys` | Keep stored options, names, historical multipliers and keys. Reapplying starter names or category changes would overwrite labels or duplicate multiplier history. |
| `site_crew` | Record, `hum_a_site_crew_rules`, `hum_b_site_crew_lead_rules`, `hum_z_end_report_runs` | Check shift site and lead membership. Former members may no longer be eligible. Designation alone grants no role. Do not invalidate old report runs as if membership had just changed. |
| `site_guest` | Record, `hum_a_site_guest_rules` | Check guest login and exclusion from staff roles. Keep historical end reasons. No guest is invited or receives credentials. |
| `site_hold_reasons` | Record, `hum_a_site_hold_reasons_rules`, `hum_b_starter_keys` | Keep stored options, names, historical multipliers and keys. Reapplying starter names or category changes would overwrite labels or duplicate multiplier history. |
| `site_labour_setting` | Record, `hum_a_site_labour_setting_rules`, `hum_b_starter_keys`, `hum_z_time_multiplier_history` | Keep stored options, names, historical multipliers and keys. Reapplying starter names or category changes would overwrite labels or duplicate multiplier history. |
| `site_mail_setting` | Record | Only the common rules apply. |
| `site_member` | Record, `hum_a_site_member_not_guest`, `hum_z_end_report_runs`, `hum_z_pause_report_schedules` | Reject live guest memberships and guest company roles. This is not a membership change. Historical access changes already affected runs and schedules. Pending runs stop and due schedules pause. |
| `site_notification_setting` | Record | Only the common rules apply. |
| `site_other_cost_setting` | Record, `hum_a_site_other_cost_setting_rules`, `hum_b_starter_keys` | Keep stored options, names, historical multipliers and keys. Reapplying starter names or category changes would overwrite labels or duplicate multiplier history. |
| `site_priority_setting` | Record | Only the common rules apply. |
| `site_shift` | Record, `hum_a_site_shift_rules` | Keep the insert guard for weekly days and cycle shape. The site and archive state are replayed without an edit. |
| `site_stop_reasons` | Record, `hum_a_site_stop_reasons_rules` | Keep the list, its order and its retired reasons as stored. The rule compares with a previous row, and a restore has none. |
| `site_webhook_setting` | Record | Keep whether private addresses are allowed. Nothing is sent. |
| `stop_answer` | Append, `hum_a_stop_answer_rules`, `hum_b_stop_answers`, `hum_b_stop_component`, `hum_stop_answer_audit`, `hum_undone_component`, `hum_undone_link` | Who gave each answer, when and under which report is fixed evidence. Its asset or component may have been removed since. |
| `stop_observation` | Record, `hum_a_stop_observation_rules`, `hum_b_stop_answers`, `hum_b_stop_component`, `hum_undone_component`, `hum_undone_link`, `hum_undone_work_order` | A second person's account of a stop is fixed evidence. The stop it tells of may have been corrected, and its asset retired, since. |
| `storeroom` | Record, `hum_a_storeroom_rules` | Keep stored placement and count flags. Reapplying live bin choices could reject a closed storeroom. No stock movement is requested here. |
| `storeroom_bin` | Record, `hum_a_storeroom_bin_rules` | Keep stored placement and count flags. Reapplying live bin choices could reject a closed storeroom. No stock movement is requested here. |
| `sync_change` | Append, `hum_sync_change_audit` | Keep original change IDs, results and audit together. Do not apply the change a second time. |
| `sync_conflict` | Record | Only the common rules apply. |
| `sync_era` | `hum_add_only_no_change`, `hum_add_only_no_truncate` | Replay positive, unique boundaries unchanged. No update or truncate is needed. Both sequence resets include the highest boundary. |
| `sync_epoch` | `hum_sync_epoch_base`, `hum_sync_era_end` | This install owns the identity and 0178’s `base_seq`. Neither comes from the ZIP. Both triggers stay enabled ALWAYS. The first records the last sequence issued on the final identity change and refuses concurrent writers. The second appends the boundary. A repeated ID preserves the baseline. |
| `time_category_multiplier` | Append | Only the common rules apply. |
| `time_sheet_export` | Record | Only the common rules apply. |
| `temporary_fix_record` | Append, `hum_a_temporary_fix_record_rules`, `hum_undone_work_order`, `hum_temporary_fix_record_audit` | A statement can predate the end or reopening of either work order. Keep each as said, with its author, time and audit. Whether a fix is outstanding is worked out from these rows and `work_order_event` in `sync_seq` order, so restore both with their own `sync_seq`. |
| `vendor` | Record, `hum_a_vendor_rules` | Codes, scope and vendor links are historical and may predate deactivation. No live sourcing or code assignment occurs. |
| `webhook` | Record, `hum_a_webhook_rules`, `hum_webhook_stop` | The restore switches each one off itself, with its deliveries. Its rules compare successive edits. Its address and secrets are never in a package. |
| `webhook_event` | `hum_webhook_paused` | Not exported. The loader adds a row with no subscribers for each event with a delivery, so there is nobody to skip. |
| `webhook_secret` | Record, `hum_a_webhook_secret_rules` | Not exported. Switching the webhook on issues a new one. |
| `work_order` | Record, `hum_a_a_work_order_route_follow_up`, `hum_a_work_order_pm_stamp`, `hum_a_work_order_readiness`, `hum_a_work_order_rules`, `hum_b_work_order_hold_gate`, `hum_b_work_order_media_gate`, `hum_b_work_order_plan_rules`, `hum_b_work_order_readiness_gate`, `hum_c_work_order_closeout_gate`, `hum_c_work_order_follow_up_rules`, `hum_planner_week_change`, `hum_planner_work_time`, `hum_work_order_estimated_cost_lock`, `hum_work_order_event`, `hum_work_order_pm_procedures`, `hum_z_work_order_closes_guests` | Check asset and location site. Preserve the current status, PM origin, follow-ups, readiness, permits, holds, plan, close-out, costs and old events. No scheduling or status transition occurs, so do not enforce starting status, reissue events or close guest access again. |
| `work_order_approval` | Record, `hum_a_work_order_approval_order_rules`, `hum_a_work_order_approval_rules` | Keep who was asked, in which order, for what match, and how it ended. Check sites, decisions, starts and earlier rejections. Nobody is asked or told again. |
| `work_order_approval_decision` | Append, `hum_a_work_order_approval_decision_rules`, `hum_b_work_order_approval_decided_on`, `hum_work_order_approval_decided` | Keep who decided, when, why and on what. The live guards need a waiting approval and the decider as actor, and would copy today’s work and decide again. |
| `work_order_bin_count_assignment` | Record, `hum_a_bin_count_assignment_scope` | Keep count assignments, results and reversals with their audit. A completed count is not a new assignment or an open count. |
| `work_order_checkpoint` | Record, `hum_a_work_order_checkpoint_rules` | Keep completed checkpoints, snapshots, confirmation and linked parts. A closed order would reject a fresh result. No new completion or parts use occurs. |
| `work_order_closeout` | Record, `hum_a_work_order_closeout_rules`, `hum_b_closeout_snapshot_keys`, `hum_b_work_order_closeout_component`, `hum_b_work_order_closeout_part_assets` | Keep completed checkpoints, snapshots, confirmation, the failed component and linked parts. A closed order would reject a fresh result. No new completion or parts use occurs. |
| `work_order_event` | Append, `hum_event_reason_key`, `hum_held_event_key` | Restore stored reasons and keys unchanged. Do not start a hold or check a historical actor against present permissions. |
| `work_order_hold` | Record, `hum_a_work_order_hold_rules`, `hum_b_hold_snapshot_key` | Restore stored reasons and keys unchanged. Do not start a hold or check a historical actor against present permissions. |
| `work_order_import` | Append, `hum_a_work_order_import_rules` | Keep original dates, people, source and history even if the order has changed since import. |
| `work_order_import_undo` | Append, `hum_a_work_order_import_undo_rules`, `hum_work_order_import_undo_apply` | Keep the batch’s removed and kept IDs. Reapplying Undo would hide orders that later imports brought back. |
| `work_order_other_cost` | Append, `hum_a_work_order_other_cost_rules`, `hum_work_order_other_cost_audit` | Keep booked costs, category, assignment, time and audit, including on closed work. Recalculating at current rates or requiring the original worker would change history. |
| `work_order_part_fill` | Record, `hum_a_part_fill_rules`, `hum_undone_work_order` | Keep each receipt with its two needs and quantity. The reservation rows already hold the result, so filling again would take the hold twice. |
| `work_order_part_pick` | Record, `hum_a_part_pick_rules` | Preserve allocations and issue coverage. Do not pick or reserve twice. Monotonicity compares successive writes and cannot be reconstructed from a single balance. |
| `work_order_part_reservation` | Record, `hum_a_part_reservation_rules`, `hum_b_part_reservation_picked_exclusive`, `hum_c_part_reservation_issue_coverage` | Preserve allocations and issue coverage. Do not pick or reserve twice. Monotonicity compares successive writes and cannot be reconstructed from a single balance. |
| `work_order_time` | Record, `hum_a_work_order_time_rules`, `hum_z_work_order_time_cost` | Keep booked costs, category, assignment, time and audit, including on closed work. Recalculating at current rates or requiring the original worker would change history. |
| `work_order_time_cost` | Append, `hum_a_work_order_time_cost_rules`, `hum_work_order_time_cost_audit` | Keep booked costs, category, assignment, time and audit, including on closed work. Recalculating at current rates or requiring the original worker would change history. |
| `work_sub_type` | Record | Only the common rules apply. |
