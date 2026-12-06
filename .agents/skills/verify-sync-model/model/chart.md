# Sync model charts

## One phone's edit

One phone's edit through faults, an access end and restore, and the review queue, drawn by the pstack `statechart` skill from `chart.cfg` and `chart-view.mjs` (see SKILL.md, "Chart"). Steps that leave the edit's state unchanged are not drawn, such as Hum applying it before its answer arrives, or access ending.

```mermaid
---
title: "Hum offline sync: one phone's edit"
---
stateDiagram-v2
  state "Legend" as legend {
    lg0: Sync
    lg1: Late entry
  }
  class lg0 blue
  class lg1 orange
  s0: Nothing saved
  s1: Saved on device
  s2: Queued
  s3: Uploading
  s4: Synced
  s5: In the review queue
  s6: Accepted, in Undo time
  s7: Applied as its author
  [*] --> s0
  s0 --> s1: you save
  s1 --> s2: 4 seconds pass
  s2 --> s3: the phone sends it or Hum's answer arrives
  s3 --> s2: no answer comes or you sign in again
  s1 --> s3: Hum's answer arrives
  s3 --> s4: the phone pulls Hum's copy
  s1 --> s5: Hum keeps it as a late entry [it was queued before access ended]
  s2 --> s5: Hum keeps it as a late entry [it was queued before access ended]
  s3 --> s5: Hum keeps it as a late entry [it was queued before access ended]
  s5 --> s6: a Supervisor accepts
  s6 --> s7: the Undo time ends
  class s0 blue
  class s1 blue
  class s2 blue
  class s3 blue
  class s4 blue
  class s5 orange
  class s6 orange
  class s7 orange
```

## A work order's file and the Missing mark

One file on a work order (WO rule 20), drawn from `HumMedia.cfg` and `media-view.mjs`. Lost parts and answers, a lost phone, access ending and signing in again leave the state unchanged and are not drawn. There is no arrow from "Open, file uploading" to Closed, and a late arrival never changes Open or Closed.

```mermaid
---
title: "A work order's file and the Missing mark (WO rule 20)"
---
stateDiagram-v2
  s0: Open, file uploading
  s1: Open, file marked Missing
  s2: Closed, file marked Missing
  s3: Open, file attached
  s4: Closed, file attached
  [*] --> s0
  s0 --> s1: a Supervisor marks it Missing, with a reason
  s1 --> s2: a Supervisor closes the work order
  s0 --> s3: the last part arrives and Hum verifies it
  s1 --> s3: the last part arrives and Hum verifies it
  s3 --> s4: a Supervisor closes the work order
  s2 --> s4: the last part arrives and Hum verifies it
```
