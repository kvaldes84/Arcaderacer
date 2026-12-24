# Global High Scores — Architecture Notes

## Modes and scoring

The game and Worker share the mode registry in `src/high-scores/modes.js`. Adding a new playable mode to that registry creates a separate board automatically.

| Mode | Board score | Ordering | Validation |
|---|---|---|---|
| `ELIMINATION_CUP` | Final cumulative Cup Points across all three heats | Highest first | Integer, 0–15 |
| `ENDLESS` | Existing distance-and-speed score | Highest first | Integer; no more than 1,350 points per mile and no more than 1,000 miles |
| `BUMP_JUMP` | Existing distance-only score | Highest first | Integer; no more than 1,000 points per mile and no more than 1,000 miles |

All current modes use highest score wins. Entries sort by score descending, then backend timestamp ascending. Equal scores favor the earlier submission. Because the backend assigns the timestamp, a later equal score does not displace an existing entry.

A board holds at most 10 entries. A new entry is accepted when the board has fewer than 10 entries or the new (score, date) tuple ranks above the current tenth entry. The database transaction inserts and prunes within one D1 batch.

## API and client behavior

- `GET /scores` returns the Top 10 for every registered mode.
- `POST /scores` accepts only `mode`, `initials`, `score`, and `distanceMeters`; it normalizes initials to uppercase, validates the mode and score, assigns the UTC timestamp, inserts only qualifying entries, and prunes the board.
- Board GET requests happen only when the High Scores screen opens, no more than once every three minutes, including after a failed request. There is no polling.
- A qualifying score is queued locally before its immediate POST after initials confirmation. Failed queued entries are retried when the High Scores screen next opens, at most once every three minutes; a newly entered score can trigger an immediate retry.
- If the API URL is blank, the UI reports that global scores are unavailable and does not interrupt gameplay.
- Local best-score formats are unchanged.

## Integrity and privacy

The Worker enforces exact three-letter A–Z initials, a small explicit profanity blocklist, known modes, integer non-negative scores, per-mode score ceilings, distance-based plausibility checks, a 512-byte request body limit, exact CORS origins, and an approximate Cloudflare rate limit of 20 submissions per minute per IP per Cloudflare location.

The IP is passed only as a transient rate-limiter key. It is not written to D1, returned to clients, or logged by this code. Cloudflare documents that this limiter is approximate and location-local; it is not a strict global limit.

This is proportionate anti-abuse, not anti-cheat. A modified client can fabricate both score and distance within the published plausibility envelope. No accounts, authoritative server simulation, or signed run attestation are implemented. A public leaderboard cannot be made tamper-proof under these constraints.

The D1 table stores only the mode, three-letter initials, backend UTC date, score, and an internal numeric row key. There are no player accounts or persistent IP identifiers. Scores and initials are public.

## Quota and cost decision

The implementation uses only Workers, D1, and the built-in Rate Limiting binding. It does not use paid products, KV, Durable Objects, external APIs, paid build services, or a card-gated trial.

As checked against Cloudflare's official documentation on 2026-12-24:
- Workers Free: 100,000 requests per day and 10 ms CPU per request.
- D1 Free: 5 million rows read per day, 100,000 rows written per day, 500 MB per database, and 5 GB total account storage.
- Current boards retain no more than 10 rows per registered mode. With the three current modes, a leaderboard read returns at most 30 score rows. At the 100,000-request Worker ceiling, GET-only traffic is bounded to roughly 3 million board rows read per day; actual D1 read accounting can also include index work.
- The client fetches only on High Scores screen entry, at most once every three minutes per browser. There is no polling.
- The board-order index improves these small per-mode lookups but also consumes D1 row-write quota. A full-board accepted submission inserts one score row and its index entry, then removes one score row and its index entry: conservatively about four D1 rows written. The 100,000-row-write allowance can therefore become the bottleneck around 25,000 full-board accepted submissions per day. The Worker request ceiling remains 100,000 requests per day.
- The Worker returns service-unavailable errors if D1 is unavailable or a quota is exhausted; the game remains playable and uses cached boards or its unavailable state.

Quota exhaustion is not converted into paid usage by this code. Cloudflare's free limits apply; requests or database operations may be rejected until the applicable quota resets.

## Hosting and deployment

The Worker is configured as `arcaderacer-api` in the repository-root `wrangler.toml`, with D1 binding `DB` pointing to the existing `arcaderacer-scores` database. The existing Cloudflare Workers Builds Git integration is the deployment path. No GitHub Actions deployment workflow or repository token is added.

The production API URL is intentionally blank in `src/high-scores/config.js` until the deployed Worker's actual `workers.dev` URL is confirmed. This avoids guessing the account subdomain.

The Electron desktop host now serves the packaged game from the secure custom origin `arcaderacer://app` rather than an opaque `file://` origin. The Worker allowlists this exact desktop origin, the GitHub Pages origin, and the two local development origins. The custom protocol handler restricts file paths to the packaged app directory and supports byte-range reads for media. A one-time migration copies existing `file://` localStorage key/value pairs into the new origin only when the destination key is absent; existing save keys and formats are preserved. This is the smallest safe way to include the desktop build without allowing generic `null` origins.

## Deliberate deviations

- D1 migrations are checked in for local Wrangler testing, but production schema creation is a one-time paste into the existing D1 console. Cloudflare Workers Builds' default `wrangler deploy` does not itself apply D1 migrations; automatically running remote migrations from every preview build could mutate production schema before a PR is merged. The safer manual D1-console step is documented in `docs/HIGHSCORES_SETUP.md`.
- The client cannot know whether a first-ever score qualifies until a board has been fetched. If no cached board exists, the entry prompt is provisional and the Worker makes the authoritative decision at submission time.
- Retries are at-least-once. Since the required public score record contains no account or per-run identity, a response lost after a successful insert can cause a retry to create a duplicate entry. No identifying idempotency field is retained.
