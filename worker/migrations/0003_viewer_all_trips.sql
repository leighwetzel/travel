-- 0003: a friend can be allowed every trip, now and future (Leigh, 2026-12-16).
ALTER TABLE people ADD COLUMN all_trips INTEGER NOT NULL DEFAULT 0;
