# #1734: the job comes late, or not at all, after Records closes

App code read at `8d49473f2`. React Native is 0.88.1. No device was used, and no fix is built.

- `0001-*.patch` is commit `32563e205`: tests only. Apply it on `8d49473f2` with `git am`.
- `failing-run.log` is `node --test test/stop-handoff-1734.test.ts` with that patch, in `apps/mobile`: 84 tests, 57 pass, 27 fail. The 55 older tests pass. Of the 29 new ones, 27 fail.

## The premise

Every fix so far assumed: *the job is a window, so it must wait until the last sheet's `onDismiss` says the root is free.*

The recordings contradict it. The last event is late or missing, so the job is too. The tests show the app has no other way to open the job.

## Cause, step by step

RN paths are under `node_modules/react-native/`. "Modal host" is `React/Fabric/Mounting/ComponentViews/Modal/RCTModalHostViewComponentView.mm`.

| Step | Status |
| --- | --- |
| The job opens only from Records' `onDismiss`. | **Source and test.** `CustomReportScreen.tsx:711-719`, `window-leave.ts:38-59`. With the event missing, no job opens. |
| `onDismiss` is sent from UIKit's dismissal completion. | **Source.** Modal host 198-208. |
| Sending only queues it and sets a flag. | **Source.** `EventQueue.cpp` `onEnqueue`, `EventBeat.cpp` `request`. |
| The queue empties only as the main run loop is about to sleep. | **Source.** `RCTSurfacePresenter.mm:298`. Your note said `BeforeWaiting` and `AfterWaiting`; in 0.88.1 it is `BeforeWaiting` alone. The observer's order is 0 (`PlatformRunLoopObserver.mm`). |
| An event queued later in that same pass waits for the next wake. | **Follows from the source**, if it happens. |
| UIKit calls the completion that late in the pass, from Core Animation's commit. | **Guess.** UIKit is closed. Needs the device. |
| The first sheet's event is prompt because something else keeps the phone awake. | **Guess.** The recordings show it is prompt, not why. |
| Refresh in the gap loses the job for good. | **Source and test.** `refresh` calls `load`, which calls `closeRecords`; Records unmounts with the callback in it. |
| That is what happened in `v02`. | **Doubtful.** See below. |

### `v02` doesn't fit "held until the next wake"

A finger on Refresh wakes the main loop, and the queue is first in, first out. A held `onDismiss` would reach JavaScript before the press, and the job would open. The test `held: a touch brings a waiting event before what it presses` shows the app would then keep the job. In `v02` it never came.

So `v02`'s event was probably never sent, or arrived with nothing left to hear it. There may be two faults: held (`f27`, `d2`) and lost (`v02`). A fix that only wakes the loop would leave the second.

## Other explanations

| Explanation | Verdict |
| --- | --- |
| Slow first draw of the job page | **Unlikely.** `v32` drew the same page in about 0.8 s. The delay varies from 0.4 to 6.4 s, and `v02` never ended. |
| `held` or `openable` changing | **Ruled out for these recordings.** Records would come back (tested: `the job taken away on the way`). It didn't. |
| A recheck when `covered` changes | **Ruled out before the job opens.** `covered` changes only once the job is open. A recheck hides the rows but keeps Records mounted; the held case passes with one in between. |
| `Modal`'s `setState` callback (`Libraries/Modal/Modal.js:318`) | **Unlikely.** It runs in the commit after the event, on the JavaScript thread, and doesn't wait for the main loop. It would be lost only if Records unmounted first. |
| React scheduling the update late | **Not ruled out.** Nothing in the source suggests seconds. Device check 2 settles it. |
| UIKit refusing the job | **Ruled out by your log**: there is no refusal in it. |

## Designs compared

| Design | Depends on the last event? | Notes |
| --- | --- | --- |
| **A layer in the root (recommended)** | No | Drawn at the tap under the sheets, which leave and show it. Nothing is presented. `RecordWindow` already has this branch. |
| Inside Records' window | No | The job becomes a card with the report's edge above it. The stop sheet still has to go first. The asset page has no Records. Bigger visible change. |
| Same tick: close and open together | No | One mount pass removes before it inserts (`Differentiator.cpp`, "All mutations in an optimal order"), so dismiss is called just before present. UIKit took that in `v32`, and refused it in the just-linked freeze. Why it differs is unknown, so it can't be relied on. |
| Native fix | Yes | Patch the modal host or `EventBeat::request` to wake the main loop after queuing. A React Native patch to carry through each upgrade. It can't help an event that is never sent. Not done. |

## What `layered` changes today

It is used in one place: an earlier job opened from `Similar fixes` inside a job's own window. It has never been drawn in the root.

