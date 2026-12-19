# Travel — notes for Claude

Read `README.md` first. Match TV Rex (leighwetzel/tv) conventions: no build step, plain JS modules, the xoleigh
apps design system (white, xoleigh blue #2864B4 for links and selected states only, iPhone system font).

- `docs/index.html` and `docs/404.html` must stay identical; bump `?v=` in both on every release.
- Never put trip data, photos or keys in this public repo. Trip files live in leighwetzel/travel-data.
- Any database change: a new numbered file in `worker/migrations/`, and paste the full SQL in the chat.
- Trip ids, place keys and item ids never change once created (`notes/trip-json.md`).
- Friends' responses are allowlisted in `tripView()`; add a field there only if friends may see it.
- Friends see every trip and every city. Never add limits by trip or city (Leigh, Dec 18, 2026). Draft days are
  still only Leigh's, and before a trip starts friends see only its route.
- No Favorites tab on trips (Leigh, Dec 16, 2026): each city links to its page at `/countries/<country>/<city>`, with favorites
  from every trip as Restaurants, Things to Do, Hotels. `/<trip>/places` still works for old links.
- Page names (Leigh, Dec 16, 2026), in chat, commits and code comments:
  - **Trip page** `/<trip>`.
  - **Stay page** `/<trip>/<city>?from=<first day>`: one run of days in a city on one trip, with its dates
    (Paris · Nov 3–5). A trip that starts and ends in Paris has two stay pages. Without `?from=` it's the first stay.
    When a city has more than one stay, they're named Paris Part 1, Paris Part 2 (Leigh, Dec 18).
  - **City page** `/countries/<country>/<city>`: one per city, favorites from every trip, one pill per trip that came here: the trip name only, opening its first stay page (Leigh, Dec 16).
  - **Country page** `/countries/<country>`.
- Check every page at iPhone width (390px) and desktop (1280px) before pushing.

## Product decisions (from the requirements and reviews)

- Planning happens in the Trips planner, a Claude artifact. When a trip starts it hands off to this site as a
  trip.json (artifact pages can't call outside sites, so it's a file or paste with a preview here), and the site
  becomes the source of truth for that trip. Nothing is frozen: the plan can be re-sent during the trip, and the
  site keeps the fields it owns (stars, notes, moments, photos).
- Reviews (stars and notes) are written only during the trip.
- "As it happened" shows every place. Favorites and shared guides show only places at 4 stars and up, with no
  logistics, prices or photos from other sites.
- Places keep their website and map links, and those publish.
- Repeat visits to one place share a place key; Claude fills it in when converting.
- Past trips come from Leigh's Google Docs and Sheets; Claude converts them to trip.json.
- Photos: Apple Photos keeps the originals. The site stores only two resized copies in R2: web size, no
  download button. A watermark is optional. No video: use screenshots.
- Every file in a trip's `photos/` loads. Claude places unlisted ones by time taken (they become moments).
- Brian adding photos on the site is nice-to-have.
- The /people page is linked only from the footer, never from trip pages.
- Upcoming trips appear only in the Upcoming Trips section.

## Design decisions

- Globe-and-plane icon. Gold stars. Site name "Leigh & Brian’s Trips" (capital T).
- Homepage sections, in order: Upcoming Trips (rows, no boxes), Past Trips (By region | By year), Countries
  Visited (photo cards, A to Z, no subtitle). Trip titles the same size as country names. Sections are split by
  1px lines, not shaded header bands.
- Trip page groups days by city. Never call those groups "legs" on screen. On a phone the trip page lists
  cities only: a multi-day city opens its stay page of day cards, a one-day city opens straight to its itinerary
  (no inline expanding). On desktop the cities are the left column.
- Day cards: one day per row on desktop, 6 thumbnails per row, no boxes, a thin line between days.
- Day page photos on a phone (Leigh, Dec 19): time above the entry's name; 1 photo full width, 2 or 4 at half
  width, 5 as 2 then 3, 3 or 6+ in rows of 3 with +N on the sixth. Desktop stays 4 across. The photo viewer swipes
  as a scroll-snap strip.
- A place's city is the city of the day it was visited, so day trips count under where we stayed.
- Link to a city page only when that city has favorites (stay and country pages included).
- Page tops: no › on day rows; arrows only on prev/next pagers. On a phone only the trip page shows the big trip
  title. Stay page: breadcrumb with the trip name (no ‹), city at 30px, then "dates · N favorites" on one line.
  A day in a multi-day stay: "Trip › City" breadcrumb, day title at 30px with the date under it. Day entries are
  split by thin lines, no boxes.
- Place pages: h1 is the place name, breadcrumb Country › City, a trip pill, no tabs. Favorites cards are photo
  cards with no notes on them.

## How to work

- Deploys go only through GitHub Actions: push to `main` deploys Pages and runs "Deploy the API" (which applies
  migrations); a push to travel-data `main` runs "Load a trip". When data needs a new column, ship the app first
  and wait for its deploy. Claude can't reach Cloudflare's API directly.
- Keep pull requests under about 500 lines; split bigger work into phases.
- Mockups: show only a few at a time, side by side on one board.
- Leigh's local agent pushes its work to a PR branch for review on GitHub; don't read it from Leigh's computer.
- Mark estimates as estimates. Never present a guess about prices, schedules or booking windows as fact.
- Hosting stays as is unless there's a real reason: DNS at Namecheap, the site on GitHub Pages. The one reason
  noted to move DNS to Cloudflare is per-trip link previews (wanted after v1).
- Logins are deferred. If accounts come later, use TV Rex's Supabase Auth with the Worker verifying tokens, and
  add a daily keep-alive ping from the Worker so a free Supabase project doesn't pause.
