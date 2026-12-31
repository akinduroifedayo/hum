# #1764 native visual review, 70af7893a1520200edc59687a8213bf7dd70bb94

iPhone 18 Pro simulator and Pixel 7 emulator. Invented data only. Both phone bundles and the server were built from this exact commit, and every case below ran on it.

| Files | Case |
| --- | --- |
| co-*, v1-closeout | Close-out with a failed component |
| rf-*, v3-inbox, ios-v3b-resend | Close-out and downtime refused together, then corrected and sent again |
| ms-*, v4-layer, v5-route | Message over a job and over a route |
| sr-*, v6-standin | Read-only review, stale confirm refused, then confirmed |
| fd-*, v8-finding | Finding decision history |
| ac-*, v7-activity | Close-out history in Activity |

ios-v3-inbox is cut before a reviewer's mistaken tap on the Scan tab. ios-v3b-resend shows the resend.

Accessibility was checked in the tree only. No VoiceOver or TalkBack run.
