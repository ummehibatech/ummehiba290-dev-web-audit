-- Run only against the original schema that lacks status.
ALTER TABLE contacted_leads ADD COLUMN status TEXT NOT NULL DEFAULT 'sent';
