-- 0006: each day can name its country, so the homepage can group trips by place (Leigh, 2026-12-16).
-- Optional: when a day has none, the API falls back to the country of places in that day's city.
ALTER TABLE days ADD COLUMN country TEXT;
