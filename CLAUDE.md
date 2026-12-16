# Travel — notes for Claude

Read `README.md` first. Match TV Rex (leighwetzel/tv) conventions: no build step, plain JS modules, the xoleigh
apps design system (white, xoleigh blue #2864B4 for links and selected states only, iPhone system font).

- `docs/index.html` and `docs/404.html` must stay identical; bump `?v=` in both on every release.
- Never put trip data, photos or keys in this public repo. Trip files live in leighwetzel/travel-data.
- Any database change: a new numbered file in `worker/migrations/`, and paste the full SQL in the chat.
- Trip ids, place keys and item ids never change once created (`notes/trip-json.md`).
- Friends' responses are allowlisted in `tripView()`; add a field there only if friends may see it.
- No Favorites tab on trips (Leigh, Dec 16, 2026): each city links to its page at `/countries/<country>/<city>`, with favorites
  from every trip as Restaurants, Things to Do, Hotels. `/<trip>/places` still works for old links.
- Page names (Leigh, Dec 16, 2026), in chat, commits and code comments:
  - **Trip page** `/<trip>`.
  - **Stay page** `/<trip>/<city>?from=<first day>`: one run of days in a city on one trip, with its dates
    (Paris · Nov 3–5). A trip that starts and ends in Paris has two stay pages. Without `?from=` it's the first stay.
  - **City page** `/countries/<country>/<city>`: one per city, favorites from every trip, one pill per trip that came here: the trip name only, opening its first stay page (Leigh, Dec 16).
  - **Country page** `/countries/<country>`.
- Check every page at iPhone width (390px) and desktop (1280px) before pushing.
