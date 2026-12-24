# Global High Scores — Cloudflare Setup

The game remains playable without completing these steps. The backend uses the existing free Cloudflare account and existing D1 database. Do not add a payment method or upgrade plan.

## 1. Confirm the Worker

1. Open the Cloudflare dashboard.
2. Tap **Workers & Pages**.
3. Open the Worker named **arcaderacer-api**.
4. If the existing Worker has a different name, stop and tell the maintainer its exact name before changing anything. The repository is configured for `arcaderacer-api`.
5. Under the Worker, open **Settings → Builds**. Confirm it is connected to the GitHub repository `kvaldes84/Arcaderacer`, production branch `main`, and repository root directory `/`. Keep the normal deploy command `npx wrangler deploy`; no GitHub Actions deploy workflow or repository secret is needed.

Cloudflare requires the dashboard Worker name to match `name = "arcaderacer-api"` in `wrangler.toml`.

## 2. Create the score table in the existing D1 database

1. Return to **Workers & Pages** and open **D1 SQL Database** (or **Storage & databases → D1**).
2. Open the database named **arcaderacer-scores**.
3. Open its **Console** / **Execute SQL** view.
4. Paste this exact SQL into the D1 console:

```sql
CREATE TABLE IF NOT EXISTS high_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mode TEXT NOT NULL,
  initials TEXT NOT NULL CHECK (length(initials) = 3 AND initials GLOB '[A-Z][A-Z][A-Z]'),
  date TEXT NOT NULL,
  score INTEGER NOT NULL CHECK (score >= 0)
);
CREATE INDEX IF NOT EXISTS high_scores_board_order
  ON high_scores (mode, score DESC, date ASC);
```

5. Tap **Execute**.

The SQL is safe to run again. It creates the table and index only if they do not already exist. Do not create a second database. The same SQL is checked in as `schema.sql` and as the local Wrangler migration.

## 3. Enable the Worker's public URL

1. In **Workers & Pages**, open **arcaderacer-api**.
2. On the Worker overview page, find its **workers.dev** address. If workers.dev is disabled, open **Settings → Domains & Routes** and enable the workers.dev subdomain.
3. Copy the full URL, for example `https://arcaderacer-api.<your-account-subdomain>.workers.dev`.
4. Send that URL to the maintainer in this chat. Do not send API tokens, account credentials, or secrets.

The account subdomain is not present in the repository, so the client API URL is deliberately left blank until this exact address is known. After you send the URL, the maintainer will add it to the single client configuration file and publish that small follow-up change; no dashboard secret is required.

The Worker CORS allowlist includes the game’s GitHub Pages origin, the Electron desktop origin `arcaderacer://app`, and localhost development origins.

## 4. Remove an entry or reset a board

Use the D1 database Console. These are administrative SQL statements; replace example values before executing.

Remove one entry by its numeric row ID:

```sql
DELETE FROM high_scores WHERE id = 123;
```

Reset one mode's board:

```sql
DELETE FROM high_scores WHERE mode = 'BUMP_JUMP';
```

Reset every board:

```sql
DELETE FROM high_scores;
```

The next `GET /scores` reflects the changes. The game stores no player accounts or persistent IP identifiers. Initials and scores on the global boards are public.


## 5. How to check it works

After the Worker has deployed, the score table has been created, and the exact Worker URL has been added to the client configuration:

1. Open the Worker's full web address in a browser and add `/scores` to the end.
2. Expect JSON containing `modes` and a `boards` object with separate arrays for `ELIMINATION_CUP`, `ENDLESS`, and `BUMP_JUMP`. Empty arrays are normal before any scores have been submitted.
3. If you see `database_unavailable`, check that the D1 table was created and that `wrangler.toml` has the supplied database ID and `DB` binding.

