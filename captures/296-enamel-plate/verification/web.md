# Web verification

PR head: `d22aa75242acfe69e6a801511593fcae45574e9e`
Web comparison base: `67ab6b55087f8b26b4dbb37c9a6e27946d225d45`

- Signed in as Priya Nair and opened Drive Motor M-304 (AST-0001) in the Assets tree. Captured the same empty-open-work state on each revision, at 1440 × 900 dark and 390 × 844 light.
- Created the same synthetic corrective work order (WO-0001, Normal urgency, one hour) on both revisions through the UI. Opened its Approved detail and Activity. The displayed timestamp reflects the creation time on each instance. A read-only database query on the PR head confirmed the work order, asset association and create audit entry.
- Signed in as Ada Admin and opened Settings → Sites and Request links. Request links showed seven active QR codes. Checked the Settings “New site” hover box shadow in both themes: light `rgba(26, 16, 51, 0.06)`, dark `rgba(255, 255, 255, 0.08)`.
- The browser loaded Barlow Semi Condensed at weight 700 and returned it first in the asset heading’s computed font stack. Geist loaded and appeared first in the body font stack. The work order heading still uses its existing Geist style. The narrow asset child row breaks across multiple lines on both revisions.
- The planner schedule board was not exercised. The request links setting was checked, but the public submission flow was not exercised in this visual pass.
