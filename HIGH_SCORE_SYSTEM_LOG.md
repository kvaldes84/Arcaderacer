# Global High-Score System Log

## Scope
Restore reliable global score creation, qualification, submission, and display for Elimination Cup, Endless, and Bump & Jump. Preserve the existing top-ten-per-mode design and Cloudflare Worker/D1 backend.

## Verified baseline defects
- The production API URL in the client was blank, disabling global board retrieval, initials qualification, and score submission.
- The Worker rejected every Endless and Bump & Jump run longer than one mile.
- Client qualification did not validate the run against the mode's distance-based scoring rules.
- Global boards were only loaded when the player opened the High Scores screen.

## Implemented correction
- Connected the client to the previously deployed production Worker URL.
- Removed the accidental one-mile ceiling for Endless and Bump & Jump while retaining each mode's score cap and points-per-mile plausibility checks.
- Added matching client-side run validation.
- Preloaded global boards at game startup.
- Added client and Worker regression coverage for valid multi-mile runs and implausible scores.
- Preserved the existing D1 schema; no migration was required.

## Verification status
- Source validation: passed (GitHub Actions run 51830088160).
- Full game/app regression suite: passed (GitHub Actions run 51830088164).
- Real-browser Cup smoke test: passed (same run).
- Production code: merged to `main` in commit `d763f1cb27ec35892e4cf67899f84b7460def765`.
- Cloudflare Worker production deployment: the merge triggers the configured Cloudflare Workers Builds main-branch integration. The deployment result is not directly observable from the available GitHub connection; live score submission is the final production verification gate.
- Live game verification: pending player test.

## Deployment notes
- Worker: `arcaderacer`
- D1 database: `arcaderacer-scores`
- D1 database ID: `6d4d20b9-d53f-4969-900e-da432ca9f07d`
- Production Worker URL: `https://arcaderacer.aigamedev1984-7ac.workers.dev`
- Existing Worker GET was previously confirmed to return all three independent boards from D1. The write path still needs a live submission test.
