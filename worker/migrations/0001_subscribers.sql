-- Everyone who has signed up for text alerts.
-- One row per phone number per community, so a person can follow more than one town later.
CREATE TABLE subscribers (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  phone            TEXT NOT NULL,                    -- +18675551234
  community        TEXT NOT NULL,                    -- fort-smith
  status           TEXT NOT NULL DEFAULT 'active',   -- active | unsubscribed | invalid
  consent_text     TEXT NOT NULL,                    -- exact wording they agreed to (CASL record)
  source           TEXT,                             -- page they signed up on
  created_at       TEXT NOT NULL,                    -- first signup, UTC
  updated_at       TEXT NOT NULL,
  unsubscribed_at  TEXT,
  UNIQUE (phone, community)
);

-- One row per scheduled text that went out, so a send can never happen twice.
CREATE TABLE sends (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  community   TEXT NOT NULL,
  kind        TEXT NOT NULL,      -- week | weekend | custom
  local_date  TEXT NOT NULL,      -- 2026-12-21 (Fort Smith date)
  body        TEXT NOT NULL,
  recipients  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  UNIQUE (community, kind, local_date)
);
