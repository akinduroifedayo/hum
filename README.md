# #1764 native visual review, cea86b83b1380b497e106923ff6e2e1e9c18e9a1

iPhone 18 Pro simulator and Pixel 7 emulator. Invented data only. Phone builds come from ffa6d641: only `audit.ts` and two server tests differ at cea86b83.

Server used for each case:
- ffa6d641 server: iPhone close-out, refusals, message over job, route, finding history and read-only review; Android close-out.
- cea86b83 server: close-out history in Activity on both phones, and every other Android case.

| Files | Case |
| --- | --- |
| co-*, v1-closeout, v2-complete | Close-out |
| rf-*, v3-inbox | Simultaneous refusals |
| ms-*, v4-layer, v5-route | Message over a job and over a route |
| sr-*, v6-standin | Read-only review |
| fd-*, v8-finding | Finding decision history |
| ac-*, v7-activity | Close-out history in Activity |

Accessibility was checked in the tree only. No VoiceOver or TalkBack run.
