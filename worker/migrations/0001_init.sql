-- travel.xoleigh.com: first tables (milestone 1, Dec 2026).
-- Ids from trip.json (trip ids, place keys, item ids) never change once created:
-- everything captured on the site joins to them.

CREATE TABLE trips (
  id            TEXT PRIMARY KEY,            -- readable, used in the URL: iceland-2023
  title         TEXT NOT NULL,               -- Reykjavík & South Iceland
  short_title   TEXT,                        -- Iceland 2023
  start_date    TEXT NOT NULL,               -- YYYY-MM-DD
  end_date      TEXT NOT NULL,
  travelers     TEXT,
  -- private: owner and editors only. key_link: also anyone with a live share key.
  -- signed_in and listed are for later (viewer accounts, homepage listing).
  visibility    TEXT NOT NULL DEFAULT 'private'
                CHECK (visibility IN ('private', 'key_link', 'signed_in', 'listed')),
  watermark     INTEGER NOT NULL DEFAULT 0,  -- stamp the large copy when it is made (not built yet)
  cover_photo   TEXT,                        -- photos.id
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE days (
  trip_id  TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  date     TEXT NOT NULL,                    -- local date, YYYY-MM-DD
  tz       TEXT NOT NULL,                    -- IANA time zone, e.g. Atlantic/Reykjavik
  city     TEXT,
  title    TEXT,
  short    TEXT,                             -- one line for the day list
  PRIMARY KEY (trip_id, date)
);

-- One row per place; a place can be visited on several days (visits).
CREATE TABLE places (
  trip_id           TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  key               TEXT NOT NULL,           -- sumac
  name              TEXT NOT NULL,
  kind              TEXT NOT NULL CHECK (kind IN ('eat', 'stay', 'do', 'daytrip', 'travel')),
  type              TEXT,                    -- Lebanese, Hotel, Spa
  area              TEXT,
  website           TEXT,
  map_url           TEXT,
  -- Owned by the site: never overwritten by a plan re-send.
  stars             INTEGER CHECK (stars BETWEEN 1 AND 5),
  note              TEXT,                    -- note for friends
  order_this        TEXT,
  private_note      TEXT,                    -- never sent to a friend's browser
  include_in_guides INTEGER,                 -- null = default (on at 4 stars and up)
  cover_photo       TEXT,
  PRIMARY KEY (trip_id, key)
);

-- Plan items (visits). A day trip's stops point at it with parent_id.
CREATE TABLE visits (
  trip_id    TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  id         TEXT NOT NULL,                  -- planner id, never changes
  date       TEXT NOT NULL,
  time       TEXT,                           -- HH:MM local, or null
  sort       INTEGER,
  kind       TEXT NOT NULL,                  -- travel, stay, meal, activity, daytrip, stop
  title      TEXT NOT NULL,
  detail     TEXT,
  place_key  TEXT,
  parent_id  TEXT,
  removed    INTEGER NOT NULL DEFAULT 0,     -- removed in the planner but kept (has photos or a review)
  PRIMARY KEY (trip_id, id)
);

CREATE TABLE moments (
  trip_id           TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  id                TEXT NOT NULL,           -- made on the phone (later) or in trip.json
  date              TEXT NOT NULL,
  time              TEXT,
  caption           TEXT,
  visit_id          TEXT,
  include_in_guides INTEGER NOT NULL DEFAULT 1,
  by_person         TEXT,
  PRIMARY KEY (trip_id, id)
);

-- A photo's id is the SHA-256 of the file as picked, so a re-upload lands on the same row.
CREATE TABLE photos (
  id          TEXT PRIMARY KEY,
  trip_id     TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  file_name   TEXT,
  taken_local TEXT,                          -- YYYY-MM-DDTHH:MM:SS.ss, wall-clock time where it was taken
  tz_offset   TEXT,                          -- +00:00, from the photo or the day's time zone
  taken_utc   TEXT,
  camera      TEXT,
  width       INTEGER,                       -- of the large copy
  height      INTEGER,
  visit_id    TEXT,
  moment_id   TEXT,
  alt         TEXT,
  caption     TEXT,
  by_person   TEXT,
  hidden      INTEGER NOT NULL DEFAULT 0,
  complete    INTEGER NOT NULL DEFAULT 0,    -- 1 once both copies are stored in R2
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX photos_trip ON photos (trip_id, taken_local);

-- One private key link per trip in v1. Turning it off sets revoked_at.
CREATE TABLE share_keys (
  key         TEXT PRIMARY KEY,
  trip_id     TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  label       TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  revoked_at  TEXT
);
CREATE INDEX share_keys_trip ON share_keys (trip_id);

-- People and roles, so keys for Brian and, later, viewer accounts slot in.
-- Leigh's owner key is a Worker secret (OWNER_KEY_SHA256) for now; rows here hold
-- only a fingerprint (SHA-256) of any other key.
CREATE TABLE people (
  id          TEXT PRIMARY KEY,              -- leigh, brian
  name        TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
  key_hash    TEXT UNIQUE,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
