-- 0004: places carry a country, for the breadcrumb on place pages (Leigh, 2026-12-16).
ALTER TABLE places ADD COLUMN country TEXT;
