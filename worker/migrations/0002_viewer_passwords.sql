-- 0002: friends sign in with a name and password (Leigh, 2026-12-16), replacing share-key links.
-- Viewers are rows in people with role 'viewer'. Only a salted PBKDF2 hash of the password is stored.

ALTER TABLE people ADD COLUMN name_key TEXT;            -- trimmed, lower-case name used to sign in
ALTER TABLE people ADD COLUMN pw_salt TEXT;
ALTER TABLE people ADD COLUMN pw_hash TEXT;             -- PBKDF2-SHA256, 100,000 rounds, hex
ALTER TABLE people ADD COLUMN failed_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE people ADD COLUMN locked_until TEXT;        -- after 5 wrong passwords, 15 minutes
CREATE UNIQUE INDEX people_name_key ON people (name_key);

-- Which trips each viewer may see. city '' = the whole trip; otherwise a city slug such as 'new-york'.
CREATE TABLE viewer_access (
  person_id   TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  trip_id     TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  city        TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (person_id, trip_id, city)
);

-- One row per signed-in device. The browser keeps the token; only its SHA-256 is stored.
CREATE TABLE viewer_sessions (
  token_hash  TEXT PRIMARY KEY,
  person_id   TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX viewer_sessions_person ON viewer_sessions (person_id);

-- Key links are retired: turn off any that exist.
UPDATE share_keys SET revoked_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE revoked_at IS NULL;
