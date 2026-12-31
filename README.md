# PR 1778 native review, exact head 58fd5b8f398dae156842114d9bfd8b2906aae132
**iPhone PASS. Android PASS.** Replay steps for iPhone and Android run with the PR's own invented fixture. Exact-head JS in reused native shells, tree equal to the commit. The PR changes words only on phones; no phone code differs from main 072fc00cd. No coverage report screen appeared or was expected.
| Check | iPhone 18 Pro, iOS 27.2 | Pixel 7, Android 15 |
|---|---|---|
| Manage, Audit trail: added, reason changed, withdrawn | a1-trail | a1-trail |
| Entry: "Why no PM covers it", or "Removed" when withdrawn | a2 to a4 | a2 to a4 |
| Machine Activity 3, and Entry from it | b1, v02 | b1, v02 |
| Technician sees the same entries, no Audit trail, no email | e1, e2 | e1 |
| Largest text | 3.1x: b3, b5, c2, c4 | 320 dp at 2.0: c1, c4, d1, g1 |
| Withdrawing the standing exception adds an entry | not repeated | f1-off |
Accessibility trees: each row is one button that reads title, machine, person, role, time, field and both values. Entry reads title, machine, who, when, then "Why no PM covers it, Was ..., Now ..." as one item (tree-*.txt).
## Not blocking
- Largest iPhone text: the list row splits "withdraw/n" (ios-c2-trail.png). One size smaller does not, and the opened entry keeps words whole.
- The shared list row splits "Supervisor" at large text on both phones. Not from this PR.
- In the list a withdrawal shows only "Was No, Now Yes"; its label "Removed" is on the entry and in the spoken label. Existing row pattern.
## Limits
Spoken VoiceOver and TalkBack not run (milestone list). Dark theme not checked. Largest text was not repeated as the technician.
