-- 0005: draft days, seen only by Leigh until she publishes them (Leigh, 2026-12-16).
ALTER TABLE days ADD COLUMN draft INTEGER NOT NULL DEFAULT 0;
