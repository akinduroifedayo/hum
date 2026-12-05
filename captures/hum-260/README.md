## iPhone Simulator QA — PASS on `bf9116be02c53244d845b42b0b18ff62f31782f1`

- **#258 / #75 check 2 — PASS.** On an iPhone 17 Simulator running the installed Release build, I closed the route to the local Hum API with Wi-Fi up, renamed LOC-0001, then edited the model on AST-0001 while Hum showed **No connection**. For both records I saw **Saved on device → Queued → Uploading → Synced** in the header and in the record badge. I restored the route with a 4.5-second push delay. The phone synced automatically.
- **Web round trip — PASS.** Web Activity showed one offline rename from `iPhone Test Bay` to `iPhone Offline Bay` and one offline model edit from `Original Model` to `iPhone Model`, both attributed to **iPhone QA Planner**. Each had one applied server receipt and one matching field audit entry. Both server records were unchanged while disconnected.
- The simulator install matched the signed Release executable and embedded JavaScript bundle. Lint, typecheck, build, tests, and `git diff --check` passed. The simulator and local services are stopped.
- **UNVERIFIED on this head:** the optional Pixel radio-off rerun. Physical iOS Airplane Mode remains in release scope.

The matched captures use the same synthetic records, Planner role, device model and text scale. On the baseline `932912b`, the header and record badge went straight to **Queued**. The PR head shows **Saved on device** on both.
