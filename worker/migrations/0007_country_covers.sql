-- 0007: a trip can pick the photo for each country it visits (the homepage's Countries Visited cards),
-- set in trip.json as "country_covers": { "<country>": "<photo file>" } (Leigh, 2026-12-17).
-- Without one, a country's card uses its best-rated place's cover, as before.
CREATE TABLE country_covers (
  trip_id TEXT NOT NULL,
  country TEXT NOT NULL,
  photo_id TEXT NOT NULL,
  PRIMARY KEY (trip_id, country)
);
