-- Run once against an existing D1 database before deploying this version.
ALTER TABLE projects ADD COLUMN available INTEGER NOT NULL DEFAULT 1 CHECK (available IN (0,1));
