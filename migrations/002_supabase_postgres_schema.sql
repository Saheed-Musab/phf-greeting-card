-- PMC'26 Digital Greetings Platform — Supabase PostgreSQL Schema
-- Idempotent migration script. Safe to run repeatedly; preserves existing records.

-- 1. Administrator Accounts
CREATE TABLE IF NOT EXISTS admin_users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('super_admin', 'admin')),
  permissions TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_users_email_lower ON admin_users (LOWER(TRIM(email)));

-- 2. Greeting Card Presentation Templates (no payment/pricing flow)
CREATE TABLE IF NOT EXISTS card_packages (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  price DOUBLE PRECISION NOT NULL DEFAULT 0,
  features TEXT NOT NULL,
  submission_limit INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL CHECK (status IN ('active', 'inactive')) DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

-- 3. Access Codes (mandatory expiry + single-use enforcement)
CREATE TABLE IF NOT EXISTS access_codes (
  id TEXT PRIMARY KEY,
  package_id TEXT REFERENCES card_packages(id),
  customer_name TEXT,
  code_hash TEXT UNIQUE NOT NULL,
  code_prefix_hint TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('generated', 'issued', 'redeemed', 'revoked', 'expired')) DEFAULT 'generated',
  generated_by TEXT NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL,
  issued_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  redeemed_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  CHECK (status <> 'redeemed' OR redeemed_at IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_access_codes_code_hash ON access_codes (code_hash);
CREATE INDEX IF NOT EXISTS idx_access_codes_status_expires ON access_codes (status, expires_at);
CREATE INDEX IF NOT EXISTS idx_access_codes_created_at ON access_codes (created_at DESC);

-- 4. Submitted Greetings (1:1 unique link to access_code_id prevents duplicate redemptions)
CREATE TABLE IF NOT EXISTS greetings (
  id TEXT PRIMARY KEY,
  sender_name TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  greeting_message TEXT NOT NULL,
  sender_group TEXT,
  recipient_group TEXT,
  access_code_id TEXT UNIQUE NOT NULL REFERENCES access_codes(id),
  package_id TEXT REFERENCES card_packages(id),
  status TEXT NOT NULL CHECK (status IN ('new', 'reviewed', 'approved', 'processed')) DEFAULT 'new',
  submitted_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_greetings_submitted_at ON greetings (submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_greetings_status ON greetings (status);

-- 5. Participant Redemption Sessions
CREATE TABLE IF NOT EXISTS redemption_sessions (
  id TEXT PRIMARY KEY,
  access_code_id TEXT NOT NULL REFERENCES access_codes(id),
  secure_session_token_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  invalidated_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_redemption_sessions_code_id ON redemption_sessions (access_code_id);
CREATE INDEX IF NOT EXISTS idx_redemption_sessions_token_hash ON redemption_sessions (secure_session_token_hash);

-- 6. Administrator Activity Audit Logs
CREATE TABLE IF NOT EXISTS activity_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  actor_name TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  metadata TEXT,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON activity_logs (created_at DESC);

-- 7. Platform Settings & Public Page Editor Content
CREATE TABLE IF NOT EXISTS platform_settings (
  id TEXT PRIMARY KEY,
  setting_key TEXT UNIQUE NOT NULL,
  setting_value TEXT NOT NULL,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL
);

-- 8. Durable Admin Sessions (shared across all serverless instances; stores SHA-256 hash only)
CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_admin_sessions_admin_id ON admin_sessions (admin_id);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires_at ON admin_sessions (expires_at);

-- 9. Durable Shared Rate-Limit Buckets (consistent across serverless instances)
CREATE TABLE IF NOT EXISTS rate_limit_buckets (
  bucket_key TEXT PRIMARY KEY,
  window_key TEXT NOT NULL,
  hit_count INTEGER NOT NULL,
  window_start TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_buckets_expires_at ON rate_limit_buckets (expires_at);

-- Security Hardening: Enable Row Level Security with no public anon policies so
-- Supabase PostgREST cannot expose platform tables; only the server-side DATABASE_URL
-- connection (postgres/service role) accesses them.
ALTER TABLE admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE card_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE greetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE redemption_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE rate_limit_buckets ENABLE ROW LEVEL SECURITY;
