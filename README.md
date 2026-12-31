# #1782 at 477e56f7 against ddcb9a6b: a work order's own Activity, iPhone 18 Pro simulator and Pixel 7 emulator

Verdicts: iPhone PASS, Android PASS. Invented data only.

A Viewer has an imported job's Activity open. The job is cancelled and its import undone on the server. The Viewer then refreshes by changing the filter.

- *-before-2-job-gone: Hum still sends the gone job's full history.
- *-after-2-job-gone: nothing of it is sent.
- *-after-3-synced: the next sync closes the job. On both phones the notice "This record is no longer available at this site." shows; on Android it had timed out by the still, see android-after.mp4.
- *-after-4-admin-trail-kept: the Admin's site trail keeps all three entries.
- server-answers.txt: the server's answers per role, before and after.

One phone build (477e56f7) was used for both sides, because only the server and its tests differ. No VoiceOver or TalkBack run: neither is available here.
