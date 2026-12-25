-- PMC'26 Digital Greetings — Stage 1 Access-Code Security Migration (SQLite)
-- NOTE: server.ts applies this migration safely and idempotently on startup.
-- Always back up pmc26_platform.db before running manual migrations.

-- ========================
-- UP MIGRATION
-- ========================
PRAGMA foreign_keys = OFF;
BEGIN IMMEDIATE;

-- 1. Mark any legacy unused codes without expiry as expired so they cannot be accepted
UPDATE access_codes
SET status = 'expired',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE status IN ('generated', 'issued')
  AND (expires_at IS NULL OR TRIM(expires_at) = '');

-- 2. Rebuild access_codes to enforce NOT NULL non-empty expires_at and redeemed_at consistency
--    (Only run once zero rows have NULL/empty expires_at or redeemed without redeemed_at)
CREATE TABLE access_codes_strict (
  id TEXT PRIMARY KEY,
  package_id TEXT,
  customer_name TEXT,
  code_hash TEXT UNIQUE NOT NULL,
  code_prefix_hint TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('generated', 'issued', 'redeemed', 'revoked', 'expired')) DEFAULT 'generated',
  generated_by TEXT NOT NULL,
  generated_at TEXT NOT NULL,
  issued_at TEXT,
  expires_at TEXT NOT NULL CHECK(TRIM(expires_at) != ''),
  redeemed_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK(status != 'redeemed' OR redeemed_at IS NOT NULL),
  FOREIGN KEY (package_id) REFERENCES card_packages(id)
);

INSERT INTO access_codes_strict (
  id, package_id, customer_name, code_hash, code_prefix_hint,
  status, generated_by, generated_at, issued_at, expires_at,
  redeemed_at, revoked_at, created_at, updated_at
)
SELECT
  id, package_id, customer_name, code_hash, code_prefix_hint,
  status, generated_by, generated_at, issued_at, expires_at,
  redeemed_at, revoked_at, created_at, updated_at
FROM access_codes;

DROP TABLE access_codes;
ALTER TABLE access_codes_strict RENAME TO access_codes;

-- 3. Security and performance indexes
CREATE UNIQUE INDEX IF NOT EXISTS idx_access_codes_code_hash ON access_codes(code_hash);
CREATE INDEX IF NOT EXISTS idx_access_codes_status_expires ON access_codes(status, expires_at);
CREATE INDEX IF NOT EXISTS idx_access_codes_created_at ON access_codes(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_redemption_sessions_code_id ON redemption_sessions(access_code_id);
CREATE INDEX IF NOT EXISTS idx_redemption_sessions_token_hash ON redemption_sessions(secure_session_token_hash);
CREATE INDEX IF NOT EXISTS idx_greetings_submitted_at ON greetings(submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_greetings_status ON greetings(status);

COMMIT;
PRAGMA foreign_keys = ON;

-- ========================
-- DOWN MIGRATION (Rollback)
-- ========================
-- PRAGMA foreign_keys = OFF;
-- BEGIN IMMEDIATE;
-- DROP INDEX IF EXISTS idx_access_codes_status_expires;
-- DROP INDEX IF EXISTS idx_access_codes_created_at;
-- DROP INDEX IF EXISTS idx_redemption_sessions_code_id;
-- DROP INDEX IF EXISTS idx_redemption_sessions_token_hash;
-- DROP INDEX IF EXISTS idx_greetings_submitted_at;
-- DROP INDEX IF EXISTS idx_greetings_status;
-- CREATE TABLE access_codes_rollback (
--   id TEXT PRIMARY KEY,
--   package_id TEXT,
--   customer_name TEXT,
--   code_hash TEXT UNIQUE NOT NULL,
--   code_prefix_hint TEXT NOT NULL,
--   status TEXT NOT NULL CHECK(status IN ('generated', 'issued', 'redeemed', 'revoked', 'expired')) DEFAULT 'generated',
--   generated_by TEXT NOT NULL,
--   generated_at TEXT NOT NULL,
--   issued_at TEXT,
--   expires_at TEXT,
--   redeemed_at TEXT,
--   revoked_at TEXT,
--   created_at TEXT NOT NULL,
--   updated_at TEXT NOT NULL,
--   FOREIGN KEY (package_id) REFERENCES card_packages(id)
-- );
-- INSERT INTO access_codes_rollback SELECT * FROM access_codes;
-- DROP TABLE access_codes;
-- ALTER TABLE access_codes_rollback RENAME TO access_codes;
-- CREATE UNIQUE INDEX IF NOT EXISTS idx_access_codes_code_hash ON access_codes(code_hash);
-- COMMIT;
-- PRAGMA foreign_keys = ON;
