# Hum M7 | Company controls and field tools

**V1 Launch 2 · Approved by Ife · 27 December 2026**

A technician moves from North to South. At South, they scan the barcode already on a pump, switch Hum to Spanish and finish the repair with no signal. When the phone reconnects, the supervisor sees one complete record. The technician can no longer open North.

| Release | What the team can do | Evidence required |
| --- | --- | --- |
| 1 · Company controls | Move people between sites, change roles and apply company rules without leaving old access behind. | Show who gains and loses access, keep an incomplete policy from going live, and recover from a sign-in failure. |
| 2 · Field tools | Work in English or Spanish with custom fields, linked jobs and existing barcodes or NFC tags. These ship together. | Prove each feature and repeat the full North-to-South exercise on iPhone and Android with a web supervisor. |

M7 is the product portion of **V1 Launch 2**, after Launch 1 reaches users. Five operational connections move to **V2**. Company identity systems remain in M7. No connection deferred to V2 is needed to pass either release.

## Problem statement

A site transfer can leave someone with keys to the old site or without access to the new one. A policy change can reach the office while a technician is offline. A bilingual crew can end up recording the same measurement in two different fields. And when a worn machine is replaced, the sticker on its housing may outlast it.

The company needs access changes to take effect immediately. The crew needs the work already done to remain accurate, attributable and recoverable.

## Solution

Give a company Admin one view of each person’s access across sites. Let them preview changes, resolve exceptions and stage new sites before opening them. When a technician works offline, keep the job’s original requirements and check current access when the phone reconnects. Let the crew change language without changing the record, follow related work and verify what a scan opens.

## Related requirements

