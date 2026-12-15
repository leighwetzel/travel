# Travel — notes for Claude

Read `README.md` first. Match TV Rex (leighwetzel/tv) conventions: no build step, plain JS modules, the xoleigh
apps design system (white, xoleigh blue #2864B4 for links and selected states only, iPhone system font).

- `docs/index.html` and `docs/404.html` must stay identical; bump `?v=` in both on every release.
- Never put trip data, photos or keys in this public repo. Trip files live in leighwetzel/travel-data.
- Any database change: a new numbered file in `worker/migrations/`, and paste the full SQL in the chat.
- Trip ids, place keys and item ids never change once created (`notes/trip-json.md`).
- Friends' responses are allowlisted in `tripView()`; add a field there only if friends may see it.
- The 4-star tab is called "Favorites" (Leigh, Dec 15, 2026); it's the `FAVORITES` constant in `docs/app.js`.
- Check every page at iPhone width (390px) and desktop (1280px) before pushing.