- **Window.** `RecordWindow` (`WorkOrdersScreen.tsx:897`) draws a `Layer` and drops every window prop: motion, `onShow`, `onRequestClose`, presentation style.
- **Own sheets.** They would be presented from the root, not from the job's window. See the question below.
- **`useRejectionSight`.** `shown` starts true instead of waiting for `onShow` (`useRejectionSight.ts:34`). It doesn't know a report sheet is still over the job, so a rejection could count as seen about half a second early. The build must cover this.
- **Ask Hum and purchases.** The job page draws `ask.strip`, `ask.panel` and the purchase window itself (`WorkOrdersScreen.tsx:2845, 3289-3290`). The shell already hands them over by the open job, not by its window. They would work, presented from the root.
- **Safe area.** The window measures its own (`window.tsx`). The layer reads the root's, as the report under it does. The numbers should match; not checked on a device.
- **Back.** iPhone: the bar's Back calls `onClose` either way. There is no swipe back today, and none is added. Android keeps its window, so nothing changes.
- **Accessibility focus.** Today VoiceOver moves because a window appears. A layer appears silently, and `useArrivalFocus` acts on Android only (`sites/ui.tsx:634`). When Records goes, React Native also sends VoiceOver back to what had focus before it (modal host 244-251), which is now covered. The build must move focus to the job's title. The report beneath is already hidden from VoiceOver by its `Layer`.
- **Appearance changes.** The window is `overFullScreen` only so that light and dark changes still reach the app. A layer is in the app's own view, so it gets them.
- **Messages.** The shell draws its messages after the job (`PhoneShell.tsx:4671`). Today the job's window hides them; over a layer they would show, and could cover its bottom bar. The build must decide this.

## What a person would notice (iPhone only)

| | Today, when it works | As a layer |
| --- | --- | --- |
| Open | The sheets slide down, the bare report shows, then the job slides up | The sheets slide down and the job is there |
| Open, Reduce Motion | The sheets fade, the bare report shows, the job fades in | The sheets fade and the job is there |
| Back | The job slides down as Records slides up | The job is gone at once, and Records slides up over the report |
| Back, Reduce Motion | The job fades out as Records fades in | The job is gone at once, and Records fades in |
| Back to an asset page | The job slides down | The page is there at once |

The content, bar, Back label and place in Records stay the same. This comes from the code, not from a device.

## Your questions

### Can the layer keep today's motion without a window event?

**Yes, but I wouldn't on open.**

- `useSheetMotion` is made for a bottom sheet in a transparent `Modal`. The layer would use the same parts instead: `Animated`, the drawer tokens (`320ms` in, `240ms` out) and `reduceMotion`.
- **Open:** a few lines. Nothing waits: if the animation stopped, the job must still end in place.
- **Back:** more. The job must stay drawn while it leaves, so the shell needs a "leaving" state, and the job goes when Hum's own animation ends. That is a new wait, though not on a window. Reanimated's `exiting` could avoid that state. Hum uses no `entering` or `exiting` anywhere yet, and this page holds windows of its own, so it needs a device check.
- **Is it hidden anyway?** On open, mostly: Records covers all but the top strip while both move. On Back, partly: Records rises as the job falls. A Back to an asset page would show it fully.

### How do PM pages and the report arrive over another page?

**With no slide.** The custom report (`CustomReportScreen.tsx:137`), Backlog (`BacklogScreen.tsx:97`), PM compliance (`PmComplianceScreens.tsx:606`) and PM pages (`PhoneShell.tsx:4571`) are each a plain `Layer` with no animation. So is `Similar fixes` inside a job. That is the precedent.

The other side: a job opened from Today, the job list or the Backlog keeps its window and slides up. A job would arrive in two ways.

### Can UIKit refuse the job's own sheets while Records is still leaving?

**Yes, if one is asked for in that time.** They present from the root, which is still dismissing. React Native marks a window as presented before UIKit answers and never asks again (modal host 170-178), so the job would sit covered by nothing: the first freeze again.

What stops it:

- **No sheet opens by itself.** The report route passes only an ID and a Back label: no hold, step or proposal. Proven from source.
- **A finger probably can't reach the job.** UIKit keeps the sheet's container over the root until the dismissal ends, and it should take the touch. Not proven: needs device check 3.
- **VoiceOver or a keyboard might get through.** Also unproven.
- **A press on a notification** opens through the shell and isn't stopped by this.

If check 3 shows a tap can get through, the layer needs a guard for that time. I don't have one that needs no window event, so this check should come before the build.

### Which entries would use the layer?

1. **The report route** (`PhoneShell.tsx:4544`): Records' rows and the stop opened from Records. A job opened from combined records takes the same route. It opens in the same tick today, so it would change too unless kept apart.
2. **The asset page's stop** (`Stops.tsx:355`). It has the same cause: one sheet, then the job on that sheet's `onDismiss`, as in `d2`. The tests fail there too; no device has shown it. I would include it, only when the job is opened from the stop's sheet. The asset page's own work order link has no sheet to wait for and stays as it is.

Everything else keeps its window. The same wait exists in `PurchaseOrderNotice.tsx:329`, `PartRecordView.tsx:998`, `TransferNotice.tsx:78` and a sheet at `WorkOrdersScreen.tsx:3677`. Whether any of them is late on a device is unknown, and they are not part of this. Ask Hum's cited job also opens after its sheet has gone.

## Device observations wanted

1. **Held or lost?** When the bare report is showing, put a finger on an empty spot and keep it there, about ten times. If the job appears at touch-down, the event was held. If not, it was lost.
2. **Where does the time go?** Log three moments with times: UIKit's completion in the modal host, `onDismiss` in JavaScript, and the job's `present`. A gap between the first two is the event queue; between the last two, it is React.
3. **Can a tap reach the root during a dismissal?** Close Records and tap the report's bar again and again until the sheet has gone. Does anything on the report answer before then? Repeat with VoiceOver.

Check 3 matters most to the layer. Checks 1 and 2 explain the cause, but the layer doesn't depend on their answer.

## Recommendation

Draw the job as a layer, for the report route and the asset page's stop, with no slide, as Hum's other pushed pages arrive. Do check 3 first.
