import type { Catalog } from "../../index.ts";
import { partIssue } from "./part-issue.ts";

// English words for the session surface, keyed "session.<area>.<what>". Keys never
// change meaning: give changed words a new key so translations can't go stale.
export const session = {
  "session.rechecks.acceptReading":
    "Keep the reading at the time it was taken. A normal reading verifies the step only if the repair was finished by then.",
  "session.rechecks.acceptLink":
    "Link the repair. A previous normal reading may no longer count.",
  "session.rechecks.acceptWaiver":
    "Keep the reason and waive the recheck at the recorded time.",
  "session.rechecks.rejectEffect":
    "Leave the inspection unchanged. The author sees your reason and the decision stays in the audit trail.",
  "session.rechecks.private":
    "Only you see this entry here. Discarding it leaves Hum’s audit trail intact.",
  "session.rechecks.needed": "Recheck needed",
  "session.rechecks.action": "Needs action",
  "session.rechecks.waiting": "Waiting for repair",
  "session.rechecks.again": "Open again",
  "session.rechecks.verified": "Verified",
  "session.rechecks.waived": "Recheck waived",
  "session.rechecks.outside": "Still outside limits",
  "session.rechecks.cancelled":
    "The repair was cancelled. Raise or link replacement work, or waive the recheck.",
  "session.rechecks.late": "Work was linked after a normal reading.",
  "session.rechecks.reading": "Recheck reading",
  "session.rechecks.save": "Save recheck",
  "session.rechecks.record": "Record recheck",
  "session.rechecks.waive": "Waive recheck",
  "session.rechecks.why": "Why the recheck was waived",
  "session.rechecks.cancel": "Cancel",
  "session.rechecks.empty": "Enter a reading.",
  "session.rechecks.blank": "Say why no recheck is needed.",
  "session.rechecks.invalid": "Check the value and try again.",
  "session.rechecks.offline": "No connection. Reconnect to save a recheck.",
  "session.rechecks.lost":
    "Hum may have saved this entry. Retry to confirm it.",
  "session.rechecks.race":
    "This reading no longer needs a recheck. Nothing was changed.",
  "session.rechecks.unassigned": "Unassigned",
  "session.rechecks.linked": "Work linked",
  "session.rechecks.offlineLink": "Work linked offline",
  "session.rechecks.finished": "Repair completed",
  "session.rechecks.cancelWork": "Repair cancelled",
  "session.rechecks.saved": "Saved on device",
  "session.rechecks.pending": "Hum checks it when this phone syncs.",
  "session.rechecks.held": "Sent for review",
  "session.rechecks.reviewer":
    "A site reviewer decides whether to accept this entry.",
  "session.rechecks.refused": "Your recheck wasn’t applied",
  "session.rechecks.inbox": "Open in Inbox",
  "session.rechecks.first": "First reading",
  "session.rechecks.repair": "Repair",
  "session.rechecks.proposed": "Proposed work order",
  "session.rechecks.sent": "Recheck sent",
  "session.rechecks.now": "Step now",
  "session.rechecks.decision": "Your decision",
  "session.rechecks.entered": "What you entered",
  "session.rechecks.current": "Already in Hum",
  "session.rechecks.heldText":
    "This entry is held for review. It hasn’t changed the inspection.",
  "session.rechecks.audit": "The decision and reason stay in the audit trail.",
  "session.rechecks.reject": "Reject this recheck?",
  "session.rechecks.rejectEntry": "Reject entry",
  "session.rechecks.reason": "Reason",
  "session.rechecks.accepted": "Entry accepted",
  "session.rechecks.timeline": "Why it’s late",
  "session.rechecks.notApplied": "Not applied",
  "session.rechecks.responsible": "Responsible: {value}",
  "session.rechecks.after": "Recheck after {value} is finished.",
  "session.rechecks.max": "At most {value}",
  "session.rechecks.min": "At least {value}",
  "session.rechecks.over": "{value} over limit",
  "session.rechecks.under": "{value} under limit",
  "session.rechecks.title": "Recheck step {value}",
  "session.rechecks.waiveTitle": "Waive recheck on step {value}",
  "session.rechecks.intro":
    "The {value} reading stays on the record with your reason.",
  "session.rechecks.step": "Open step {value}",
  "session.rechecks.review": "Recheck on step {value}",
  "session.rechecks.linkReview": "Work linked to step {value}",
  "session.rechecks.waiverReview": "Recheck waived on step {value}",
  "session.rechecks.sees": "{value} sees this.",

  "session.statusMove.grant": "Move a work order’s status",
  "session.statusMove.promise":
    "Moves it as far as {role} may. Every check a person’s move passes still applies.",
  "session.statusMove.roles":
    "Moves it as far as its roles allow. Every check a person’s move passes still applies.",
  "session.statusMove.toast":
    "{agent} now moves work order status directly at {site}. Every check still applies.",
  "session.statusMove.status": "Status",
  "session.statusMove.move_reason": "Reason",
  "session.statusMove.reason_key": "Hold reason",
  "session.statusMove.note": "Note",
  "session.report-cost.kind.labour": "Labour",
  "session.report-cost.kind.parts": "Parts",
  "session.report-cost.kind.services": "Services",
  "session.report-cost.kind.other": "Other",
  "session.report-parts.definition":
    "Issued is the quantity taken out of a storeroom, returned is the quantity brought back, and net used is issued less returned. Each counts on the day it was made. A transfer counts as neither. Quantities in different stock units are never added together.",
  "session.report-schedule.daily": "Every day at {time}",
  "session.report-schedule.weekly": "Every {weekday} at {time}",
  "session.report-schedule.monthly": "Monthly on day {day} at {time}",
  "session.parts.count.find": "Search part, code or bin",
  "session.parts.count.rooms": "Storeroom",
  "session.parts.count.all": "All storerooms",
  "session.parts.count.priority": "Priority bin",
  "session.parts.count.part": "Part",
  "session.parts.count.empty": "No matching bins",
  "session.parts.count.quantityHint": "Use 0 for an empty bin",
  "session.parts.count.quantityError":
    "Enter 0 or more, up to 11 digits and 3 decimal places.",
  "session.parts.count.addReason": "Enter a reason for this count.",
  "session.parts.count.queue": "Save on device",
  "session.direct-purchases.lineKind": "Purchase type",
  "session.direct-purchases.stock": "Stock part",
  "session.direct-purchases.item": "Direct item",
  "session.direct-purchases.service": "Service",
  "session.direct-purchases.vendorDate": "Vendor date",
  "session.direct-purchases.saveDate": "Save vendor date",
  "session.direct-purchases.removeDate": "Remove vendor date",
  "session.direct-purchases.addDate": "Add vendor date",
  "session.direct-purchases.dateRemoved": "Vendor date removed",
  "session.direct-purchases.waitingDispatch": "Order has not been sent",
  "session.direct-purchases.waitingDate": "Vendor date is missing",
  "session.direct-purchases.serviceCompleted": "Service recorded",
  "session.direct-purchases.completeService": "Record service completion",
  "session.direct-purchases.workDestination": "Work order destination",
  "session.purchase-exceptions.close": "Close unavailable balance",
  "session.purchase-exceptions.closeUnits": "Close {units} units",
  "session.purchase-exceptions.reason": "Reason",
  "session.purchase-exceptions.notify":
    "Work that is still short stays short. Hum notifies the affected leads.",
  "session.purchase-exceptions.workAndLead": "{code} · {title} · Notify {lead}",
  "session.purchase-exceptions.workWithoutLead": "{code} · {title}",
  "session.purchase-exceptions.acceptedBy":
    "Accepted by {actor} · Amendment {reference}",
  "session.purchase-exceptions.amendmentTo": "Amendment to {code}",
  "session.purchase-exceptions.acceptedByAmendmentTo":
    "Accepted by {actor} · Amendment to {code}",
  "session.purchase-exceptions.amendmentQuantityWithUnit":
    "{before} → {after} · {status} · {date}",
  "session.purchase-suggestions.suggestedBy":
    "Suggested by rule “{rule}”, by {author}",
  "session.purchases.moreLines": "{part} + {more} more",
  "session.purchase-exceptions.amendmentAlreadyOpen":
    "Finish the open amendment for this order or request first.",
  "session.purchase-exceptions.return": "Record supplier return",
  "session.purchase-exceptions.reviewAmendment": "Review order amendment",
  "session.purchase-exceptions.acceptHeld": "Accept held units",
  "session.purchase-exceptions.before": "Current order total",
  "session.purchase-exceptions.after": "Amended order total",
  "session.purchase-exceptions.submit": "Send amendment for approval",
  "session.purchase-exceptions.closed": "Closed {units} units. {reason}",
  "session.purchase-exceptions.returned": "Returned {units} units to supplier",
  "session.purchase-exceptions.pending": "Amendment awaiting approval",
  "session.purchase-exceptions.approved": "Amendment approved",
  "session.purchase-exceptions.rejected": "Amendment rejected",
  "session.purchase-exceptions.accepted": "Held units accepted",
  "session.purchase-receiving.chooseOrder": "Choose an order",
  "session.purchase-receiving.searchOrder": "Search order ID or vendor",
  "session.purchase-receiving.searchOrderCode": "Search order number or vendor",
  "session.purchase-receiving.noOrders": "No eligible orders found.",
  "session.purchase-receiving.open": "Receive delivery",
  "session.purchase-receiving.packs": "Whole packs",
  "session.purchase-receiving.loose": "Loose units",
  "session.purchase-receiving.damaged": "Damaged units",
  "session.purchase-receiving.receivedStock": {
    one: "Total received · {count} stock unit",
    other: "Total received · {count} stock units",
  },
  "session.purchase-receiving.receivedStockDamaged": {
    one: "Total received · {count} stock unit (includes {damaged} damaged)",
    other: "Total received · {count} stock units (includes {damaged} damaged)",
  },
  "session.purchase-receiving.receivedUnits": {
    one: "Total received · {count} unit",
    other: "Total received · {count} units",
  },
  "session.purchase-receiving.receivedUnitsDamaged": {
    one: "Total received · {count} unit (includes {damaged} damaged)",
    other: "Total received · {count} units (includes {damaged} damaged)",
  },
  "session.purchase-receiving.accepted": "Accepted units",
  "session.purchase-receiving.held": "Held outside stock",
  "session.purchase-receiving.due": "Still due",
  "session.purchase-receiving.packSize": "Units per pack",
  "session.purchase-receiving.nextItem": "Next: {item}",
  "session.purchase-receiving.receiptTotals": "Delivery totals",
  "session.purchase-receiving.previousItem": "Previous item",
  "session.purchase-receiving.review": "Review delivery",
  "session.purchase-receiving.record": "Record receipt",
  "session.purchase-receiving.back": "Back to delivery",
  "session.purchase-receiving.invalid":
    "Enter whole quantities and check the damaged units.",
  "session.purchase-receiving.changed":
    "The balance changed. Review the new quantities before recording.",
  "session.purchase-receiving.unconfirmed":
    "Receipt unconfirmed. Refresh the order before retrying.",
  "session.purchase-receiving.refresh": "Refresh order",
  "session.purchase-receiving.history": "Recorded deliveries",
  "session.purchase-receiving.source": "Request and job allocations",
  "session.purchases.postComment": "Post comment",
  "session.purchases.editComment": "Edit comment",
  "session.purchases.withdraw": "Withdraw",
  "session.purchases.discard": "Discard",
  "session.purchases.previous": "Earlier versions",
  "session.purchases.withdrawn": "Comment withdrawn",
  "session.purchases.queued": "Queued offline",
  "session.purchases.postNew": "Post as new",
  "session.purchases.late":
    "The 15-minute edit window has closed. Post as new or discard.",
  "session.purchases.badComment": "Enter a comment of up to 4,000 characters.",
  "session.purchases.sample.north": "North Supply",
  "session.purchases.sample.river": "River Supply",
  "session.purchases.sample.buyer": "Dana",
  "session.purchases.sample.primary": "Casey",
  "session.purchases.sample.admin": "Jo",
  "session.purchases.sample.site": "East plant",
  "session.purchases.sample.part": "Oil seal 6204 · OS-6204",
  "session.purchases.sample.alternate": "Morgan",
  "session.purchases.title": "Purchases",
  "session.purchases.requests": "Purchase requests",
  "session.purchases.orders": "Purchase orders",
  "session.purchases.decisionReason": "Decision reason",
  "session.purchases.combine": "Combine requests",
  "session.purchases.split": "Split across vendors",
  "session.purchases.addVendor": "Add vendor",
  "session.purchases.reviewOrders": "Review orders",
  "session.purchases.saveOrders": "Save orders",
  "session.purchases.requested": "Requested",
  "session.purchases.assigned": "Assigned",
  "session.purchases.packExcess": "Pack excess",
  "session.purchases.noBalance": "There is no remaining quantity to allocate.",
  "session.purchases.allocationError":
    "Check the quantities and vendor for this request.",
  "session.purchases.allocationRefresh":
    "Orders could not be reviewed or saved. Refresh the requests and review the current quantities.",
  "session.purchases.refreshRequests": "Refresh requests",
  "session.purchases.loadingOffers": "Loading vendor offers…",
  "session.purchases.allocationSaved": "Orders saved",
  "session.purchases.noOffers": "No priced offers are available.",
  "session.purchases.newRequest": "New request",
  "session.purchases.submit": "Submit request",
  "session.purchases.approve": "Approve",
  "session.purchases.reject": "Reject",
  "session.purchases.create": "Create order",
  "session.purchases.dispatch": "Record dispatch",
  "session.purchases.edit": "Amend order",
  "session.purchases.save": "Save changes",
  "session.purchases.cancel": "Cancel",
  "session.purchases.confirm": "Confirm",
  "session.purchases.back": "Back",
  "session.purchases.search": "Search purchases",
  "session.purchases.clear": "Clear",
  "session.purchases.empty": "No records yet",
  "session.purchases.noMatches": "No matches",
  "session.purchases.activity": "Activity",
  "session.purchases.comments": "Comments",
  "session.purchases.terms": "Terms",
  "session.purchases.part": "Part",
  "session.purchases.bin": "Bin",
  "session.purchases.vendor": "Vendor",
  "session.purchases.preferred": "Preferred",
  "session.purchases.job": "Work order",
  "session.purchases.jobUnits": "Units for job",
  "session.purchases.units": "Units",
  "session.purchases.basis": "Order basis",
  "session.purchases.byUnit": "By the unit",
  "session.purchases.byUnitFromPack": "By the unit · {size} per pack",
  "session.purchases.changedValue": "Changed",
  "session.purchases.packs": "Packs",
  "session.purchases.stockUnits": "Stock units",
  "session.purchases.packPrice": "Pack price",
  "session.purchases.unitPrice": "Unit price",
  "session.purchases.total": "Total",
  "session.purchases.orderTotal": "Order total",
  "session.purchases.expected": "Expected arrival",
  "session.purchases.projected": "Projected availability",
  "session.purchases.projectionBreakdown":
    "{expected} expected + {proposed} proposed",
  "session.purchases.excess": "Above maximum",
  "session.purchases.need": "Need",
  "session.purchases.pending": "Pending",
  "session.purchases.remaining": "Remaining",
  "session.purchases.approved": "Approved",
  "session.purchases.proposed": "Proposed",
  "session.purchases.rejected": "Rejected",
  "session.purchases.dispatched": "Dispatched",
  "session.purchases.dispatchHelp":
    "The Storekeeper sends the order outside Hum before recording dispatch. This simulation contacts no vendor and adds no usable stock.",
  "session.purchases.afterDispatch":
    "Units on order after dispatch of this line",
  "session.purchases.onOrder": "On order",
  "session.purchases.inbox": "Inbox",
  "session.purchases.limit": "Approval limit (USD)",
  "session.purchases.escalation": "Escalation manager",
  "session.purchases.limitsOff":
    "Leave blank for no limit. A person must still approve.",
  "session.purchases.fixture": "Fixture only",
  "session.purchases.Storekeeper": "Storekeeper",
  "session.purchases.Manager": "Manager",
  "session.purchases.Admin": "Admin",
  "session.purchases.unknown": "Unavailable",
  "session.purchases.offline": "Offline copy",
  "session.purchases.retry": "Retry",
  "session.purchases.invalid": "Check the offer, whole packs, units and date.",
  "session.purchases.conflict":
    "The requester and editors of pending terms cannot decide.",
  "session.purchases.over":
    "Above your approval limit. Escalate to the designated manager.",
  "session.purchases.stale":
    "Terms changed. Review the latest version before acting.",
  "session.purchases.denied": "This action is unavailable.",
  "session.purchases.saved": "Changes saved",
  "session.purchases.submitted": "Request submitted",
  "session.purchases.created": "Order created",
  "session.purchases.edited": "Terms changed",
  "session.purchases.recorded": "Dispatch recorded",
  "session.purchases.settings": "Approval settings",
  "session.purchases.live": "Reconnect before making changes.",
  "session.purchases.required": "A site Manager must decide.",
  "session.purchases.refresh": "Refresh",
  "session.purchases.review": "Review changes",
  "session.purchases.version": "Version",
  "session.purchases.request": "Request",
  "session.purchases.order": "Order",
  "session.purchases.status": "Status",
  "session.purchases.date": "Expected date",
  "session.purchases.invalidLimit":
    "Enter a valid limit and escalation manager.",
  "session.purchases.sendAgain":
    "Check the recorded status before trying again.",
  "session.purchases.reapproval": "Fresh approval required",
  "session.purchases.approvalReason.vendor": "Vendor added or changed",
  "session.purchases.approvalReason.cost": "Higher cost",
  "session.purchases.approvalReason.units": "More units",
  "session.purchases.approvalReason.price": "Higher unit price",
  "session.purchases.approvalReason.limit":
    "Above the earlier approver’s limit",
  "session.purchases.approvalReason.approvers":
    "Requests have different approvers",
  "session.purchases.approvalReason.approver":
    "The earlier approver can’t approve this order",
  "session.purchases.retained": "Approval retained",
  "session.purchases.dispatchActor": "{name}, {role}",
  "session.serialSpare.audit.removed": "Recorded removal of a serialised spare",
  "session.serialSpare.audit.costLinked":
    "Linked repair expense to a serialised spare",
  "session.serial-spare.number": "Serial number",
  "session.serial-spare.issueOne": "Issue 1 unit",
  "session.serial-spare.chooseNumber": "Choose an eligible serial",
  "session.serial-spare.noEligible": "No eligible serials in this bin",
  "session.serial-spare.removal": "Record removal",
  "session.serial-spare.removed": "Removed for repair",
  "session.serial-spare.linkCost": "Link repair cost",
  "session.serial-spare.noCosts":
    "Add an Other Cost on this work order before linking it.",
  "session.serial-spare.linkedCost": "Linked repair cost",
  "session.serial-spare.scanNumber": "Scan or enter the serial number",
  "session.serial-spare.heading": "Serialised spares",
  "session.serial-spare.empty": "No serialised spares yet",
  "session.serial-spare.awaiting_inspection": "Awaiting inspection",
  "session.serial-spare.passed": "Passed, awaiting release",
  "session.serial-spare.failed": "Failed, unavailable",
  "session.serial-spare.released": "Released to stock",
  "session.serial-spare.pending": "Pending",
  "session.serial-spare.inspect": "Record inspection",
  "session.serial-spare.release": "Release 1 unit",
  "session.serial-spare.details": "Serialised spare",
  "session.serial-spare.result": "Inspection result",
  "session.serial-spare.pass": "Pass",
  "session.serial-spare.fail": "Fail",
  "session.serial-spare.openOrder": "Open repair work order {code}",
  "session.serial-spare.order": "Repair work order",
  "session.serial-spare.inspector": "Inspected by {name} · {at}",
  "session.serial-spare.bin": "Return bin",
  "session.serial-spare.projected": "Projected available",
  "session.serial-spare.loading": "Loading serialised spares…",
  "session.serial-spare.retry": "Retry",
  "session.serial-spare.cancel": "Cancel",
  "session.serial-spare.done": "Done",
  "session.serial-spare.changed":
    "This spare changed. Review the latest details before trying again.",
  "session.serial-spare.unavailable": "Could not load serialised spares.",
  "session.serial-spare.offline": "Offline · last confirmed details",
  "session.serial-spare.releaseOffline": "Connect to release this spare.",
  "session.serial-spare.uncertain":
    "Could not confirm this action. Retry to check or complete it.",
  "session.serial-spare.failedHelp":
    "This spare stays unavailable. Review the repair work order to decide whether to repair or replace it.",
  "session.part-vendor.heading": "Vendors",
  "session.part-vendor.name": "Vendor",
  "session.part-vendor.local": "Local",
  "session.part-vendor.shared": "Shared",
  "session.part-vendor.preferred": "Preferred",
  "session.part-vendor.lastPrice": "Last pack price",
  "session.part-vendor.perUnit": "Price per {unit}",
  "session.part-vendor.lead": "Usual lead",
  "session.part-vendor.expected": "Expected",
  "session.part-vendor.noPrice": "No price yet",
  "session.part-vendor.unknown": "Unknown",
  "session.part-vendor.approximate": "About {price}",
  "session.part-vendor.packContents": "{label} of {count} {unit}",
  "session.part-vendor.pack": "Pack",
  "session.part-vendor.packPrice": "{price} per {contents}",
  "session.part-vendor.unitPrice": "{price} per {unit}",
  "session.part-vendor.days": { one: "{count} day", other: "{count} days" },
  "session.part-vendor.wholePack": "Whole packs only",
  "session.part-vendor.individualUnits": "Individual stock units available",
  "session.part-vendor.loading": "Loading vendors…",
  "session.part-vendor.retry": "Try again",
  "session.part-vendor.readFailed": "Could not load vendors.",
  "session.part-vendor.accessLost": "Vendors are unavailable for this part.",
  "session.part-vendor.empty": "No vendors linked yet.",
  "session.part-vendor.cached": "Offline · Last loaded offers",
  "session.part-vendor.offlineUnavailable":
    "Connect to Hum to see vendors for this part.",
  "session.part-vendor.onlineOnly":
    "Saving vendor changes requires a connection.",
  "session.part-vendor.choose": "Choose vendor",
  "session.part-vendor.noneEligible": "No eligible vendors to link.",
  "session.part-vendor.search": "Find a vendor",
  "session.part-vendor.clear": "Clear",
  "session.part-vendor.noMatches": "No matching vendors.",
  "session.part-vendor.addLocal": "Add local vendor",
  "session.part-vendor.addShared": "Add shared vendor",
  "session.part-vendor.editVendor": "Edit vendor",
  "session.part-vendor.editTerms": "Edit offer",
  "session.part-vendor.prefer": "Make preferred",
  "session.part-vendor.vendorName": "Vendor name",
  "session.part-vendor.contactName": "Contact name",
  "session.part-vendor.contactEmail": "Contact email",
  "session.part-vendor.contactPhone": "Contact phone",
  "session.part-vendor.website": "Website",
  "session.part-vendor.notes": "Notes",
  "session.part-vendor.link": "Link vendor",
  "session.part-vendor.save": "Save",
  "session.part-vendor.cancel": "Cancel",
  "session.part-vendor.saving": "Saving…",
  "session.part-vendor.packLabel": "Pack label",
  "session.part-vendor.packSize": "Stock units per pack",
  "session.part-vendor.vendorNumber": "Vendor part number",
  "session.part-vendor.leadDays": "Usual lead in days",
  "session.part-vendor.priceCurrency": "Last pack price ({currency})",
  "session.part-vendor.invalidName": "Enter a vendor name.",
  "session.part-vendor.invalidSize":
    "Enter a positive whole number of stock units.",
  "session.part-vendor.invalidPrice":
    "Enter a non-negative price with up to two decimal places.",
  "session.part-vendor.invalidLead": "Enter a whole number from 0 to 3650.",
  "session.part-vendor.refused": "Your role cannot save this vendor change.",
  "session.part-vendor.duplicate":
    "A vendor with this name already exists in this scope.",
  "session.part-vendor.linked": "This vendor is already linked to the part.",
  "session.part-vendor.saveFailed":
    "Could not save the vendor change. Try again.",
  "session.part-vendor.openFailed": "Could not open the vendor. Try again.",
  "session.part-kit.title": "Pick list",
  "session.part-kit.pick": "Confirm pick",
  "session.part-kit.openPick": "Confirm pick for {part} from {bin}",
  "session.part-kit.picked": "Picked",
  "session.part-kit.ready": "Mark kit ready",
  "session.part-kit.spot": "Staging spot",
  "session.part-kit.consolidate": "Where is the whole kit now?",
  "session.part-kit.split": "Multiple staging spots",
  "session.part-kit.queued":
    "Saved on this phone · Awaiting sync and confirmation",
  "session.part-kit.noOfflineCopy": "Connect to load the required parts.",
  "session.part-kit.offline": "This kit will be checked when the phone syncs.",
  "session.part-kit.unavailable": "This pick list is no longer available.",
  "session.part-kit.failed": "Couldn’t load the pick list.",
  "session.part-kit.retry": "Retry",
  "session.part-kit.location": "{room} · {bin}",
  "session.part-kit.maximum": "Up to {count} held",
  "session.part-kit.progress": "{held} held · {picked} picked · {short} short",
  "session.part-kit.readyBy": "Kit ready · Confirmed by {name} at {time}",
  "session.part-kit.readyAt": "Kit ready · Confirmed at {time}",
  "session.part-kit.atSpot": "{spot} · {count} {unit}",
  "session.part-kit.shortage": "Parts are short. The kit needs full cover.",
  "session.part-kit.nothingHeld":
    "Nothing reserved. The required parts are short.",
  "session.part-kit.unpicked":
    "Pick all held parts before marking the kit ready.",
  "session.part-kit.nonStock": "Non-stock items are still outstanding.",
  "session.part-kit.awaiting": "All parts picked · Awaiting confirmation",
  "session.part-kit.auto": "Parts kitted through on-hand reservations.",
  "session.part-kit.uncertain":
    "Hum may have received this change. Check its outcome before trying again.",
  "session.part-kit.retrySame":
    "Hum hasn’t confirmed this change. Retry the same request.",
  "session.part-kit.denied":
    "You no longer have permission to change this kit.",
  "session.part-kit.locked": "This work order is locked.",
  "session.part-kit.spotRequired": "Confirm where the whole kit is now.",
  "session.part-kit.stale":
    "The kit changed. Review the latest quantities before trying again.",
  "session.part-kit.incomplete":
    "The kit still has unpicked parts, a shortage or an outstanding non-stock item.",
  "session.part-kit.invalid":
    "Check the quantity and staging spot, then try again.",
  "session.part-kit.collision":
    "Hum couldn’t confirm this pick. Review the list and enter a new pick.",
  "session.part-kit.savedPick": "Pick confirmed.",
  "session.part-kit.savedReady": "Kit marked ready.",
  "session.part-kit.spotHelp": "Required. Enter up to 120 characters.",
  "session.part-kit.quantityHelp":
    "Use a positive quantity with up to three decimal places.",
  "session.reservations.purchase": "Request purchase",
  "session.reservations.purchase.noBin":
    "This part has no eligible receiving bin at this site.",
  "session.reservations.purchase.askForBin":
    "Ask someone who can edit parts at this site to add a bin, then refresh the list.",
  "session.reservations.purchase.addBin": "Add bin",
  "session.reservations.purchase.refreshBins": "Refresh bins",
  "session.reservations.requiredCount": "Required",
  "session.reservations.heldCount": "Held",
  "session.reservations.pickedCount": "Picked",
  "session.reservations.shortCount": "Short",
  "session.part-kit.showBins": "Show pick details",
  "session.part-kit.hideBins": "Hide pick details",
  "session.reservations.title": "Parts required",
  "session.reservations.empty": "No parts required",
  "session.reservations.loading": "Loading required parts…",
  "session.reservations.offline": "Offline · Last synced parts",
  "session.reservations.awaitingWindow":
    "Hum couldn’t confirm the reservation change. It may still apply. Stay on this screen without reloading or closing Hum. When you’re back online, choose Check outcome in the window that reopens.",
  "session.reservations.awaitingSheet":
    "Hum couldn’t confirm the reservation change. It may still apply. Stay on this screen without reloading or closing Hum. When you’re back online, choose Check outcome in the sheet that reopens.",
  "session.reservations.reserve": "Reserve part",
  "session.reservations.save": "Reserve",
  "session.reservations.move": "Move reservation",
  "session.reservations.cancel": "Cancel",
  "session.reservations.qty": "Quantity ({unit})",
  "session.reservations.part": "Part and location",
  "session.reservations.available": "{count} available",
  "session.reservations.short": "{count} short",
  "session.reservations.covered": "Covered {held} of {required}",
  "session.reservations.picked": "{count} picked",
  "session.reservations.held": "{count} reserved",
  "session.reservations.destination": "Destination work order",
  "session.reservations.none":
    "No other open work orders are available to you at this site.",
  "session.reservations.review": "Review move",
  "session.reservations.before": "Before",
  "session.reservations.after": "After",
  "session.reservations.source": "From",
  "session.reservations.target": "To",
  "session.reservations.ready": "Ready",
  "session.reservations.unready": "Not ready",
  "session.reservations.kit": "Parts kitted",
  "session.reservations.met": "Met",
  "session.reservations.unmet": "Not met",
  "session.reservations.warning":
    "The original work order will no longer be ready.",
  "session.reservations.refreshed":
    "Stock refreshed. Review the move again before confirming.",
  "session.reservations.retry":
    "Stock or access may have changed. Refresh and review again.",
  "session.reservations.uncertain":
    "Check the previous change before trying again.",
  "session.reservations.check": "Check outcome",
  "session.reservations.choose": "Choose…",
  "session.reservations.working": "Checking…",
  "session.reservations.invalid": "Enter a positive quantity in stock units.",
  "session.reservations.refresh": "Refresh",
  "session.reservations.done": "Reservation updated",
  "session.reservations.actions": "Actions for {part}",
  "session.reservations.moving": "Move {count} {unit}",
  "session.reservations.gap": "Expected shortage · {count}",
  "session.reservations.failed": "Couldn’t load required parts.",
  "session.shortage-fill.title": "Fill shortage",
  "session.shortage-fill.open": "Fill shortage of {part}",
  "session.shortage-fill.field": "Take it from",
  "session.shortage-fill.option": "{job} · {count} reserved",
  "session.shortage-fill.giving": "Give {count} {unit} to this work order",
  "session.shortage-fill.review": "Review change",
  "session.shortage-fill.waiting":
    "Hum couldn’t confirm this change. Check the outcome once you’re connected.",
  "session.shortage-fill.sourcesFailed":
    "Couldn’t check which work orders can give these parts.",
  "session.shortage-fill.none":
    "No other open work order is holding this part unpicked in the bin this one needs it from.",
  "session.shortage-fill.warning":
    "{job} will no longer be ready. It keeps its need and its place in the queue.",
  "session.shortage-fill.refreshed":
    "Stock refreshed. Review the change again before confirming.",
  "session.shortage-fill.openJob": "Open {job}",
  "session.week-conflicts.overlap": "Overlap",
  "session.week-conflicts.contested": "Part contested",
  "session.week-conflicts.uncertain": "Possible overlap",
  "session.week-conflicts.overlapReason":
    "{name} is planned on both from {from} to {to}.",
  "session.week-conflicts.overlapOpen":
    "{name} is planned on both from {from}. Without an estimate, the end isn’t known.",
  "session.week-conflicts.uncertainReason":
    "{name} may be needed on these at the same time.",
  "session.week-conflicts.noStart": "{code} has no start time.",
  "session.week-conflicts.noEstimate": "{code} has no estimate.",
  "session.week-conflicts.noStartOrEstimate":
    "{code} has no start time or estimate.",
  "session.week-conflicts.pastShift": "The work may run past its shift.",
  "session.week-conflicts.contestedReason":
    "{part}. Jobs are {short} {unit} short, and {available} is free.",
  "session.week-conflicts.own": "This work order: {claim}",
  "session.week-conflicts.checkFailed":
    "Couldn’t check this week for conflicts.",
  "session.week-conflicts.checkOffline":
    "Connect to Hum to check this week for conflicts.",
  "session.week-conflicts.checking": "Checking this week for conflicts…",
  "session.week-conflicts.checkingTile": "Checking for conflicts…",
  "session.week-conflicts.checkingMark": "Checking…",
  "session.week-conflicts.none": "No conflicts found",
  "session.week-conflicts.found": {
    one: "{count} conflict found",
    other: "{count} conflicts found",
  },
  "session.week-conflicts.tryAgain": "Try again",
  "session.week-conflicts.open": "Open {job}",
  "session.week-conflicts.show": {
    one: "Show {count} conflict",
    other: "Show {count} conflicts",
  },
  "session.week-conflicts.hide": {
    one: "Hide {count} conflict",
    other: "Hide {count} conflicts",
  },
  "session.week-conflicts.list": "Conflicts",
  "session.openingBalance.title": "Opening balance",
  "session.openingBalance.value": "Site opening value",
  "session.openingBalance.average": "Average per stock unit",
  "session.openingBalance.quantity": "{quantity} {unit}",
  "session.openingBalance.line": "{quantity} × {cost} = {value}",
  "session.openingBalance.loading": "Loading opening balances…",
  "session.openingBalance.offline": "Opening balances are unavailable offline.",
  "session.openingBalance.cached": "Offline · Last read opening balances",
  "session.openingBalance.failed": "Couldn’t read opening balances.",
  "session.openingBalance.retry": "Try again",
  "session.pm.build":
    "Build, change and switch PMs and routes on or off; approve an AI-drafted PM",
  "session.pm.skip": "Skip a PM cycle, with a reason",
  "session.pm.outcome_recorded": "PM cycle outcome recorded",
  "session.pm-contents.checklistNone": "No steps",
  "session.pm-contents.checklistSteps": {
    one: "{count} step",
    other: "{count} steps",
  },
  "session.pm-contents.checklistSections": "{steps} · {sections}",
  "session.pm-part-choice.linkedLine": "{quantity} {unit} · {name}",
  "session.pm-part-choice.choose": "Choose item",
  "session.pm-part-choice.link": "Link item",
  "session.pm-part-choice.change": "Change",
  "session.pm-part-choice.confirm": "Confirm",
  "session.pm-part-choice.cancel": "Cancel",
  "session.pm-part-choice.search": "Search the catalogue",
  "session.pm-part-choice.clearSearch": "Clear search",
  "session.pm-part-choice.noResults": "No items match your search.",
  "session.pm-part-choice.noMatch": "No match",
  "session.pm-part-choice.suggested": "Suggested match",
  "session.pm-part-choice.original": "Original",
  "session.pm-part-choice.loading": "Loading catalogue…",
  "session.pm-part-choice.retry": "Try again",
  "session.pm-part-choice.offline":
    "Connect to search the catalogue and confirm items.",
  "session.pm-part-choice.unavailable": "Could not load the catalogue.",
  "session.pm-part-choice.stale":
    "This item is no longer available. Choose another item.",
  "session.pm-part-choice.changed":
    "This catalogue item changed. Confirm the current item and quantity.",
  "session.pm-part-choice.quantity": "Quantity",
  "session.pm-part-choice.invalidQuantity":
    "Enter a positive quantity with up to three decimal places.",
  "session.pm-part-choice.remaining": {
    one: "Choose or clear {count} planned part before saving.",
    other: "Choose or clear {count} planned parts before saving.",
  },
  "session.pm-contents.partsNone": "No planned parts",
  "session.pm-contents.part": "{quantity} × {name}",
  "session.pm-contents.andMore": "{line} and {count} more",
  "session.pm-contents.instructionsNone": "No work instructions",
  "session.pm-contents.instruction": "{title} · {state}",
  "session.pm-contents.issued": "Version {number}",
  "session.pm-contents.safetyIssued":
    "Version {number} · Approved safety procedure",
  "session.pm-contents.notIssued": "No version issued yet",
  "session.pm-contents.safetyNotApproved": "Safety procedure not approved yet",
  "session.pm-recovery-plan.choose": "Select work to change",
  "session.pm-recovery-plan.chooseAll": "Select all",
  "session.pm-recovery-plan.chooseOne": "Select {number}",
  "session.pm-recovery-plan.clear": "Clear selection",
  "session.pm-recovery-plan.selected": {
    one: "Change {count} work order",
    other: "Change {count} work orders",
  },
  "session.pm-recovery-plan.title": {
    one: "Change {count} PM work order",
    other: "Change {count} PM work orders",
  },
  "session.pm-recovery-plan.lead": "Lead",
  "session.pm-recovery-plan.crew": "Crew",
  "session.pm-recovery-plan.day": "Day",
  "session.pm-recovery-plan.shift": "Shift",
  "session.pm-recovery-plan.start": "Start time",
  "session.pm-recovery-plan.status": "Status",
  "session.pm-recovery-plan.keep": "Leave as it is",
  "session.pm-recovery-plan.noLead": "No lead",
  "session.pm-recovery-plan.noCrew": "No crew",
  "session.pm-recovery-plan.pickShift": "Pick a shift",
  "session.pm-recovery-plan.noShifts": "No shift works on this day.",
  "session.pm-recovery-plan.startHelper": "Optional, like 07:30",
  "session.pm-recovery-plan.clearPlace": "Leave the day and shift as they are",
  "session.pm-recovery-plan.notSet": "Not set",
  "session.pm-recovery-plan.unlisted": "No longer listed",
  "session.pm-recovery-plan.formNote":
    "Only what you set here changes. You review it before anything is saved.",
  "session.pm-recovery-plan.scoreNote":
    "Moving late work doesn’t change its compliance score.",
  "session.pm-recovery-plan.review": "Review changes",
  "session.pm-recovery-plan.reviewAgain": "Check again",
  "session.pm-recovery-plan.back": "Back",
  "session.pm-recovery-plan.cancel": "Cancel",
  "session.pm-recovery-plan.checking": "Checking…",
  "session.pm-recovery-plan.saving": "Saving…",
  "session.pm-recovery-plan.save": {
    one: "Save {count} change",
    other: "Save {count} changes",
  },
  "session.pm-recovery-plan.saved": {
    one: "{count} work order changed",
    other: "{count} work orders changed",
  },
  "session.pm-recovery-plan.blocked": {
    one: "{count} work order can’t take this change. Nothing is saved while it’s here.",
    other:
      "{count} work orders can’t take this change. Nothing is saved while they’re here.",
  },
  "session.pm-recovery-plan.leaveOut": {
    one: "Leave it out",
    other: "Leave {count} out",
  },
  "session.pm-recovery-plan.planFirst": {
    one: "Move it to Planned first",
    other: "Move {count} to Planned first",
  },
  "session.pm-recovery-plan.loads": "Planned hours",
  "session.pm-recovery-plan.load":
    "{crew} · {day} · {shift}: {before} to {after}",
  "session.pm-recovery-plan.change": "{field}: {before} → {after}",
  "session.pm-recovery-plan.changeSpoken": "{field}, from {before} to {after}",
  "session.pm-recovery-plan.unchanged": "Already set this way",
  "session.pm-recovery-plan.changedSince": "Changed since your last review",
  "session.pm-recovery-plan.afterWindow":
    "After its on-time window. It still counts as late.",
  "session.pm-recovery-plan.outsideBaseline": "Not in the locked week’s plan",
  "session.pm-recovery-plan.unmet": "Not ready: {checks}",
  "session.pm-recovery-plan.reason": "Reason for changing a locked week",
  "session.pm-recovery-plan.reasonHelper":
    "Kept with the week’s schedule changes.",
  "session.pm-recovery-plan.offline": "Connect to change PM work here.",
  "session.pm-recovery-plan.setupFailed":
    "Could not load shifts, crews and people.",
  "session.pm-recovery-plan.retry": "Try again",
  "session.pm-recovery-plan.notice.nothing_set":
    "Set a lead, a crew or a day and shift.",
  "session.pm-recovery-plan.notice.place_incomplete":
    "Pick both a day and a shift.",
  "session.pm-recovery-plan.notice.start_invalid":
    "Write the start time as hours and minutes, like 07:30.",
  "session.pm-recovery-plan.notice.nothing_changes":
    "Every work order is already set this way.",
  "session.pm-recovery-plan.notice.changed":
    "Work changed since your review, so nothing was saved. Check it again.",
  "session.pm-recovery-plan.notice.invalid":
    "Nothing was saved. Some work can’t take this change.",
  "session.pm-recovery-plan.notice.reason_required":
    "This touches a locked week, so nothing was saved. Give a reason.",
  "session.pm-recovery-plan.notice.reason_blank":
    "Give a reason to change a locked week.",
  "session.pm-recovery-plan.notice.reason_too_long":
    "Keep the reason to 500 characters.",
  "session.pm-recovery-plan.notice.review_failed":
    "Hum couldn’t check this. Nothing was saved. Try again.",
  "session.pm-recovery-plan.notice.save_unknown":
    "Hum didn’t answer, so this may already be saved. Check again to see.",
  "session.meter.value": "Meter reading",
  "session.meter.record": "Record a meter reading",
  "session.meter.manage":
    "Confirm a flagged reading, record a meter rollover or replacement, void a reading",
  "session.meter.readings": "Readings",
  "session.meter.recorded": "Meter reading recorded",
  "session.meter.flagged": "Meter reading flagged",
  "session.meter.confirmed": "Meter reading confirmed",
  "session.meter.voided": "Meter reading voided",
  "session.audit.display.edited": "Edited",
  "session.audit.display.priorityGiven": "Priority given",
  "session.audit.display.finishBy": "Finish by",
  "session.audit.display.installedOn": "Installed on",
  "session.audit.display.checkpoint": "Checkpoint",
  "session.audit.display.reasonForSkipping": "Reason for skipping",
  "session.audit.display.step": "Step",
  "session.audit.display.result": "Result",
  "session.audit.display.reading": "Reading",
  "session.audit.display.note": "Note",
  "session.audit.display.linkedWorkOrder": "Linked work order",
  "session.audit.display.temporaryFixReason": "Reason",
  "session.labels.pdfTitle": "Hum QR labels",
  "session.work-order-priority.targetText.hours": {
    one: "{count} hour",
    other: "{count} hours",
  },
  "session.work-order-priority.targetText.days": {
    one: "{count} day",
    other: "{count} days",
  },
  "session.schedule.cycleSummary.on": "{n} on",
  "session.schedule.cycleSummary.off": "{n} off",
  "session.ai.AI_FEATURES.ask_hum.label": "Ask Hum",
  "session.ai.AI_FEATURES.ask_hum.sends.label": "the question asked",
  "session.ai.AI_FEATURES.ask_hum.sends.label.2":
    "records, manual pages and readings it may cite",
  "session.ai.AI_FEATURES.triage_suggestions.label": "Triage suggestions",
  "session.ai.AI_FEATURES.triage_suggestions.sends.label": "request text",
  "session.ai.AI_FEATURES.triage_suggestions.sends.label.2": "request photos",
  "session.ai.AI_FEATURES.triage_suggestions.sends.label.3":
    "asset and location",
  "session.ai.AI_FEATURES.pm_drafts.label": "PM drafts",
  "session.ai.AI_FEATURES.pm_drafts.sends.label": "asset type and nameplate",
  "session.ai.AI_FEATURES.pm_drafts.sends.label.2": "manual pages",
  "session.ai.AI_FEATURES.pm_drafts.sends.label.3":
    "the words typed for the PM",
  "session.ai.AI_FEATURES.pm_drafts.sends.label.4": "the site’s language",
  "session.ai.AI_FEATURES.pm_drafts.sends.label.5":
    "this site’s earlier PMs and corrections",
  "session.ai.AI_FEATURES.pm_interval_proposals.label": "PM interval proposals",
  "session.ai.AI_FEATURES.pm_interval_proposals.sends.label":
    "asset type, make and model",
  "session.ai.AI_FEATURES.pm_interval_proposals.sends.label.2":
    "the PM’s title and interval",
  "session.ai.AI_FEATURES.pm_interval_proposals.sends.label.3":
    "its completed cycles",
  "session.ai.AI_FEATURES.pm_interval_proposals.sends.label.4":
    "its checks and their results",
  "session.ai.AI_FEATURES.pm_interval_proposals.sends.label.5":
    "its readings and their limits",
  "session.ai.AI_FEATURES.pm_interval_proposals.sends.label.6":
    "Breakdown work orders on its asset and their close-outs",
  "session.ai.AI_FEATURES.pm_interval_proposals.sends.label.7":
    "earlier proposals and their reasons",
  "session.ai.AI_FEATURES.week_drafts.label": "Week drafts",
  "session.ai.AI_FEATURES.week_drafts.sends.label": "PMs due",
  "session.ai.AI_FEATURES.week_drafts.sends.label.2": "open work orders",
  "session.ai.AI_FEATURES.week_drafts.sends.label.3": "crew hours available",
  "session.ai.AI_FEATURES.purchase_suggestions.label": "Purchase suggestions",
  "session.ai.AI_FEATURES.purchase_suggestions.sends.label": "parts used",
  "session.ai.AI_FEATURES.purchase_suggestions.sends.label.2": "stock levels",
  "session.ai.AI_FEATURES.purchase_suggestions.sends.label.3": "open orders",
  "session.ai.AI_FEATURES.nameplate_reading.label": "Nameplate reading",
  "session.ai.AI_FEATURES.nameplate_reading.sends.label": "nameplate photo",
  "session.ai.AI_FEATURES.nameplate_reading.sends.label.2":
    "asset type names and their fields",
  "session.ai.importMatching.label": "Import matching",
  "session.ai.importMatching.recognised":
    "column names Hum recognises and their place in the files, choices from Hum’s list such as statuses and units, the shape of codes, numbers and dates with their letters and digits hidden",
  "session.ai.importMatching.kinds": "the kinds of record Hum can import",
  "session.ai.importMatching.fields": "the names of Hum’s fields",
  "session.ai.importMatching.systems":
    "the names of other maintenance systems a file may come from",
  "session.ai.importMatching.types": "the names of Hum’s own asset types",
  "session.ai.importMatching.foundWords":
    "words on Hum’s own equipment list, such as “pump”, that Hum finds in asset names",
  "session.ai.importMatching.answers": "the units and schedules Hum knows",
  "session.ai.reportDrafts.label": "Report drafts",
  "session.ai.reportDrafts.request": "the words typed for the chart",
  "session.ai.reportDrafts.earlier": "what was asked earlier about it",
  "session.ai.reportDrafts.chart": "the chart’s settings",
  "session.ai.reportDrafts.picked": "answers to Hum’s questions",
  "session.ai.reportDrafts.measures": "the measures Hum offers",
  "session.ai.reportDrafts.equipmentTypes":
    "names of the site’s equipment types",
  "session.ai.reportDrafts.language": "the site’s language",
  "session.ai.similarFixes.label": "Similar past fixes",
  "session.ai.similarFixes.workOrders": "the number of earlier work orders",
  "session.ai.similarFixes.sameCause": "how many share a cause",
  "session.ai.similarFixes.sameRemedy": "how many share a remedy",
  "session.ai.similarFixes.samePart": "how many share a part",
  "session.ai.similarFixes.sameAsset": "how many are on the same asset",
  "session.ai.similarFixes.usualMinutes": "their usual time",
  "session.ai.ruleDrafts.label": "Rule drafts",
  "session.ai.ruleDrafts.request": "the words typed for the rule",
  "session.ai.ruleDrafts.matchedSubTypes": "the names of any work sub-types",
  "session.ai.ruleDrafts.matchedCrews": "crews",
  "session.ai.ruleDrafts.matchedPlaces": "places",
  "session.ai.ruleDrafts.matchedAssets":
    "assets at the site that those words match",
  "session.ai.firstWeekSuggestions.label": "First week suggestions",
  "session.ai.firstWeekSuggestions.step": "which setup step is next",
  "session.ai.firstWeekSuggestions.counts": "that step’s counts",
  "session.ai.firstWeekSuggestions.facts":
    "counts of unlabelled assets or switched-off PMs, critical ones separately",
  "session.ai.approverBrief.label": "Approver’s brief",
  "session.ai.approverBrief.workType": "the work type",
  "session.ai.approverBrief.titleAction":
    "any action word Hum recognises at the start of the title",
  "session.ai.approverBrief.faultWords":
    "fault words it recognises in the description",
  "session.ai.AI_MODE_LABELS.on": "On",
  "session.ai.AI_MODE_LABELS.own_key": "Own key",
  "session.ai.AI_MODE_LABELS.own_agent": "Own agent",
  "session.ai.AI_MODE_LABELS.local": "Local model",
  "session.ai.AI_MODE_LABELS.off": "Off",
  "session.ai-overview.humManaged": "Hum-managed",
  "session.ai-overview.noProvider": "None",
  "session.ai-overview.manualWork":
    "Every feature works with AI off. People can enter close-out fields by hand.",
  "session.ai-overview.notConfigured":
    "Hum’s AI provider isn’t set up for this installation yet, so nothing is sent. Manual work is unaffected.",
  "session.ai-overview.profileRemoved":
    "{provider} is no longer offered on this installation, so nothing is sent. Choose another provider.",
  "session.ai-overview.unreachable":
    "Close-out and other work are still available by hand.",
  "session.ai-overview.sends": "Sends {format}.",
  "session.ai-overview.wouldSend": "When on, it sends {format}.",
  "session.ai-overview.beforeOn": "{now} {wouldSend}",
  "session.ai-overview.listTwo": "{first} and {last}",
  "session.ai-overview.listMany": "{rest}, and {last}",
  "session.ai-overview.sendsNothingOff": "Off. Sends nothing.",
  "session.ai-overview.sendsNothingSite":
    "Sends nothing while AI is off at this site.",
  "session.ai-overview.sendsNothingUnavailable":
    "Sends nothing while the provider is unavailable.",
  "session.ai-overview.daysProblem": "Enter whole days from 1 to {max}.",
  "session.ai-overview.native.de": "Deutsch",
  "session.ai-overview.native.en": "English",
  "session.ai-overview.native.es": "Español",
  "session.ai-overview.native.fr": "Français",
  "session.ai-overview.native.it": "Italiano",
  "session.ai-overview.native.nl": "Nederlands",
  "session.ai-overview.native.pl": "Polski",
  "session.ai-overview.native.pt": "Português",
  "session.ai-overview.languageOption": "{native} ({english})",
  "session.ask.source.home": "Home",
  "session.ask.source.reports": "Reports",
  "session.ask.source.backlog": "Backlog",
  "session.ask.source.firstWeek": "Your first week",
  "session.ask.whichPms": "Which PMs should I switch on first?",
  "session.ask.whichAssets": "Which critical assets have no PM?",
  "session.ask.off": {
    one: "{count} PM is switched off.",
    other: "{count} PMs are switched off.",
  },
  "session.ask.onCritical": {
    one: "{count} of these covers a critical asset.",
    other: "{count} of these cover critical assets.",
  },
  "session.ask.noPm": {
    one: "{count} critical asset has no PM. Switched-off PMs and route stops count as coverage.",
    other:
      "{count} critical assets have no PM. Switched-off PMs and route stops count as coverage.",
  },
  "session.ask.jobs": {
    one: "{count} matching work order in Backlog on {at}.",
    other: "{count} matching work orders in Backlog on {at}.",
  },
  "session.ask.before": "It was {count} on {at}.",
  "session.ask.noHistory":
    "Hum has no complete record for {at}, so it can’t compare.",
  "session.ask.question.selection": "What is selected?",
  "session.ask.question.clear": "Clear the filters",
  "session.ask.selection.filter": "{field} “{name}”",
  "session.ask.selection.filters":
    "This conversation is filtered by {filters}.",
  "session.ask.selection.whole":
    "No filters are on in this conversation, so it covers the whole Backlog.",
  "session.ask.selection.cleared":
    "Clearing filters here doesn’t change the filters on the page.",
  "session.ask.selection.live": "Hum reads Backlog as it is each time you ask.",
  "session.ask.selection.dated":
    "This conversation stays on that date and time. Later changes don’t show.",
  "session.ask.selection.leftOut": {
    one: "{count} more work order in Backlog doesn’t match the filters.",
    other: "{count} more work orders in Backlog don’t match the filters.",
  },
  "session.ask.selection.estimated":
    "Every matching work order has a complete estimate.",
  "session.ask.selection.missing": {
    one: "{count} of the matching work orders has no complete estimate. It is in the count but adds no labour hours.",
    other:
      "{count} of the matching work orders have no complete estimate. They are in the count but add no labour hours.",
  },
  "session.ask.selection.outside":
    "Backlog itself leaves out work that is Requested, Scheduled with a day and shift, In progress, On hold, Complete, Closed or Cancelled.",
  "session.ask.draft":
    "You asked for a follow-up to {source}. Nothing is created until you review and save it.",
  "session.ask.draftHelp":
    "To draft a follow-up, type “draft a follow-up:” and its title.",
  "session.ask.unsupported":
    "Hum can’t answer that from these jobs. Ask which jobs match, or about priority, such as “show P1”.",
  "session.ask.notAllowed": "Only a Planner can draft a follow-up work order.",
  "session.ask.unavailable":
    "Hum’s records for these jobs are incomplete, so it can’t answer.",
  "session.ask.unverified":
    "Hum couldn’t check your access, so this conversation is hidden. Try again.",
  "session.ask.ended.changed":
    "Your access or this site’s AI settings changed, so this conversation was cleared.",
  "session.ask.ended.ai_off":
    "Ask Hum is off at this site. Your records are still here.",
  "session.ask.ended.no_access":
    "You can’t open what this conversation was about, so it was cleared.",
  "session.ask.ended.signed_out": "Sign in again to ask Hum.",
  "session.asset-criticality.criticalityText":
    "Crit {criticalityLevel}: {join}",
  "session.asset-lifecycle.assetChildrenDescription.children": {
    one: "{count} child asset",
    other: "{count} child assets",
  },
  "session.asset-lifecycle.assetChildrenDescription.underIt": {
    one: "{children} and {count} asset under it",
    other: "{children} and {count} assets under it",
  },
  "session.asset-lifecycle.assetChildrenDescription.underThem": {
    one: "{children} and {count} asset under them",
    other: "{children} and {count} assets under them",
  },
  "session.asset-lifecycle.eventActor": " (company)",
  "session.asset-lifecycle.assetEventLine.title": "{asset} moved out to {to}",
  "session.asset-lifecycle.assetEventLine.title.2":
    "{asset} moved here from {from}",
  "session.asset-lifecycle.assetEventLine.title.3": "Moved from {from} to {to}",
  "session.asset-lifecycle.assetEventLine.title.4":
    "Moved with {cause} to {to}",
  "session.asset-lifecycle.assetEventLine.title.5": "Moved up to {to}",
  "session.asset-lifecycle.assetEventLine.detail": "{cause} was retired.",
  "session.asset-lifecycle.assetEventLine.title.6": "Retired",
  "session.asset-lifecycle.assetEventLine.title.7": "Retired with {cause}",
  "session.asset-lifecycle.assetEventLine.title.8": "Restored to In storage",
  "session.asset-lifecycle.retiredChildrenLine": {
    one: "Its {count} child asset moved up to {nameOf}.",
    other: "Its {count} child assets moved up to {nameOf}.",
  },
  "session.asset-lifecycle.retiredChildrenLine.2": {
    one: "It was retired with {count} asset beneath it.",
    other: "It was retired with {count} assets beneath it.",
  },
  "session.asset-picture.pictureRenditionPath":
    "{original}{join}size={pictureEdge}",
  "session.asset-types.fieldKindLabels.text": "Text",
  "session.asset-types.fieldKindLabels.number": "Number",
  "session.asset-types.fieldKindLabels.date": "Date",
  "session.asset-types.fieldKindLabels.choice": "Choice",
  "session.asset-types.fieldKindLabels.boolean": "Yes / No",
  "session.asset-types.criticalityLabels.safety": "Safety",
  "session.asset-types.criticalityLabels.production": "Production",
  "session.asset-types.criticalityLabels.quality": "Quality",
  "session.asset-types.criticalityLabels.repairCost": "Repair cost",
  "session.asset-types.criticalityAnchors.safety": "No risk",
  "session.asset-types.criticalityAnchors.safety.2": "Serious injury possible",
  "session.asset-types.criticalityAnchors.production": "None",
  "session.asset-types.criticalityAnchors.production.2":
    "The line or plant stops",
  "session.asset-types.criticalityAnchors.quality": "No effect",
  "session.asset-types.criticalityAnchors.quality.2":
    "Product scrapped or recalled",
  "session.asset-types.criticalityAnchors.repairCost": "Minor",
  "session.asset-types.criticalityAnchors.repairCost.2": "Major expense",
  "session.asset-types.standardAssetFields": "Name",
  "session.asset-types.standardAssetFields.2": "Code",
  "session.asset-types.standardAssetFields.3": "Location",
  "session.asset-types.standardAssetFields.4": "Parent asset",
  "session.asset-types.standardAssetFields.5": "Asset state",
  "session.asset-types.standardAssetFields.6": "Criticality",
  "session.asset-types.standardAssetFields.7": "Make",
  "session.asset-types.standardAssetFields.8": "Model",
  "session.asset-types.standardAssetFields.9": "Serial number",
  "session.asset-types.standardAssetFields.10": "Installed",
  "session.asset-types.assetTypeProblemMessages.blank": "Enter a name.",
  "session.asset-types.assetTypeProblemMessages.too_long":
    "Use 200 characters or fewer.",
  "session.asset-types.assetTypeProblemMessages.taken":
    "Another asset type already has this name.",
  "session.asset-types.assetTypeProblemMessages.taken_archived":
    "An archived asset type has this name. Bring it back, or choose another name.",
  "session.asset-types.assetTypeProblemMessages.bad_drawing":
    "Choose a drawing from the list.",
  "session.asset-types.assetTypeProblemMessages.copy_missing":
    "Choose a type to copy from.",
  "session.asset-types.assetTypeProblemMessages.bad_answers":
    "Answer every question from 1 to 5.",
  "session.asset-types.assetTypeProblemMessages.field_taken":
    "This type already has a field with this name.",
  "session.asset-types.assetTypeProblemMessages.standard_field":
    "Every asset already has this field.",
  "session.asset-types.assetTypeProblemMessages.too_many_fields":
    "A type can have up to 100 extra fields.",
  "session.asset-types.assetTypeProblemMessages.bad_kind":
    "Choose a field type.",
  "session.asset-types.assetTypeProblemMessages.kind_locked":
    "The field type is locked because assets already have saved values here.",
  "session.asset-types.assetTypeProblemMessages.unit_too_long":
    "Use 20 characters or fewer.",
  "session.asset-types.assetTypeProblemMessages.too_few_options":
    "Add at least 2 choices.",
  "session.asset-types.assetTypeProblemMessages.too_many_options":
    "Use 100 choices or fewer.",
  "session.asset-types.assetTypeProblemMessages.option_blank":
    "Enter a name for each choice.",
  "session.asset-types.assetTypeProblemMessages.option_too_long":
    "Use 200 characters or fewer for each choice.",
  "session.asset-types.assetTypeProblemMessages.option_taken":
    "Give each choice a different name.",
  "session.asset-types.assetTypeProblemMessages.option_unknown":
    "A choice changed while you were editing. Reload and try again.",
  "session.asset-types.assetTypeProblemMessages.too_many_default_pms":
    "A type can have up to 100 default PMs.",
  "session.asset-types.assetTypeProblemMessages.pm_title_blank":
    "Enter a PM title",
  "session.asset-types.assetTypeProblemMessages.pm_title_too_long":
    "Use 200 characters or fewer.",
  "session.asset-types.assetTypeProblemMessages.pm_title_taken":
    "This type already has a default PM with this title",
  "session.asset-types.assetTypeProblemMessages.interval_not_whole":
    "Enter a whole number of days, 1 or more.",
  "session.asset-types.assetTypeProblemMessages.interval_too_long":
    "Use 36,500 days or fewer.",
  "session.asset-types.assetTypeProblemMessages.lead_not_whole":
    "Enter a whole number of days, 0 or more.",
  "session.asset-types.assetTypeProblemMessages.lead_not_shorter":
    "Must be fewer days than the repeat.",
  "session.asset-types.assetTypeProblemMessages.too_many_steps":
    "A PM can have up to 200 steps.",
  "session.asset-types.assetTypeProblemMessages.step_too_long":
    "Use 200 characters or fewer for each step.",
  "session.asset-types.defaultPmProblemMessage.pm_title_taken":
    "{type} already has a default PM with this title",
  "session.asset-types.defaultPmProblemMessage.lead_not_shorter": {
    one: "Must be fewer days than the repeat. This PM repeats every {count} day.",
    other:
      "Must be fewer days than the repeat. This PM repeats every {count} days.",
  },
  "session.asset-types.assetTypeErrorMessages.bad_request":
    "Hum couldn’t read that change. Reload and try again.",
  "session.asset-types.assetTypeErrorMessages.role_refused":
    "Only a company-level Manager or Admin can change asset types. The page now shows what you can do.",
  "session.asset-types.assetTypeErrorMessages.not_found":
    "This asset type isn’t available. It may be at a site you left.",
  "session.asset-types.assetTypeErrorMessages.field_not_found":
    "This field changed while you were editing. Reload and try again.",
  "session.asset-types.assetTypeErrorMessages.default_pm_not_found":
    "This default PM changed while you were editing. Reload and try again.",
  "session.asset-types.assetTypeErrorMessages.version_conflict":
    "Someone else changed this type while you were editing. Check the latest version and try again.",
  "session.asset-types.assetTypeErrorMessages.starter_locked":
    "Starter types can’t be archived.",
  "session.asset-types.assetTypeErrorMessages.type_in_use":
    "Only a custom type with no assets can be archived. Change those assets to another type first.",
  "session.asset-types.assetTypeErrorMessages.archived":
    "Bring this type back before changing it.",
  "session.asset-types.assetTypeErrorMessages.signed_out":
    "Sign in again to continue.",
  "session.asset-types.assetTypeErrorMessages.session_ended":
    "Sign in again to continue.",
  "session.asset-types.assetValueProblemMessages.required":
    "Fill in this field.",
  "session.asset-types.assetValueProblemMessages.wrong_kind":
    "Enter a value of the right kind.",
  "session.asset-types.assetValueProblemMessages.too_long":
    "Use 1,000 characters or fewer.",
  "session.asset-types.assetValueProblemMessages.bad_date":
    "Enter a real date.",
  "session.asset-types.assetValueProblemMessages.not_offered":
    "Choose one of the offered choices.",
  "session.asset-types.formatAssetValue": "Yes",
  "session.asset-types.formatAssetValue.2": "No",
  "session.assets.assetStateLabels.in_service": "In service",
  "session.assets.assetStateLabels.out_of_service": "Out of service",
  "session.assets.assetStateLabels.in_storage": "In storage",
  "session.assets.assetStateLabels.retired": "Retired",
  "session.backlog.title": "Backlog",
  "session.backlog.count": {
    one: "{count} work order",
    other: "{count} work orders",
  },
  "session.backlog.noTarget": "No target set",
  "session.backlog.noData": "No data",
  "session.backlog.onTarget": "On target",
  "session.backlog.overTarget": "Over target",
  "session.backlog.targetAtMost": "target at most {limit}",
  "session.backlog.definitionCount": {
    one: "Target: at most {count} work order.",
    other: "Target: at most {count} work orders.",
  },
  "session.backlog.definitionHours": "Target: at most {hours} labour hours.",
  "session.backlog.limits.count": "Backlog limit (work orders)",
  "session.backlog.limits.countHelp":
    "Reports show Backlog as over target above this many work orders. Leave it blank for no target.",
  "session.backlog.limits.hours": "Backlog limit (labour hours)",
  "session.backlog.limits.hoursHelp":
    "Reports show Backlog as over target above this many estimated hours. Leave it blank for no target.",
  "session.backlog.limits.notWhole":
    "Give the limit as a whole number, like 20, or leave it blank.",
  "session.backlog.limits.notOneDecimal":
    "Give the limit in hours with one decimal place at most, like 150.5, or leave it blank.",
  "session.backlog.limits.notAboveZero":
    "The limit must be above zero. Leave it blank for no target.",
  "session.backlog.limits.tooHigh": "The limit can be {max} at most.",
  "session.backlog.limits.save": "Save limit",
  "session.backlog.limits.saved": "Backlog limit saved",
  "session.backlog.limits.loadFailed": "The Backlog limits didn’t load.",
  "session.backlog.limits.refused":
    "Your role here no longer lets you change the Backlog limits.",
  "session.backlog.limits.unreachable":
    "Couldn’t reach Hum. Save the Backlog limits again when you’re connected.",
  "session.backlog.limits.failed":
    "Hum didn’t save the Backlog limits. Try again.",
  "session.backlog.howCounted": "How this is counted",
  "session.backlog.orders": "Matching work orders",
  "session.backlog.refresh": "Refresh",
  "session.backlog.refreshed": "Last refreshed {at}",
  "session.backlog.priority": "P{level}",
  "session.backlog.clear": "Backlog is clear",
  "session.backlog.loading": "Loading Backlog",
  "session.backlog.loadFailed": "Couldn’t load Backlog",
  "session.backlog.errorBody": "Nothing was changed. Try again.",
  "session.backlog.offlineNothing": "Connect to Hum to load Backlog.",
  "session.backlog.accessTitle": "You can’t see Backlog at this site",
  "session.backlog.accessBody":
    "Ask an Admin for a role that reads site records.",
  "session.backlog.targetSubset": "Targets apply to the whole site",
  "session.backlog.showAs": "Show Backlog as",
  "session.backlog.showAs.headline": "Headline",
  "session.backlog.showAs.bars": "Priority bars",
  "session.backlog.showAs.table": "Table",
  "session.backlog.filters": "Filter Backlog",
  "session.backlog.field.asset": "Asset",
  "session.backlog.field.location": "Location",
  "session.backlog.field.priority": "Priority",
  "session.backlog.field.assignee": "Assigned to",
  "session.backlog.all.asset": "All assets",
  "session.backlog.all.location": "All locations",
  "session.backlog.all.priority": "All priorities",
  "session.backlog.all.assignee": "Anyone or no one",
  "session.backlog.filterGone": "Not in Backlog now",
  "session.backlog.clearFilters": "Clear filters",
  "session.backlog.noMatches": "No work orders match these filters",
  "session.backlog.noMatchesBody":
    "Clear the filters to see the whole Backlog.",
  "session.backlog.byPriority": "By priority",
  "session.backlog.showAll": "Show all priorities",
  "session.backlog.column.workOrder": "Work order",
  "session.backlog.column.status": "Status",
  "session.backlog.cell": "{column}: {value}",
  "session.backlog.noAsset": "No asset",
  "session.backlog.noOneAssigned": "No one assigned",
  "session.backlog.measure": "Show first",
  "session.backlog.measureCount": "Work orders",
  "session.backlog.measureHours": "Labour hours",
  "session.backlog.hours": "{hours} h",
  "session.backlog.hoursUnknown": "No estimates",
  "session.backlog.hoursLabelled": "Labour hours: {hours}",
  "session.backlog.missing": {
    one: "{count} missing estimate",
    other: "{count} missing estimates",
  },
  "session.backlog.showMissing": "Show missing estimates",
  "session.backlog.showAllOrders": "Show all work orders",
  "session.backlog.missingOrders": "Missing estimates",
  "session.backlog.noneMissing": "Every work order has an estimate",
  "session.backlog.noneMissingSubset":
    "Every matching work order has an estimate",
  "session.report-handover.draftedByHum": "Drafted by Hum",
  "session.report-handover.commentary":
    "Commentary, not checked against the report",
  "session.report-handover.note": "Note, not checked against the report",
  "session.report-handover.chartTitle":
    "Chart title, not checked against the report",
  "session.report-handover.backlogCount": "Backlog",
  "session.report-handover.backlogHours": "Backlog labour hours",
  "session.report-handover.pmCompliance": "PM compliance",
  "session.report-handover.filtered": "{name} (filtered)",
  "session.report-handover.period": "{name}, {from} to {to}",
  "session.report-handover.noGroup": "Not set",
  "session.report-handover.statement": "{name}: {figure}",
  "session.report-handover.partialHours": "{hours}, {missing}",
  "session.report-handover.onTime": {
    one: "{percent}% of {count} due cycle on time",
    other: "{percent}% of {count} due cycles on time",
  },
  "session.reportChart.personalReference": "Personal reference: {label}",
  "session.reportChart.problem.notOffered":
    "This measure can’t be drawn this way yet. Show it as a number, bars or a table.",
  "session.reportChart.problem.needsDates":
    "This measure has no dated history to draw over time. Choose a view without dates.",
  "session.reportChart.problem.needsGroup":
    "This view compares parts. Group the chart first.",
  "session.reportChart.problem.needsInterval":
    "These bars follow dates. Choose a day, week or month for each bar.",
  "session.reportChart.problem.oneSeries":
    "This view shows the whole measure. Clear the grouping to use it.",
  "session.reportChart.problem.timeOrGroup":
    "Bars can follow dates or groups, not both. Clear one of them.",
  "session.reportChart.problem.stackNotOffered":
    "This measure can’t be split that way. Choose another split.",
  "session.reportChart.problem.sameAsGroup":
    "The bars already use this grouping. Choose another split.",
  "session.reportChart.problem.tooPrecise":
    "This measure isn’t that precise. Show fewer decimals.",
  "session.reportChart.problem.over100":
    "A percentage can’t go over 100. Enter 100 or less.",
  "session.reportChart.problem.scaleOrder":
    "The scale must end above where it starts.",
  "session.reportChart.problem.startsAtZero":
    "Bars and areas start at zero so their sizes compare fairly. Clear the scale’s start.",
  "session.reportChart.problem.needsMax":
    "Enter the value where the gauge ends.",
  "session.reportChart.problem.tooManySeries":
    "A line chart shows up to {most} groups. Filter the chart or clear the grouping.",
  "session.reportChart.problem.tooManyParts":
    "This view shows up to {most} parts. Filter the chart or show a table.",
  "session.reportChart.problem.tooManyPoints":
    "This chart shows up to {most} points. Choose a longer interval, shorter dates or a filter.",
  "session.report-formula.count": "Count",
  "session.report-formula.count.help": "How many records there are",
  "session.report-formula.sum": "Sum",
  "session.report-formula.sum.help": "Add up a value from every record",
  "session.report-formula.average": "Average",
  "session.report-formula.average.help":
    "Add up a value, then divide by the number of records",
  "session.report-formula.add": "Add",
  "session.report-formula.add.help": "Two values with the same unit",
  "session.report-formula.subtract": "Subtract",
  "session.report-formula.subtract.help":
    "Take one value from another with the same unit",
  "session.report-formula.multiply": "Multiply",
  "session.report-formula.multiply.help":
    "Multiply a value by a number or a percentage",
  "session.report-formula.divide": "Divide",
  "session.report-formula.divide.help":
    "Divide by a number, or get a rate such as cost per hour",
  "session.report-formula.percentage": "Percentage",
  "session.report-formula.percentage.help":
    "What share one total is of another",
  "session.report-formula.smallest": "Smallest",
  "session.report-formula.smallest.help": "The lowest value in any record",
  "session.report-formula.largest": "Largest",
  "session.report-formula.largest.help": "The highest value in any record",
  "session.report-formula.if": "If",
  "session.report-formula.if.help":
    "Use one value when a condition is met, and another when it isn’t",
  "session.report-formula.unit.number": "a plain number",
  "session.report-formula.unit.percent": "percent",
  "session.report-formula.unit.hours": "hours",
  "session.report-formula.unit.work_orders": "work orders",
  "session.report-formula.unit.records": "records",
  "session.report-formula.per.hours": "hour",
  "session.report-formula.per.work_orders": "work order",
  "session.report-formula.per.records": "record",
  "session.report-formula.rate": "{amount} per {per}",
  "session.report-formula.percent": "{value}%",
  "session.report-formula.workOrderAmount": {
    one: "{value} work order",
    other: "{value} work orders",
  },
  "session.report-formula.recordAmount": {
    one: "{value} record",
    other: "{value} records",
  },
  "session.report-formula.unknown": "Unknown",
  "session.report-formula.noResult": "No result",
  "session.report-formula.restricted": "You can’t see this result",
  "session.report-formula.restrictedWhy":
    "This uses information you don’t have access to.",
  "session.report-formula.missingWhy":
    "This stays unknown until the missing values are recorded.",
  "session.report-formula.noRecordsWhy":
    "There are no records to work this out from.",
  "session.report-formula.divideByZeroWhy":
    "This would divide by zero, so there is no result.",
  "session.report-formula.problem.malformed":
    "Hum can’t read this calculation. Check each part and try again.",
  "session.report-formula.problem.too_large":
    "This calculation has too many parts. Use fewer.",
  "session.report-formula.problem.number":
    "Enter a number with up to 12 digits and 4 decimal places, like 1000 or 7.5.",
  "session.report-formula.problem.name": "Give a name of 1 to 40 characters.",
  "session.report-formula.problem.range":
    "Give the range a start, an end or both, with the start no higher than the end.",
  "session.report-formula.problem.classes":
    "Give each class its own name, and limits that go up from one class to the next.",
  "session.report-formula.problem.unknown_class":
    "This rule uses a class that isn’t set up. Choose another one.",
  "session.report-formula.problem.unknown_field":
    "This uses a value that isn’t available here. Choose another one.",
  "session.report-formula.problem.needs_total":
    "Choose how to combine the records first, such as a sum or an average.",
  "session.report-formula.problem.nested_total":
    "This already combines the records. Use the value from each record instead.",
  "session.report-formula.problem.ratio_per_record":
    "Total both sides first, then divide one total by the other.",
  "session.report-formula.problem.units_differ":
    "These use different units: {left} and {right}. Choose two values with the same unit.",
  "session.report-formula.problem.units_unsupported":
    "Hum can’t multiply or divide {left} and {right} together.",
  "session.report-formula.goneField": "A value no longer available",
  "session.report-formula.result": "the result",
  "session.report-formula.countOf": "Number of records",
  "session.report-formula.sumOf": "Sum of {of}",
  "session.report-formula.averageOf": "Average of {of}",
  "session.report-formula.smallestOf": "Smallest {of}",
  "session.report-formula.largestOf": "Largest {of}",
  "session.report-formula.percentageOf": "{left} as a percentage of {right}",
  "session.report-formula.ifOf": "{yes} if {when}, otherwise {no}",
  "session.report-formula.where": "{value} where {when}",
  "session.report-formula.compare.lt": "{left} is less than {right}",
  "session.report-formula.compare.lte": "{left} is at most {right}",
  "session.report-formula.compare.eq": "{left} is {right}",
  "session.report-formula.compare.neq": "{left} is not {right}",
  "session.report-formula.compare.gte": "{left} is at least {right}",
  "session.report-formula.compare.gt": "{left} is more than {right}",
  "session.report-formula.range": "{value} is {range}",
  "session.report-formula.range.atLeast": "at least {value}",
  "session.report-formula.range.above": "above {value}",
  "session.report-formula.range.atMost": "at most {value}",
  "session.report-formula.range.below": "below {value}",
  "session.report-formula.range.both": "{low} and {high}",
  "session.report-formula.known": "{value} is recorded",
  "session.report-formula.class": "the class is {name}",
  "session.report-formula.and": " and ",
  "session.report-formula.or": " or ",
  "session.report-formula.step": "{what}: {amount}",
  "session.report-formula.stepFrom": {
    one: "From {count} record",
    other: "From {count} records",
  },
  "session.report-formula.stepMissing": {
    one: "{count} record is missing a value",
    other: "{count} records are missing a value",
  },
  "session.report-formula.stepKnown": "The known values come to {amount}",
  "session.report-formula.classIs": "{name}: {range}",
  "session.report-draft.measure.backlog_count": "Work orders in the backlog",
  "session.report-draft.measure.backlog_hours": "Labour hours in the backlog",
  "session.report-draft.measure.downtime": "Downtime",
  "session.report-draft.measure.time_to_repair": "Time to repair",
  "session.report-draft.measure.time_between_stops": "Time between stops",
  "session.report-draft.measure.cost_total": "Maintenance cost",
  "session.report-draft.measure.cost_labour": "Labour cost",
  "session.report-draft.measure.cost_parts": "Parts cost",
  "session.report-draft.measure.cost_services": "Services cost",
  "session.report-draft.measure.cost_other": "Other cost",
  "session.report-draft.measure.parts_issued": "Parts issued",
  "session.report-draft.measure.parts_returned": "Parts returned",
  "session.report-draft.measure.parts_net_used": "Parts used",
  "session.report-draft.measure.pm_compliance": "PM compliance",
  "session.report-draft.words.backlog_count":
    "backlog,open work,open work orders",
  "session.report-draft.words.backlog_hours":
    "backlog,backlog hours,hours of work,labour hours",
  "session.report-draft.words.downtime":
    "downtime,down time,hours stopped,hours down,time stopped",
  "session.report-draft.words.time_to_repair":
    "time to repair,repair time,repair times,mttr,how long repairs take",
  "session.report-draft.words.time_between_stops":
    "time between stops,time between failures,mtbf,how often they stop",
  "session.report-draft.words.cost_total": "cost,costs,spend,spending,spent",
  "session.report-draft.words.cost_labour":
    "labour cost,labour costs,labor cost,labor costs,cost of labour",
  "session.report-draft.words.cost_parts":
    "parts cost,parts costs,part costs,cost of parts",
  "session.report-draft.words.cost_services":
    "services cost,service cost,service costs,cost of services,contractor cost,contractor costs",
  "session.report-draft.words.cost_other": "other cost,other costs",
  "session.report-draft.words.parts_issued":
    "parts issued,issued parts,parts issues",
  "session.report-draft.words.parts_returned":
    "parts returned,returned parts,parts returns",
  "session.report-draft.words.parts_net_used":
    "parts used,part usage,parts usage,used parts,net used",
  "session.report-draft.words.pm_compliance":
    "compliance,pms on time,on-time pms,overdue pms,late pms",
  "session.report-draft.words.place":
    "line,lines,area,areas,hall,halls,building,buildings,bay,bays,zone,zones,cell,cells,room,rooms,floor,floors,aisle,aisles,department,departments,workshop,workshops,location,locations,plant,plants,site,sites",
  "session.report-draft.words.except":
    "except,excluding,exclude,excludes,without,not,non,don’t,outside,other than,everything but,all but,anything but,instead of,rather than,apart from,aside from,besides,ignore,ignoring,remove,clear,drop",
  "session.report-draft.words.range": "and,or,to,through,&,+",
  "session.report-draft.words.leftOut": "excluded,removed,left out",
  "session.report-draft.words.leadsToPlace":
    "in,at,on,for,from,to,into,inside,within,across,around,near,under,throughout",
  "session.report-draft.words.swap": "instead",
  "session.report-draft.words.path":
    "in,in the,on,on the,of,of the,at,at the,inside,inside the,within,within the",
  "session.report-draft.words.wholeSite": "site,plant,everywhere,everything",
  "session.report-draft.words.groupedBy": "by,per",
  "session.report-draft.words.chart": "chart,charts,graph,graphs,plot,plots",
  "session.report-draft.words.filter": "filter,filters,filtered",
  "session.report-draft.words.filler":
    "the,a,an,this,that,these,those,my,our,its,their,each,every,all,any,both,whole,entire,just,only",
  "session.report-draft.words.plain":
    "i,me,we,you,us,it,them,please,hum,try,go,move,visualise,visualize,down,about,show,see,view,know,draft,make,use,give,get,find,list,compare,display,create,build,add,put,want,need,keep,start,switch,change,track,sort,sorted,order,ordered,group,grouped,rank,ranked,split,break,broken,is,are,was,were,be,has,have,had,do,does,did,can,could,would,what,which,how,much,many,when,where,why,of,as,with,than,then,also,now,instead,again,too,late,overdue,current,open,total,average,mean,overall,wide,number,count,counts,sum,share,percentage,percent,rate,trend,most,least,more,less,fewer,fewest,highest,lowest,high,low,higher,lower,top,bottom,best,worst,biggest,smallest,longest,shortest,first,last,ascending,descending,past,previous,recent,since,until,till,before,after,between,during,today,yesterday,date,dates,time,day,days,week,weeks,month,months,quarter,quarters,year,years,hour,hours,daily,weekly,monthly,quarterly,yearly,annual,end,beginning,q1,q2,q3,q4,january,february,march,april,may,june,july,august,september,october,november,december,jan,feb,mar,apr,jun,jul,aug,sep,sept,oct,nov,dec,monday,tuesday,wednesday,thursday,friday,saturday,sunday,table,tables,bar,bars,headline,figure,figures,report,title,comparison,priority,priorities,age,status,type,types,crew,crews,plan,plans,work,job,jobs,orders,pm,pms,maintenance,repair,repairs,labour,labor,parts,part,services,asset,assets,machine,machines,equipment,like,simple,quick,glance,detail",
  "session.report-draft.assumed.measure": "Measured by {measure}.",
  "session.report-draft.assumed.dates":
    "From {from} to {to}. These dates stay fixed.",
  "session.report-draft.assumed.days": {
    one: "The last {count} day.",
    other: "The last {count} days.",
  },
  "session.report-draft.assumed.usualDays": {
    one: "You gave no dates, so Hum used the last {count} day.",
    other: "You gave no dates, so Hum used the last {count} days.",
  },
  "session.report-draft.assumed.sharedDates":
    "Follows the report’s dates, {from} to {to} today.",
  "session.report-draft.assumed.movingDates":
    "From {from} to {to} today. These dates move with the calendar.",
  "session.report-draft.assumed.allEquipment":
    "The equipment type filter is off, so every asset type counts.",
  "session.report-draft.assumed.now": "The backlog as it is now.",
  "session.report-draft.assumed.equipment":
    "Only assets whose type is {name} now.",
  "session.report-draft.assumed.location":
    "Only {name} and any location inside it.",
  "session.report-draft.assumed.mostFirst": "Most hours first.",
  "session.report-draft.assumed.leastFirst": "Fewest hours first.",
  "session.report-draft.assumed.leftOut":
    "Some of the chart’s old title, options, formula or comparison no longer fit, so Hum left them out.",
  "session.report-calculation.dates": "{from} to {to}",
  "session.report-calculation.soFar": "{dates}, so far",
  "session.report-calculation.noTimeWhy": "No time has passed in these dates.",
  "session.report-calculation.beforeHistoryWhy":
    "Hum has no records from these dates.",
  "session.report-calculation.incompleteHistoryWhy":
    "Hum’s records start partway through these dates.",
  "session.report-calculation.cannotCompare": "Can’t compare",
  "session.report-calculation.noChange": "No change",
  "session.report-calculation.up": "Up {amount}",
  "session.report-calculation.down": "Down {amount}",
  "session.report-calculation.points": {
    one: "{value} percentage point",
    other: "{value} percentage points",
  },
  "session.report-calculation.live":
    "Choose dates to compare this calculation.",
  "session.report-calculation.periodNotStarted": "These dates start on {day}.",
  "session.report-calculation.comparisonNotStarted":
    "The comparison dates start on {day}.",
  "session.report-calculation.input.estimatedHours": "Estimated hours",
  "session.report-calculation.input.due": "Due PM cycles",
  "session.report-calculation.input.onTime": "On-time PM cycles",
  "session.report-calculation.input.early": "Early PM cycles",
  "session.report-calculation.input.late": "Late PM cycles",
  "session.report-calculation.input.overdue": "Overdue PM cycles",
  "session.report-calculation.input.skipped": "Skipped PM cycles",
  "session.report-calculation.input.paused": "Paused PM cycles",
  "session.report-calculation.input.switchedOff": "Switched-off PM cycles",
  "session.chart-insight.figure": "{measure}: {amount}.",
  "session.chart-insight.counted": "Records counted: {counted} of {records}.",
  "session.chart-insight.dates": "Dates: {dates}.",
  "session.chart-insight.noDates": "No date range applies to this figure.",
  "session.chart-insight.wholeSite": "Covers the whole site.",
  "session.chart-insight.filtered": "Filtered by: {fields}.",
  "session.chart-insight.chosen": "Covers only your choice.",
  "session.chart-insight.chosenNamed": "Covers only your choice: {choice}.",
  "session.chart-insight.asOf": "Records read {at}.",
  "session.chart-insight.filter.asset": "asset",
  "session.chart-insight.filter.assetType": "asset type",
  "session.chart-insight.filter.location": "location",
  "session.chart-insight.filter.priority": "priority",
  "session.chart-insight.filter.assignee": "assignee",
  "session.chart-insight.filter.crew": "crew",
  "session.chart-insight.filter.plan": "PM",
  "session.chart-insight.filter.part": "part",
  "session.chart-insight.filter.storeroom": "storeroom",
  "session.chart-insight.datesNotReached": "These dates haven’t started yet.",
  "session.chart-insight.change.known":
    "It was {before} for {dates}. Change: {change}.",
  "session.chart-insight.change.restricted":
    "The comparison uses information you don’t have access to.",
  "session.chart-insight.change.beforeHistory":
    "Hum has no records from the comparison dates.",
  "session.chart-insight.change.incompleteHistory":
    "Hum’s records don’t cover all the dates compared.",
  "session.chart-insight.change.datesNotReached":
    "Some of the dates to compare haven’t started yet.",
  "session.chart-insight.change.emptyPeriod":
    "No time has passed in some of the dates to compare.",
  "session.chart-insight.change.nothingDue":
    "No PM cycles were due in some of the dates to compare.",
  "session.chart-insight.change.incompleteFigure":
    "One of the figures to compare is missing information.",
  "session.chart-insight.gap.missingEstimates": {
    one: "{count} work order has no estimate, so its hours are missing.",
    other: "{count} work orders have no estimate, so their hours are missing.",
  },
  "session.chart-insight.gap.leftOut": {
    one: "{count} PM cycle is left out by the definition.",
    other: "{count} PM cycles are left out by the definition.",
  },
  "session.chart-insight.gap.ongoing": {
    one: "{count} stop is still going.",
    other: "{count} stops are still going.",
  },
  "session.chart-insight.gap.noCost": {
    one: "{count} charge has no price or rate, so its cost is missing.",
    other: "{count} charges have no price or rate, so their cost is missing.",
  },
  "session.chart-insight.gap.nothingDue": "No PM cycles were due.",
  "session.chart-insight.gap.noEvents": "No stops to measure in these dates.",
  "session.chart-insight.gap.excludesLabour":
    "You don’t have access to labour cost, so it isn’t shown.",
  "session.chart-insight.gap.mixedUnits":
    "These parts are held in different units, so Hum doesn’t add them up.",
  "session.chart-insight.gap.noHistory": "Hum has no records for this yet.",
  "session.chart-insight.gap.historyStarts":
    "Hum’s records for this start {at}.",
  "session.chart-insight.observed.change": "Went from {before} to {now}.",
  "session.chart-insight.observed.share": "{label}: {value} of {total}.",
  "session.chart-insight.observed.apart":
    "{label}: {value}, compared with {total} overall.",
  "session.labour.crewSize": "Planned crew size",
  "session.labour.crewSizeHelp": "People needed, whoever is assigned",
  "session.labour.crewSizeProblem":
    "Give the crew size as a whole number, 1 to 999.",
  "session.labour.hours": "Labour hours",
  "session.labour.override": "Labour hours set by planner",
  "session.labour.overrideLabel": "Labour hours (optional)",
  "session.labour.overrideHelp":
    "{calculated}. Type hours to replace it, or leave this blank.",
  "session.labour.overrideProblem":
    "Give the labour hours as a number from 0.01 to 9999, like 7.5, or leave them blank.",
  "session.labour.useCalculated": "Use calculated hours",
  "session.labour.calculated": "Hum calculates {hours}",
  "session.labour.calculatedFrom":
    "Hum calculates this from duration and crew size",
  "session.labour.setByPlanner": "{hours} set by a planner",
  "session.labour.needsDuration": "Needs a duration",
  "session.labour.needsCrewSize": "Needs a crew size",
  "session.labour.needsBoth": "Needs a duration and crew size",
  "session.report.field.assetType": "Asset type",
  "session.report.field.assetState": "Asset state",
  "session.report.field.status": "Status",
  "session.report.field.priority": "Priority",
  "session.report.field.workType": "Work type",
  "session.report.missingField": "Field that isn’t available",
  "session.report.measure.assets": "Assets",
  "session.report.measure.workOrders": "Work orders",
  "session.report.measure.labourEntries": "Labour entries",
  "session.report.measure.partEntries": "Parts entries",
  "session.report.measure.hoursWorked": "Hours worked",
  "session.report.measure.partsCost": "Parts cost",
  "session.report.measure.partsQuantity": "Parts quantity",
  "session.report.measure.sum": "Total of {field}",
  "session.report.measure.average": "Average of {field}",
  "session.report.filter.is": "{field}: {values}",
  "session.report.filter.between": "{field}: {from} to {to}",
  "session.report.filter.from": "{field}: {from} or later",
  "session.report.filter.to": "{field}: up to {to}",
  "session.report.problem.unknownField":
    "This field isn’t available any more. Choose another.",
  "session.report.problem.noOrder":
    "Only numbers and dates have a range. Choose values instead.",
  "session.report.problem.needsRanges":
    "Numbers can’t be groups. Filter by a range instead.",
  "session.report.problem.notANumber": "Only number fields can be calculated.",
  "session.report.activity.all": "All",
  "session.report.activity.with": "With work orders",
  "session.report.activity.without": "Without work orders",
  "session.report.coverage.restricted":
    "Your access doesn’t cover every work order here, so Hum can’t say which assets had none.",
  "session.report.coverage.noHistory":
    "Hum has no records here yet, so it can’t say which assets had no work orders.",
  "session.report.coverage.beforeHistory":
    "Hum’s records here start on {day}. It can’t say which assets had no work orders before then.",
  "session.report.notRecorded": "Not recorded",
  "session.report.noAsset": "No asset",
  "session.report.noWorkOrder": "No work order",
  "session.report.credit.lead": "Lead",
  "session.report.credit.assigned": "Everyone assigned",
  "session.report.credit.logged": "Everyone who logged time",
  "session.report.credit.hours": "Share of hours worked",
  "session.report.uncredited.lead": "No lead",
  "session.report.uncredited.assigned": "No one assigned",
  "session.report.uncredited.time": "No time logged",
  "session.backlog-change.titleWholeSite": "Whole-site change over 7 days",
  "session.backlog-change.loading": "Loading the Backlog change",
  "session.backlog-change.loadFailed": "Couldn’t load the Backlog change",
  "session.backlog-change.explain": "Explain",
  "session.backlog-change.closeExplain": "Close explanation",
  "session.backlog-change.viewJobs": "View jobs",
  "session.backlog-change.closeJobs": "Close jobs",
  "session.backlog-change.byPriority": "By priority",
  "session.backlog-change.askHum": "Ask Hum",
  "session.backlog-change.closeAskHum": "Close Ask Hum",
  "session.backlog-change.question": "Your question",
  "session.backlog-change.questionHelp":
    "Ask about priority, such as “by priority” or “show P1”. Hum answers from the jobs in this comparison.",
  "session.backlog-change.ask": "Ask",
  "session.backlog-change.unsupported":
    "Hum can only answer about priority here. Try “by priority” or “show P1”. View jobs lists every job.",
  "session.backlog-change.found": {
    one: "{count} matching work order on {to}, compared with {from}.",
    other: "{count} matching work orders on {to}, compared with {from}.",
  },
  "session.backlog-change.dismiss": "Dismiss",
  "session.backlog-change.hide": "Hide Insights",
  "session.backlog-change.show": "Show Insights",
  "session.backlog-change.facts": "What changed",
  "session.backlog-change.withheld":
    "Hum doesn’t know where every job was on both dates, so it can’t say which location changed.",
  "session.backlog-change.causes": "Possible causes",
  "session.backlog-change.causesNote":
    "Picked by AI from the jobs that joined. Not confirmed.",
  "session.backlog-change.findCauses": "Find possible causes",
  "session.backlog-change.noCauses":
    "The records don’t support a possible cause.",
  "session.backlog-change.causesOff":
    "Ask Hum is off at this site. The facts and jobs are still here.",
  "session.backlog-change.causesFailed":
    "Couldn’t get possible causes. The facts and jobs are still here. Try again.",
  "session.backlog-change.requestFailed": "That didn’t go through. Try again.",
  "session.backlog-change.changed":
    "Backlog went from {before} on {from} to {after} on {to}.",
  "session.backlog-change.steady": "Backlog was {total} on {from} and on {to}.",
  "session.backlog-change.went": "{name} went from {before} to {after}.",
  "session.backlog-change.joinedCount": {
    one: "{count} work order joined.",
    other: "{count} work orders joined.",
  },
  "session.backlog-change.leftCount": {
    one: "{count} work order left.",
    other: "{count} work orders left.",
  },
  "session.backlog-change.movedCount": {
    one: "{count} work order stayed and changed location.",
    other: "{count} work orders stayed and changed location.",
  },
  "session.backlog-change.beforeHistory":
    "Hum’s records start on {from}, so there is nothing to compare for {at}. The current jobs are listed here.",
  "session.backlog-change.incomplete":
    "Hum’s records for {at} are incomplete, so it can’t compare. The current jobs are listed here.",
  "session.backlog-change.joined": "Joined Backlog",
  "session.backlog-change.left": "Left Backlog",
  "session.backlog-change.moved": "Moved from {from} to {to}",
  "session.backlog-change.dated": {
    one: "{count} work order on {at}",
    other: "{count} work orders on {at}",
  },
  "session.backlog-change.cause.shared_asset": {
    one: "{count} job that joined is on {asset}. It may have one problem behind it.",
    other:
      "{count} jobs that joined are on {asset}. They may share one problem.",
  },
  "session.backlog-change.cause.urgent_work": {
    one: "{count} job that joined is P1 or P2. Urgent work may have held up other jobs.",
    other:
      "{count} jobs that joined are P1 or P2. Urgent work may have held up other jobs.",
  },
  "session.audit.auditEntryTitle": "Edited · {name}",
  "session.audit.auditEntryTitle.2": "Edited {name}",
  "session.audit.auditEntryTitle.3": "Edited {length} fields",
  "session.audit.auditProposedBy": "Proposed by {agent}",
  "session.audit.auditProposedByIntegration": "Proposed by Integration {agent}",
  "session.audit.sourceBy.rule": "Rule by {name}",
  "session.audit.sourceBy.ruleRole": "Rule by {name}, {role}",
  "session.audit.sourceBy.import": "Started by {name}",
  "session.audit.sourceBy.importRole": "Started by {name}, {role}",
  "session.audit.sourceBy.companyRole": "{role} (company)",
  "session.audit.auditUnderGrant": "Under grant: {rows}",
  "session.audit.auditUnderGrantJoin": "; ",
  "session.checklist.checklistStepKindLabels.pass_fail": "Pass / Fail",
  "session.checklist.checklistStepKindLabels.reading": "Reading",
  "session.checklist.checklistStepKindLabels.note": "Note",
  "session.checklist.checklistCountLine.done": "{done} of {total} done",
  "session.checklist.checklistCountLine":
    "{done} · {required_left} required left",
  "session.checklist.outsideLimitsLine.over":
    "{readingLine} · {fixed} over the {fixed2} limit",
  "session.checklist.outsideLimitsLine.under":
    "{readingLine} · {fixed} under the {fixed2} limit",
  "session.checklist.limitsLine": "Limits {fixed}–{fixed2}{unit}",
  "session.checklist.limitsLine.2": "At most {max}{unit}",
  "session.checklist.limitsLine.3": "At least {min}{unit}",
  "session.checklist.signedOffLine": "Signed off by {signed_by_name}",
  "session.checklist.RECORDED_AFTER_SIGNOFF": "Recorded after sign-off",
  "session.checklist.CHECKLIST_FROZEN_LINE":
    "Results are recorded. You can add steps; existing steps stay as they are.",
  "session.checklist.followUpFor.what": "Fail",
  "session.checklist.followUpFor.source": "the work order",
  "session.checklist.followUpFor.named": "step {number}",
  "session.checklist.followUpFor.prefilled": "{join} and {last}",
  "session.checklist.followUpFor.title": "Failed",
  "session.checklist.followUpFor.title.2": "Outside limits",
  "session.checklist.followUpFor.description":
    "From {source}, step {number} ({title}): {what}.",
  "session.checklist.followUpFor.line": "Prefilled with {prefilled}",
  "session.close-out.closeOutFieldLabels.problem": "Problem",
  "session.close-out.closeOutFieldLabels.cause": "Cause",
  "session.close-out.closeOutFieldLabels.remedy": "Remedy",
  "session.close-out.closeOutFieldLabels.time": "Time worked",
  "session.close-out.closeOutFieldLabels.parts": "Parts used",
  "session.close-out.closeOutFieldLabels.checklist": "Checklist",
  "session.close-out.OTHER_LABEL": "Other",
  "session.failedComponent.causeUnknown": "Cause unknown",
  "session.failedComponent.label": "Failed component",
  "session.close-out.OTHER_HINT": "Say it in your own words",
  "session.close-out.FAILURE.problem": "Not running",
  "session.close-out.FAILURE.problem.2": "Leaking",
  "session.close-out.FAILURE.problem.3": "Noise or vibration",
  "session.close-out.FAILURE.problem.4": "Overheating",
  "session.close-out.FAILURE.problem.5": "Electrical fault",
  "session.close-out.FAILURE.problem.6": "Worn or broken part",
  "session.close-out.FAILURE.cause": "Past service life",
  "session.close-out.FAILURE.cause.2": "Wear",
  "session.close-out.FAILURE.cause.3": "Lubrication",
  "session.close-out.FAILURE.cause.4": "Contamination or dirt",
  "session.close-out.FAILURE.cause.5": "Misalignment",
  "session.close-out.FAILURE.cause.6": "Operator error",
  "session.close-out.FAILURE.cause.7": "Design or installation",
  "session.close-out.FAILURE.remedy": "Replaced part",
  "session.close-out.FAILURE.remedy.2": "Repaired",
  "session.close-out.FAILURE.remedy.3": "Adjusted or aligned",
  "session.close-out.FAILURE.remedy.4": "Tightened",
  "session.close-out.FAILURE.remedy.5": "Cleaned",
  "session.close-out.FAILURE.remedy.6": "Lubricated",
  "session.close-out.FAILURE.remedy.7": "Reset",
  "session.close-out.ROUTINE.problem": "Found worn",
  "session.close-out.ROUTINE.problem.2": "Found leaking",
  "session.close-out.ROUTINE.problem.3": "Found loose",
  "session.close-out.ROUTINE.problem.4": "Out of limits",
  "session.close-out.ROUTINE.cause": "Normal wear",
  "session.close-out.ROUTINE.cause.2": "Lack of lubrication",
  "session.close-out.ROUTINE.cause.3": "Contamination",
  "session.close-out.ROUTINE.remedy": "Replaced part",
  "session.close-out.ROUTINE.remedy.2": "Adjusted",
  "session.close-out.ROUTINE.remedy.3": "Cleaned",
  "session.close-out.ROUTINE.remedy.4": "Lubricated",
  "session.close-out.ROUTINE.remedy.5": "Raised a follow-up",
  "session.close-out.DEFAULT_PICK_LISTS.improvement.problem":
    "Slow or wasteful",
  "session.close-out.DEFAULT_PICK_LISTS.improvement.problem.2": "Hard to reach",
  "session.close-out.DEFAULT_PICK_LISTS.improvement.problem.3":
    "Repeat failure",
  "session.close-out.DEFAULT_PICK_LISTS.improvement.cause": "Design",
  "session.close-out.DEFAULT_PICK_LISTS.improvement.cause.2": "Layout",
  "session.close-out.DEFAULT_PICK_LISTS.improvement.cause.3": "Wear",
  "session.close-out.DEFAULT_PICK_LISTS.improvement.remedy": "Modified",
  "session.close-out.DEFAULT_PICK_LISTS.improvement.remedy.2":
    "Replaced with a better part",
  "session.close-out.DEFAULT_PICK_LISTS.improvement.remedy.3": "Added a part",
  "session.close-out.confirmReasonLabels.has_left": "Has left",
  "session.close-out.confirmReasonLabels.access_ended": "Guest access ended",
  "session.close-out.confirmReasonLabels.other": "Other",
  "session.conflicts.FIELD_LABELS.location.name": "Name",
  "session.conflicts.FIELD_LABELS.location.code": "Code",
  "session.conflicts.FIELD_LABELS.location.parent_id": "Inside",
  "session.conflicts.FIELD_LABELS.asset.name": "Name",
  "session.conflicts.FIELD_LABELS.asset.code": "Code",
  "session.conflicts.FIELD_LABELS.asset.make": "Make",
  "session.conflicts.FIELD_LABELS.asset.model": "Model",
  "session.conflicts.FIELD_LABELS.asset.serial_number": "Serial number",
  "session.conflicts.FIELD_LABELS.asset.installed_on": "Installed",
  "session.conflicts.FIELD_LABELS.asset.asset_type_id": "Asset type",
  "session.conflicts.FIELD_LABELS.asset.field_values": "Type fields",
  "session.conflicts.FIELD_LABELS.work_order.title": "Title",
  "session.conflicts.FIELD_LABELS.work_order.work_type": "Work type",
  "session.conflicts.FIELD_LABELS.work_order.sub_type_id": "Sub-type",
  "session.conflicts.FIELD_LABELS.work_order.description": "Description",
  "session.conflicts.FIELD_LABELS.work_order.estimated_hours":
    "Estimated duration",
  "session.conflicts.FIELD_LABELS.work_order.estimated_cost": "Estimated cost",
  "session.conflicts.FIELD_LABELS.work_order.status": "Status",
  "session.conflicts.FIELD_LABELS.work_order.lead_id": "Lead",
  "session.conflicts.FIELD_LABELS.work_order.assignee_ids": "Other technicians",
  "session.conflicts.FIELD_LABELS.work_order.crew_id": "Crew",
  "session.conflicts.FIELD_LABELS.work_order.scheduled_day": "Day",
  "session.conflicts.FIELD_LABELS.work_order.scheduled_shift_id": "Shift",
  "session.conflicts.FIELD_LABELS.work_order.scheduled_start_time":
    "Start time",
  "session.conflicts.FIELD_LABELS.part_bin_count.proposed_adjustment":
    "Adjustment",
  "session.conflicts.FIELD_LABELS.part_bin_count.reason": "Reason",
  "session.conflicts.FIELD_LABELS.part_bin_count.counted_quantity":
    "Counted quantity",
  "session.conflicts.FIELD_LABELS.part_bin_count.counted_at":
    "Count recorded at",
  "session.conflicts.FIELD_LABELS.part_bin_count.movement_quantity":
    "Movement quantity",
  "session.conflicts.FIELD_LABELS.work_order_closeout.problem": "Problem",
  "session.conflicts.FIELD_LABELS.work_order_closeout.cause": "Cause",
  "session.conflicts.FIELD_LABELS.work_order_closeout.remedy": "Remedy",
  "session.conflicts.FIELD_LABELS.work_order_closeout.parts_used": "Parts used",
  "session.conflicts.FIELD_LABELS.work_order_closeout.note": "Note",
  "session.documents.fileTypeLabel": "File",
  "session.documents.DOCUMENT_SOURCE_LABELS.asset": "Asset",
  "session.documents.DOCUMENT_SOURCE_LABELS.parent": "Parent asset",
  "session.documents.DOCUMENT_SOURCE_LABELS.asset_type": "Asset type",
  "session.documents.DOCUMENT_SOURCE_LABELS.location": "Location",
  "session.flags.flagStatusLabels.waiting": "Waiting",
  "session.flags.flagStatusLabels.added": "Added",
  "session.flags.flagStatusLabels.dismissed": "Dismissed",
  "session.labels.CODE_MESSAGES.blank": "Enter a code.",
  "session.labels.CODE_MESSAGES.too_long":
    "Use {MAX_CODE_LENGTH} characters or fewer.",
  "session.labels.CODE_MESSAGES.characters":
    "Use letters, numbers and hyphens, starting and ending with a letter or number.",
  "session.labels.CODE_MESSAGES.reserved":
    "This looks like a code Hum gives the other kind. Pick another.",
  "session.labels.CODE_MESSAGES.code_taken":
    "Another asset or location at this site has this code.",
  "session.locations.LOCATION_NAME_MESSAGES.blank": "Enter the location name.",
  "session.locations.LOCATION_NAME_MESSAGES.too_long":
    "Use 200 characters or fewer.",
  "session.media.fileSizeText": "{value} GB",
  "session.media.fileSizeText.2": "{value} MB",
  "session.media.fileSizeText.3": "{max} KB",
  "session.nameplate.listed": "{join} and {at}",
  "session.nameplate.nameplateAiLine.hum": " and couldn’t read {notRead}",
  "session.nameplate.nameplateAiLine.hum.2": {
    one: "Hum read {count} field{value2}.",
    other: "Hum read {count} fields{value2}.",
  },
  "session.nameplate.nameplateAiLine.cleared":
    "{hum} {firstName} cleared them and typed the values.",
  "session.nameplate.nameplateAiLine.confirmed": {
    one: "{hum} {firstName} confirmed it as read.",
    other: "{hum} {firstName} confirmed all {count} as read.",
  },
  "session.nameplate.nameplateAiLine.parts": "confirmed {confirmed} as read",
  "session.nameplate.nameplateAiLine.parts.2": "edited {edited}",
  "session.nameplate.nameplateAiLine.parts.3": "typed {typed}",
  "session.nameplate.nameplateAiSummary": "Hum read {read}",
  "session.nameplate.nameplateAiSummary.2": "couldn’t read {notRead}",
  "session.nameplate.nameplateAiSummary.3": "confirmed {confirmed}",
  "session.nameplate.nameplateAiSummary.4": "edited {edited}",
  "session.nameplate.nameplateAiSummary.5": "cleared {cleared}",
  "session.nameplate.nameplateAiSummary.6": "typed {typed}",
  "session.parse.SessionViewError.name": "SessionViewError",
  "session.people.ROLE_SUMMARIES.Requester":
    "Reports problems and follows their own requests",
  "session.people.ROLE_SUMMARIES.Viewer":
    "Reads everything at the site and changes nothing",
  "session.people.ROLE_SUMMARIES.Technician":
    "Does the work and records the close-out",
  "session.people.ROLE_SUMMARIES.Team_lead":
    "A technician who also runs a crew",
  "session.people.ROLE_SUMMARIES.Planner":
    "Turns requests and PMs into a week that holds",
  "session.people.ROLE_SUMMARIES.Storekeeper":
    "Runs the storeroom: keeps parts in stock and picks kits",
  "session.people.ROLE_SUMMARIES.Supervisor":
    "Reviews finished work, closes it and works the review queue",
  "session.people.ROLE_SUMMARIES.Manager":
    "Runs maintenance: backlog, compliance, downtime and cost",
  "session.people.ROLE_SUMMARIES.Admin": "Sets up sites, people and roles",
  "session.planner-week.MONTH_SHORT": "Jan",
  "session.planner-week.MONTH_SHORT.2": "Feb",
  "session.planner-week.MONTH_SHORT.3": "Mar",
  "session.planner-week.MONTH_SHORT.4": "Apr",
  "session.planner-week.MONTH_SHORT.5": "May",
  "session.planner-week.MONTH_SHORT.6": "Jun",
  "session.planner-week.MONTH_SHORT.7": "Jul",
  "session.planner-week.MONTH_SHORT.8": "Aug",
  "session.planner-week.MONTH_SHORT.9": "Sep",
  "session.planner-week.MONTH_SHORT.10": "Oct",
  "session.planner-week.MONTH_SHORT.11": "Nov",
  "session.planner-week.MONTH_SHORT.12": "Dec",
  "session.week-draft.review": {
    one: "Review {count} placement",
    other: "Review {count} placements",
  },
  "session.week-draft.blocked": {
    one: "{count} placement needs changes",
    other: "{count} placements need changes",
  },
  "session.week-draft.rejected.title": "Placements not used · {count}",
  "session.week-draft.rejected.row": "Row {row} of Hum’s draft",
  "session.week-draft.rejected.unreadable": "Missing or unreadable details",
  "session.week-draft.rejected.unknownWork":
    "No matching work order at this site",
  "session.week-draft.rejected.notWaiting": "Not waiting in the backlog",
  "session.week-draft.rejected.outsideWeek": "Day outside this week",
  "session.week-draft.rejected.unknownShift":
    "No matching shift or crew at this site",
  "session.week-draft.rejected.repeated": "Repeats another placement",
  "session.week-draft.rejected.more": {
    one: "{count} more couldn’t be used.",
    other: "{count} more couldn’t be used.",
  },
  "session.week-draft.rejected.left": "Placement not used · {reason}",
  "session.week-draft.rejected.all": {
    one: "The {count} placement Hum drafted couldn’t be used. Nothing changed on the week, and planning by hand still works.",
    other:
      "None of the {count} placements Hum drafted could be used. Nothing changed on the week, and planning by hand still works.",
  },
  "session.planner-week.unestimatedWork": {
    one: "{count} job without an estimate",
    other: "{count} jobs without estimates",
  },
  "session.planner-week.noEstimate": "No estimate",
  "session.planner-week.estimate": "{count} h",
  "session.planner-week.spokenEstimate": {
    one: "{count} hour",
    other: "{count} hours",
  },
  "session.planner-week.weekRangeLabel": "Wk {isoWeekNumber} · {span}",
  "session.planner-week.overCapacityText": "{formatHours} h over",
  "session.planner-week.formatOffShiftCrews": "{names} and {names2}",
  "session.planner-week.formatOffShiftCrews.2": "{join} and {at}",
  "session.planner-week.buildTiles.assetName": "Asset",
  "session.planner-week.buildPlannerWeek.name": "{name} (no crew)",
  "session.planner-week.buildPlannerWeek.rows.shiftLabel": "No shift",
  "session.planner-week.buildPlannerWeek.daySummaries.shortWeekday": "Mon",
  "session.planner-week.dayAgendaOf.day.shortWeekday": "Mon",
  "session.planner-week.previewPlacement.message": "Pick a valid day.",
  "session.planner-week.previewPlacement.message.2":
    "Pick a shift that works on this day.",
  "session.planner-week.previewPlacement.runsText": " and ",
  "session.planner-week.previewPlacement.runsText.2": " It works {join}.",
  "session.planner-week.previewPlacement.message.3":
    "{name} is off on {dayLabel}.{runsText}",
  "session.records.nameplatePhoto": "Nameplate photo",
  "session.records.unplacedAssets": "Unplaced assets",
  "session.records.automaticClose": "Closed automatically",
  "session.records.assetRetired": "Asset retired",
  "session.records.routePaused": "Every asset on the route is paused",
  "session.records.procedureGone":
    "An imported safety procedure is missing or changed",
  "session.records.procedureReplaced":
    "A replacement for an imported safety procedure was approved",
  "session.review.LATE_ENTRY_REOPEN_REASON": "Late offline entry",
  "session.review.COMMAND_LABELS.state": "State",
  "session.review.COMMAND_LABELS.location_id": "Location",
  "session.review.COMMAND_LABELS.parent_id": "Parent asset",
  "session.review.COMMAND_LABELS.criticality": "Criticality",
  "session.review.REQUEST_STATES.sent": "Sent",
  "session.review.REQUEST_STATES.approved": "Approved",
  "session.review.REQUEST_STATES.merged": "Merged",
  "session.review.REQUEST_STATES.rejected": "Rejected",
  "session.review.wasNowOf.now": "Pass",
  "session.review.wasNowOf.field.checklistResult": "Checklist result",
  "session.review.wasNowOf.field.checklist": "Checklist",
  "session.review.wasNowOf.field.requestState": "Request state",
  "session.review.wasNowOf.field.title": "Title",
  "session.review.wasNowOf.field.reason": "Reason",
  "session.review.wasNowOf.field.priority": "Priority",
  "session.review.wasNowOf.field.status": "Status",
  "session.review.wasNowOf.now.2": "Fail",
  "session.review.wasNowOf.now.3": "Signed off",
  "session.review.stop.planned": "Planned?",
  "session.review.stop.start": "Start",
  "session.review.stop.uncertain": "Not known exactly",
  "session.review.stop.workOrder": "Work order",
  "session.review.stop.linked": "Linked",
  "session.review.stop.unlinked": "Unlinked",
  "session.review.wasNowOf.labels": "Stopped",
  "session.review.wasNowOf.labels.2": "Restarted",
  "session.review.wasNowOf.labels.3": "Why it was corrected",
  "session.review.wasNowOf.priority": "Priority {p}",
  "session.review.wasNowOf.now.4": "Met",
  "session.review.wasNowOf.now.5": "Not met",
  "session.review.wasNowOf.field.file": "File",
  "session.review.wasNowOf.field.time": "Time worked",
  "session.review.wasNowOf.now.timerStarted": "Timer started",
  "session.review.wasNowOf.now.timerStopped": "Timer stopped",
  "session.review.wasNowOf.now.timeAdded": "{minutes} min added",
  "session.review.wasNowOf.now.photo": "Photo attached",
  "session.review.wasNowOf.now.recording": "Recording attached",
  "session.review.wasNowOf.field.checkpoint": "Checkpoint",
  "session.temporaryFix.field": "Temporary fix",
  "session.temporaryFix.marked": "This fix was temporary",
  "session.temporaryFix.linked": "Linked to work that will fix it for good",
  "session.temporaryFix.yes": "This work resolved it",
  "session.temporaryFix.no": "This work didn’t resolve it",
  "session.temporaryFix.unsure": "Not sure this work resolved it",
  "session.temporaryFix.resolved": "Resolved elsewhere",
  "session.temporaryFix.repairJob": "Repair job",
  "session.temporaryFix.madeOnHidden": "A work order that isn’t available here",
  "session.temporaryFix.madeOnReopened": {
    one: "{code}, after it was reopened",
    other: "{code}, after it was reopened {count} times",
  },
  "session.temporaryFix.timesReopened": "Times reopened",
  "session.temporaryFix.timesReopenedOn": "{code} · {count}",
  "session.review.wasNowOf.now.checkpointDone": "Done",
  "session.review.wasNowOf.now.checkpointSkipped": "Skipped: {reason}",
  "session.routes.reviewName": "Checkpoint {number} · {name} {code}",
  "session.routes.onTime": "{onTime} of {total} on time",
  "session.routes.early": "{count} early",
  "session.routes.late": "{count} late",
  "session.routes.lateNamed": "{count} late, {assets}",
  "session.routes.skipped": "{count} skipped",
  "session.routes.overdue": "{count} overdue",
  "session.routes.leftOut": {
    one: "{count} left out, asset paused",
    other: "{count} left out, assets paused",
  },
  "session.routes.offParts": "{count} switched off",
  "session.routes.cycleSkipped": "Cycle skipped",
  "session.routes.quoted": "“{reason}”",
  "session.routes.paused": "Paused",
  "session.routes.everyAssetPaused": "Every asset on the route is paused",
  "session.routes.switchedOff": "Switched off",
  "session.role-matrix.roleMatrixCopy.people": "People",
  "session.role-matrix.roleMatrixCopy.title": "What each role may do",
  "session.role-matrix.roleMatrixCopy.description":
    "Roles are given per site. Read means everything at that site.",
  "session.role-matrix.roleMatrixCopy.action": "Action",
  "session.role-matrix.roleMatrixCopy.roles": "Roles",
  "session.role-matrix.roleMatrixCopy.allowed": "Allowed",
  "session.role-matrix.roleMatrixCopy.own": "Own requests",
  "session.role-matrix.roleMatrixCopy.denied": "Not allowed",
  "session.role-matrix.roleMatrixGroups.name": "Records",
  "session.role-matrix.roleMatrixGroups.name.2": "Assets and locations",
  "session.role-matrix.roleMatrixGroups.name.3": "Audit trail",
  "session.role-matrix.roleMatrixGroups.name.4": "Conflicts",
  "session.role-matrix.roleMatrixGroups.name.5": "People and sites",
  "session.role-matrix.roleMatrixGroups.name.6":
    "Documents and work instructions",
  "session.role-matrix.roleMatrixGroups.name.7": "Work orders and requests",
  "session.role-matrix.roleMatrixGroups.name.8": "Labour and cost",
  "session.role-matrix.roleMatrixGroups.name.9": "Comments",
  "session.role-matrix.roleMatrixGroups.name.10": "Parts and storerooms",
  "session.role-matrix.roleMatrixQualifier": "Company level only",
  "session.role-matrix.roleMatrixQualifier.2":
    "Creating a site requires company-level Admin",
  "session.stop-view.before": "Before {start}",
  "session.stop-view.line": "Stopped {start} · Restarted {end}",
  "session.stop-view.line.before": "Stopped before {start} · Restarted {end}",
  "session.stop-view.notYet": "not yet",
  "session.stop-view.since": "Since {start}",
  "session.stop-view.sinceBefore": "Since before {start}",
  "session.stop-view.span": "{start} to {end}",
  "session.stop-view.spanBefore": "Before {start} to {end}",
  "session.stop-view.minutes": "{minutes} min",
  "session.stop-view.hours": "{hours} h",
  "session.stop-view.hoursMinutes": "{hours} h {minutes} min",
  "session.stop-view.atLeast": "At least {lasted}",
  "session.stop-view.soFar": "{lasted} so far",
  "session.stop-view.atLeastSoFar": "At least {lasted} so far",
  "session.stop-view.planned": "Planned",
  "session.stop-view.unplanned": "Unplanned",
  "session.stop-view.unknown": "Unknown",
  "session.role-matrix.stopGrant": "Set for each person at a site, not by role",
  "session.role-matrix.roleMatrixQualifier.3":
    "A Requester only where the site requires sign-in",
  "session.roles.permissions.readSiteRecords.specLabel":
    "Read the site’s records",
  "session.roles.permissions.editAssetsAndLocations.specLabel":
    "Add and edit assets and locations",
  "session.roles.permissions.moveAsset.specLabel":
    "Move an asset, change its state",
  "session.roles.permissions.flagEquipment.specLabel":
    "Flag equipment that is not in Hum",
  "session.roles.permissions.handleEquipmentFlag.specLabel":
    "Add an asset from a flag, or dismiss a flag",
  "session.roles.permissions.retireAsset.specLabel": "Retire an asset",
  "session.roles.permissions.scoreCriticality.specLabel": "Score criticality",
  "session.roles.permissions.editAssetTypes.specLabel":
    "Create and change asset types",
  "session.roles.permissions.readPurchases.specLabel":
    "View purchase requests and orders",
  "session.roles.permissions.preparePurchases.specLabel":
    "Prepare and amend purchase requests and orders",
  "session.roles.permissions.decidePurchases.specLabel":
    "Approve or reject purchase requests and orders",
  "session.roles.permissions.recordPurchaseDispatch.specLabel":
    "Record a purchase order dispatch",
  "session.roles.permissions.recordPurchaseReceipt.specLabel":
    "Record a purchase order receipt",
  "session.roles.permissions.recordPurchaseServiceDate.specLabel":
    "Record the vendor date for a bought service",
  "session.roles.permissions.resolvePurchaseDelivery.specLabel":
    "Resolve purchase delivery exceptions",
  "session.roles.permissions.configurePurchaseAuthority.specLabel":
    "Set site purchasing limits and escalation",
  "session.roles.permissions.recordBinCount.specLabel": "Record bin counts",
  "session.roles.permissions.assignGuestBinCount.specLabel":
    "Assign and revoke guest bin counts",
  "session.roles.permissions.editParts.stockTargets":
    "Add and edit parts, storerooms, bins, placements and stock targets",
  "session.roles.permissions.editSharedParts.specLabel":
    "Add and edit shared catalogue parts",
  "session.roles.permissions.editSparePartsList.specLabel":
    "Add or remove parts on an asset's spare parts list",
  "session.roles.permissions.editVendors.specLabel":
    "Add and edit vendors and part vendor links",
  "session.roles.permissions.editSharedVendors.specLabel":
    "Add and edit shared vendors",
  ...partIssue,
  "session.serialSpare.audit.released": "Released a serialised spare to stock",
  "session.serialSpare.audit.passed": "A serialised spare passed inspection",
  "session.notifications.what.serialSpareInspectionFailed":
    "A serialised spare failed inspection",
  "session.roles.permissions.inspectSerialSpare.specLabel":
    "Inspect serialised spares",
  "session.roles.permissions.releaseSerialSpare.specLabel":
    "Release inspected serialised spares",
  "session.role-matrix.serialSpareRelease":
    "Managers and Admins can release only at sites without a storekeeper.",
  "session.roles.permissions.bookOpeningBalances.specLabel":
    "Book opening stock balances",
  "session.roles.permissions.reserveParts.specLabel":
    "Reserve parts for a work order",
  "session.roles.permissions.movePartReservations.specLabel":
    "Move a part reservation to another work order",
  "session.notifications.what.part_transfer_rate_recorded":
    "Shipment rate recorded",
  "session.notifications.what.part_transfer_received": "Transfer received",
  "session.notifications.what.part_transfer_dispatched": "Stock in transit",
  "session.transfer.heading": "Transfer stock",
  "session.transfer.from": "From",
  "session.transfer.to": "To",
  "session.transfer.site": "Receiving site",
  "session.transfer.bin": "Destination bin",
  "session.transfer.qty": "Quantity",
  "session.transfer.expected": "Expected",
  "session.transfer.oneUnit": "{count} unit",
  "session.transfer.units": "{count} units",
  "session.transfer.serials": "Serial numbers",
  "session.transfer.scan": "Scan serial",
  "session.transfer.addSerial": "Select serial",
  "session.transfer.serialUnavailable":
    "This serial is unavailable in the source bin.",
  "session.transfer.serialsChanged":
    "Available serials changed. Review the refreshed list before dispatching.",
  "session.transfer.transit": "In transit",
  "session.transfer.received": "Received",
  "session.transfer.send": "Dispatch {amount}",
  "session.transfer.take": "Receive {amount}",
  "session.transfer.rate": "Record shipment rate",
  "session.transfer.await": "Awaiting the receiving cost manager",
  "session.transfer.cancel": "Close",
  "session.transfer.retry": "Try again",
  "session.transfer.review":
    "Stock changed. Review the refreshed balances before confirming again.",
  "session.transfer.offline":
    "Offline. Connect to load transfers or check the latest balances.",
  "session.transfer.pending": "Pending · waiting for sync",
  "session.transfer.unknown":
    "Could not confirm the transfer. Retry the same request.",
  "session.transfer.failed": "Could not load transfers.",
  "session.transfer.empty": "No transfers yet",
  "session.transfer.onHand": "On hand",
  "session.transfer.load": "Loading transfers…",
  "session.transfer.select": "Choose…",
  "session.transfer.history": "Transfer history",
  "session.transfer.invalid":
    "Check the bins and enter a positive quantity within stock.",
  "session.transfer.direction": "{to} per {from}",
  "session.transfer.preview": "Receipt value",
  "session.transfer.date": "Shipment date",
  "session.transfer.original": "Original amount",
  "session.transfer.unchanged": "Destination on hand stays unchanged",
  "session.transfer.rateInvalid":
    "Enter a positive rate with up to eight decimal places.",
  "session.transfer.unavailable": "Transfer unavailable",
  "session.transfer.balance": "Source on hand",
  "session.transfer.new": "Dispatch stock",
  "session.transfer.none": "No other eligible bin here",
  "session.transfer.record": "Transfer {id}",
  "session.transfer.saving": "Saving…",
  "session.roles.permissions.dispatchPartTransfers.specLabel":
    "Dispatch stock transfers",
  "session.roles.permissions.receivePartTransfers.specLabel":
    "Receive stock transfers",
  "session.roles.permissions.recordPartTransferRate.specLabel":
    "Record a shipment exchange rate",

  "session.roles.permissions.kitPartReservations.specLabel":
    "Pick and stage reserved parts, and mark a kit ready",
  "session.roles.permissions.printQrLabels.specLabel": "Print QR labels",
  "session.roles.permissions.seeAuditTrail.specLabel":
    "See the audit trail on a record",
  "session.roles.permissions.exportAuditTrail.specLabel":
    "Export the audit trail",
  "session.roles.permissions.makeFullExport.specLabel":
    "Make and download a full export",
  "session.roles.permissions.settleOwnConflict.specLabel":
    "Settle a conflict on their own edit",
  "session.roles.permissions.editDocuments.specLabel":
    "Add, replace and archive documents and work instructions",
  "session.roles.permissions.markDocumentNeedsUpdate.specLabel":
    "Mark a document “Needs update”",
  "session.roles.permissions.approveSafetyProcedure.specLabel":
    "Approve a safety procedure",
  "session.roles.permissions.settleAnyConflict.specLabel":
    "Settle anyone’s conflict; work the review queue",
  "session.roles.permissions.managePeople.specLabel":
    "Add people and give roles",
  "session.roles.permissions.inviteContractorGuest.specLabel":
    "Invite a contractor guest",
  "session.roles.permissions.editSites.specLabel": "Create and edit sites",
  "session.roles.permissions.setNotificationDefaults.specLabel":
    "Set the site’s notification defaults",
  "session.roles.permissions.connectAgents.specLabel":
    "Connect outside agents: add agents, issue and revoke keys, grant direct writes, make an agent read-only",
  "session.roles.permissions.importRecords.specLabel":
    "Import records and undo an import batch",
  "session.machine-feeds.reason.qualityMissing":
    "It didn’t say if the reading was good.",
  "session.machine-feeds.reason.qualityUncertain": "Quality uncertain.",
  "session.machine-feeds.reason.qualityBad": "Quality bad.",
  "session.machine-feeds.reason.unitMissing": "It didn’t say the unit.",
  "session.machine-feeds.reason.unitUncertain":
    "Hum doesn’t know the unit {unit}.",
  "session.machine-feeds.reason.mappingNotInForce":
    "Hum has no record of an approved setup for this signal at that time.",
  "session.machine-feeds.reason.timeTooOld":
    "It happened more than {days} days before it reached Hum.",
  "session.machine-feeds.period.invalid":
    "Not saved. A period needs a period_id, from, a later until, and says: sent or lost.",
  "session.machine-feeds.period.idReused":
    "Not saved. This period_id was already sent with other values.",
  "session.machine-feeds.period.ahead":
    "Not saved. The period ends more than 5 minutes ahead.",
  "session.machine-feeds.period.signalNotApproved":
    "Not saved. A signal changed, and an Admin hasn’t turned the change on yet. Once it’s on, send the events Hum refused, then this period.",
  "session.machine-feeds.period.tooOld":
    "Not saved. The period ended more than {days} days ago, so late data can’t fill it.",
  "session.machine-feeds.reason.unknownSignal": "No signal with this name.",
  "session.machine-feeds.reason.assetUnavailable":
    "The machine is retired or removed.",
  "session.machine-feeds.reason.timeInvalid":
    "The time is missing, or isn’t a full date and time with its offset.",
  "session.machine-feeds.reason.timeAhead":
    "The time is more than 5 minutes ahead.",
  "session.machine-feeds.reason.valueInvalid":
    "The value doesn’t fit what the signal means.",
  "session.machine-feeds.reason.valueNotSetUp": "The value isn’t set up.",
  "session.machine-feeds.reason.unitWrong":
    "Set up in {setUp}, sent in {sent}.",
  "session.machine-feeds.reason.unitNotExpected":
    "Set up with no unit, sent in {sent}.",
  "session.machine-feeds.reason.eventInvalid":
    "Not saved. An event needs an event_id and a signal, and only the fields the API reference lists.",
  "session.machine-feeds.reason.eventIdReused":
    "Not saved. This event_id was already sent with other values.",
  "session.machine-feeds.reason.signalNotApproved":
    "Not saved. This signal changed, and an Admin hasn’t turned the change on yet.",
  "session.roles.permissions.setUpWebhooks.specLabel": "Set up webhooks",
  "session.roles.permissions.setUpMachineFeeds.specLabel":
    "Set up machine feeds: test one, turn it on or off, approve a changed signal, see what arrived",
  "session.roles.permissions.setUpApprovalRules.specLabel":
    "Set up approval rules and reassign a waiting approval",
  "session.roles.permissions.decideWorkOrderApproval.specLabel":
    "Decide a work order approval a rule names you for",
  "session.roles.permissions.buildAutomationRules.specLabel":
    "Build, switch on and pause automation rules",
  "session.roles.permissions.planWorkOrders.specLabel":
    "Create, assign and schedule work orders",
  "session.roles.permissions.lockWeek.specLabel":
    "Lock or unlock the week, with a reason to unlock",
  "session.roles.permissions.editWorkOrders.specLabel":
    "Edit a work order’s title, work type, sub-type, description and estimate",
  "session.roles.permissions.startAndCompleteWork.specLabel":
    "Start a work order and mark it Complete: on assigned work only its lead, other technicians and crew members, plus Supervisors",
  "session.roles.permissions.editCrewsAndShifts.specLabel":
    "Set up crews, shifts and rotations",
  "session.roles.permissions.closeWorkOrders.specLabel":
    "Close a work order, and reopen a Closed one with a reason",
  "session.roles.permissions.moveBackOrCancelWorkOrders.specLabel":
    "Move a work order back one status, or cancel it, with a reason",
  "session.roles.permissions.overridePriority.specLabel":
    "Override a work order’s priority with a reason",
  "session.roles.permissions.recordAssetDowntime.specLabel":
    "Record an asset stop and restart on assigned work",
  "session.roles.permissions.recordStopWithoutWorkOrder.specLabel":
    "Record downtime without a work order",
  "session.roles.permissions.linkAssetDowntime.specLabel":
    "Link downtime to a work order",
  "session.roles.permissions.correctAssetDowntime.specLabel":
    "Correct downtime with a reason",
  "session.roles.permissions.chooseReadinessChecks.specLabel":
    "Choose which readiness checks a work order needs",
  "session.roles.permissions.markMachineOrToolsCheck.specLabel":
    "Mark the machine available or tools or contractor booked check met or not met",
  "session.roles.permissions.markPermitOrLockoutCheck.specLabel":
    "Mark the permit or lockout check met or not met",
  "session.roles.permissions.markPartsKittedCheck.specLabel":
    "Mark the parts kitted check met or not met",
  "session.roles.permissions.sendAppRequest.specLabel":
    "Send a request from the app",
  "session.roles.permissions.triageRequests.specLabel":
    "Triage requests and pick their urgency",
  "session.roles.permissions.buildChecklists.specLabel":
    "Build checklists and save checklist templates",
  "session.roles.permissions.confirmCloseOutForTechnician.specLabel":
    "Confirm a close-out for a technician who cannot",
  "session.roles.permissions.seeLabourCost.specLabel":
    "See labour rates and labour cost; export time sheets",
  "session.roles.permissions.setLabourRates.specLabel":
    "Set labour rates, guest rates and time categories",
  "session.roles.permissions.correctTimeCategory.specLabel":
    "Correct a time entry’s category, with a reason",
  "session.roles.permissions.commentOnRecords.specLabel":
    "Comment on a record and mention people",
  "session.roles.permissions.messageRequester.specLabel":
    "Post a message to a requester on their request",
  "session.roles.permissions.addOtherCost.specLabel":
    "Add an other cost to a work order",
  "session.roles.permissions.correctOtherCost.specLabel":
    "Correct an other cost, with a reason, before Close",
  "session.sample-session.sampleSession.person.name": "Dana Reyes",
  "session.sample-session.sampleSession.sites.name": "Dallas Plant 02",
  "session.sample-session.sampleSession.sites.name.2": "Tulsa Plant 01",
  "session.schedule.WEEKDAY_SHORT": "Mon",
  "session.schedule.WEEKDAY_SHORT.2": "Tue",
  "session.schedule.WEEKDAY_SHORT.3": "Wed",
  "session.schedule.WEEKDAY_SHORT.4": "Thu",
  "session.schedule.WEEKDAY_SHORT.5": "Fri",
  "session.schedule.WEEKDAY_SHORT.6": "Sat",
  "session.schedule.WEEKDAY_SHORT.7": "Sun",
  "session.schedule.MONTH_SHORT": "Jan",
  "session.schedule.MONTH_SHORT.2": "Feb",
  "session.schedule.MONTH_SHORT.3": "Mar",
  "session.schedule.MONTH_SHORT.4": "Apr",
  "session.schedule.MONTH_SHORT.5": "May",
  "session.schedule.MONTH_SHORT.6": "Jun",
  "session.schedule.MONTH_SHORT.7": "Jul",
  "session.schedule.MONTH_SHORT.8": "Aug",
  "session.schedule.MONTH_SHORT.9": "Sep",
  "session.schedule.MONTH_SHORT.10": "Oct",
  "session.schedule.MONTH_SHORT.11": "Nov",
  "session.schedule.MONTH_SHORT.12": "Dec",
  "session.schedule.shiftHoursLabel": " next day",
  "session.schedule.weekdayRuns": "Every day",
  "session.schedule.NEEDS_DAY_AND_SHIFT": "Needs a day and shift",
  "session.schedule.shiftTimeLine": "start time not set",
  "session.schedule.shiftTimeLine.2": "starts {scheduled_start_time}",
  "session.schedule.dayAndShiftSpoken.day": "Day, {day}.",
  "session.schedule.dayAndShiftSpoken.shift":
    "Shift, {shift}, {hours}, {start}.",
  "session.schedule.dayAndShiftSpoken.hours": "{start} to {end}",
  "session.spoken.separator": ", ",
  "session.spoken.to": "to",
  "session.spoken.none": "none",
  "session.waveform.waveformLabel": "Voice note",
  "session.waveform.waveformValueText": "{position} seconds of {duration}",
  "session.waveform.waveformFailure.text": "Couldn’t play this recording.",
  "session.waveform.waveformFailure.retry": "Try again",
  "session.sites.MONTHS": "Jan",
  "session.sites.MONTHS.2": "Feb",
  "session.sites.MONTHS.3": "Mar",
  "session.sites.MONTHS.4": "Apr",
  "session.sites.MONTHS.5": "May",
  "session.sites.MONTHS.6": "Jun",
  "session.sites.MONTHS.7": "Jul",
  "session.sites.MONTHS.8": "Aug",
  "session.sites.MONTHS.9": "Sep",
  "session.sites.MONTHS.10": "Oct",
  "session.sites.MONTHS.11": "Nov",
  "session.sites.MONTHS.12": "Dec",
  "session.triage.rejectStarters": "Already fixed",
  "session.triage.rejectStarters.2": "Not maintenance work",
  "session.triage.rejectStarters.3": "Not enough detail to act on",
  "session.week-draft.placementProblem": "Pick a crew on this shift",
  "session.week-draft.placementProblem.2": "{name} isn’t on {name2}",
  "session.week-draft.placementProblem.3": "Plan it first",
  "session.week-draft.placementProblem.4": "No longer Planned",
  "session.week-lock.NO_WORK_IN_PLAN": "No work in the plan",
  "session.week-lock.weekReport.complianceText":
    "{completedCount} of {baselineCount} · {compliance}%",
  "session.work-order-documents.instructionRow": "Safety procedure",
  "session.work-order-documents.instructionRow.2": "Issued with work order",
  "session.work-order-documents.instructionRow.3":
    "Waiting for approval · not shown on field work",
  "session.work-order-documents.instructionRow.4": "Archived",
  "session.work-order-documents.instructionRow.waiting":
    "v{number} waiting for approval",
  "session.work-order-lifecycle.workOrderStatusLabels.requested": "Requested",
  "session.work-order-lifecycle.workOrderStatusLabels.to_plan": "To plan",
  "session.work-order-lifecycle.workOrderStatusLabels.planned": "Planned",
  "session.work-order-lifecycle.workOrderStatusLabels.scheduled": "Scheduled",
  "session.work-order-lifecycle.workOrderStatusLabels.in_progress":
    "In progress",
  "session.work-order-lifecycle.workOrderStatusLabels.on_hold": "On hold",
  "session.work-order-lifecycle.workOrderStatusLabels.complete": "Complete",
  "session.work-order-lifecycle.workOrderStatusLabels.closed": "Closed",
  "session.work-order-lifecycle.workOrderStatusLabels.cancelled": "Cancelled",
  "session.work-order-priority.urgencyLabels.emergency": "Emergency",
  "session.work-order-priority.urgencyLabels.high": "High",
  "session.work-order-priority.urgencyLabels.normal": "Normal",
  "session.work-order-priority.urgencyLabels.low": "Low",
  "session.work-order-priority.urgencyLines.emergency":
    "Someone could be hurt, or production is stopped",
  "session.work-order-priority.urgencyLines.high":
    "Will stop production or cause harm soon",
  "session.work-order-priority.urgencyLines.normal":
    "Needs doing, nothing is at risk yet",
  "session.work-order-priority.urgencyLines.low": "Can wait",
  "session.work-order-priority.priorityRuleText":
    "Crit {level} with {urgencyLabels} urgency gives Priority {priority}.",
  "session.work-order-approval.waiting": "Waiting for approval",
  "session.work-order-approval.rejected": "Rejected",
  "session.work-order-readiness.readinessCheckLabels.parts_kitted":
    "Parts kitted",
  "session.work-order-readiness.readinessCheckLabels.machine_available":
    "Machine available",
  "session.work-order-readiness.readinessCheckLabels.permit_or_lockout":
    "Permit or lockout",
  "session.work-order-readiness.readinessCheckLabels.tools_or_contractor_booked":
    "Tools or contractor booked",
  "session.work-order-readiness.startPermit": "Permit or lockout not met",
  "session.work-order-readiness.readinessLine": "Ready",
  "session.work-order-readiness.readinessLine.2": "Not ready: {checkList}",
  "session.work-order-readiness.readinessCount": {
    one: "{unmet} of {count} check not met",
    other: "{unmet} of {count} checks not met",
  },
  "session.work-order-readiness.readinessCount.2": "All {total} met",
  "session.work-order-readiness.readinessStateWords": "Doesn’t apply",
  "session.work-order-readiness.readinessStateWords.2": "Met",
  "session.work-order-readiness.readinessStateWords.3": "Not met",
  "session.labour-cost.DEFAULT_TIME_CATEGORIES.normal": "Normal",
  "session.labour-cost.DEFAULT_TIME_CATEGORIES.overtime": "Overtime",
  "session.labour-cost.DEFAULT_TIME_CATEGORIES.travel": "Travel",
  "session.other-cost.DEFAULT_OTHER_COST_CATEGORIES.equipment_hire":
    "Equipment hire",
  "session.other-cost.DEFAULT_OTHER_COST_CATEGORIES.travel": "Travel",
  "session.other-cost.DEFAULT_OTHER_COST_CATEGORIES.consumables": "Consumables",
  "session.other-cost.DEFAULT_OTHER_COST_CATEGORIES.other": "Other",
  "session.work-order-time.DEFAULT_HOLD_REASONS": "Waiting for parts",
  "session.work-order-time.DEFAULT_HOLD_REASONS.2": "Machine access",
  "session.work-order-time.DEFAULT_HOLD_REASONS.3": "Vendor",
  "session.work-order-time.DEFAULT_HOLD_REASONS.4": "Approval",
  "session.work-order-time.DEFAULT_HOLD_REASONS.5": "Information",
  "session.work-order-time.DEFAULT_HOLD_REASONS.6":
    "Waiting for machine access",
  "session.work-order-time.DEFAULT_HOLD_REASONS.7": "Waiting for vendor",
  "session.work-order-time.DEFAULT_HOLD_REASONS.8": "Waiting for approval",
  "session.work-order-time.DEFAULT_HOLD_REASONS.9": "Waiting for information",
  "session.work-orders.workTypeLabels.breakdown": "Breakdown",
  "session.work-orders.workTypeLabels.corrective": "Corrective",
  "session.work-orders.workTypeLabels.preventive": "Preventive",
  "session.work-orders.workTypeLabels.inspection": "Inspection",
  "session.work-orders.workTypeLabels.safety": "Safety",
  "session.work-orders.workTypeLabels.improvement": "Improvement",
  "session.ai.AI_FEATURES.structured_close_out.label": "Structured close-out",
  "session.review.documentNote": "Needs update",
  "session.review.comment": "Comment",
  "session.review.commentWithdrawn": "Withdraw comment",
  "session.ai.structuredCloseOut.comments":
    "current comments linked to the work order",
  "session.ai.AI_FEATURES.structured_close_out.sends.label": "the recording",
  "session.ai.AI_FEATURES.structured_close_out.sends.label.2":
    "selected close-out photo",
  "session.ai.AI_FEATURES.structured_close_out.sends.label.3": "work type",
  "session.ai.AI_FEATURES.structured_close_out.sends.label.4":
    "asset name and type",
  "session.ai.AI_FEATURES.structured_close_out.sends.label.5":
    "problem, cause and remedy lists",
  "session.ai.AI_FEATURES.structured_close_out.sends.label.6":
    "the site’s language",
  "session.ai.AI_FEATURES.structured_close_out.sends.label.7":
    "close-out fields already typed",
  "session.close-out-draft.draftProvenance.who": "Unknown person",
  "session.close-out-draft.draftProvenance.forWhom": " for {decided_for_name}",
  "session.close-out-draft.draftProvenance.confirmed":
    "Drafted by Hum · confirmed by {who}{forWhom}",
  "session.close-out-draft.draftProvenance.edited":
    "Drafted by Hum · edited by {who}{forWhom}",
  "session.close-out.proposalFieldLabels.problem": "Problem",
  "session.close-out.proposalFieldLabels.cause": "Cause",
  "session.close-out.proposalFieldLabels.remedy": "Remedy",
  "session.close-out.proposalFieldLabels.parts_used": "Parts used",
  "session.close-out.proposalFieldLabels.follow_up": "Follow-up",
  "session.media.siteLanguageLabels.en": "English",
  "session.media.siteLanguageLabels.es": "Spanish",
  "session.media.siteLanguageLabels.fr": "French",
  "session.media.siteLanguageLabels.de": "German",
  "session.media.siteLanguageLabels.pt": "Portuguese",
  "session.media.siteLanguageLabels.it": "Italian",
  "session.media.siteLanguageLabels.nl": "Dutch",
  "session.media.siteLanguageLabels.pl": "Polish",
  "session.code-words.drawing.01": "Motor",
  "session.code-words.drawing.02": "Pump",
  "session.code-words.drawing.03": "Gearbox",
  "session.code-words.drawing.04": "Conveyor",
  "session.code-words.drawing.05": "Compressor",
  "session.code-words.drawing.06": "Fan or blower",
  "session.code-words.drawing.07": "Valve",
  "session.code-words.drawing.08": "Actuator",
  "session.code-words.drawing.09": "Heat exchanger",
  "session.code-words.drawing.10": "Boiler",
  "session.code-words.drawing.11": "Chiller",
  "session.code-words.drawing.12": "Cooling tower",
  "session.code-words.drawing.13": "Air handling unit",
  "session.code-words.drawing.14": "Tank or vessel",
  "session.code-words.drawing.15": "Piping section",
  "session.code-words.drawing.16": "Filter",
  "session.code-words.drawing.17": "Mixer or agitator",
  "session.code-words.drawing.18": "Electrical panel",
  "session.code-words.drawing.19": "Transformer",
  "session.code-words.drawing.20": "Variable speed drive",
  "session.code-words.drawing.21": "Generator",
  "session.code-words.drawing.22": "UPS or battery system",
  "session.code-words.drawing.23": "Sensor or instrument",
  "session.code-words.drawing.24": "Control system (PLC)",
  "session.code-words.drawing.25": "Robot",
  "session.code-words.drawing.26": "Machine tool",
  "session.code-words.drawing.27": "Press",
  "session.code-words.drawing.28": "Packaging machine",
  "session.code-words.drawing.29": "Crane or hoist",
  "session.code-words.drawing.30": "Forklift",
  "session.code-words.drawing.31": "Vehicle",
  "session.code-words.drawing.32": "Dock door or leveller",
  "session.code-words.drawing.33": "Fire protection system",
  "session.code-words.drawing.34": "Building or roof",
  "session.code-words.role.requester": "Requester",
  "session.code-words.role.viewer": "Viewer",
  "session.code-words.role.technician": "Technician",
  "session.code-words.role.teamLead": "Team lead",
  "session.code-words.role.planner": "Planner",
  "session.code-words.role.storekeeper": "Storekeeper",
  "session.code-words.role.supervisor": "Supervisor",
  "session.code-words.role.manager": "Manager",
  "session.code-words.role.admin": "Admin",
  "session.code-words.auditKind.assets": "Assets",
  "session.code-words.auditKind.locations": "Locations",
  "session.code-words.auditKind.assetTypes": "Asset types",
  "session.code-words.auditKind.sites": "Sites",
  "session.code-words.auditKind.peopleAndRoles": "People and roles",
  "session.code-words.auditKind.flags": "Flags",
  "session.code-words.auditKind.workOrders": "Work orders",
  "session.code-words.auditKind.documents": "Documents",
  "session.code-words.auditKind.conflictsAndReview": "Conflicts and review",
  "session.code-words.auditKind.settings": "Settings",
  "session.code-words.auditKind.comments": "Comments",
  "session.code-words.auditKind.parts": "Parts",
  "session.code-words.auditSource.person": "Person",
  "session.code-words.auditSource.import": "Import",
  "session.code-words.auditSource.sensorFeed": "Sensor feed",
  "session.code-words.auditSource.agent": "Agent",
  "session.code-words.auditSource.integration": "Integration",
  "session.code-words.auditSource.automationRule": "Automation rule",
  "session.code-words.auditSource.hum": "Hum",
  "session.code-words.auditActivity.fieldEdits": "Field edits",
  "session.code-words.auditActivity.stateAndMoves": "State and moves",
  "session.code-words.auditActivity.flags": "Flags",
  "session.code-words.auditActivity.work": "Work",
  "session.code-words.auditActivity.documents": "Documents",
  "session.code-words.auditActivity.conflicts": "Conflicts",
  "session.code-words.auditActivity.fields": "Fields",
  "session.code-words.auditActivity.defaultsAndDrawing": "Defaults and drawing",
  "session.code-words.auditActivity.archive": "Archive",
  "session.code-words.auditActivity.rolesAndAccess": "Roles and access",
  "session.code-words.auditActivity.details": "Details",
  "session.code-words.auditActivity.comments": "Comments",
  "session.code-words.auditActivity.placements": "Placements",
  "session.code-words.auditActivity.openingBalances": "Opening balances",
  "session.comments.guest": "Guest",
  "session.comments.crewSize": {
    one: "{count} person",
    other: "{count} people",
  },
  "session.comments.carriedFrom": "From request · {place}",
  "session.comments.agentNamed": "Agent {name}",
  "session.comments.integrationNamed": "Integration {name}",
  "session.comments.confirmedBy": "Confirmed by {name}",
  "session.comments.editedAndConfirmedBy": "Edited and confirmed by {name}",
  "session.comments.underGrant": "Written under grant",
  "session.push.placeholder.title": "Hum",
  "session.push.placeholder.body": "New activity in Hum",
  "session.notifications.what.webhookSwitchedOff":
    "Webhook switched off after 3 days of failed deliveries",
  "session.notifications.what.assignedToYou": "Assigned to you",
  "session.notifications.what.assignedToCrew": "Assigned to {crew}",
  "session.notifications.what.onHold": "Put on hold",
  "session.notifications.what.movedBack": "Moved back to {status}",
  "session.notifications.what.movedBackNoStatus": "Moved back",
  "session.notifications.what.cancelled": "Cancelled",
  "session.notifications.what.recheckReopened": "Inspection recheck open again",
  "session.notifications.what.reopened": "Reopened",
  "session.notifications.what.rescheduled": "Moved to {day}, {shift}",
  "session.notifications.what.rescheduledDay": "Moved to {day}",
  "session.notifications.what.unscheduled": "Taken off its day",
  "session.notifications.what.breakdownOnTheSpot":
    "Breakdown raised on the spot",
  "session.notifications.what.safetyOnTheSpot":
    "Safety work raised on the spot",
  "session.notifications.what.priorityOne": "Priority 1 created",
  "session.notifications.what.safetyProcedureWaiting":
    "Safety procedure waiting for your approval",
  "session.notifications.what.approvalWaiting": "Waiting for your approval.",
  "session.notifications.what.approvalWaitingAskedBy":
    "Waiting for your approval. Asked by {who}.",
  "session.notifications.what.approvalWaitingPm":
    "Waiting for your approval. Raised by the PM {pm}.",
  "session.notifications.what.approvalStartedFirst":
    "Started before approval. It’s emergency work, so it didn’t wait for you.",
  "session.notifications.what.approvalUpgradeSummary": {
    one: "{count} work order from before the upgrade waits for your approval.",
    other:
      "{count} work orders from before the upgrade wait for your approval.",
  },
  "session.notifications.what.approvalApproved": "Approved",
  "session.notifications.what.approvalApprovedBy": "Approved by {who}.",
  "session.notifications.what.approvalApprovedCanStart":
    "Approved by {who}. It can start once its other checks are met.",
  "session.notifications.what.approvalRejected": "Rejected",
  "session.notifications.what.approvalRejectedBy": "Rejected by {who}.",
  "session.notifications.what.approvalRejectedReason":
    "Rejected by {who}. {reason}",
  "session.notifications.what.approvalReassigned": "Approval reassigned",
  "session.notifications.what.approvalReassignedBy":
    "The approval moved to {to}. Reassigned by {who}.",
  "session.notifications.what.documentNeedsUpdate": "Marked Needs update",
  "session.notifications.what.equipmentFlagged": "Equipment flagged",
  "session.notifications.what.flagHandled": "Your flag was handled",
  "session.notifications.what.requestWaiting": "New request",
  "session.notifications.what.requestDecided": "Your request was decided",
  "session.notifications.what.requesterMessage": "New message on your request",
  "session.notifications.what.conflictWaiting":
    "Your change is waiting for you",
  "session.notifications.what.reviewEntryWaiting":
    "New entry in the review queue",
  "session.notifications.what.mentioned": "Mentioned you",
  "session.notifications.what.mentionedBy": "{who} mentioned you",
  "session.notifications.what.commented": "Commented",
  "session.notifications.what.commentedBy": "{who} commented",
  "session.notifications.what.dueToday": "Due today",
  "session.notifications.what.overdue": "Overdue",
  "session.notifications.push.dueTodayMore": {
    one: "Due today · {count} more due or overdue",
    other: "Due today · {count} more due or overdue",
  },
  "session.notifications.what.pmWorkOrderCreated": "PM work order created",
  "session.notifications.what.pmWorkOrdersCreated": {
    one: "{count} created today",
    other: "{count} created today",
  },
  "session.notifications.what.homeDefaultChanged": "Home default changed",
  "session.notifications.title.pmWorkOrders": "PM work orders",
  "session.notifications.title.approvals": "Approvals",
  "session.notifications.push.overdueMore": {
    one: "Overdue · {count} more due or overdue",
    other: "Overdue · {count} more due or overdue",
  },
  "session.notificationSettings.title": "Notifications",
  "session.notificationSettings.settings": "Settings",
  "session.notificationSettings.siteDefaults": "Site defaults",
  "session.notificationSettings.defaultsHelp":
    "These defaults apply when someone hasn’t chosen a channel for an event.",
  "session.notificationSettings.choose": "Choose what reaches you",
  "session.notificationSettings.inbox": "Inbox",
  "session.notificationSettings.inboxLocked": "Inbox is always on",
  "session.notificationSettings.push": "Push",
  "session.notificationSettings.email": "Email",
  "session.notificationSettings.event": "Event",
  "session.notificationSettings.events": "Events",
  "session.notificationSettings.find": "Find an event",
  "session.notificationSettings.empty": "No matching events",
  "session.notificationSettings.followOn": "Use site {channel} · On",
  "session.notificationSettings.followOff": "Use site {channel} · Off",
  "session.notificationSettings.leave": "Discard notification changes?",
  "session.notificationSettings.keep": "Keep editing",
  "session.notificationSettings.discard": "Discard",
  "session.notificationSettings.unsaved": "Unsaved changes",
  "session.notificationSettings.channelFor": "{channel} for {event}",
  "session.notificationSettings.pushOff":
    "Your Admin has turned off push on this server. Your inbox keeps every notification.",
  "session.notificationSettings.quietWhenOff":
    "Quiet hours apply again when push is back on.",
  "session.notificationSettings.androidForceStop":
    "If Hum is force-stopped in Android settings, pushes stop until you open Hum again.",
  "session.notificationSettings.noMail":
    "Email comes when your Admin sets up mail.",
  "session.notificationSettings.reset": "Reset to site defaults",
  "session.notificationSettings.quietHours": "Quiet hours",
  "session.notificationSettings.offShift": "Off shift: no pushes",
  "session.notificationSettings.noCrew":
    "You’re not in a crew, so only your own quiet hours apply.",
  "session.notificationSettings.shift": "{crew} · {shift} · {from}–{to}",
  "session.notificationSettings.noShift": "{crew} · No shift set",
  "session.notificationSettings.ownQuiet": "My own quiet hours",
  "session.notificationSettings.from": "From",
  "session.notificationSettings.to": "To",
  "session.notificationSettings.timeZone": "Time zone: {zone}",
  "session.notificationSettings.urgent":
    "Priority 1 and on-the-spot Safety at any hour",
  "session.notificationSettings.back": "Back",
  "session.notificationSettings.loading": "Loading notification settings…",
  "session.notificationSettings.loadingLabel": "Loading notification settings",
  "session.notificationSettings.loadFailed":
    "Notification settings didn’t load.",
  "session.notificationSettings.saveFailed":
    "Notification settings couldn’t be saved. Try again.",
  "session.notificationSettings.offline":
    "Connect to Hum to load or save notification settings.",
  "session.notificationSettings.changed":
    "These settings changed on another device. Reload to use the latest settings and discard your unsaved changes.",
  "session.notificationSettings.reload": "Reload settings",
  "session.notificationSettings.retry": "Try again",
  "session.notificationSettings.save": "Save changes",
  "session.notificationSettings.saving": "Saving…",
  "session.notificationSettings.saved": "Notification settings saved.",
  "session.notificationSettings.invalidHours":
    "Enter two different times in 24-hour format (HH:MM).",
  "session.notificationSettings.badTimeZone":
    "Hum couldn’t save these quiet hours because it doesn’t recognise the time zone.",
  "session.notificationSettings.noAccess":
    "You don’t have access to these notification settings.",
  "session.notificationSettings.nowActive": "Now: outside quiet hours.",
  "session.notificationSettings.nowOffShiftUntil":
    "Now: off shift until {time}.",
  "session.notificationSettings.nowOffShift": "Now: off shift.",
  "session.notificationSettings.nowQuietUntil": "Now: quiet until {time}.",
  "session.notificationSettings.nowQuiet": "Now: in your quiet hours.",
  "session.notificationSettings.held": {
    one: "{count} push is waiting in your inbox.",
    other: "{count} pushes are waiting in your inbox.",
  },
  "session.notificationSettings.events.assigned":
    "Work assigned to me or my crew",
  "session.notificationSettings.events.onHold": "Work I’m on is put on hold",
  "session.notificationSettings.events.movedBack": "Work I’m on is moved back",
  "session.notificationSettings.events.cancelled": "Work I’m on is cancelled",
  "session.notificationSettings.events.reopened": "Work I’m on is reopened",
  "session.notificationSettings.events.rescheduled":
    "Work I’m on changes day or shift",
  "session.notificationSettings.events.breakdown":
    "On-the-spot Breakdown raised",
  "session.notificationSettings.events.safety": "On-the-spot Safety raised",
  "session.notificationSettings.events.priorityOne":
    "Priority 1 work order created",
  "session.notificationSettings.events.approvalsWaiting":
    "Approvals waiting for me",
  "session.notificationSettings.events.approvalOutcome":
    "Approved, rejected or reassigned",
  "session.notificationSettings.rejectionsOnly": "Rejections only",
  "session.notificationSettings.events.document":
    "Document marked Needs update",
  "session.notificationSettings.events.mentioned": "I’m mentioned",
  "session.notificationSettings.events.commented":
    "Someone comments on work I’m on",
  "session.notificationSettings.events.due": "My work is due today or overdue",
  "session.notifications.what.agentAdded": "Agent added",
  "session.notifications.what.agentKeyIssued": "Agent key issued",
  "session.notifications.what.agentKeyRevoked": "Agent key revoked",
  "session.notifications.what.agentProposalMade": "Agent proposal made",
  "session.notifications.what.agentProposalDecided": "Agent proposal decided",
  "session.notifications.what.agentGrantGiven":
    "Agent direct-write grant given",
  "session.notifications.what.agentGrantRemoved":
    "Agent direct-write grant removed",
  "session.notifications.what.agentReadOnlyOn": "Agent switched to read-only",
  "session.notifications.what.agentReadOnlyOff": "Agent read-only switched off",
  "session.notifications.what.partCreated": "Part added to catalogue",
  "session.notifications.what.partPlaced": "Part placed in bin",
  "session.notifications.what.pmPartLinked": "Planned part linked",
  "session.notifications.what.partFitLinked": "Spare part linked",
  "session.notifications.what.partFitRemoved": "Spare part unlinked",
  "session.notifications.what.vendorCreated": "Vendor added",
  "session.notifications.what.stockBelowMinimum": "Stock below minimum",
  "session.parts.availability.label": "Availability",
  "session.parts.availability.all": "All {count}",
  "session.parts.availability.unavailable": "None free {count}",
  "session.parts.availability.ordered": "On order {count}",
  "session.parts.availability.empty": "No parts match this filter",
  "session.parts.availability.clear": "Show all results",
  "session.parts.stockTargets.title": "Stock targets",
  "session.parts.stockTargets.edit": "Edit stock targets",
  "session.parts.stockTargets.minimum": "Minimum",
  "session.parts.stockTargets.maximum": "Maximum",
  "session.parts.stockTargets.unset": "Unset",
  "session.parts.stockTargets.quantity": "{quantity} {unit}",
  "session.parts.stockTargets.invalid":
    "Enter a quantity of zero or more with up to three decimal places.",
  "session.parts.stockTargets.range": "Maximum must be at least the minimum.",
  "session.parts.stockTargets.stale":
    "Stock targets changed. Reopen the part to review the current targets.",
  "session.parts.stockTargets.failed": "Stock targets could not be saved.",
  "session.parts.stockTargets.save": "Save stock targets",
  "session.parts.stockTargets.saving": "Saving…",
  "session.parts.replenishment.available": "Available",
  "session.parts.replenishment.onOrder": "On order",
  "session.parts.replenishment.shortages": "Job shortages",
  "session.parts.replenishment.pending": "Matching pending",
  "session.parts.replenishment.more": "More to request",
  "session.parts.replenishment.covered":
    "Existing supply covers this suggestion.",
  "session.parts.replenishment.matchingRequest":
    "Open matching purchase request",
  "session.parts.replenishment.refresh":
    "The calculation changed. Review the refreshed quantities before submitting.",
  "session.parts.replenishment.loading": "Checking stock and open purchases…",
  "session.parts.replenishment.offline":
    "Last checked quantities. Reconnect to refresh.",
  "session.notifications.what.purchaseRequestNeedsApproval":
    "Purchase request needs approval",
  "session.notifications.what.purchaseRequestDecided":
    "Purchase request decided",
  "session.notifications.what.purchaseOrderChanged": "Purchase order changed",
  "session.notifications.what.purchasePlanChanged":
    "Parts order changed for your work",
  "session.notifications.what.partVendorUpdated": "Part vendor terms updated",
  "session.notifications.what.partOpeningBalancePosted":
    "Opening stock balance booked",
  "session.notifications.what.workPartsReserved": "Parts reserved for work",
  "session.notifications.what.workPartsMoved": "Part reservation moved",
  "session.notifications.what.workPartsShort": "Work order short of parts",
  "session.notifications.what.workPartsPicked":
    "Reserved parts picked to staging",
  "session.notifications.what.workPartsKitReady": "Parts kit marked ready",
  "session.notifications.what.reportReady": "Your report is ready",
  "session.notifications.what.workOrderCreated": "Work order created",
  "session.notifications.what.workOrderStatusMoved": "Work order status moved",
  "session.notifications.what.assetCreated": "Asset created",
  "session.notifications.what.assetChanged": "Asset changed",
  "session.notifications.what.locationCreated": "Location created",
  "session.notifications.what.locationChanged": "Location changed",
  "session.notifications.what.pmCreated": "PM created",
  "session.notifications.what.pmChanged": "PM changed",
  "session.notifications.what.automationRule": "Automation rule",
  "session.notifications.event.assigned": "Assigned to someone or to a crew",
  "session.notifications.event.rescheduled": "Day or shift changed",
  "session.notifications.event.due": "Due today or overdue",
  "session.notifications.what.byAutomationRule": "{what} · rule “{rule}”",
  "session.notifications.what.purchaseSuggested": "Purchase request suggested",
  "session.notifications.what.automationRulePaused":
    "Automation rule paused by Hum",
  "session.notifications.what.rulePausedTooManyRuns":
    "Hum paused “{rule}”. It ran more than 100 times in an hour.",
  "session.notifications.what.rulePausedAuthorGone":
    "Hum paused “{rule}”. {author} can’t build rules here any more.",
  "session.notifications.what.reportFailed": "Your report couldn't be prepared",
  "session.notifications.what.reportExportReady": "Your report file is ready",
  "session.notifications.what.reportExportFailed":
    "Your report file couldn't be made",
  "session.agentProposals.completeAndClose": "Complete and close",
  "session.agentProposals.field.title": "Title",
  "session.agentProposals.field.workType": "Work type",
  "session.agentProposals.field.subType": "Sub-type",
  "session.agentProposals.field.description": "Description",
  "session.agentProposals.field.estimate": "Estimate",
  "session.agentProposals.field.scheduled": "Scheduled",
  "session.agentProposals.field.shift": "Shift",
  "session.agentProposals.field.startTime": "Start time",
  "session.agentProposals.field.lead": "Lead",
  "session.agentProposals.field.assignees": "Other technicians",
  "session.agentProposals.field.crew": "Crew",
  "session.agentProposals.field.priority": "Priority",
  "session.agentProposals.field.name": "Name",
  "session.agentProposals.field.code": "Code",
  "session.agentProposals.field.assetType": "Asset type",
  "session.agentProposals.field.assetState": "Asset state",
  "session.agentProposals.field.location": "Location",
  "session.agentProposals.field.parentAsset": "Parent asset",
  "session.agentProposals.field.parentLocation": "Parent location",
  "session.agentProposals.field.make": "Make",
  "session.agentProposals.field.model": "Model",
  "session.agentProposals.field.serialNumber": "Serial number",
  "session.agentProposals.field.installed": "Installed",
  "session.agentProposals.field.extraFields": "Extra fields",
  "session.agentProposals.field.decision": "Decision",
  "session.agentProposals.field.mergeInto": "Merge into",
  "session.agentProposals.field.requesterReason": "Reason the requester sees",
  "session.agentProposals.field.whatsWrong": "What’s wrong",
  "session.agentProposals.field.meter": "Meter",
  "session.agentProposals.field.newReading": "New reading",
  "session.agentProposals.field.readAt": "Read at",
  "session.agentProposals.field.comment": "Comment",
  "session.agentProposals.newReadingOf": "New reading, {meter}",
  "session.agentProposals.newComment": "New comment",
  "session.agentProposals.editComment": "Edit a comment",
  "session.agentProposals.withdrawComment": "Withdraw comment",
  "session.agentProposals.commentWithdrawalConfirmed":
    "Comment withdrawal confirmed",
  "session.agentProposals.inList.title": "title",
  "session.agentProposals.inList.workType": "work type",
  "session.agentProposals.inList.subType": "sub-type",
  "session.agentProposals.inList.description": "description",
  "session.agentProposals.inList.estimate": "estimate",
  "session.agentProposals.inList.scheduled": "scheduled",
  "session.agentProposals.inList.shift": "shift",
  "session.agentProposals.inList.startTime": "start time",
  "session.agentProposals.inList.lead": "lead",
  "session.agentProposals.inList.assignees": "other technicians",
  "session.agentProposals.inList.crew": "crew",
  "session.agentProposals.inList.priority": "priority",
  "session.agentProposals.inList.name": "name",
  "session.agentProposals.inList.code": "code",
  "session.agentProposals.inList.assetType": "asset type",
  "session.agentProposals.inList.assetState": "asset state",
  "session.agentProposals.inList.location": "location",
  "session.agentProposals.inList.parentAsset": "parent asset",
  "session.agentProposals.inList.parentLocation": "parent location",
  "session.agentProposals.inList.make": "make",
  "session.agentProposals.inList.model": "model",
  "session.agentProposals.inList.serialNumber": "serial number",
  "session.agentProposals.inList.installed": "installed date",
  "session.agentProposals.inList.extraFields": "extra fields",
  "session.agentProposals.inList.decision": "decision",
  "session.agentProposals.inList.mergeInto": "merge target",
  "session.agentProposals.inList.requesterReason": "reason the requester sees",
  "session.agentProposals.inList.whatsWrong": "what’s wrong",
  "session.agentProposals.inList.meter": "meter",
  "session.agentProposals.inList.newReading": "new reading",
  "session.agentProposals.inList.readAt": "time read",
  "session.agentProposals.inList.comment": "comment",
  "session.agentProposals.stale.title": "changed the title",
  "session.agentProposals.stale.workType": "changed the work type",
  "session.agentProposals.stale.subType": "changed the sub-type",
  "session.agentProposals.stale.description": "changed the description",
  "session.agentProposals.stale.estimate": "changed the estimate",
  "session.agentProposals.stale.scheduled": "moved the scheduled date",
  "session.agentProposals.stale.shift": "changed the shift",
  "session.agentProposals.stale.startTime": "changed the start time",
  "session.agentProposals.stale.lead": "changed the lead",
  "session.agentProposals.stale.assignees": "changed the other technicians",
  "session.agentProposals.stale.crew": "changed the crew",
  "session.agentProposals.stale.priority": "changed the priority",
  "session.agentProposals.stale.name": "changed the name",
  "session.agentProposals.stale.code": "changed the code",
  "session.agentProposals.stale.assetType": "changed the asset type",
  "session.agentProposals.stale.assetState": "changed the asset state",
  "session.agentProposals.stale.location": "moved it to another location",
  "session.agentProposals.stale.parentAsset": "changed the parent asset",
  "session.agentProposals.stale.parentLocation": "changed the parent location",
  "session.agentProposals.stale.make": "changed the make",
  "session.agentProposals.stale.model": "changed the model",
  "session.agentProposals.stale.serialNumber": "changed the serial number",
  "session.agentProposals.stale.installed": "changed the installed date",
  "session.agentProposals.stale.extraFields": "changed the extra fields",
  "session.agentProposals.stale.decision": "decided the request",
  "session.agentProposals.stale.mergeInto": "changed the merge target",
  "session.agentProposals.stale.meter": "changed the meter",
  "session.agentProposals.stale.newReading": "recorded a newer reading",
  "session.agentProposals.stale.status": "changed the status",
  "session.agentProposals.stale.readAt": "changed the time it was read",
  "session.agentProposals.stale.comment": "changed the comment",
  "session.agentProposals.stale.requesterReason":
    "changed the reason the requester sees",
  "session.agentProposals.role.requester": "a Requester",
  "session.agentProposals.role.viewer": "a Viewer",
  "session.agentProposals.role.technician": "a Technician",
  "session.agentProposals.role.teamLead": "a Team lead",
  "session.agentProposals.role.planner": "a Planner",
  "session.agentProposals.role.storekeeper": "a Storekeeper",
  "session.agentProposals.role.supervisor": "a Supervisor",
  "session.agentProposals.role.manager": "a Manager",
  "session.agentProposals.role.admin": "an Admin",
  "session.agentProposals.listTwo": "{first} and {last}",
  "session.agentProposals.listMany": "{rest} and {last}",
  "session.agentProposals.waits.only":
    "Only {roles} at {site} can confirm this.",
  "session.agentProposals.waits.or": " or ",
  "session.agentProposals.waits.for": "It waits for {names}.",
  "session.agentProposals.waits.others": {
    one: "{count} other",
    other: "{count} others",
  },
  "session.agentProposals.proposed":
    "proposed {time} · acting as {role} at {site}",
  "session.agentProposals.someone": "Someone",
  "session.agentProposals.decided.confirmed":
    "{name} confirmed this at {time}.",
  "session.agentProposals.decided.rejected": "{name} rejected this at {time}.",
  "session.agentProposals.keyRevoked":
    "{name}’s key was revoked at {time}. This proposal came before, so it waits for you.",
  "session.agentProposals.keyRevokedReader":
    "{name}’s key was revoked at {time}. This proposal came before.",
  "session.agentProposals.keyOff": {
    one: "{agent}’s key is off because {name}’s access ended {date}. This proposal came before, so it waits for you.",
    other:
      "{agent}’s keys are off because {name}’s access ended {date}. This proposal came before, so it waits for you.",
  },
  "session.agentProposals.keyOffReader": {
    one: "{agent}’s key is off because {name}’s access ended {date}. This proposal came before.",
    other:
      "{agent}’s keys are off because {name}’s access ended {date}. This proposal came before.",
  },
  "session.agentProposals.staleLine":
    "Changed since the proposal. {name} {change} at {time}, after {agent} proposed at {proposed}.",
  "session.agentProposals.closed.closed":
    "{code} is Closed, so this can’t be confirmed. Nothing changed.",
  "session.agentProposals.closed.cancelled":
    "{code} is Cancelled, so this can’t be confirmed. Nothing changed.",
  "session.agentProposals.closed.retired":
    "{code} is Retired, so this can’t be confirmed. Nothing changed.",
  "session.agentProposals.closed.commentWithdrawn":
    "The comment was withdrawn, so this edit can’t be confirmed. Nothing changed.",
  "session.agentProposals.closed.commentEditWindow":
    "The 15 minutes to edit the comment ran out, so this can’t be confirmed. Nothing changed.",
  "session.agentProposals.closed.commentChanged":
    "The comment changed before this edit was saved, so this can’t be confirmed. Nothing changed.",
  "session.agentProposals.closed.roleRefused":
    "The person who confirmed this edit can’t save it any more, so it closed. Nothing changed.",
  "session.agentProposals.closed.mentionRefused":
    "Someone this edit mentions can no longer read the work order, so it closed. Nothing changed.",
  "session.agentProposals.closed.notSaved":
    "Hum couldn’t save this edit, so it closed. Nothing changed.",
  "session.agentProposals.closed.requestDecided":
    "This request was already decided by {name}.",
  "session.agentProposals.requestDecided.approved":
    "{name} approved this request at {time}. {agent}’s proposal is closed.",
  "session.agentProposals.requestDecided.merged":
    "{name} merged this request at {time}. {agent}’s proposal is closed.",
  "session.agentProposals.requestDecided.rejected":
    "{name} rejected this request at {time}. {agent}’s proposal is closed.",
  "session.agentProposals.decision.approve": "Approve into a work order",
  "session.agentProposals.decision.merge": "Merge into {code}",
  "session.agentProposals.decision.reject": "Reject",
  "session.agentProposals.priorityChanged.rescored":
    "Priority changed from {from} to {to}: {asset} was rescored at {time}. Confirm saves Priority {to}.",
  "session.agentProposals.priorityChanged.table":
    "Priority changed from {from} to {to}. Confirm saves Priority {to}.",
  "session.agentProposals.refused.roleRefused":
    "This agent’s role can’t make this change at this site.",
  "session.agentProposals.refused.proposalClientRequired":
    "This site reviews outside work-order changes. Send accept_proposal: true if your client can handle a pending proposal.",
  "session.agentProposals.refused.reasonRequired":
    "Every proposal must say why. Send a reason.",
  "session.agentProposals.refused.overrideNotAllowed":
    "A new work order can’t carry a priority override. Propose the override on the work order once it exists.",
  "session.agentProposals.refused.sourceRefused":
    "A source isn’t a record you can read.",
  "session.agents.call.keyRefused":
    "This key isn’t valid: it was revoked or never issued.",
  "session.agents.call.tooManyRequests":
    "Too many requests. Wait, then try again.",
  "session.agents.call.personOnly": "A person always does this.",
  "session.agents.call.notYet": "Not yet for agents.",
  "session.agents.call.readOnly":
    "This agent is read-only, so it makes no new changes or proposals. Reads still work.",
  "session.agents.call.personAccessEnded":
    "The person this agent acts for no longer has access to Hum. This key works again if an Admin restores their access.",
  "session.agents.revokeConfirm.title": "Revoke {name}’s key?",
  "session.agents.revokeConfirm.body":
    "Its next call is refused, on the API and the MCP server. You can issue a new key later.",
  "session.agents.revokeConfirm.bodyWithWaiting": {
    one: "Its next call is refused, on the API and the MCP server. Its 1 waiting proposal stays for a person to decide. You can issue a new key later.",
    other:
      "Its next call is refused, on the API and the MCP server. Its {count} waiting proposals stay for a person to decide. You can issue a new key later.",
  },
  "session.agents.revokeConfirm.keep": "Keep key",
  "session.agents.revokeConfirm.revoke": "Revoke key",
  "session.agents.keyOff.title": {
    one: "Key off: {name}’s access ended {date}",
    other: "Keys off: {name}’s access ended {date}",
  },
  "session.agents.keyOff.refused": "Calls from {agent} are refused.",
  "session.agents.keyOff.restore": {
    one: "The same key works again if an Admin restores {first}’s access.",
    other: "The same keys work again if an Admin restores {first}’s access.",
  },
  "session.agents.keyOff.revokedStay": "Revoked keys stay revoked.",
  "session.agents.keyOff.waiting": {
    one: "{count} proposal still waits for a person.",
    other: "{count} proposals still wait for a person.",
  },
  "session.agents.endAccess.one":
    "{agent} stops working too, until access is restored.",
  "session.agents.endAccess.two":
    "{first} and {second} stop working too, until access is restored.",
  "session.agents.endAccess.manyPrograms":
    "{count} agents and integrations that act for {name} stop working too, until access is restored.",
  "session.agentGrants.raiseRequests": "Raise requests",
  "session.agentGrants.readings": "Record meter readings",
  "session.agentGrants.comments": "Comment on work orders",
  "session.agentGrants.approveDocument": "Approve a document",
  "session.agentGrants.refused.never":
    "A person always does this, so it can’t be granted.",
  "session.agentGrants.refused.notYet":
    "Agents can’t do this yet, so it can’t be granted.",
  "session.agentGrants.refused.read":
    "The agent makes this read whenever its role allows, so it needs no grant.",
  "session.agentGrants.refused.role":
    "The agent’s role at this site can’t do this. A grant never goes past the agent’s role.",
  "session.agentGrants.mayDo": "What {agent} may do directly",
  "session.agentGrants.mayDoHelp":
    "At {site}. Anything switched off still works, but waits for a person to confirm it.",
  "session.agentGrants.group.workOrders": "Work orders",
  "session.agentGrants.group.requests": "Requests",
  "session.agentGrants.group.assets": "Assets and meters",
  "session.agentGrants.pausedHelp": "Paused while {agent} is read-only.",
  "session.agentGrants.proposalsOnly": "Proposals only",
  "session.agentGrants.paused": "Paused",
  "session.agentGrants.notYetLine": "Agents can’t do this yet",
  "session.agentGrants.notYet": "Not yet for agents",
  "session.agentGrants.notYetMore": {
    one: "{count} more {role} can do · not yet for agents",
    other: "{count} more {role} can do · not yet for agents",
  },
  "session.agentGrants.notYetLineIntegration": "Integrations can’t do this yet",
  "session.agentGrants.notYetIntegration": "Not yet for integrations",
  "session.agentGrants.notYetMoreIntegration": {
    one: "{count} more {role} can do · not yet for integrations",
    other: "{count} more {role} can do · not yet for integrations",
  },
  "session.agentGrants.neverLine": "A person always does this",
  "session.agentGrants.neverLineExceptWorkOrders":
    "A person always does this, except on a work order, which has its own grant above.",
  "session.agentGrants.never": "Can’t be granted",
  "session.agentGrants.noSite":
    "You’re not Admin at any of {agent}’s sites, so you can’t change its grants.",
  "session.agentGrants.readOnly": "Read-only",
  "session.agentGrants.readOnlyHelp":
    "Stops every write and every new proposal. Grants are paused and come back when you switch this off. Proposals already waiting stay for a person to decide.",
  "session.agentGrants.on.plan":
    "Assigns and schedules directly. New work orders are still proposals.",
  "session.agentGrants.on.edit":
    "Writes work type, sub-type and estimate directly. Titles and descriptions are still proposals.",
  "session.agentGrants.on.overrideYours":
    "Writes directly. Recorded with your name, {date}.",
  "session.agentGrants.on.override":
    "Writes directly. Recorded with {name}’s name, {date}.",
  "session.agentGrants.on.assets":
    "Writes directly. The main photo is always set by a person.",
  "session.agentGrants.on.triage":
    "Merges and rejects directly. Approving a request is still a proposal.",
  "session.agentGrants.on.raiseRequests":
    "Sends them straight to triage. A person still approves each one.",
  "session.agentGrants.on.readings":
    "Records them directly. A reading that looks wrong is still flagged for a person.",
  "session.agentGrants.on.comments":
    "Posts directly, marked as written by {agent}. People it mentions are told.",
  "session.agentGrants.toast.comments":
    "{agent} now comments on work orders directly at {site}.",
  "session.agentGrants.toast.raiseRequests":
    "{agent} now sends requests straight to triage at {site}.",
  "session.agentGrants.toast.readings":
    "{agent} now records meter readings directly at {site}.",
  "session.agentGrants.toast.plan":
    "{agent} now assigns and schedules work orders directly at {site}. New work orders are still proposals.",
  "session.agentGrants.toast.edit":
    "{agent} now writes work type, sub-type and estimate directly at {site}. Titles and descriptions are still proposals.",
  "session.agentGrants.toast.triage":
    "{agent} now merges and rejects requests directly at {site}. Approving a request is still a proposal.",
  "session.agentGrants.toast.on":
    "{agent} now writes directly: {row} at {site}.",
  "session.agentGrants.toast.off": "{agent} now proposes: {row} at {site}.",
  "session.agentGrants.count": {
    one: "{count} direct-write grant",
    other: "{count} direct-write grants",
  },
  "session.agentGrants.written": "Written by {agent} under grant · {time}",
  "session.agentGrants.pausedNote":
    "{agent} is read-only. {name} switched it at {time}. It makes no new changes. This proposal came before, so it waits for you.",
  "session.agentGrants.pausedNoteReader":
    "{agent} is read-only. {name} switched it at {time}. It makes no new changes. This proposal came before.",
  "session.agentGrants.lastChange": "Last change",
  "session.agentGrants.lastChangeNone": "Last change: none yet",
  "session.agentGrants.last.wrote": "Wrote a change to {code} · {time}",
  "session.agentGrants.last.proposed": "Proposed a change to {code} · {time}",
  "session.agentGrants.last.proposedNew": "Proposed a new work order · {time}",
  "session.agentGrants.last.proposedNewAsset": "Proposed a new asset · {time}",
  "session.agentGrants.last.proposedNewRequest":
    "Proposed a new request · {time}",
  "session.agentGrants.last.wroteNewRequest": "Raised a new request · {time}",
  "session.agentGrants.last.proposedNewLocation":
    "Proposed a new location · {time}",
  "session.agentGrants.recent": "Recent",
  "session.agentGrants.openInAuditTrail": "Open in audit trail",
  "session.agentGrants.newWorkOrder": "New work order",
  "session.agentGrants.newAsset": "New asset",
  "session.agentGrants.newRequest": "New request",
  "session.agentGrants.newLocation": "New location",
  "session.agentGrants.fields": {
    one: "{count} field",
    other: "{count} fields",
  },
  "session.agentGrants.wrote": "Wrote · {what} · {code} · {time}",
  "session.agentGrants.proposed": "Proposed · {what} · {code} · {time}",
  "session.agentGrants.outcome.confirmed": "Confirmed by {name}",
  "session.agentGrants.outcome.edited": "Edited and confirmed by {name}",
  "session.agentGrants.outcome.rejected": "Rejected by {name}",
  "session.agentGrants.outcome.closed": "Closed with the work order",
  "session.agentGrants.outcome.closedRecord": "Closed",
  "session.agentGrants.outcome.commentWithdrawn":
    "Closed when the comment was withdrawn",
  "session.agentGrants.outcome.commentEditWindow":
    "Closed when the 15 minutes to edit ran out",
  "session.agentGrants.outcome.commentChanged":
    "Closed because the comment changed",
  "session.agentGrants.outcome.roleRefused":
    "Closed because who confirmed it can’t save it any more",
  "session.agentGrants.outcome.mentionRefused":
    "Closed because someone it mentions can’t read the work order",
  "session.agentGrants.outcome.notSaved": "Closed because Hum couldn’t save it",
  "session.notificationSettings.events.pmSummary":
    "Daily summary of PM work orders",
  "session.pm-meter.trigger.time": "Time",
  "session.pm-meter.trigger.timeHelp": "Every set number of days.",
  "session.pm-meter.trigger.meter": "Meter reading",
  "session.pm-meter.trigger.meterHelp":
    "When a meter on this asset reaches a reading.",
  "session.pm-meter.trigger.both": "Whichever comes first",
  "session.pm-meter.trigger.bothHelp":
    "Days or a reading. The first lead point reached raises the automatic work order.",
  "session.pm-meter.trigger.divider": "or, whichever comes first",
  "session.pm-meter.meter": "Meter",
  "session.pm-meter.meterHelp":
    "Meters on this asset with their last confirmed reading.",
  "session.pm-meter.option": "{name} · last {reading}",
  "session.pm-meter.lastShort": "last {reading}",
  "session.pm-meter.interval": "Meter interval",
  "session.pm-meter.intervalHelp":
    "Counted from the start reading. Decimals allowed.",
  "session.pm-meter.start": "Start reading",
  "session.pm-meter.startHelp.confirmed":
    "Last confirmed {reading} on {date}. Can be above 0.",
  "session.pm-meter.startHelp.no_readings":
    "No readings yet. Enter the dial reading the PM counts from, or 0.",
  "session.pm-meter.startHelp.no_confirmed":
    "No confirmed reading yet. Enter the dial reading the PM counts from, or 0.",
  "session.pm-meter.lead": "Meter lead",
  "session.pm-meter.leadHelp": "Share of the interval, 0 to 99. Default 10.",
  "session.pm-meter.timeLeadHelp":
    "Whole days, 0 to {max} for a {interval}-day interval. Must be shorter than the interval.",
  "session.pm-meter.readout":
    "Automatic work order when a confirmed reading reaches {reading}, {before} before the due reading.",
  "session.pm-meter.readoutNeedsStart":
    "Enter a start reading to see the lead point.",
  "session.pm-meter.problem.choose_meter": "Choose a meter.",
  "session.pm-meter.problem.interval_above_zero": "Enter an interval above 0.",
  "session.pm-meter.problem.start_blank":
    "Enter the reading this PM counts from.",
  "session.pm-meter.problem.start_zero_or_more":
    "Enter a reading of 0 or more.",
  "session.pm-meter.problem.whole_percent":
    "Enter a whole percent from 0 to 99.",
  "session.pm-meter.fixFields": {
    one: "Fix 1 field to save this PM",
    other: "Fix {count} fields to save this PM",
  },
  "session.pm-meter.fixFieldsFocus": "The first one has focus.",
  "session.pm-meter.mode.fixedBoth":
    "The trigger that governs moves on one interval. The other restarts from where the cycle ends.",
  "session.pm-meter.mode.floatingBoth":
    "Both restart from the completion date and reading.",
  "session.pm-meter.mode.fixedMeter": "Keep the original due readings.",
  "session.pm-meter.mode.floatingMeter": "Count from completion.",
  "session.pm-meter.tolerance.bothHelp": "Applies to the trigger that governs.",
  "session.pm-meter.tolerance.meterAdmin":
    "Applies on each side of the due reading.",
  "session.pm-meter.tolerance.bothAdmin":
    "Applies on each side of the due point, for the trigger that governs.",
  "session.pm-meter.tolerance.both":
    "On time within {days} of the due date or {reading} of the due reading.",
  "session.pm-meter.tolerance.meter":
    "On time within {reading} of the due reading.",
  "session.pm-meter.wait.choose_meter":
    "Choose a meter to see the schedule preview. Your fields are kept.",
  "session.pm-meter.wait.needs_start":
    "Enter a start reading to see the schedule preview. Your fields are kept.",
  "session.pm-meter.wait.invalid":
    "Enter a valid interval, start and lead to see the preview. Your fields are kept.",
  "session.pm-meter.preview.firstDue": "First due",
  "session.pm-meter.preview.workOrder": "Work order",
  "session.pm-meter.preview.onTimeWindow": "On-time window",
  "session.pm-meter.preview.forecast": "Forecast",
  "session.pm-meter.preview.orderAt": "at {reading}",
  "session.pm-meter.preview.about": "about {date}",
  "session.pm-meter.preview.noForecastDate": "No forecast date",
  "session.pm-meter.preview.setWhenCycleEnds":
    "Set when the cycle ends: the trigger that governs moves on one interval, the other restarts from where the cycle ends",
  "session.pm-meter.likelyFirst": "Likely first",
  "session.pm-meter.outlook.meterFirst":
    "Meter, forecast about {date} from {rate}.",
  "session.pm-meter.outlook.timeFirst":
    "Time, {date}. Meter forecast about {forecast} from {rate}.",
  "session.pm-meter.outlook.zeroUseBoth":
    "No use in the last 30 days, so there is no forecast date. Both stay live.",
  "session.pm-meter.outlook.zeroUseMeter":
    "No use in the last 30 days, so there is no forecast date.",
  "session.pm-meter.outlook.sameDay":
    "Both about {date}, so neither is likely first.",
  "session.pm-meter.outlook.noForecastBoth":
    "No forecast yet, so Hum can't say which comes first. Both stay live.",
  "session.pm-meter.outlook.noForecastMeter": "No forecast yet.",
  "session.pm-meter.orderNote.both":
    "Automatic work order on {date} or at a confirmed {reading}, whichever comes first. Never at the forecast.",
  "session.pm-meter.orderNote.meter":
    "Automatic work order at a confirmed {reading}, never at the forecast.",
  "session.pm-meter.orderNote.window":
    "The on-time window belongs to the trigger that governs at completion.",
  "session.pm-meter.floor.time": "A due date is never before today.",
  "session.pm-meter.floor.meter":
    "A due reading is never below the last confirmed reading.",
  "session.pm-meter.floor.both":
    "A due point is never before today or below the last confirmed reading.",
  "session.pm-meter.currentMeter":
    "Work order at a confirmed {reading} · forecast about {date}",
  "session.pm-meter.next.forecast": "{meter} · forecast about {date}",
  "session.pm-meter.next.noForecastDate": "{meter} · No forecast date",
  "session.pm-meter.next.noForecast": "{meter} · No forecast",
  "session.pm-meter.next.stale":
    "No forecast · last confirmed {reading} on {date}, {days} ago",
  "session.pm-meter.next.time": "Time",
  "session.pm-meter.next.timeOnly": "Time · the only date Hum can give yet",
  "session.pm-meter.next.meterUse": "{used} of {interval}",
  "session.pm-meter.next.meterUseOrder":
    "{used} of {interval} · work order at {reading}",
  "session.pm-meter.next.timeUse": "{used} of {interval} days",
  "session.pm-meter.next.timeUseOrder":
    "{used} of {interval} days · work order on {date}",
  "session.pm-meter.next.noConfirmedOrder":
    "No confirmed reading yet · work order at {reading}",
  "session.pm-meter.next.meterLater": "Set when the cycle ends",
  "session.pm-meter.footer.likelyFirst":
    "Whichever comes first. One automatic work order, at the first lead point reached.",
  "session.pm-meter.footer.zeroUse":
    "No use in the last 30 days, so Hum can't say which comes first. Both stay live.",
  "session.pm-meter.footer.sameDay":
    "Both fall due about the same day. Both stay live.",
  "session.pm-meter.footer.noForecast":
    "Hum can't say which comes first yet. Both stay live.",
  "session.pm-meter.footer.openTimeOnly":
    "While {order} is open, missed cycles are counted on the time trigger only.",
  "session.pm-meter.opensAt.both":
    "Opens at a confirmed {reading} or on {date}, whichever comes first.",
  "session.pm-meter.opensAt.meter": "Opens at a confirmed {reading}.",
  "session.pm-meter.held": "No new work order while {order} is open.",
  "session.pm-meter.cycle.points": "{reading} or {day}",
  "session.pm-meter.cycle.skip": "Skip cycle due {due}?",
  "session.pm-meter.cycle.endedAt": "{day} at {reading}",
  "session.pm-meter.cycle.failedSteps": {
    one: "Complete with {count} failed step",
    other: "Complete with {count} failed steps",
  },
  "session.pm-meter.cycle.share": "{percent}% of {of}",
  "session.pm-meter.cycle.meterGoverned": "Meter governed: {meter} vs {time}",
  "session.pm-meter.cycle.timeGoverned": "Time governed: {time} vs {meter}",
  "session.pm-meter.cycle.openCaption":
    "Current values on {order}. The trigger that governs at completion sets the window and the outcome.",
  "session.pm-meter.saved.title": "PM saved",
  "session.pm-meter.saved.date":
    "{order} stays open and keeps its due date, {due}.",
  "session.pm-meter.saved.reading":
    "{order} stays open and keeps its due reading, {due}.",
  "session.pm-meter.saved.points":
    "{order} stays open and keeps its due points, {due}.",
  "session.pm-meter.register.or": "or {point}",
  "session.pm-meter.register.zeroUse": "or {reading} · No forecast date",
  "session.pm-meter.register.sameDay": "or {reading} · about the same day",
  "session.pm-meter.register.orAbout": "or {reading} · about {date}",
  "session.pm-meter.register.about": "About {date}",
  "session.pm-meter.asset.every": "Every {reading}",
  "session.pm-meter.asset.points": "{first}, {second}",
  "session.pm-meter.compact.no_readings": "No forecast · No readings yet",
  "session.pm-meter.compact.no_confirmed":
    "No forecast · No confirmed reading yet",
  "session.pm-meter.compact.few_readings":
    "No forecast · needs two confirmed readings in the last 30 days",
  "session.pm-meter.compact.short_span":
    "No forecast · needs readings at least a day apart in the last 30 days",
  "session.pm-meter.noMeter.title": "No meters on this asset",
  "session.pm-meter.noMeter.body":
    "Add a meter to track run hours or counts. PMs can then fall due on a reading.",
  "session.pm-meter.noMeter.add": "Add meter",
  "session.pm-meter.noMeter.draftStays": "Your PM draft stays here.",
  "session.pm-meter.noMeter.askPlanner":
    "A Planner or Storekeeper can add one.",
  "session.pm-meter.noMeter.useTime": "Use a time trigger until then.",
  "session.pm-meter.loadingMeters": "Loading meters…",
  "session.pm-meter.loadFailed": "Couldn't load this asset's meters",
  "session.pm-meter.loadFailedBody": "Your other fields are still here.",
  "session.pm-meter.flagged.lead":
    "This reading doesn't count toward the meter lead point.",
  "session.pm-meter.note.meter_reset.replacement.title":
    "Meter replaced on {date}",
  "session.pm-meter.note.meter_reset.rollover.title":
    "Meter rolled over on {date}",
  "session.pm-meter.note.meter_reset.body":
    "Every due point on {meter} moved by the difference. {pm} now falls due at {reading}, with the same {left} of use left.",
  "session.pm-meter.note.due_point_updated.title": "Due point updated",
  "session.pm-meter.note.due_point_updated.body":
    "{order} stays open. Its due reading moved from {from} to {to} after a reading was confirmed late.",
  "session.pm-meter.note.start_corrected.title": "Start point corrected",
  "session.pm-meter.note.start_corrected.body":
    "{order}'s completion reading, {reading}, was confirmed on {date}. The next cycle now counts from it. {order} keeps its {outcome} outcome.",
  "session.pm-meter.note.start_corrected.bodyNoOrder":
    "The completion reading, {reading}, was confirmed on {date}. The next cycle now counts from it.",
  "session.pm-state.on": "On",
  "session.pm-state.named": "{title} · {code}",
  "session.pm-state.importTitle": "Imported switched off for review",
  "session.pm-state.offTitle": "Switched off",
  "session.pm-state.offBy": "Switched off by {name}",
  "session.pm-state.hum": "Hum",
  "session.pm-state.offWhy": "{why}. {effect}",
  "session.pm-state.offEffect":
    "Hum creates no new work orders while this PM is switched off.",
  "session.pm-state.copied":
    "Copied from {type} defaults · not switched on yet",
  "session.pm-state.notYet": "Not switched on yet",
  "session.pm-state.paused": "Paused · {state}",
  "session.pm-state.pausedBody":
    "This PM resumes when the asset returns to In service. Hum creates no new work orders until then.",
  "session.pm-state.flag": "Planner flag · {code} stays open",
  "session.pm-state.flagNoCode": "Planner flag · Work order stays open",
  "session.pm-state.flagBody": "Review the open order before proceeding.",
  "session.pm-state.orderFlag": "Planner flag · Asset {state}",
  "session.pm-state.orderFlagNoState": "Planner flag · Asset not in service",
  "session.pm-state.orderFlagBody":
    "This PM is paused. The order stays open with its own due point. Review it before proceeding.",
  "session.pm-state.rowFlag": "{code} flagged",
  "session.pm-state.rowFlagNoCode": "Open order flagged",
  "session.pm-state.switchOff": "Switch off",
  "session.pm-state.switchOn": "Switch on",
  "session.pm-state.cancel": "Cancel",
  "session.pm-state.due": "Due {due}",
  "session.pm-state.offConfirm": "Switch off this PM?",
  "session.pm-state.orderStays": "{code} stays open · {facts}.",
  "session.pm-state.orderStaysNoCode": "The open order stays open · {facts}.",
  "session.pm-state.offConfirmEffect":
    "Future cycles due while switched off create no work and are excluded from compliance.",
  "session.pm-state.onConfirm": "Switch on this PM?",
  "session.pm-state.onConfirmEffect":
    "Hum checks the next due point and the asset’s current state before creating work.",
  "session.pm-state.onStartsToday": "Its schedule starts today.",
  "session.pm-state.onStillPaused":
    "The asset is {state}, so the PM stays Paused until the asset returns to In service.",
  "session.pm-state.nowOff": "PM switched off",
  "session.pm-state.nowOn": "PM switched on",
  "session.pm-state.nowOnDue": "PM switched on · Next due {due}",
  "session.pm-state.nowOnPaused": "PM switched on · Paused, asset {state}",
  "session.pm-state.reason": "Reason (required)",
  "session.pm-state.reasonHelp":
    "Shown on the PM, in its cycle history and in Activity.",
  "session.pm-state.reasonBlank": "Enter a reason.",
  "session.pm-state.reasonTooLong": "Use a shorter reason.",
  "session.pm-state.openOrder": "Open {code}",
  "session.pm-state.openOrderNoCode": "Open work order",
  "session.pm-state.offlineOff":
    "Connect to switch this PM off. Your reason stays here.",
  "session.pm-state.offlineOn": "Connect to switch this PM on.",
  "session.pm-state.offlineRaise": "Connect to raise this work order.",
  "session.pm-state.uncertain":
    "Hum’s answer didn’t arrive. This page shows the latest from the server: check it before you try again.",
  "session.pm-state.failed": "That didn’t save. Try again.",
  "session.pm-state.refused.open_order":
    "This PM already has an open work order.",
  "session.pm-state.refused.paused":
    "This PM is paused because its asset isn’t in service.",
  "session.pm-state.refused.switched_off": "This PM is switched off.",
  "session.pm-state.refused.not_overdue":
    "This PM was done within its last interval, so there is nothing to raise early.",
  "session.pm-state.refused.already_off": "This PM is already switched off.",
  "session.pm-state.refused.already_on": "This PM is already switched on.",
  "session.pm-state.refused.procedures_unapproved":
    "A Supervisor, Manager or Admin must approve every safety procedure imported with this PM first. Then switch it on.",
  "session.pm-state.refused.procedures_lost":
    "A safety procedure imported with this PM is archived, missing, damaged or replaced by a file that isn’t a PDF, so this PM can’t make work orders. Make a new PM with approved procedures.",
  "session.pm-state.refused.retired":
    "The asset is retired, so this PM has ended.",
  "session.pm-state.stale.entry": "Last done > one interval",
  "session.pm-state.stale.title": "Last done more than one interval ago",
  "session.pm-state.stale.intro":
    "Review each PM and raise its work order early, or open the order it already has.",
  "session.pm-state.stale.lastDone": "Last done {day}",
  "session.pm-state.stale.openOrder": "Open order {code}",
  "session.pm-state.stale.openOrderNoCode": "Open work order",
  "session.pm-state.stale.raise": "Raise work order",
  "session.pm-state.stale.raiseFor": "Raise work order for {pm}",
  "session.pm-state.stale.raiseTitle": "Raise a work order now?",
  "session.pm-state.stale.raiseBody":
    "Hum rechecks whether this PM is eligible, including whether a work order is already open.",
  "session.pm-state.stale.raised": "{code} raised",
  "session.pm-state.stale.raisedNoCode": "Work order raised",
  "session.pm-state.stale.emptyTitle":
    "No PMs were last done more than one interval ago",
  "session.pm-state.stale.emptyBody":
    "A PM appears here when more than one interval has passed since its last completed cycle.",
  "session.pm-state.stale.back": "Back to PMs",
  "session.pm-draft-review.requiredNoSupportHint": "Type it yourself",
  "session.pm-draft-review.draftWithHum": "Draft with Hum",
  "session.pm-draft-review.entryHead":
    "Hum drafts the trigger, interval, checklist and parts as a proposal. Nothing is a PM until you approve it.",
  "session.pm-draft-review.fromDocument": "From a technical document",
  "session.pm-draft-review.fromWords": "Or from your words",
  "session.pm-draft-review.pickAsset": "Pick an asset to see its documents.",
  "session.pm-draft-review.noDocuments":
    "No technical document on this asset or its type.",
  "session.pm-draft-review.wordsPlaceholder":
    "Say what the PM should cover, for example “quarterly filter and belt check”.",
  "session.pm-draft-review.entryFoot":
    "A safety step is never drafted. Hum links your approved procedure as it is.",
  "session.pm-draft-review.cancel": "Cancel",
  "session.pm-draft-review.createDraft": "Create draft",
  "session.pm-draft-review.emptyChecklist":
    "No steps yet. Add the first step, or draft the PM from a document.",
  "session.pm-draft-review.emptyChecklistAiOff":
    "No steps yet. Add the first step.",
  "session.pm-draft-review.drafting": "Proposal · Hum is drafting…",
  "session.pm-draft-review.reading": {
    one: "Reading “{title}”, {count} page. You can keep building by hand.",
    other: "Reading “{title}”, {count} pages. You can keep building by hand.",
  },
  "session.pm-draft-review.readingNoPages":
    "Reading “{title}”. You can keep building by hand.",
  "session.pm-draft-review.stopDrafting": "Stop drafting",
  "session.pm-draft-review.onAsset": "On {name}",
  "session.pm-draft-review.onAssetType": "On the asset type {name}",
  "session.pm-draft-review.withPages": {
    one: "{on} · {count} page",
    other: "{on} · {count} pages",
  },
  "session.pm-draft-review.reviewTitle": "New PM · draft to review",
  "session.pm-draft-review.reviewTitleShort": "Draft to review",
  "session.pm-draft-review.backToForm": "New PM",
  "session.pm-draft-review.backToReview": "Draft to review",
  "session.pm-draft-review.subtitle": {
    one: "{asset} · drafted from “{title}”, {count} page",
    other: "{asset} · drafted from “{title}”, {count} pages",
  },
  "session.pm-draft-review.subtitleNoPages": "{asset} · drafted from “{title}”",
  "session.pm-draft-review.subtitleShort": "{asset} · from “{title}”",
  "session.pm-draft-review.subtitleWords":
    "{asset} · drafted from your description",
  "session.pm-draft-review.approve": "Approve and save PM",
  "session.pm-draft-review.reject": "Reject draft",
  "session.pm-draft-review.confirm": "Confirm",
  "session.pm-draft-review.edit": "Edit",
  "session.pm-draft-review.clear": "Clear",
  "session.pm-draft-review.undo": "Undo",
  "session.pm-draft-review.aiChip": "AI",
  "session.pm-draft-review.chip": "AI · {n}",
  "session.pm-draft-review.bannerManual": {
    one: "Hum drafted {count} field from the manual",
    other: "Hum drafted {count} fields from the manual",
  },
  "session.pm-draft-review.bannerWords": {
    one: "Hum drafted {count} field from your description",
    other: "Hum drafted {count} fields from your description",
  },
  "session.pm-draft-review.bannerShort": {
    one: "Hum drafted {count} field",
    other: "Hum drafted {count} fields",
  },
  "session.pm-draft-review.proposalManual":
    "They’re a proposal, marked AI. Check each against its page and fix any that’s wrong. Nothing is a PM until you approve.",
  "session.pm-draft-review.proposalWords":
    "They’re a proposal, marked AI. Check each against your words and fix any that’s wrong. Nothing is a PM until you approve.",
  "session.pm-draft-review.count.ai": "{n} still marked AI",
  "session.pm-draft-review.count.confirmed": "{n} confirmed",
  "session.pm-draft-review.count.edited": "{n} edited",
  "session.pm-draft-review.count.cleared": "{n} cleared",
  "session.pm-draft-review.countsShort":
    "{counts}. Nothing is a PM until you approve.",
  "session.pm-draft-review.nothingYet": "Nothing is a PM until you approve.",
  "session.pm-draft-review.schedule": "Schedule",
  "session.pm-draft-review.scheduleNote":
    "Asset and start date are yours · {asset} · starts {day}",
  "session.pm-draft-review.scheduleNoteNoDay":
    "Asset and start date are yours · {asset}",
  "session.pm-draft-review.safety": "Safety procedure",
  "session.pm-draft-review.safetyShort":
    "Safety procedure · not drafted by Hum",
  "session.pm-draft-review.notDrafted": "Not drafted by Hum",
  "session.pm-draft-review.checklist": "Checklist",
  "session.pm-draft-review.inPm": {
    one: "{count} in the PM",
    other: "{count} in the PM",
  },
  "session.pm-draft-review.inPmCleared": "{inPm} · {cleared} cleared",
  "session.pm-draft-review.parts": "Planned parts",
  "session.pm-draft-review.label.title": "Title",
  "session.pm-draft-review.label.mode": "Trigger",
  "session.pm-draft-review.label.interval_days": "Interval",
  "session.pm-draft-review.label.lead_days": "Lead days",
  "session.pm-draft-review.label.estimated_hours": "Estimated hours",
  "session.pm-draft-review.label.urgency": "Urgency",
  "session.pm-draft-review.label.step": "Step {place}",
  "session.pm-draft-review.label.part": "Part {place}",
  "session.pm-draft-review.fixed": "Fixed",
  "session.pm-draft-review.floating": "Floating",
  "session.pm-draft-review.everyDays": {
    one: "Every day",
    other: "Every {count} days",
  },
  "session.pm-draft-review.days": {
    one: "{count} day",
    other: "{count} days",
  },
  "session.pm-draft-review.hours": {
    one: "{count} hour",
    other: "{count} hours",
  },
  "session.pm-draft-review.stepWithLimits": "{title} · {limits}",
  "session.pm-draft-review.why": "Why: {why}",
  "session.pm-draft-review.page": "Page {page}",
  "session.pm-draft-review.pageHeading": "Page {page} · {heading}",
  "session.pm-draft-review.fromDescription": "From your description",
  "session.pm-draft-review.shownOnRight": "{link} · shown on the right",
  "session.pm-draft-review.fromPage": "from page {page}",
  "session.pm-draft-review.fromYourDescription": "from your description",
  "session.pm-draft-review.confirmedByYou":
    "Confirmed by you. Drafted by Hum {from}.",
  "session.pm-draft-review.confirmedBy":
    "Confirmed by {name}. Drafted by Hum {from}.",
  "session.pm-draft-review.editedByYou":
    "Edited by you. Hum drafted “{drafted}” {from}.",
  "session.pm-draft-review.editedBy":
    "Edited by {name}. Hum drafted “{drafted}” {from}.",
  "session.pm-draft-review.clearedByYou":
    "Cleared by you. Not in the PM. Hum drafted it {from}.",
  "session.pm-draft-review.clearedBy":
    "Cleared by {name}. Not in the PM. Hum drafted it {from}.",
  "session.pm-draft-review.noSupportChip": "No support found",
  "session.pm-draft-review.noSupportHint":
    "Type it yourself, or leave it empty",
  "session.pm-draft-review.noSupport": "{gap} Hum doesn’t guess.",
  "session.pm-draft-review.gap.manual.title":
    "The manual gives no name for this job.",
  "session.pm-draft-review.gap.manual.mode":
    "The manual doesn’t say whether the schedule is fixed or floating.",
  "session.pm-draft-review.gap.manual.interval_days":
    "The manual gives no interval for this job.",
  "session.pm-draft-review.gap.manual.lead_days":
    "The manual gives no lead time for this job.",
  "session.pm-draft-review.gap.manual.estimated_hours":
    "The manual gives no time for this job.",
  "session.pm-draft-review.gap.manual.urgency":
    "The manual gives no urgency for this job.",
  "session.pm-draft-review.gap.words.title":
    "Your description gives no name for this job.",
  "session.pm-draft-review.gap.words.mode":
    "Your description doesn’t say whether the schedule is fixed or floating.",
  "session.pm-draft-review.gap.words.interval_days":
    "Your description gives no interval for this job.",
  "session.pm-draft-review.gap.words.lead_days":
    "Your description gives no lead time for this job.",
  "session.pm-draft-review.gap.words.estimated_hours":
    "Your description gives no time for this job.",
  "session.pm-draft-review.gap.words.urgency":
    "Your description gives no urgency for this job.",
  "session.pm-draft-review.aiName": "{label}, drafted by Hum, not confirmed",
  "session.pm-draft-review.openDocument": "Open document",
  "session.pm-draft-review.yourDescription": "Your description",
  "session.pm-draft-review.plateDocument":
    "Technical document on {asset} · showing the page for {label}",
  "session.pm-draft-review.plateWordsYou":
    "Typed by you on New PM · showing the words for {label}",
  "session.pm-draft-review.plateWords":
    "Typed by {name} on New PM · showing the words for {label}",
  "session.pm-draft-review.pageOf": "{page} / {total}",
  "session.pm-draft-review.plateFootPage":
    "The marked row is what Hum read for {label}. Pick another field and its page opens here.",
  "session.pm-draft-review.plateFootWords":
    "The marked words are what Hum read for {label}. Pick another field and its words are marked here.",
  "session.pm-draft-review.announcePage": "Showing page {page} for {label}",
  "session.pm-draft-review.announceWords": "Showing the words for {label}",
  "session.pm-draft-review.openProcedure": "Open procedure",
  "session.pm-draft-review.removeLink": "Remove link",
  "session.pm-draft-review.pickAnother": "Pick another",
  "session.pm-draft-review.version": "Version {number}",
  "session.pm-draft-review.safetyApproved":
    "Your approved procedure, word for word. Approved by {name} on {day}.",
  "session.pm-draft-review.safetyBecause":
    "Hum linked it because page {page} calls for isolation before service.",
  "session.pm-draft-review.safetyNever":
    "Hum never writes, shortens or changes a safety step, so there is nothing here to confirm or edit. You can remove the link or pick another approved procedure.",
  "session.pm-draft-review.noProcedureWords":
    "No procedure is linked. Your description names no lockout or isolation, and Hum never writes a safety step. Pick one of your approved procedures if this job needs one.",
  "session.pm-draft-review.noProcedureWordsNamed":
    "No procedure is linked. Pick one of your approved procedures if this job needs one.",
  "session.pm-draft-review.noProcedure":
    "No procedure is linked. Hum never writes a safety step. Pick one of your approved procedures if this job needs one.",
  "session.pm-draft-review.stillMarked": {
    one: "{count} field still marked AI. Approve and save PM confirms it as you see it, in your name.",
    other:
      "{count} fields still marked AI. Approve and save PM confirms them as you see them, in your name.",
  },
  "session.pm-draft-review.noneMarked": "No field is marked AI. {counts}.",
  "session.pm-draft-review.noneMarkedNothing": "No field is marked AI.",
  "session.pm-draft-review.missing": {
    one: "{fields} is still empty. Fill it in before you approve.",
    other: "{fields} are still empty. Fill them in before you approve.",
  },
  "session.pm-draft-review.listTwo": "{first} and {last}",
  "session.pm-draft-review.listMany": "{rest} and {last}",
  "session.pm-draft-review.rejectTitle": "Reject this draft?",
  "session.pm-draft-review.rejectBody":
    "The draft is discarded and no PM is saved. Your reason goes in the audit trail with your name.",
  "session.pm-draft-review.rejectReason": "Reason",
  "session.pm-draft-review.keepReviewing": "Keep reviewing",
  "session.pm-draft-review.failedChip": "Draft failed",
  "session.pm-draft-review.failedTitle": "Couldn’t draft this PM",
  "session.pm-draft-review.failedBody":
    "Nothing changed. Your form is as you left it.",
  "session.pm-draft-review.loadFailedChip": "Load failed",
  "session.pm-draft-review.loadFailedTitle": "Couldn’t load this draft",
  "session.pm-draft-review.tryAgain": "Try again",
  "session.pm-draft-review.dismiss": "Dismiss",
  "session.pm-draft-review.offlineTitle": "No connection",
  "session.pm-draft-review.offlineBody":
    "Connect to draft with Hum. Connect to save this PM.",
  "session.pm-draft-review.aiOffTitle": "Drafting with Hum is off",
  "session.pm-draft-review.aiOff":
    "Drafting with Hum is off at {site}. Build the PM by hand; everything here works. An Admin can turn it on in Manage › AI settings.",
  "session.pm-draft-review.noTextTitle":
    "Hum found nothing it could use in this document",
  "session.pm-draft-review.noText":
    "The pages are scans Hum couldn’t read. No field is filled. Type the PM yourself, or pick another document.",
  "session.pm-draft-review.notPdfTitle": "Hum can’t read this document",
  "session.pm-draft-review.notPdf":
    "Hum reads only PDF documents. No field is filled. Type the PM yourself, or pick another document.",
  "session.pm-draft-review.unreadableTitle": "Hum can’t read this document",
  "session.pm-draft-review.unreadable":
    "The file is damaged or isn’t a whole PDF. No field is filled. Type the PM yourself, or pick another document.",
  "session.pm-draft-review.lockedTitle": "This document is locked",
  "session.pm-draft-review.locked":
    "The PDF needs a password, so Hum can’t open it. No field is filled. Type the PM yourself, or pick another document.",
  "session.pm-draft-review.tooLargeTitle": "This document is too large",
  "session.pm-draft-review.tooLarge":
    "It has more pages than Hum reads for one draft. No field is filled. Type the PM yourself, or pick another document.",
  "session.pm-draft-review.draftFromWords": "Describe it in your words",
  "session.pm-draft-review.error.changed":
    "Someone changed this draft meanwhile. It now shows as it stands; nothing you did is lost.",
  "session.pm-draft-review.error.decided":
    "This draft was already approved or rejected. Nothing was saved.",
  "session.pm-draft-review.error.unapproved":
    "That procedure is no longer approved. Pick another approved procedure, or remove the link.",
  "session.pm-draft-review.error.retired":
    "This asset was retired meanwhile, so no PM can be saved on it.",
  "session.pm-draft-review.error.gone": "You can no longer open this draft.",
  "session.pm-draft-review.error.field":
    "This PM can’t be saved as it is. Check the fields and try again.",
  "session.pm-draft-review.procedureNote":
    "Your approved procedure · not drafted",
  "session.pm-draft-review.savedPlate": {
    one: "{count} field drafted by Hum · {decided} by {name} on {day}",
    other: "{count} fields drafted by Hum · {decided} by {name} on {day}",
  },
  "session.pm-draft-review.savedConfirmedCount": "{n} confirmed",
  "session.pm-draft-review.savedEditedCount": "{n} edited",
  "session.pm-draft-review.savedConfirmed":
    "Drafted by Hum · confirmed by {name} · {where}",
  "session.pm-draft-review.savedEdited":
    "Drafted by Hum · edited by {name} · {where}",
  "session.pm-draft-review.savedTyped": "Typed by {name}",
  "session.pm-draft-review.savedPage": "page {page}",
  "session.pm-draft-review.savedWords": "from the description",
  "session.pm-draft-review.savedClearedStep":
    "The step Hum drafted {from} was cleared and is not in this PM.",
  "session.pm-draft-review.savedClearedPart":
    "The part Hum drafted {from} was cleared and is not in this PM.",
  "session.pm-draft-review.savedClearedField":
    "{label}: what Hum drafted {from} was cleared and is not in this PM.",
  "session.pm-draft-review.savedAudit":
    "The audit trail keeps what was confirmed, edited and cleared, and by whom.",
  "session.pm-draft-review.kept": {
    one: "{confirmed} of {count} drafted field confirmed unchanged · {percent}%",
    other:
      "{confirmed} of {count} drafted fields confirmed unchanged · {percent}%",
  },
  "session.pm-draft-review.keptDays": "Last {days} days",
  "session.pm-draft-review.keptNothing":
    "Nothing decided in the last {days} days",
  "session.pm-draft-review.keptWhere": "Draft with Hum on New PM",
  "session.pm-draft-review.acceptanceNote":
    "{site} · seen by Managers and Admins",
  "session.pm-draft-review.on": "On",
  "session.pm-draft-review.off": "Off",
  "session.default-pm-form.title": "PM title",
  "session.default-pm-form.interval": "Repeats every",
  "session.default-pm-form.lead": "Work order opens",
  "session.default-pm-form.steps": "Steps",
  "session.default-pm-form.summary": {
    one: "{count} thing to fix: {fields}",
    other: "{count} things to fix: {fields}",
  },
  "session.default-pm-form.addTitle": "Add a default PM",
  "session.default-pm-form.editTitle": "Edit default PM",
  "session.default-pm-form.forType":
    "For the {type} type · Shared across {organisation}",
  "session.default-pm-form.titlePlaceholder": "For example, Monthly check",
  "session.default-pm-form.days": "days",
  "session.default-pm-form.daysBefore": "days before it is due",
  "session.default-pm-form.leadUnit": "days before",
  "session.default-pm-form.addStep": "+ Add step",
  "session.default-pm-form.stepPlace": "Step {place}",
  "session.default-pm-form.removeStep": "Remove step",
  "session.default-pm-form.undo": "Undo",
  "session.default-pm-form.moveUp": "Move up",
  "session.default-pm-form.moveDown": "Move down",
  "session.default-pm-form.edit": "Edit",
  "session.default-pm-form.cancel": "Cancel",
  "session.default-pm-form.close": "Close",
  "session.default-pm-form.saveAdd": "Add default PM",
  "session.default-pm-form.saveEdit": "Save changes",
  "session.default-pm-form.offlineTitle":
    "No connection · Connect to save this default PM",
  "session.default-pm-form.offlineBody":
    "What you typed stays in this form until you are back online.",
  "session.default-pm-form.connectToSave": "Connect to save",
  "session.default-pm-form.listOffline":
    "No connection · Asset types are read-only",
  "session.default-pm-form.loadFailedTitle": "Couldn’t load default PMs",
  "session.default-pm-form.loadFailedBody":
    "The rest of the {type} type loaded. Nothing was changed.",
  "session.default-pm-form.loadFailedPill": "Load failed",
  "session.default-pm-form.rowActions": "Actions for {title}",
  "session.default-pm-form.placeIn": "{title}, {place} of {count}",
  "session.default-pms.heading": "Default PMs",
  "session.default-pms.add": "+ Add default PM",
  "session.default-pms.every": {
    one: "Every day",
    other: "Every {count} days",
  },
  "session.default-pms.opens": {
    one: "Work order opens {count} day before it is due",
    other: "Work order opens {count} days before it is due",
  },
  "session.default-pms.opensShort": {
    one: "Opens {count} day before",
    other: "Opens {count} days before",
  },
  "session.default-pms.sharedAcross": "Shared across {organisation}",
  "session.default-pms.intro.summary":
    "New {type} assets get a copy, switched off. Default PMs repeat by time only.",
  "session.default-pms.introPhone.summary":
    "New {type} assets get a copy, switched off.",
  "session.default-pms.startingPoints.summary":
    "Optional. Planners set the maker’s schedule before switching each PM on.",
  "session.default-pms.frequentCheck":
    "Daily, per-shift or weekly checks may also be required for this type. Set these up for your site.",
  "session.default-pms.readOnly":
    "Read-only · Company-level Manager or Admin can edit",
  "session.default-pms.emptyTitle": "No default PMs yet",
  "session.default-pms.emptyBody":
    "New {type} assets start with no PMs. Add one here and every new {type} asset gets a copy, switched off.",
  "session.default-pms.emptyBodyReadOnly":
    "New {type} assets start with no PMs.",
  "session.default-pms.foot":
    "Changing this list changes no existing asset’s PMs",
  "session.default-pms.lastChanged": "Last changed {day} by {by}",
  "session.default-pms.meterNote":
    "Default PMs repeat by time only. A PM that repeats by meter reading is set up on the asset itself.",
  "session.default-pms.whatChanges": "What this changes",
  "session.default-pms.change.addFuture":
    "Every {type} asset added from now on gets a copy of this PM, switched off. Nothing is due until a planner switches it on.",
  "session.default-pms.change.addExisting": {
    one: "The {count} {type} asset across {organisation} keeps the PMs it has. Nothing is added to it.",
    other:
      "The {count} {type} assets across {organisation} keep the PMs they have. Nothing is added to them.",
  },
  "session.default-pms.change.editFuture":
    "{type} assets added from now on get this PM as saved here, switched off.",
  "session.default-pms.change.editExisting": {
    one: "A copy already on the {count} {type} asset across {organisation} keeps its own title, timing and steps.",
    other:
      "Copies already on the {count} {type} assets across {organisation} keep their own title, timing and steps.",
  },
  "session.default-pms.change.removeFuture":
    "{type} assets added from now on no longer get this PM.",
  "session.default-pms.change.removeExisting": {
    one: "A copy already on the {count} {type} asset across {organisation} stays as it is, switched on or off. No work order is closed or removed.",
    other:
      "Copies already on the {count} {type} assets across {organisation} stay as they are, switched on or off. No work order is closed or removed.",
  },
  "session.default-pms.removeTitle":
    "Remove “{title}” from the {type} defaults?",
  "session.default-pms.keep": "Keep default PM",
  "session.default-pms.remove": "Remove default PM",
  "session.default-pms.assetIntro":
    "Copied from the {type} type’s default PMs when this asset was added. They start switched off, so nothing is due until you switch one on. Changes you make here stay on this asset.",
  "session.default-pms.assetIntroPhone":
    "Copied from the {type} type’s default PMs when this asset was added. They start switched off, so nothing is due until you switch one on.",
  "session.default-pms.assetStartingPoints":
    "These are starting points, not requirements. Set each one to the maker’s schedule before you switch it on.",
  "session.default-pms.viewDefaults": "View {type} defaults",
  "session.default-pms.countOn": {
    one: "{count} on",
    other: "{count} on",
  },
  "session.default-pms.countOff": {
    one: "{count} switched off",
    other: "{count} switched off",
  },
  "session.default-pms.switchHint":
    "Switching on asks you to confirm with the PM title and ID",
  "session.default-pms.nextDue": "Next due {day}",
  "session.default-pms.titleAndCode": "{title}, {code}",
  "session.default-pms.switchOnFor": "Switch on {pm}",
  "session.default-pms.switchOffFor": "Switch off {pm}",
  "session.default-pms.showMore": {
    one: "Show {count} more",
    other: "Show {count} more",
  },
  "session.default-pms.showMoreSteps": {
    one: "Show {count} more step",
    other: "Show {count} more steps",
  },
  "session.pm-interval-proposal.listTwo": "{first} and {second}",
  "session.pm-interval-proposal.listMany": "{rest} and {last}",
  "session.pm-interval-proposal.listJoin": ", ",
  "session.pm-interval-proposal.everyDays": {
    one: "Every day",
    other: "Every {count} days",
  },
  "session.pm-interval-proposal.everyDaysInside": {
    one: "every day",
    other: "every {count} days",
  },
  "session.pm-interval-proposal.everyRunHours": {
    one: "Every {value} run hour",
    other: "Every {value} run hours",
  },
  "session.pm-interval-proposal.everyRunHoursInside": {
    one: "every {value} run hour",
    other: "every {value} run hours",
  },
  "session.pm-interval-proposal.everyUnit": "Every {value} {unit}",
  "session.pm-interval-proposal.everyUnitInside": "every {value} {unit}",
  "session.pm-interval-proposal.bothTriggers": "{time} or {meter}",
  "session.pm-interval-proposal.intervalLine": "{from} → {to}",
  "session.pm-interval-proposal.intervalSpoken": "{from} now, {to} proposed",
  "session.pm-interval-proposal.head": "Proposal from Hum · {day}",
  "session.pm-interval-proposal.sectionTitle": "{section}: {title}",
  "session.pm-interval-proposal.why.checkFailed":
    "the check “{check}” failed on {bad} of the last {total} cycles",
  "session.pm-interval-proposal.why.readingOutside":
    "the reading “{reading}” was outside its limits {bad} of the last {total} times",
  "session.pm-interval-proposal.why.breakdowns": {
    one: "1 Breakdown work order was reported between cycles",
    other: "{count} Breakdown work orders were reported between cycles",
  },
  "session.pm-interval-proposal.why.breakdownsNamed": {
    one: "1 Breakdown work order between cycles named “{quote}”",
    other: "{count} Breakdown work orders between cycles named “{quote}”",
  },
  "session.pm-interval-proposal.why.breakdownsSuchAs": {
    one: "1 Breakdown work order was reported between cycles, “{quote}”",
    other:
      "{count} Breakdown work orders were reported between cycles, such as “{quote}”",
  },
  "session.pm-interval-proposal.why.shorter":
    "Why: {reasons}. A shorter interval would reach the problem sooner.",
  "session.pm-interval-proposal.why.checkPassed":
    "the check “{check}” passed on all of the last {total} cycles",
  "session.pm-interval-proposal.why.readingWithin": {
    one: "the reading “{reading}” stayed within its limits",
    other: "the reading “{reading}” stayed within its limits all {count} times",
  },
  "session.pm-interval-proposal.why.noBreakdown":
    "no Breakdown work order was reported on {asset} between cycles",
  "session.pm-interval-proposal.why.longer": {
    one: "Why: {reasons}. A longer interval would save about 1 visit a year.",
    other:
      "Why: {reasons}. A longer interval would save about {count} visits a year.",
  },
  "session.pm-interval-proposal.evidenceHead": {
    one: "Evidence Hum used · 1 record",
    other: "Evidence Hum used · {count} records",
  },
  "session.pm-interval-proposal.more": "+{count} more",
  "session.pm-interval-proposal.limits": "limits {min}–{max}{unit}",
  "session.pm-interval-proposal.limitMax": "limit {max}{unit}",
  "session.pm-interval-proposal.limitMin": "at least {min}{unit}",
  "session.pm-interval-proposal.row.checks": "Checklist results",
  "session.pm-interval-proposal.row.checkFailed":
    "{check} · Fail on {bad} of the last {total} cycles",
  "session.pm-interval-proposal.row.checkPassed":
    "{check} · Pass on all of the last {total} cycles",
  "session.pm-interval-proposal.row.readings": "Readings",
  "session.pm-interval-proposal.row.values": "{values}{unit}",
  "session.pm-interval-proposal.row.reading": "{reading} · {values} on {days}",
  "session.pm-interval-proposal.row.withLimits": "{line} · {limits}",
  "session.pm-interval-proposal.row.openReadings": {
    one: "Open 1 reading",
    other: "Open {count} readings",
  },
  "session.pm-interval-proposal.row.workOrders": "Work orders",
  "session.pm-interval-proposal.row.breakdowns": {
    one: "1 Breakdown work order between cycles · “{quote}”",
    other: "{count} Breakdown work orders between cycles · “{quote}”",
  },
  "session.pm-interval-proposal.row.breakdownsSuchAs": {
    one: "1 Breakdown work order between cycles · “{quote}”",
    other: "{count} Breakdown work orders between cycles · such as “{quote}”",
  },
  "session.pm-interval-proposal.row.noBreakdown":
    "No Breakdown work order on {asset} between cycles since {day}",
  "session.pm-interval-proposal.foot":
    "Nothing changes until you approve. Approve saves a new version of this PM in your name.",
  "session.pm-interval-proposal.versionNote": {
    one: "Interval {change}. Proposal from Hum, approved by {name}. 1 evidence record kept.",
    other:
      "Interval {change}. Proposal from Hum, approved by {name}. {count} evidence records kept.",
  },
  "session.pm-interval-proposal.headingNow": "{interval} now",
  "session.pm-interval-proposal.headingProposed": "{interval} proposed",
  "session.pm-interval-proposal.nextDue.moves":
    "Next due moves from {from} to {to}",
  "session.pm-interval-proposal.nextDue.stays": "Next due stays {due}",
  "session.pm-interval-proposal.nextDue.either": "{reading} or {day}",
  "session.pm-interval-proposal.nextDue.opens":
    "{line}. Approving opens its work order right away.",
  "session.pm-interval-proposal.nextDue.openDate":
    "{code} stays open and keeps its due date, {due}. The new interval applies after it.",
  "session.pm-interval-proposal.nextDue.openReading":
    "{code} stays open and keeps its due reading, {due}. The new interval applies after it.",
  "session.pm-interval-proposal.nextDue.openPoint":
    "{code} stays open and keeps its due point, {due}. The new interval applies after it.",
  "session.pm-interval-proposal.short.checkFailed": "Fail on {bad} of {total}",
  "session.pm-interval-proposal.short.checkPassed": "Pass on all {total}",
  "session.pm-interval-proposal.short.readingAbove": "Above {max}{unit}",
  "session.pm-interval-proposal.short.readingBelow": "Below {min}{unit}",
  "session.pm-interval-proposal.short.readingOutside":
    "Outside {min}–{max}{unit}",
  "session.pm-interval-proposal.short.readingOutsideLimits": "Outside limits",
  "session.pm-interval-proposal.short.readingWithin": "Within limits",
  "session.pm-interval-proposal.short.breakdown": "Breakdown",
  "session.pm-interval-proposal.short.noBreakdown": "No Breakdown reported",
  "session.pm-interval-proposal.narrow.row": "{label} · {short}",
  "session.pm-interval-proposal.narrow.readingAbove": "above {max}{unit}",
  "session.pm-interval-proposal.narrow.readingBelow": "below {min}{unit}",
  "session.pm-interval-proposal.narrow.readingOutside":
    "outside {min}–{max}{unit}",
  "session.pm-interval-proposal.narrow.readingOutsideLimits": "outside limits",
  "session.pm-interval-proposal.narrow.readingWithin": "within limits",
  "session.pm-interval-proposal.narrow.breakdowns": "Breakdown work orders",
  "session.pm-interval-proposal.narrow.noBreakdowns":
    "Breakdown work orders · none reported",
  "session.pm-interval-proposal.narrow.open": "Open {count}",
  "session.pm-interval-proposal.narrow.foot":
    "Approve saves Version {version} in your name.",
  "session.pm-interval-proposal.approve": "Approve",
  "session.pm-interval-proposal.dismiss": "Dismiss",
  "session.pm-interval-proposal.cancel": "Cancel",
  "session.pm-interval-proposal.approveDialog.title":
    "Save Version {version} of this PM?",
  "session.pm-interval-proposal.approveDialog.change":
    "The interval changes from {from} to {to}.",
  "session.pm-interval-proposal.approveDialog.nextDue": "{line}.",
  "session.pm-interval-proposal.approveDialog.saved":
    "Version {next} is saved in your name, with Hum’s proposal and its evidence in the audit trail. Work orders already open keep Version {version} unless you update them.",
  "session.pm-interval-proposal.approveDialog.confirm":
    "Approve and save Version {version}",
  "session.pm-interval-proposal.comparison.title": "Service {interval}?",
  "session.pm-interval-proposal.comparison.interval": "Interval",
  "session.pm-interval-proposal.comparison.days": {
    one: "{count} day",
    other: "{count} days",
  },
  "session.pm-interval-proposal.comparison.dueYear": "Due in {year}",
  "session.pm-interval-proposal.comparison.due": "Due date",
  "session.pm-interval-proposal.comparison.dueReading": "Due reading",
  "session.pm-interval-proposal.comparison.schedule": "Schedule",
  "session.pm-interval-proposal.comparison.current": "Current",
  "session.pm-interval-proposal.comparison.version": "Version {version}",
  "session.pm-interval-proposal.comparison.earlier": {
    one: "Next service is due {count} day earlier.",
    other: "Next service is due {count} days earlier.",
  },
  "session.pm-interval-proposal.comparison.later": {
    one: "Next service is due {count} day later.",
    other: "Next service is due {count} days later.",
  },
  "session.pm-interval-proposal.comparison.opens":
    "Approving opens its work order right away.",
  "session.pm-interval-proposal.comparison.keepsOrders":
    "Open orders stay on v{version} unless you update them.",
  "session.pm-interval-proposal.comparison.saved":
    "Version {version} is saved in your name. The audit trail keeps Hum’s proposal and its evidence.",
  "session.pm-interval-proposal.readings.unavailable": "Unavailable",
  "session.pm-interval-proposal.readings.aboveCount":
    "{above} of {count} readings exceeded the {limit} limit.",
  "session.pm-interval-proposal.readings.outsideCount":
    "{bad} of {count} readings outside limits.",
  "session.pm-interval-proposal.readings.above":
    "{day}, {measurement}, above limit, {order}",
  "session.pm-interval-proposal.readings.below":
    "{day}, {measurement}, below limit, {order}",
  "session.pm-interval-proposal.readings.record":
    "{day}, {measurement}, {order}",
  "session.pm-interval-proposal.dismissDialog.title": "Dismiss this proposal?",
  "session.pm-interval-proposal.dismissDialog.body":
    "The PM stays at {interval}, Version {version}. Your reason goes in the audit trail with your name.",
  "session.pm-interval-proposal.dismissDialog.reason": "Reason",
  "session.pm-interval-proposal.dismissDialog.confirm": "Dismiss proposal",
  "session.pm-interval-proposal.offline.title": "No connection",
  "session.pm-interval-proposal.offline.body":
    "Connect to approve or dismiss this proposal.",
  "session.pm-interval-proposal.loadFailed.chip": "Load failed",
  "session.pm-interval-proposal.loadFailed.title":
    "Couldn’t load the proposal for this PM",
  "session.pm-interval-proposal.loadFailed.retry": "Try again",
  "session.pm-interval-proposal.noLongerApplies.title":
    "This proposal no longer applies.",
  "session.pm-interval-proposal.noLongerApplies.when": " on {day} at {time}",
  "session.pm-interval-proposal.noLongerApplies.changedBy":
    "{name} changed this PM{when}.",
  "session.pm-interval-proposal.noLongerApplies.changed":
    "This PM was changed{when}.",
  "session.pm-interval-proposal.noLongerApplies.approvedBy":
    "{name} approved it{when}.",
  "session.pm-interval-proposal.noLongerApplies.approved":
    "It was approved{when}.",
  "session.pm-interval-proposal.noLongerApplies.dismissedBy":
    "{name} dismissed it{when}.",
  "session.pm-interval-proposal.noLongerApplies.dismissed":
    "It was dismissed{when}.",
  "session.pm-interval-proposal.rate": {
    one: "{approved} of {count} proposal approved unchanged · {percent}%",
    other: "{approved} of {count} proposals approved unchanged · {percent}%",
  },
  "session.pm-interval-proposal.rateDismissed": "{n} dismissed",
  "session.pm-interval-proposal.rateWhere": "Proposal card on the PM page",
  "session.week-pm-view.range": "{from} – {through}",
  "session.week-pm-view.kind.pm": "PM",
  "session.week-pm-view.kind.route": "Route PM",
  "session.week-pm-view.kind.meter": "Meter PM",
  "session.week-pm-view.kind.group": {
    one: "{count} PM",
    other: "{count} PMs",
  },
  "session.week-pm-view.kind.groupOnAsset": {
    one: "{count} PM on one asset",
    other: "{count} PMs on one asset",
  },
  "session.week-pm-view.reading.on_time": "On time",
  "session.week-pm-view.reading.early": "Early here",
  "session.week-pm-view.reading.late": "Late here",
  "session.week-pm-view.lead.due": "Due {day}",
  "session.week-pm-view.lead.forecast": "Forecast {day}",
  "session.week-pm-view.reason": "{lead} · {window}",
  "session.week-pm-view.window.days": "window {range}",
  "session.week-pm-view.window.onTime": "on time {range}",
  "session.week-pm-view.window.only": "on time {day} only",
  "session.week-pm-view.window.from": "on time from {day}",
  "session.week-pm-view.window.through": "on time through {day}",
  "session.week-pm-view.window.open": "window open",
  "session.week-pm-view.window.endedOn": "window ended {day}",
  "session.week-pm-view.window.ended": "window ended",
  "session.week-pm-view.dueAt": "due at {reading}",
  "session.week-pm-view.dueOn": "due {day}",
  "session.week-pm-view.shared": "Shared window {range}",
  "session.week-pm-view.noShared": "No shared window this week",
  "session.week-pm-view.group.bothOnTime": "Both on time",
  "session.week-pm-view.group.allOnTime": "All {count} on time",
  "session.week-pm-view.group.count.on_time": {
    one: "{count} on time",
    other: "{count} on time",
  },
  "session.week-pm-view.group.count.early": {
    one: "{count} early here",
    other: "{count} early here",
  },
  "session.week-pm-view.group.count.late": {
    one: "{count} late here",
    other: "{count} late here",
  },
  "session.week-pm-view.group.joiner": ", ",
  "session.week-pm-view.sheet.dueAt": "Due at {reading}",
  "session.week-pm-view.sheet.dueAtForecast":
    "Due at {reading} · forecast {day}",
  "session.week-pm-view.sheet.onTime": "On time {range}",
  "session.week-pm-view.sheet.onTimeOnly": "On time {day} only",
  "session.week-pm-view.sheet.onTimeReading": "On time {points} · {window}",
  "session.week-pm-view.sheet.forecastRange": "forecast {range}",
  "session.week-pm-view.sheet.forecastFrom": "forecast from {day}",
  "session.week-pm-view.sheet.forecastThrough": "forecast through {day}",
  "session.week-pm-view.hold.no_shared_window": "No shared window this week",
  "session.week-pm-view.hold.noOnTimeShift":
    "The draft has no on-time shift for this PM",
  "session.week-pm-view.hold.chooseYourself": "{why}. Choose a shift yourself.",
  "session.week-pm-view.hold.late":
    "Already late. Place it yourself in Planner.",
  "session.week-pm-view.hold.needs_planning":
    "Needs planning. Finish its plan first.",
  "session.week-pm-view.hold.no_estimate":
    "No estimate, so Hum can’t tell if it fits. Add one first.",
  "session.week-pm-view.hold.no_open_slot":
    "No on-time shift has enough open hours. Choose a shift yourself.",
  "session.pm-recovery-plan.priority": "Priority {rank}",
  "session.pm-recovery-plan.criticality": "Criticality {level}",
  "session.pm-recovery-plan.notScored": "Criticality not scored",
  "session.pm-recovery-plan.closes": "window closes {day}",
  "session.pm-recovery-plan.closed": "window closed {day}",
  "session.pm-recovery-plan.slot": "Suggested {place}",
  "session.wordsBy.kind": "by {kind}",
  "session.wordsBy.line": "by {kind} {name}",
  "session.approvalAskedAgain.because": "Asked again because {cause}.",
  "session.approvalAskedAgain.estimatedCost":
    "the estimated cost went from {from} to {to}",
  "session.approvalAskedAgain.noEstimate": "no estimate",
  "session.approvalAskedAgain.workType":
    "the work type changed from {from} to {to}",
  "session.approvalAskedAgain.asset": "the asset changed from {from} to {to}",
  "session.approvalAskedAgain.location":
    "the location changed from {from} to {to}",
  "session.approvalAskedAgain.noPlace": "none",
  "session.approvalAskedAgain.and": "{first} and {last}",
  // Open requests like a staff report (#1693, DESIGN.md *Similar requests on a staff report*).
  "session.similarRequests.view": "View similar requests",
  "session.similarRequests.title": "Similar requests",
  "session.similarRequests.request": "Request",
  "session.similarRequests.backToReport": "Back to report",
  "session.similarRequests.report": "Report",
  "session.similarRequests.backToList": "Back to similar requests",
  "session.similarRequests.loadingList": "Loading similar requests",
  "session.similarRequests.loadingRequest": "Loading request",
  "session.similarRequests.none": "No similar requests to show.",
  "session.similarRequests.unavailable": "This request isn’t available.",
  "session.similarRequests.kept": "Your report is still here.",
  "session.similarRequests.listFailed": "Couldn’t load similar requests",
  "session.similarRequests.requestFailed": "Couldn’t load request",
  "session.similarRequests.failedBody":
    "Your report is still here. Try again, or go back and send it.",
  "session.similarRequests.tryAgain": "Try again",
  "session.similarRequests.connect":
    "Similar requests load when you’re connected. Your report is still here.",
  "session.similarRequests.sent": "Sent {at}",
  "session.first-week-suggestion.imported": {
    one: "{count} imported PM is still switched off, and it’s on critical assets: {assets}. Start there.",
    other:
      "{total} imported PMs are still switched off, {critical} on critical assets: {assets}. Start there.",
  },
  "session.first-week-suggestion.importedOnOne": {
    one: "{count} imported PM is still switched off, and it’s on a critical asset: {assets}. Start there.",
    other:
      "{total} imported PMs are still switched off, {critical} on a critical asset: {assets}. Start there.",
  },
  "session.first-week-suggestion.copied": {
    one: "{count} PM from an asset type isn’t switched on yet, and it’s on critical assets: {assets}. Start there.",
    other:
      "{total} PMs from asset types aren’t switched on yet, {critical} on critical assets: {assets}. Start there.",
  },
  "session.first-week-suggestion.copiedOnOne": {
    one: "{count} PM from an asset type isn’t switched on yet, and it’s on a critical asset: {assets}. Start there.",
    other:
      "{total} PMs from asset types aren’t switched on yet, {critical} on a critical asset: {assets}. Start there.",
  },
  "session.first-week-suggestion.unlabelled": {
    one: "{count} asset has no label yet, and it’s critical: {assets}. Start there.",
    other:
      "{total} assets have no label yet, {critical} of them critical: {assets}. Start there.",
  },
  "session.first-week-suggestion.more": "{more} more",
  "session.findings.noAction": "No action needed · {reason}",
  "session.findings.responsible": "Responsible: {name}",
  "session.findings.assigned": "Assigned",
  "session.findings.unassigned": "Unassigned",
  "session.findings.reason": "Why no action is needed",
  "session.findings.answer": "Finding",
  "session.findings.linked": "Linked to a work order",
  "session.findings.words.link": "Link existing work order",
  "session.findings.words.linkTitle": "Link work to step {number}",
  "session.findings.words.linkIntro":
    "Choose the work order that fixes this. The result stays as recorded.",
  "session.findings.words.work": "Work order",
  "session.findings.words.workBlank": "Choose a work order.",
  "session.findings.words.noWork":
    "There’s no open work order to link at this site.",
  "session.findings.words.linkSaved": "Work order linked.",
  "session.findings.words.noAction": "No action needed",
  "session.findings.words.noActionTitle": "No action needed on step {number}",
  "session.findings.words.noActionIntro":
    "The Fail stays on the record, with your reason under it.",
  "session.findings.words.reasonBlank": "Say why no action is needed.",
  "session.findings.words.reasonLong":
    "Keep the reason under {max} characters.",
  "session.findings.words.workGone":
    "{work} can’t be linked now. It was closed, cancelled or removed, or you can’t open it. Choose another.",
  "session.findings.words.mayNotAnswer":
    "Only a Planner, or someone who may record on this work order, can answer this step. Nothing was changed.",
  "session.findings.words.replyLost":
    "Hum’s answer didn’t arrive, so this may be saved already. You can save it again: it’s kept only once.",
  "session.findings.words.earlierSaved":
    "What you sent before you changed it was saved, and it answers this step. This change wasn’t saved.",
  "session.findings.words.saveReason": "Save reason",
  "session.findings.words.reasonSaved": "Reason saved.",
  "session.findings.words.refused.linked":
    "Someone already has work for this step. Nothing was changed.",
  "session.findings.words.refused.decided":
    "Someone already gave the reason this step needs no action. Nothing was changed.",
  "session.findings.words.refused.needs_recheck":
    "A reading outside its limits stays open until it is checked again. Nothing was changed.",
  "session.findings.words.refused.work_unlinkable":
    "That work order was closed, cancelled or removed, or isn’t at this site. Choose another.",
  "session.findings.words.refused.invalid":
    "This step no longer needs an answer. Nothing was changed.",
  "session.findings.words.refused.settled":
    "This reading no longer needs a recheck. Nothing was changed.",
  "session.findings.words.refused.person_required":
    "Only a person can record or waive a recheck. Nothing was changed.",
  "session.findings.waiverReason": "Why the recheck was waived",
  "session.findings.recheck": "Recheck",
  "session.work-report.title": "Work",
  "session.work-report.preset.days30": "Last 30 days",
  "session.work-report.preset.today": "Today",
  "session.work-report.preset.week": "This week",
  "session.work-report.preset.month": "This month",
  "session.work-report.preset.days84": "Last 12 weeks",
  "session.work-report.preset.year": "This year",
  "session.work-report.preset.custom": "Custom dates",
  "session.work-report.from": "From",
  "session.work-report.to": "To",
  "session.work-report.start": "Start",
  "session.work-report.end": "End",
  "session.work-report.fromDay": "From {day}",
  "session.work-report.toDay": "To {day}",
  "session.work-report.tipFrom": {
    one: "From {day}, {n} day",
    other: "From {day}, {n} days",
  },
  "session.work-report.tipTo": {
    one: "To {day}, {n} day",
    other: "To {day}, {n} days",
  },
  "session.work-report.step.day_earlier": "A day earlier",
  "session.work-report.step.day_later": "A day later",
  "session.work-report.step.week_earlier": "A week earlier",
  "session.work-report.step.week_later": "A week later",
  "session.work-report.chooseDate": "Choose a date",
  "session.work-report.dayYear": "{day} {year}",
  "session.work-report.range": "{from} to {to}",
  "session.work-report.soFar": "{period}, so far",
  "session.work-report.fromFirst": "{period}, from first record",
  "session.work-report.headline.unfinished": "{n} unfinished",
  "session.work-report.headline.unfinishedOn": "{n} unfinished on {day}",
  "session.work-report.headline.up": "{unfinished}, up {n}",
  "session.work-report.headline.down": "{unfinished}, down {n}",
  "session.work-report.headline.same": "{unfinished}, no change",
  "session.work-report.headline.moves": "{came}, {went}",
  "session.work-report.headline.unknown": "Unfinished work not known",
  "session.work-report.came": { one: "{n} came in", other: "{n} came in" },
  "session.work-report.went": { one: "{n} went out", other: "{n} went out" },
  "session.work-report.why.since": "Since {day}, {came} and {went}",
  "session.work-report.why.days": {
    one: "On that day, {came} and {went}",
    other: "In those {n} days, {came} and {went}",
  },
  "session.work-report.why.from": "From {day}, {came} and {went}",
  "session.work-report.sum.start": "at the start",
  "session.work-report.sum.now": "now",
  "session.work-report.sum.end": "at the end of {day}",
  "session.work-report.sum.new": { one: "new", other: "new" },
  "session.work-report.sum.returned": { one: "returned", other: "returned" },
  "session.work-report.sum.finished": { one: "finished", other: "finished" },
  "session.work-report.sum.cancelled": { one: "cancelled", other: "cancelled" },
  "session.work-report.moves": { one: "{n} move", other: "{n} moves" },
  "session.work-report.jobs": { one: "{n} job", other: "{n} jobs" },
  "session.work-report.finishes": { one: "{n} finish", other: "{n} finishes" },
  "session.work-report.returns": { one: "{n} return", other: "{n} returns" },
  "session.work-report.cancellations": {
    one: "{n} cancellation",
    other: "{n} cancellations",
  },
  "session.work-report.newJobs": { one: "{n} new job", other: "{n} new jobs" },
  "session.work-report.by": "{moves} by {jobs}",
  "session.work-report.note.moves": "{moves}.",
  "session.work-report.note.finishes": "{finishes}.",
  "session.work-report.note.twice": "{finishes}: one finished twice.",
  "session.work-report.note.repeats": "{finishes}: {n} were repeat finishes.",
  "session.work-report.note.before":
    "Opening balance isn’t known before {day}. Moves are counted from then: {moves}, {finishes}.",
  "session.work-report.note.beforeMoves":
    "Opening balance isn’t known before {day}. Moves are counted from then: {moves}.",
  "session.work-report.note.beforeOnly":
    "Opening balance isn’t known before {day}.",
  "session.work-report.note.undated": {
    one: "{n} work order has no usable date.",
    other: "{n} work orders have no usable date.",
  },
  "session.work-report.notKnown": "Not known",
  "session.work-report.noRecord": "No record",
  "session.work-report.unfinished": "Unfinished",
  "session.work-report.cameIn": "Came in",
  "session.work-report.wentOut": "Went out",
  "session.work-report.chart": "Unfinished work, and what came in and went out",
  "session.work-report.table": "Exact figures",
  "session.work-report.unit.day": "Day",
  "session.work-report.unit.week": "Week",
  "session.work-report.unit.month": "Month",
  "session.work-report.kind.all": "All",
  "session.work-report.kind.new": "New",
  "session.work-report.kind.returned": "Returned",
  "session.work-report.kind.finished": "Finished",
  "session.work-report.kind.cancelled": "Cancelled",
  "session.work-report.atEnd": "Unfinished at the end",
  "session.work-report.showAll.day": "Show all {n} days",
  "session.work-report.showAll.week": "Show all {n} weeks",
  "session.work-report.showAll.month": "Show all {n} months",
  "session.work-report.openFigure": "{n} {kind}, {period}",
  "session.work-report.jobsBehind": "Jobs behind the figures",
  "session.work-report.before.known": "{n} unfinished before",
  "session.work-report.before.unknown": "Unfinished before isn’t known",
  "session.work-report.after.known": "{n} after",
  "session.work-report.after.now": "{n} now",
  "session.work-report.after.unknown": "after isn’t known",
  "session.work-report.beforeAfter": "{before}, {after}",
  "session.work-report.countsUnknown": "Moves in these dates aren’t known",
  "session.work-report.allDates": "All dates",
  "session.work-report.kindOfMove": "Kind of move",
  "session.work-report.noMoves": "No work moved in these dates.",
  "session.work-report.noKind": "None in these dates.",
  "session.work-report.notStarted": "These dates haven’t started yet.",
  "session.work-report.changed": "Work changed while loading.",
  "session.work-report.listChanged": "This list has changed.",
  "session.work-report.refreshList": "Refresh list",
  "session.work-report.listFailed": "These jobs didn’t load.",
  "session.work-report.showMore": "Show {n} more",
  "session.work-report.refused": "You can’t see Work at this site",
  "session.work-report.failed": "This report didn’t load.",
  "session.work-report.connect": "Connect to see this report.",
  "session.work-report.loading": "Loading report",
  "session.work-report.loadingJobs": "Loading jobs",
  "session.work-report.now": "Now",
  "session.work-report.waiting": "Waiting for sign-off",
  "session.work-report.inBacklog": "In Backlog",
  "session.work-report.noDate": "date not known",
  "session.work-report.path.join": "{first}, {next}",
  "session.work-report.path.end": "{path}.",
  "session.work-report.path.finishedBefore": "Finished before these dates",
  "session.work-report.path.unfinishedBefore": "Unfinished before these dates",
  "session.work-report.path.first.new": "New {day}",
  "session.work-report.path.first.returned": "Returned {day}",
  "session.work-report.path.first.finished": "Finished {day}",
  "session.work-report.path.first.cancelled": "Cancelled {day}",
  "session.work-report.path.then.new": "new {day}",
  "session.work-report.path.then.returned": "returned {day}",
  "session.work-report.path.then.finished": "finished {day}",
  "session.work-report.path.then.cancelled": "cancelled {day}",
  "session.work-report.path.again.new": "new again {day}",
  "session.work-report.path.again.returned": "returned again {day}",
  "session.work-report.path.again.finished": "finished again {day}",
  "session.work-report.path.again.cancelled": "cancelled again {day}",
  "session.work-report.rightNow": "Right now",
  "session.work-report.nowCount.unfinished": {
    one: "unfinished",
    other: "unfinished",
  },
  "session.work-report.nowCount.overdue": { one: "late", other: "late" },
  "session.work-report.nowCount.on_hold": { one: "on hold", other: "on hold" },
  "session.work-report.nowCount.backlog": {
    one: "in Backlog",
    other: "in Backlog",
  },
  "session.work-report.nowCount.awaiting_sign_off": {
    one: "waiting for sign-off",
    other: "waiting for sign-off",
  },
  "session.work-report.plan": "This week’s plan: {progress}",
  "session.work-report.planProgress": "{done} of {n} finished",
  "session.work-report.planOpens": "· opens the whole week",
  "session.work-report.file.name": "work-{from}-to-{to}.csv",
  "session.work-report.file.from": "From",
  "session.work-report.file.to": "To",
  "session.pm-page.days": "{from} to {to}",
  "session.pm-page.moment": "{day} {time}",
  "session.pm-page.due.title": "Due work done on time",
  "session.pm-page.due.dates": "Due {dates}",
  "session.pm-page.cover.title": "Machines with no active PM",
  "session.pm-page.cover.now": "Now, {moment}",
  "session.pm-page.cover.live": "Live coverage",
  "session.pm-page.bothFilter": "Assets and locations filter both",
  "session.pm-page.search": "Search machines",
  "session.pm-page.crewAndPm": "Crew and PM",
  "session.pm-page.onTime": "On time",
  "session.pm-page.onTimeBeside": "on time",
  "session.pm-page.notOnTime": "Not on time",
  "session.pm-page.cycleUnder": "due cycle",
  "session.pm-page.cyclesUnder": "due cycles",
  "session.pm-page.cover.ofInService": "of {count} in service",
  "session.pm-page.cover.atA": "{count} at criticality A",
  "session.pm-page.cover.allCovered":
    "Every machine has an active PM or a documented exception",
  "session.pm-page.cover.noMachines": "No machine in service here",
  "session.pm-page.cover.covered": "{count} covered",
  "session.pm-page.cover.exception": "1 exception",
  "session.pm-page.cover.exceptions": "{count} exceptions",
  "session.pm-page.showMissed": "Show the {count} missed",
  "session.pm-page.showGaps": "Show the {count}",
  "session.pm-page.shownMissedOne": "Showing the 1 missed PM cycle",
  "session.pm-page.shownMissed": "Showing the {count} missed PM cycles",
  "session.pm-page.shownGapsOne": "Showing the 1 machine with no active PM",
  "session.pm-page.shownGaps": "Showing the {count} machines with no active PM",
  "session.pm-page.machines.title": "Machines now",
  "session.pm-page.work.title": "Due work",
  "session.pm-page.byDate": "By date",
  "session.pm-page.byWeek": "By week",
  "session.pm-page.view": "Show due work",
  "session.pm-page.soFar": "so far",
  "session.pm-page.allOnTime": "All machines, on time",
  "session.pm-page.onTimeOf": "{onTime} of {due}",
  "session.pm-page.noneDue": "None due",
  "session.pm-page.more": "More on due work",
  "session.pm-page.how": "How this is counted",
  "session.pm-page.cycles": "Cycles in range",
  "session.pm-page.byCrew": "By crew",
  "session.pm-page.byAsset": "By asset",
  "session.pm-page.switchedOff": "PMs switched off",
  "session.pm-page.attention": "PM work needing attention",
  "session.pm-page.noneHere": "None here",
  "session.pm-page.noMatch": "No machine matches “{query}”",
  "session.pm-page.needsConnection":
    "Coverage is live, so it needs a connection.",
  "session.pm-page.coverFailed": "Couldn’t load coverage",
  "session.pm-page.workFailed": "Couldn’t load due work",
  "session.pm-page.coverLoading": "Loading coverage",
  "session.pm-page.workLoading": "Loading due work",
  "session.pm-page.level.none": "Not scored",
  "session.pm-page.level.at": "Criticality {level}",
  "session.pm-page.level.spoken": "{level}: {count} with no active PM",
  "session.pm-page.tab.gap": "No active PM",
  "session.pm-page.tab.excepted": "Exceptions",
  "session.pm-page.tab.covered": "Covered",
  "session.pm-page.tab.all": "All",
  "session.pm-page.why.gap": "Why it has no active PM",
  "session.pm-page.why.excepted": "Why it needs none",
  "session.pm-page.why.covered": "Covered by",
  "session.pm-page.why.all": "PM",
  "session.pm-page.tab.missed": "Missed",
  "session.pm-page.tab.on_time": "On time",
  "session.pm-page.tab.left_out": "Left out",
  "session.pm-page.inStorage": "{count} in storage",
  "session.pm-page.outOfService": "{count} out of service",
  "session.pm-page.notCounted": "Not counted: {parts}",
  "session.pm-page.gap.paused": "PM paused",
  "session.pm-page.gap.import": "Imported PM not switched on",
  "session.pm-page.gap.switched_off": "PM switched off",
  "session.pm-page.gap.type_default": "Default PM not switched on",
  "session.pm-page.gap.ended": "PM ended",
  "session.pm-page.gap.none": "No PM, not on a route",
  "session.pm-page.morePm": "1 more PM",
  "session.pm-page.morePms": "{count} more PMs",
  "session.pm-page.exception.by": "{name}, {moment}",
  "session.pm-page.split.open": "{count} still open",
  "session.pm-page.split.openShort": "{count} open",
  "session.pm-page.split.overdue": "{count} overdue",
  "session.pm-page.split.late": "{count} done late",
  "session.pm-page.split.lateShort": "{count} late",
  "session.pm-page.split.early": "{count} early",
  "session.pm-page.split.skipped": "{count} skipped",
  "session.pm-page.mark.on_time": "On time",
  "session.pm-page.mark.early": "Early",
  "session.pm-page.mark.late_done": "Late, done",
  "session.pm-page.mark.still_open": "Still open",
  "session.pm-page.mark.overdue": "Overdue",
  "session.pm-page.mark.skipped": "Skipped",
  "session.pm-page.mark.paused": "Paused",
  "session.pm-page.mark.switched_off": "Switched off",
  "session.pm-page.doneOn": "done {day}",
  "session.pm-page.done": "done",
  "session.pm-page.late": "Late",
  "session.pm-page.stillOpen": "still open",
  "session.pm-page.before": "the one before is still open",
  "session.pm-page.fromImport": "not switched on after the import",
  "session.pm-page.atReading": "{reading} on the meter, {day}",
  "session.pm-page.markName": "{machine}, {pm}, {outcome}, due {due}",
  "session.pm-page.exception.document": "Document exception",
  "session.pm-page.exception.documentFor": "Document exception for {machine}",
  "session.pm-page.exception.edit": "Edit",
  "session.pm-page.exception.editFor": "Edit the exception for {machine}",
  "session.pm-page.exception.withdraw": "Withdraw",
  "session.pm-page.exception.withdrawFor":
    "Withdraw the exception for {machine}",
  "session.pm-page.exception.withdrawTitle": "Withdraw this exception?",
  "session.pm-page.exception.withdrawBody":
    "The machine goes back to No active PM unless a PM covers it. No PM is started or changed.",
  "session.pm-page.exception.onlyWords":
    "This only writes down why. It never starts, changes or switches on a PM.",
  "session.pm-page.exception.help":
    "Say why this machine needs no PM, in up to 500 characters.",
  "session.pm-page.exception.save": "Save exception",
  "session.pm-page.exception.saved": "Exception saved for {machine}",
  "session.pm-page.exception.withdrawn": "Exception withdrawn for {machine}",
  "session.pm-page.exception.onFile": "Exception on file",
  "session.pm-page.exception.offline":
    "You need a connection to save this. Your words stay here.",
  "session.pm-page.exception.close": "Close",
  "session.pm-page.exception.changed": "{name} changed this at {moment}.",
  "session.pm-page.exception.theirs":
    "It now says “{reason}”. Save again to replace it.",
  "session.pm-page.exception.theirsWithdraw":
    "It now says “{reason}”. Withdraw again to take it back.",
  "session.pm-page.exception.theirsEnded":
    "It now says “{reason}” Save again to replace it.",
  "session.pm-page.exception.theirsEndedWithdraw":
    "It now says “{reason}” Withdraw again to take it back.",
  "session.pm-page.exception.retryWithdraw":
    "Hum couldn’t withdraw this. Try again.",
  "session.pm-page.exception.savedBefore":
    "Your first reason was saved after all. Save again to change it to this one.",
  "session.pm-page.exception.alreadyWithdrawn":
    "Someone withdrew this exception. Save again to document it anew.",
  "session.pm-page.exception.covered":
    "An active PM covers this machine now, so it needs no exception. Nothing was saved.",
  "session.pm-page.exception.notInService":
    "This machine is not in service now, so it isn’t counted. Nothing was saved.",
  "session.pm-page.exception.gone":
    "This machine or its exception isn’t here any more. Nothing was saved.",
  "session.pm-page.exception.role":
    "Only a Supervisor can do this here. Nothing was saved.",
  "session.pm-page.exception.retry":
    "Hum couldn’t save this. Your words are still here. Try again.",
  "session.pm-page.target": "Target at least {target}%",
  "session.pm-page.scope.assets": "Assets",
  "session.pm-page.scope.locations": "Locations",
  "session.pm-page.scope.crew": "Crew",
  "session.pm-page.scope.pm": "PM",
  "session.pm-page.scope.all": "All",
  "session.pm-page.scope.clear": "Clear filters",
  "session.pm-page.showAllMachines": "Show all {count} machines",
  "session.pm-page.showAllWork": "Show all {count} PM cycles",
  "session.pm-page.shownOf": "{shown} of {total}",
  "session.pm-page.col.machine": "Machine",
  "session.pm-page.col.code": "Code",
  "session.pm-page.col.criticality": "Criticality",
  "session.pm-page.col.location": "Location",
  "session.pm-page.col.due": "Due",
  "session.pm-page.col.pm": "PM",
  "session.pm-page.col.outcome": "Outcome",
  "session.pm-page.col.order": "Work order",
  "session.pm-page.noLocation": "No location",
  "session.pm-page.openMachine": "Open {machine}",
  "session.pm-page.openOrder": "Open {code}",
  "session.pm-page.summary":
    "{onTime} of {due} due cycles done on time, {rate}%. {missed} not on time.",
  "session.pm-page.moreActions": "More",
  "session.pm-page.exception.editTitle": "Edit exception",
  "session.pm-page.noneMissed": "None missed",
  "session.pm-page.markBrief": "{pm}, {outcome}, due {due}",
  "session.pm-page.row.onTime": "on time",
  "session.pm-page.row.onTimeOn": "on time, done {day}",
  "session.pm-page.row.early": "early",
  "session.pm-page.row.earlyOn": "early, done {day}",
  "session.pm-page.row.late": "late, done",
  "session.pm-page.row.lateOn": "late, done {day}",
  "session.pm-page.scope.title": "Scope",
  "session.pm-page.scope.allAssets": "All assets",
  "session.pm-page.scope.allLocations": "All locations",
  "session.pm-page.scope.both": "applies to both sections",
  "session.pm-page.weekStarting": "Week starting",
  "session.pm-page.earlierWeeks": "Earlier",
  "session.pm-page.laterWeeks": "Later",
  "session.pm-page.ofDue": "of {due}",
  "session.pm-page.coverFailedBody":
    "Nothing older shows here, because coverage is only about now. Try again in a moment.",
} as const satisfies Catalog;