Follow the [V1 scope](hum-v1.md#launch-1-and-launch-2), [glossary](../GLOSSARY.md) and [M6 rules](https://github.com/akinduroifedayo/hum/issues/1419) for behaviour that M7 does not change.

## User stories

1. As a company Admin, I want to test company sign-in and recover from a failed setup so that the company keeps control of its workspace.
2. As a company Admin, I want to move one group at a time and see a person’s roles across every site so that a transfer does not strand a planner.
3. As a returning employee, I want my own work history and my current assignments so that I can resume work without inheriting obsolete permissions.
4. As a site Admin, I want to know why a person can enter my site so that I can explain an unexpected grant or loss.
5. As a company Admin, I want to customise daily permissions without giving away company controls so that someone can issue parts without buying them.
6. As a company Admin, I want to see missing approvers and currency limits before publication so that every affected site can follow the policy.
7. As a site Admin, I want to prepare people and equipment before opening a site so that setup does not start live work.
8. As a Supervisor, I want to see what changed while a crew was offline so that I can distinguish a policy notice from work needing review.
9. As a Planner, I want a waiting approval to survive a staffing change so that a different eligible person can decide it.
10. As a requester, I want to switch languages on a public form without retyping my report so that I can explain the fault clearly.
11. As a technician, I want to switch languages during a repair so that I can keep working without losing photos, notes or queued entries.
12. As a Manager, I want one measurement to have two display names so that both crews contribute to one report.
13. As a Planner, I want to check a requester’s answers before copying them so that I can avoid retyping without claiming an inspection took place.
14. As a Planner, I want duplicate and waiting jobs to stay connected so that I can see the real costs and spot a cancelled prerequisite.
15. As a technician, I want to identify the site and machine before acting on a scan so that I record work against the right asset.
16. As a Manager, I want to transfer a reusable tag and find its history later so that restoring an old machine cannot silently redirect the crew.

## Release scope

### 1. Company controls

#### Sign-in and recovery

Support Microsoft Entra ID, Okta and Google Workspace for company sign-in. Use the same access rules across providers. Self-hosted installs also support LDAP and Active Directory. Record the exact connection method and supported configuration for each combination tested. The sign-in list does not imply that every provider automatically updates staff through SCIM.

Configure single sign-on on the web. Test it before allowing enforcement for managed staff. Once enforced, a previous Hum password cannot bypass company sign-in. Support sign-in on web, iPhone and Android. Keep local staff and contractor guest paths separate.

Designate a local recovery Admin. Record and alert on every emergency use. Keep recovery distinct from ordinary local sign-in. A valid login with no assigned site shows only a no-access message and the company’s access contact. It reveals no site list and grants no default role. Public request links keep their existing rules.

#### Moving people to directory control

Use SCIM, the existing standard in Hum’s spec for automatic staff and site-role changes. A directory group selects people for rollout. A Hum site group selects sites for reporting and access.

1. **Preview a group.** Suggest matches by email. A company Admin can confirm clear matches in bulk. Review former employees and conflicting identities individually. Keep exceptions visible and unlinked while clear matches proceed.
2. **Review the person once.** Show all sites, roles, sources, gains and losses together, even across overlapping groups. If South is missing, explicitly confirm that loss or leave the person on their existing login until the mapping is fixed. Staff outside the rollout keep their current path.
3. **Link to a stable identity.** Keep one person per email address. An email change never transfers history. A different hire presented with a former employee’s email must supply another address or alias. Never transfer old work, queued entries or permissions to the new hire.
4. **Apply current access.** The directory controls managed assignments. A stale local grant cannot keep a site open. An explicit removal takes effect immediately on the server. Absence from a partial update is insufficient evidence of removal. Ordinary site roles update automatically. A new company-wide Admin grant needs confirmation inside Hum by an existing company Admin. Removing that grant does not wait for confirmation.
5. **Handle a return.** The same returning directory identity retains its history and receives only current assignments. This overrides the general restoration of previous roles in Foundation rule 10 for managed staff. Local accounts keep their existing restoration path. An authorised Hum Admin can suspend access immediately with a recorded reason. Directory updates cannot lift a suspension. An authorised Admin lifting it can restore only access the directory currently permits.

**When assignments disagree.** Show both sources to an authorised Admin. Immediately honour an explicit revocation at its stated scope. Hold a disputed new grant until the directory resolves it. Record what took effect and why. For example, if North is revoked and a South role is disputed, North closes now and South waits. An unchallenged East grant remains. A whole-account removal overrides all grants. Withdrawing one source alone does not erase an independent valid grant.

| Change | What the person experiences | What happens to unsent work |
| --- | --- | --- |
| Loses one site | At reconnect, that site becomes inaccessible. Other valid sites remain. | Follow [work order rule 21](hum-v1.md#work-order-rules). Removed-site changes leave the phone with that site’s records and remain in the server record. |
| Entire account suspended or access ended | Online sessions end immediately. Offline devices learn at reconnect. | No upload while access is ended. Retain entries privately on the device. After restoration and sign-in by the same author, apply the existing access and late-entry review rules once. |
| Another person uses the phone | They see their own language and authorised sites. | They cannot read, send or discard the previous person’s queue. |

#### Roles and site groups

An Admin can copy a role, change daily permissions and preview the combined result before saving. Preserve the nine built-in roles and current rules for combining permissions. Only a built-in Admin acting within their authority can exercise company controls. A custom role cannot escalate itself or bypass a locked policy.

Site groups are named sets of sites without a deeper hierarchy. Preview affected people before changing the set. Access follows membership automatically. Removing East withdraws only that group’s grant. A separate, still-valid assignment remains, subject to the directory and local suspension rules.

#### Company policies and new sites

A company Admin can lock required close-out fields, hold reasons, approval rules, the priority table, AI settings and recording retention across sites. Preview the affected sites. Show missing eligible approvers, backups and limits in each site’s currency. Do not convert limits automatically. **Publish to every affected site together or leave the previous policy in force everywhere.**

| Situation | Rule |
| --- | --- |
| Existing job | Keep its original company approval and close-out requirements. Check relevant edits against that same policy. |
| Company policy removed | Keep the original company approval and close-out obligations for existing jobs, including pending decisions and later relevant edits. Online jobs created after removal follow the remaining applicable rules. Offline creation still uses the last synced version. |
| New job created online | Use the company policy effective at creation. |
| New job created offline | Use the last company policy synced to that phone at creation. Check current access at sync. Preserve the work and show the Supervisor any policy differences. |
| Supervisor acknowledges a difference | Show the original rule and what changed. Acknowledgement neither reopens the job nor adds a sign-off. Genuine late entries and required approvals follow their own processes. |
| Access, AI permissions or retention changes | Apply at the effective time, independently of the job’s original requirements. Offline devices learn of access loss on reconnect. |
| Job created without a company approval policy | Keep [M6 site approval rules](hum-v1.md#approval-rules), including their existing timing on edits. |

**Example.** A company lowers its approval threshold from $5,000 to $2,000. A $3,000 job created under the old rule stays below its original limit. Raising its estimate to $6,000 triggers approval. A new $3,000 job falls under the new rule.

If an approver loses access, they immediately lose authority to decide. Keep the approval open at the original limit, notify the eligible backup and alert the site Admin for recorded reassignment if nobody eligible remains. Never approve automatically. Existing emergency and already-started work rules still apply.

**Company-wide automation.** V1 Automation rule 1 assigns this to Launch 2. Carry the existing rule types across sites with their existing permission and safety limits. A rule may act only at an open site and within the author’s current authority. Keep the six listed policy locks distinct from the rules they govern.

**New sites start in setup.** Admins may prepare people, equipment and settings. Keep normal staff access, operational requests, jobs, stock movements, scheduled work and automated actions off. Show outstanding policy gaps and preview what will start. A ready site opens only when an Admin explicitly opens it. Other sites continue operating.

### 2. Field tools

#### English and Spanish

- Translate all Hum-authored screens, validation and error messages, notifications, emails, labels and PDFs. Include Hum-generated reasons and starter entries. Have native speakers check both languages. A renamed starter entry stays as the Admin wrote it.
- Use the site default until a signed-in person chooses a language. Allow switching offline in the middle of a job without losing the open record, unsent values, photos or queue. Remember the preference per person on a shared phone.
- For a public QR request, start in the device’s supported language, otherwise the site default. Offer English and Spanish throughout. Keep the requester’s draft when switching. Use the chosen language for that request’s confirmation and subsequent updates.
- Format dates, numbers and units for the person’s language and region without changing stored values. Keep names, comments and notes as written. A requested AI translation of a note is labelled, with the original one tap away. Voice close-out continues filling fields in the site’s language.

#### Custom fields

A company-level Manager or Admin can add fields to **work orders by work type, requests, parts, locations, vendors, purchase orders and preventive maintenance plans (PMs)**. Use the existing asset-type field kinds and validation. Asset types keep their own fields. A field’s kind becomes fixed once a value exists.

| At this point | Expected result |
| --- | --- |
| Define a field | English and Spanish labels and choices can describe one shared value. Fall back to the original wording when a translation is missing. Free text stays as written. |
| Publish a request form | New fields start internal. Choose public fields explicitly and preview in both languages. Show them after the description. Only visible required fields can prevent public submission. |
| Triage a request | A Planner previews company-defined pairings and chooses which answers to copy. Never infer a pairing from the label or overwrite existing work. Preserve the original request link. A copied answer cannot satisfy a technician sign-off. |
| Generate a job from a PM | Copy the PM’s fields to every work order it generates. |
| Finish a job | A required field that is blank stops Complete. Apply the job’s original company requirements where applicable. |
| Retire a field during a shift | Keep saved values and accept the original offline answer as read-only history on that job, subject to access and late-entry rules. Include it in exports. Never fill a replacement field or require repeat work solely because the field changed. |

Sync values and resolve conflicts per field. Carry the same field through lists, filters, reports, imports, exports, the API, webhooks and automation conditions. A report grouped by a choice must combine answers entered in either language.

#### Work order links

A Planner or Supervisor can link two jobs at the **same site**. Existing follow-ups retain their own rules.

- **Duplicate of.** Show both records and the labour, parts and costs the viewer may see before offering cancellation. If accepted, use “Duplicate of” and the other job’s code as the reason. Labour and parts remain where recorded. Both histories stay reachable and each entry counts once.
- **Holds up / waits on.** Show a warning in Planner’s Week. A cancelled prerequisite keeps the warning visible until a Planner or Supervisor removes or replaces the link. The warning never prevents a status change.
- **Related to.** Make the other job reachable without implying an order of work or changing either status.

#### Extra scan codes

An asset, location or part may have an existing barcode or a near-field communication (NFC) tag alongside its permanent Hum QR label. Ordinary registration rejects an in-use code within a site and identifies its record within the person’s permissions. A code may be reused across sites.

1. **Scan.** Resolve in the current site first. Show the site and record before action. If unmatched, offer an explicit switch only to another accessible site. Explain when an offline phone cannot check another site. Permanent Hum QR links retain their direct destination and existing access checks.
2. **Check device support.** Offer camera scanning on phones without NFC. Identify tags that an iPhone cannot read on the asset page. Keep camera and permanent QR routes available.
3. **Transfer.** A separate online action moves a barcode or NFC tag from a retired asset to its replacement at the same site. Require the site’s permission to retire equipment, held by Manager and Admin by default. Editing assets or printing labels alone is insufficient. Show both machines and require confirmation. Record who moved which code, when and between which assets in both histories. Keep the retired asset read-only. Permanent QR labels cannot move.
4. **Reconnect.** Flag entries made against an old assignment for review on the original record. Never redirect work automatically. Route a late entry for a retired asset to the Supervisor’s review queue. Leave the replacement untouched.
5. **Restore.** Restore the original machine to In storage with a reason. Show where its old tag went and offer a different tag. The transferred tag stays on the replacement. The original QR still opens the original machine. Existing ended PMs, retired children and pending late entries retain their prior state.

## Implementation decisions

These decisions describe what must stay consistent across surfaces. Storage choices and screen designs remain open.

- **Access.** One login spans all authorised sites. Show the source of each effective role. Company roles cover all sites. Enforce the same current boundaries on the web, both phones, the API and agent access, including direct links. A local suspension takes precedence over current grants. Keep a record of changes and confirmations.
- **Records.** Preserve enough information to reconstruct the job’s original rule, the later change and the result of any recheck. Recheck when an estimate rises past a limit or the work type, asset or location enters coverage. If work has started, keep it resumable and record Started before approval as required by M6. Unrelated edits leave approvals standing. Preserve the original author, record and time through a retry.
- **Phones.** Daily work remains available to all relevant roles on both phones. Sign-in setup and the existing heavy configuration tasks stay on the web. Offline capture is a phone commitment. Web users see when they are disconnected.
- **Plans.** On Hum Cloud, Enterprise adds company sign-in, provisioning, custom roles, site groups, company roll-ups and pushed policies. Standard retains the basic cross-site view, nine roles, simple approvals, API, webhooks and agent access. Preserve the field tools for Standard. Self-hosters keep the full free feature set, including directory sign-in. A copied role counts for billing if the source role counted or the role permits logging time, scheduling work or issuing parts.
- **Portability.** Include M7 records, references, settings, histories and saved values in the full company export and restore comparison. Apply the [existing restore rules](hum-v1.md#import-export-and-restore-rules) for credentials, disabled connections and phone resync. Never export passwords, secrets, keys or sessions.

## Acceptance checks

### The two-site acceptance exercise

Run twice with separate jobs, once on iPhone and once on Android. Use the web for the company Admin and Supervisor. Start with a technician at North and two linked jobs at South. Put the same printed barcode on different assets at the two sites. Set a required close-out field at South.

| Step | Action | Pass condition |
| --- | --- | --- |
| 1 | Preview the technician’s move from North to South. Confirm it while the phone is offline. | The preview lists both sites and all role changes. Connected access to North ends. |
| 2 | Reconnect the phone. Try a saved North link, then open South. | North is inaccessible, including via the saved link. South opens with the current role. The audit record explains the move. |
| 3 | Sync South’s jobs, go offline and switch to Spanish. Scan the barcode. | The correct South asset and site appear. The technician can follow the link to the intended job. |
| 4 | Attempt Complete with a blank required field. Enter a value, a note and a photo, then complete the job offline. | The first attempt explains the missing value in Spanish. The second queues the work locally, with every entry intact. |
| 5 | Reconnect, interrupt delivery and retry. Review on the web in English. | The Supervisor sees exactly one completed job, one copy of each entry, the correct author, original text, measurement, photo and link. North remains inaccessible. |

### Release checks

Each row is a separate demonstration. The combined exercise alone cannot establish all these behaviours.

| Check | Demonstration and expected outcome |
| --- | --- |
| C1 · Sign-in | A failed test prevents enforcement. A successful test permits it. The old password fails for managed staff. Local recovery works and produces an alert and audit entry. For each named sign-in option on web, iPhone and Android, demonstrate sign-in, recovery, removal, re-entry with current rights and denial without a site. Check local and guest paths separately. |
| C2 · Rollout | Preview overlapping groups with a missing site, clear matches and a reused email. One person moves once. Confirm a site loss or defer the person. Others proceed. A partial response removes nobody by omission. Revoke North while two mappings dispute a new South grant. Verify both are inaccessible, East remains, the sources are visible to the Admin and a corrected mapping grants South once. A new hire needs an alias or another address. |
| C3 · Authority | Remove a role, request company Admin, suspend the person, update the directory and restore the same identity with fewer sites. No stale access returns. Admin elevation waits for confirmation, removal takes effect immediately, history stays with its author and only a Hum Admin lifts the suspension. Test both loss-of-access cases with unsent work. |
| C4 · Groups and roles | Remove a site from one of two valid grant sources, then remove the last one. Check effective access from each surface. A parts issuer cannot buy or self-promote. Confirm the existing billing classification and plan boundaries. |
| C5 · Publication | Attempt publication with a missing backup, an ineligible approver and a missing local limit. All sites keep the previous version. Resolve every gap and publish. Try a local override in each of the six areas. Each locked setting holds. Try a company automation rule at an eligible site and an unopened one. Only the eligible site acts. |
| C6 · Timing | Run the $5,000 to $2,000 example, change the work type and repeat without a company policy. Remove the company policy while a decision waits. That approval and the old close-out requirements survive. Edit the old job and create a new one. Contrast a site-only switch-off, which ends pending approvals under that rule. Create a job offline during the change. On sync, the Supervisor sees the difference. Acknowledgement causes no new approval or status change. A genuine late entry still receives review. |
| C7 · Continuity | Remove a waiting approver, test with and without a backup, then reassign with a recorded reason. Keep the original limit. Test the emergency path. Set up a new site missing a limit. No live work starts after the fix until the Admin opens it. |
| F1 · Languages | Exercise both languages on each supported surface, notifications, emails, labels and PDFs with native-speaker review. Change languages offline with a photo queued, switch people, try an unsupported public locale and follow a request through its updates. No lost draft, changed value or leaked preference. |
| F2 · Fields | Use all seven record types. Check bilingual choices, required fields, PM generation, a hidden required request field, mismatched and already-filled pairings, technician sign-off, concurrent edits and retirement mid-shift. Verify one report total and historical export, then exercise every listed data interface. |
| F3 · Links | Try a cross-site link. Link duplicates with existing costs under different viewer permissions. Cancel a prerequisite and change status before repairing its link. Check related and follow-up links. No extra spend, cost disclosure or unintended status restriction. |
| F4 · Scanning | Test a repeated code within and across sites, a location, a part, a supported tag, an unsupported iPhone tag and camera-only scanning. Try an inaccessible site and a disconnected lookup. No hidden site is disclosed. |
| F5 · Replacement | Deny an editor without retirement permission, an offline move, a cross-site move and a permanent QR move. Confirm a permitted transfer. Review a stale offline entry. Restore the original machine. Scan both permanent labels and the extra tag. Only the extra tag follows the replacement. Both histories explain why. |
| P1 · Portability | Export and restore a two-site company on a clean install. Compare permissions, policy history, original job requirements, translations, field values, links, current tag assignments and transfer history. Verify credentials are absent and resync does not duplicate work. |

### Earlier commitments

Verify these earlier commitments as part of the M7 scenarios.

| Earlier commitment | M7 use |
| --- | --- |
| [Approval enforcement](https://github.com/akinduroifedayo/hum/issues/1481) | C5–C7 retain one-step decisions, start restrictions and emergency handling. |
| [Webhook delivery](https://github.com/akinduroifedayo/hum/issues/1499) and [automation actions](https://github.com/akinduroifedayo/hum/issues/1502) | F2 carries values through existing interfaces. C7 keeps automation inactive during setup. |
| [Self-host restore comparison](https://github.com/akinduroifedayo/hum/issues/1508) | P1 extends the comparison to both releases. |
| [Translation preparation](https://github.com/akinduroifedayo/hum/issues/417) | F1 checks language coverage and native-speaker review beyond text preparation. |
| [Meter reading through API and MCP](https://github.com/akinduroifedayo/hum/issues/1472) | Existing access remains. [M6.5](hum-m6-5.md) includes automatic collection of operating hours from authorized connections in Launch 1. |

## Success metrics

- **Company controls.** C1–C7 pass. Zero unauthorised grants, silent site losses from partial updates, automatic approvals or partly published company policies in the test cases.
- **Field tools.** F1–F5 pass together. Both languages have complete review evidence. Zero lost answers, double-counted entries or silently redirected scans in the exercises.
- **M7 finish.** Both two-site runs pass, each with exactly one completed job and one copy of every entry. P1 matches the source records and access boundaries without restoring live credentials. Keep the observed results and any failures with each demonstration.

## Out of scope

- **Moved to V2** · ERPNext, Slack, Teams, Zapier and n8n. [M6.5](hum-m6-5.md) covers machine connections in Launch 1. Keep the M6 API, agent interface (MCP), webhooks, automation, import, export and restore commitments.
- **Outside M7** · extra work order or purchase approval stages pending Launch 1 evidence. Existing purchase rules stay intact. Paid self-host support is a separate service decision. No pricing change, SAP delivery, predictive maintenance or new language beyond English and Spanish.
