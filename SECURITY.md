# Security policy

Mnemosyne is a privacy tool, so a bug that lets raw text leave the device, skips the Egress Gate or weakens the Shield
is a security issue.

## Reporting

Please do not open a public issue. Use GitHub's private reporting instead: the repository's **Security** tab, then
**Report a vulnerability**. Include the steps to reproduce, using fake values only, never real secrets or personal data.

## Scope

- In scope: the web app in `apps/web`, the companion extension in `apps/extension`, and `packages/shield`.
- Out of scope: Chrome, Gemini Nano and Firebase themselves (report those to Google), and the limits listed in
  `docs/known-limits.md`.

This is a hackathon project with no support guarantee. Reports are handled on a best-effort basis.
