# Verify the fixed extension ID (card P0-BE-03, guardrail G7)

Expected ID: `hobeaekohanfaoelehgjplnkglpodlbm` (print it with `node apps/extension/scripts/derive-id.mjs`).

Acceptance: the same ID on two unpacked installs.

1. Chrome profile A: open `chrome://extensions`, turn on Developer mode, click "Load unpacked", pick `apps/extension/`.
2. Read the ID shown on the extension card. Compare it with the expected ID above.
3. Make profile B (Chrome menu > Add profile, or use a second Chrome profile you already have). Repeat steps 1 and 2.
   For a harder test, copy `apps/extension/` to another folder (without `key.pem`) and load that copy in profile B.
4. Check there is no "Errors" button on either card. If the card warns about `externally_connectable`
   (the `http://localhost:5173/*` pattern), copy the exact text back to me.
5. `key.pem` must not appear in `git status` (it is ignored).

Result: TODO(Sam) profile A ID = hobeaekohanfaoelehgjplnkglpodlbm ;  profile B ID = hobeaekohanfaoelehgjplnkglpodlbm ; match = True
