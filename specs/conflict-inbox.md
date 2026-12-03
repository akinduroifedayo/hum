# Conflict Inbox: proposed product rules (#57)

**Status: Proposed.** Written by the design lead from the #57 design round. None of this is decided. The product lead accepts, changes or drops each rule, then moves the accepted ones into `specs/hum-v1.md`. The design in `DESIGN.md` › `Conflict Inbox (#57)` and Paper `M1 · #57 Conflict Inbox` follows these rules as drawn.

Rules already in the spec and not repeated here: WO rules 18, 19 and 21, Foundation rules 3, 5, 9 and 10, and the role table rows "Settle a conflict on their own edit" and "Settle anyone's conflict; work the review queue".

## Proposed rules

1. **Two kinds of item.** The Conflict Inbox lists two kinds of item: *two values clashed* (WO rule 19) and *not applied*, a change Hum refused (WO rule 21). Late entries are in the review queue only (WO rule 18), shown as a second segment of the same screen to Supervisors, Managers and Admins.
2. **Not applied items are the author's.** Only the person who made a refused change sees it as an item and chooses what to do with it. Supervisors see it in the audit trail. *(Open: may a Supervisor resend or discard someone else's refused change?)*
3. **First choice stands.** When two people settle the same clash, the first choice to reach Hum stands. The second person sees what was kept; their choice is recorded in the audit trail and not applied.
4. **Choices made offline wait on the device.** A choice made with no signal is saved on the device and sent when it syncs. Until then the person can undo it. If another choice reaches Hum first, rule 3 applies.
5. **Undo before sending.** After a choice, the item shows `Settled` with `Undo` for a few seconds before the choice is sent. Undo puts the item back as it was. Once sent, a choice is final; a new edit to the field is a normal edit. *(Open: the length of the Undo window.)*
6. **Choices for a refused change.**
   - A value that is not valid: correct and resend, or discard.
   - A field the person may not change, or a record that no longer exists: discard only, because resending would be refused again.
   - A flag someone acted on first: the choices in Foundation rule 9 (attach the flag to the asset you added, or leave it).
   - An asset the person's role can no longer add: **Flag it instead** or discard (rule 7).
7. **Flag it instead.** When Hum refuses an asset created offline because the person's role can't add assets, the item offers `Flag it instead`. It opens a flag filled in from what they entered: the name and type in `What's wrong`, the location in `Where`, and the photo. The person can change anything before sending. Sending raises a normal equipment flag (Foundation rule 9) and removes the item. The printed-label note stays on the item and on the flag sheet: the label printed for the refused asset opens nothing.
8. **Late edit to a Retired asset.** The accept button reads `Accept & attach (fields unchanged)` (Foundation rule 5: the edit is kept as a note and the fields do not change). *(Open: this wording, against the work-order wording `Accept & attach (status unchanged)`.)*
9. **Web works online only.** With no connection, the web shows the inbox as of the last sync and hides the choices until it reconnects. Phones keep working offline (rule 4).

## Open questions for the product lead

1. Does an edit made on the server by the same person count as "their own edit" for settling their own conflict?
2. Can a Supervisor, Manager or Admin resend or discard another person's refused change (rule 2)?
3. Are not applied items visible to their author only (rule 2)?
4. Are choices made offline queued on the device (rule 4)?
5. How long is the Undo window (rule 5)?
6. Wording `Accept & attach (fields unchanged)` for a late edit to a Retired asset (rule 8).
7. A Requester's clashing edit to their own request: the role table says a Requester can't settle their own conflict. Who settles it, and does the Requester see it?
8. Q6 on #1 (what accepting a late edit to a Retired asset does) is listed on #57 as Ife's call. Foundation rule 5 now reads as the answer, and the design follows it. Can Q6 be closed, or is it still open?
