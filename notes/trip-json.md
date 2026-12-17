# trip.json, version 1

One file format for every trip: past-trip imports (Claude converts Leigh's Google Docs and Sheets), the
planner's handoff, nightly backups and the full export. `scripts/load-trip.mjs` reads it.

```json
{
  "format": "trip.json",
  "version": 1,
  "trip":   { "id": "iceland-2023", "title": "Reykjavík & South Iceland", "short_title": "Iceland 2023",
              "start": "2023-08-12", "end": "2023-08-15", "travelers": "Leigh & Brian", "cover_photo": "blue-lagoon.jpg" },
  "days":   [ { "date": "2023-08-12", "tz": "Atlantic/Reykjavik", "city": "Reykjavík", "country": "Iceland",
                "title": "Red-eye in, Blue Lagoon, first night in Reykjavík", "short": "Blue Lagoon, Reykjavík" } ],
  "places": [ { "key": "sumac", "name": "Sumac", "kind": "eat", "type": "Lebanese", "area": "Reykjavík", "country": "Iceland",
                "website": "https://sumac.is/", "map": null,
                "stars": 5, "note": "…", "order_this": "…", "private_note": "…", "include_in_guides": null } ],
  "items":  [ { "id": "ice-d1-sumac", "date": "2023-08-12", "time": "18:30", "kind": "meal", "place": "sumac",
                "title": "Dinner: Sumac", "detail": null, "parent": null, "sort": 4 } ],
  "moments": [ { "id": "ice-m1", "date": "2023-08-12", "time": "15:10", "caption": "…", "item": null, "by": "leigh" } ],
  "photos": [ { "file": "sumac-brian.jpg", "item": "ice-d1-sumac", "alt": "Brian at the table at Sumac",
                "caption": null, "cover": true, "by": null, "hidden": false } ]
}
```

## Rules

- **Ids never change.** `trip.id`, place `key` and item `id` are what reviews and photos join to. Renaming one
  orphans its review. Lower-case letters, digits and dashes.
- **Places vs items.** A place is somewhere with one rating (a restaurant, a hotel, a day trip). An item is a
  visit on a day. Two dinners at the same restaurant are two items with the same `place`.
- **kind** (place): `eat`, `stay`, `do`, `daytrip`, `travel`. Favorites groups by it.
- **Day trips**: a `daytrip` place and one item for it; each stop is an item with `"parent": "<that item's id>"`
  and a `sort` number. The day trip is rated as one card.
- **Times** are local wall-clock `HH:MM` on that day, in the day's `tz` (an IANA zone). A date skipped by the
  date line simply has no day.
- **Site-owned fields** (`stars`, `note`, `order_this`, `private_note`, `include_in_guides`) are written only
  when the key is present. Leave them out of a plan re-send and reviews are never touched. Plan fields are
  always replaced.
- **Favorites** shows a place when `include_in_guides` is true, or when it's null and `stars` is 4 or 5.
- **Private**: `private_note` is never sent to a friend's browser. Confirmation numbers, prices, seats and
  payment dates don't belong in trip.json at all.
- **Photos** sit next to trip.json in `photos/`. `item` ties a photo to a visit; photos with no item are grouped
  into moments by time (within about 30 minutes). Time taken comes from the photo itself. `cover: true` makes it
  the cover of that item's place. `taken` (`YYYY-MM-DDTHH:MM`, local) overrides a wrong date, such as a
  screenshot taken from a video months later.
- **Country photos**: `"country_covers": { "Japan": "IMG_3171.jpeg" }` in `trip` picks the photo on that country's
  card in Countries Visited. Without one, the card uses the cover of the country's best-rated place.
- **Country** is required on every place and on every day except days at sea (Leigh, Dec 16, 2026). A place on a ship
  (its cabin, its restaurants) uses `"country": "At sea"`. Country groups trips on the homepage's By place view. `load-trip.mjs` refuses a trip.json that leaves one out and lists
  each. Trips loaded before this rule show Leigh a "Needs a country" tag on the homepage until reloaded.
- **Country names** are spelled one way: exactly as in `docs/countries.js` ("United States", never "USA").
  `load-trip.mjs` refuses any other spelling and names the right one. A country we haven't been to yet: add it
  under its region in that file. City and country pages use the day's country; the place's is the fallback.
- **Before a trip starts**, friends see only its route: each city and its dates. Days at sea show their `short`
  line there, so name the voyage in it (for example "Fiji Transpacific Cruise"). A trip loaded early for that
  needs only `trip` and `days` (`places`, `items` and `photos` can be empty).
- **Draft days**: `"draft": true` on a day hides it, and everything on it, from friends until Leigh presses
  Publish on the trip page. A later load never hides a published day again; removing `"draft"` from a day
  publishes it.
- **Removed items** (gone from a later trip.json) are hidden, not deleted.
