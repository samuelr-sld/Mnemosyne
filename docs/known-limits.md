# Known limits

## Title, tags and summary can show a name you have not reviewed (CP3 B5, recorded 2026-11-26)

The on-device title job reads `sanitizedText`. At capture time that text has the rules (hard tier) redactions only: names,
addresses and codenames found by Nano are suggestions, and stay visible until you accept them. So the generated title, tags
or summary can repeat such a name (for example as a tag), and accepting the suggestion later does not regenerate them.
The first-line title used without Nano comes from the raw text.

Scope: these fields are shown and searched in this app, on this device. The Ask, Egress and Synthesize services do not read
them, and Constellation labels are redacted again with the entity registry. The CP3 run also checked the gate payload and
did not find them there.
