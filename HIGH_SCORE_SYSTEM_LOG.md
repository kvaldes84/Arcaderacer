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

## Verification status
- Automated validation: pending GitHub Actions.
- Cloudflare Worker source deployment: pending; the Worker source change must be deployed before multi-mile submissions are accepted in production.
- Live game verification: pending player test after deployment.

## Deployment notes
- Worker: `arcaderacer`
- D1 database: `arcaderacer-scores`
- Production Worker URL: `https://arcaderacer.aigamedev1984-7ac.workers.dev`
- No D1 schema migration is required for this correction.
