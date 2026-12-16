# Travel

Leigh & Brian's trip scrapbooks, at travel.xoleigh.com. Milestone 1: Iceland 2023 as a read-only scrapbook
friends open with a private link.

- Requirements: https://claude.ai/artifact/WS8PWnMqAUQ2YRYiVMrCCV
- Engineering review: https://claude.ai/artifact/GthRhKJsmLMgPwZLEdYAas
- Mockups: https://claude.ai/artifact/KTUJZHKixbDgfJ6hTtLta8
- Trip data, photos and nightly backups: the private repo leighwetzel/travel-data

## How it fits together

- `docs/` the site: plain HTML, CSS and JavaScript, no build step, served by GitHub Pages. `404.html` is a
  copy of `index.html`, so addresses like `/iceland-2023/days/2023-08-12` load the app.
- `worker/` the API (Cloudflare Worker `travel-api`): trip data from D1, photos from R2. Every access check is
  `access()` in `worker/src/index.js`. Friends' pages are built from an allowlist; private notes never leave it.
- `worker/migrations/` database tables (D1, plain SQL). Applied by the deploy workflow.
- `scripts/load-trip.mjs` loads a trip folder (trip.json + photos/) into D1 and R2. Runs from
  travel-data's "Load a trip" workflow.
- `notes/trip-json.md` the trip.json format.

Sharing (Leigh, Dec 16, 2026): friends sign in with a name and password Leigh adds on /people, once her
owner key is saved at `/owner`. Access is all trips (default), one trip, or one city (`/iceland-2023/new-york`). Removing someone
stops their pages at once and their photos within the 12-hour photo token. Five wrong passwords lock a name
for 15 minutes. Passwords are stored only as PBKDF2 hashes. The old `?k=` key links are retired (migration 0002).
Nothing is listed by search engines (`noindex` everywhere, `robots.txt` disallows all).

## Setup (once)

1. Cloudflare: R2 turned on (R2 > Purchase R2 Plan, free tier; needs a card on file), and a workers.dev
   subdomain chosen (Workers & Pages > overview).
2. Cloudflare API token: My Profile > API Tokens > Create Token > "Edit Cloudflare Workers" template, then add
   Account > D1 > Edit. Account ID from the Workers & Pages overview.
3. GitHub, both repos (travel and travel-data) > Settings > Secrets and variables > Actions:
   `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`. This repo also: `OWNER_KEY` (a long random password from
   the password manager; the same value is pasted once at travel.xoleigh.com/owner on each device).
4. Actions > Deploy the API > Run workflow. It creates the database and bucket, applies migrations, deploys.
5. `docs/config.js`: set the workers.dev address. Settings > Pages: deploy from `main`, folder `/docs`.
   DNS (Namecheap): CNAME `travel` -> `leighwetzel.github.io`.
6. travel-data: Actions > Load a trip > Run workflow, trip `iceland-2023`.

## Working on it locally

```sh
cd worker && npm ci && npx wrangler d1 migrations apply travel --local
printf 'OWNER_KEY_SHA256=%s\n' "$(printf '%s' test-owner-key | sha256sum | cut -d' ' -f1)" > .dev.vars
npx wrangler dev --local --port 8787 &
cd ../scripts && npm ci && node load-trip.mjs ../../travel-data/trips/iceland-2023 --local
node serve-docs.mjs   # http://localhost:8788, owner key "test-owner-key" at /owner
```

## Releasing changes

Bump the `?v=` number on `style.css`, `app.js` and the icons in both `docs/index.html` and `docs/404.html`
(they must stay identical). Browsers cache these files.
