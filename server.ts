import express, { Request, Response, NextFunction } from 'express';
import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { fileURLToPath } from 'url';
import crypto from 'crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveDbPath(): string {
  if (process.env.DATABASE_PATH) {
    return process.env.DATABASE_PATH;
  }

  const defaultPath = path.resolve(process.cwd(), 'pmc26_platform.db');
  if (process.env.VERCEL) {
    const tmpPath = path.join(os.tmpdir(), 'pmc26_platform.db');
    if (!fs.existsSync(tmpPath)) {
      const candidates = [
        defaultPath,
        path.resolve(__dirname, 'pmc26_platform.db'),
        path.resolve(__dirname, '..', 'pmc26_platform.db'),
      ];
      const sourceDb = candidates.find((candidate) => fs.existsSync(candidate));
      if (sourceDb) {
        fs.copyFileSync(sourceDb, tmpPath);
        for (const suffix of ['-wal', '-shm']) {
          if (fs.existsSync(`${sourceDb}${suffix}`)) {
            fs.copyFileSync(`${sourceDb}${suffix}`, `${tmpPath}${suffix}`);
          }
        }
      }
    }
    console.warn(
      'WARNING: Running on Vercel serverless with ephemeral SQLite storage at /tmp/pmc26_platform.db. ' +
        'Writes will not persist across cold starts or deployments. Host server.ts persistently or migrate to a hosted database for durable storage.'
    );
    return tmpPath;
  }

  return defaultPath;
}

const dbPath = resolveDbPath();
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');

interface AdminSessionPayload {
  id: string;
  email: string;
  full_name: string;
  role: 'super_admin' | 'admin';
  permissions: Record<string, boolean>;
}

interface AuthenticatedRequest extends Request {
  admin?: AdminSessionPayload;
  sessionToken?: string;
}

const DEFAULT_SUPER_ADMIN_PERMISSIONS: Record<string, boolean> = {
  view_stats: true,
  manage_codes: true,
  manage_packages: true,
  manage_greetings: true,
  manage_admins: true,
  manage_settings: true,
  manage_page_editor: true,
  export_reports: true,
};

const DEFAULT_MEDIA_ADMIN_PERMISSIONS: Record<string, boolean> = {
  view_stats: true,
  manage_codes: true,
  manage_packages: true,
  manage_greetings: true,
  manage_admins: false,
  manage_settings: true,
  manage_page_editor: true,
  export_reports: true,
};

const ALLOWED_SETTINGS_KEYS = new Set([
  'whatsapp_number',
  'whatsapp_link',
  'media_handler_name',
  'support_email',
  'hero_headline',
  'hero_subtext',
  'about_text',
  'announcement_banner',
  'greetings_enabled',
  'max_message_length',
]);

const OBSOLETE_SETTING_KEYS = [
  'bank_name',
  'account_name',
  'account_number',
  'payment_instructions',
  'contact_channel',
];

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRandomCodeSegment(length = 4): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  }
  return out;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(password, salt, 64);
  return `${salt}$${derivedKey.toString('hex')}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || typeof password !== 'string') return false;
  if (!storedHash.includes('$')) {
    const legacy = crypto.createHash('sha256').update(password).digest('hex');
    const a = Buffer.from(legacy, 'hex');
    const b = Buffer.from(storedHash, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
  const [salt, hashHex] = storedHash.split('$');
  if (!salt || !hashHex) return false;
  const derivedKey = crypto.scryptSync(password, salt, 64);
  const hashBuffer = Buffer.from(hashHex, 'hex');
  if (derivedKey.length !== hashBuffer.length) return false;
  return crypto.timingSafeEqual(derivedKey, hashBuffer);
}

function hashCode(code: string): string {
  return crypto.createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
}

function isValidEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

function isValidHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const STRICT_ISO_DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|([+-])(\d{2}):(\d{2}))$/;

function parseAndValidateExpiry(raw: unknown): { ok: true; iso: string } | { ok: false; error: string } {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return { ok: false, error: 'A valid expiry date and time is required for every access code.' };
  }
  const trimmed = raw.trim();
  const match = STRICT_ISO_DATETIME_RE.exec(trimmed);
  if (!match) {
    return {
      ok: false,
      error: 'Expiry must include both date and time in ISO-8601 format with timezone (e.g. 2026-12-31T23:59:00Z).',
    };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return { ok: false, error: 'Invalid expiry date or time values provided.' };
  }

  // Validate real calendar date (prevents rollover like 2026-02-30 -> 2026-03-02)
  const calCheck = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    calCheck.getUTCFullYear() !== year ||
    calCheck.getUTCMonth() !== month - 1 ||
    calCheck.getUTCDate() !== day
  ) {
    return { ok: false, error: 'Expiry date is not a valid calendar date.' };
  }

  if (match[9]) {
    const offH = Number(match[10]);
    const offM = Number(match[11]);
    if (offH > 23 || offM > 59) {
      return { ok: false, error: 'Invalid timezone offset in expiry timestamp.' };
    }
  }

  const parsedMs = Date.parse(trimmed);
  if (!Number.isFinite(parsedMs)) {
    return { ok: false, error: 'Invalid expiry timestamp provided.' };
  }
  if (parsedMs <= Date.now()) {
    return { ok: false, error: 'Expiry date and time must be in the future.' };
  }

  return { ok: true, iso: new Date(parsedMs).toISOString() };
}

function isCodeExpired(expiresAt: string | null | undefined, nowMs = Date.now()): boolean {
  if (!expiresAt || typeof expiresAt !== 'string' || expiresAt.trim() === '') {
    return true;
  }
  const expMs = Date.parse(expiresAt);
  if (!Number.isFinite(expMs)) {
    return true;
  }
  return expMs <= nowMs;
}

class ConflictError extends Error {
  statusCode = 409;
  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}

class ValidationError extends Error {
  statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

function createRateLimiter(options: { windowMs: number; max: number; message: string }) {
  const buckets = new Map<string, number[]>();
  const cleanupInterval = setInterval(() => {
    const cutoff = Date.now() - options.windowMs;
    for (const [key, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) buckets.delete(key);
      else buckets.set(key, fresh);
    }
  }, options.windowMs);
  if (typeof cleanupInterval.unref === 'function') {
    cleanupInterval.unref();
  }

  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const recent = (buckets.get(key) || []).filter((t) => t > cutoff);
    if (recent.length >= options.max) {
      const oldest = recent[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({ error: options.message });
    }
    recent.push(now);
    buckets.set(key, recent);
    next();
  };
}

function sanitizePermissions(rawJson: string | null | undefined, role: 'super_admin' | 'admin'): Record<string, boolean> {
  let parsed: Record<string, boolean> = {};
  try {
    parsed = rawJson ? JSON.parse(rawJson) : {};
  } catch {
    parsed = {};
  }
  delete parsed.manage_payments;
  delete parsed.confirm_payments;

  if (role === 'super_admin') {
    return { ...DEFAULT_SUPER_ADMIN_PERMISSIONS, ...parsed, manage_admins: true, manage_codes: true };
  }
  return { ...DEFAULT_MEDIA_ADMIN_PERMISSIONS, ...parsed, manage_admins: false, manage_codes: true };
}

function initializeAndMigrateDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS admin_users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('super_admin', 'admin')),
      permissions TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS card_packages (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      price REAL NOT NULL DEFAULT 0,
      features TEXT NOT NULL,
      submission_limit INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL CHECK(status IN ('active', 'inactive')) DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS access_codes (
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

    CREATE TABLE IF NOT EXISTS greetings (
      id TEXT PRIMARY KEY,
      sender_name TEXT NOT NULL,
      recipient_name TEXT NOT NULL,
      greeting_message TEXT NOT NULL,
      sender_group TEXT,
      recipient_group TEXT,
      access_code_id TEXT UNIQUE NOT NULL,
      package_id TEXT,
      status TEXT NOT NULL CHECK(status IN ('new', 'reviewed', 'approved', 'processed')) DEFAULT 'new',
      submitted_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (access_code_id) REFERENCES access_codes(id),
      FOREIGN KEY (package_id) REFERENCES card_packages(id)
    );

    CREATE TABLE IF NOT EXISTS redemption_sessions (
      id TEXT PRIMARY KEY,
      access_code_id TEXT NOT NULL,
      secure_session_token_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      consumed_at TEXT,
      invalidated_at TEXT,
      FOREIGN KEY (access_code_id) REFERENCES access_codes(id)
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT,
      actor_name TEXT,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      metadata TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      id TEXT PRIMARY KEY,
      setting_key TEXT UNIQUE NOT NULL,
      setting_value TEXT NOT NULL,
      updated_by TEXT,
      updated_at TEXT NOT NULL
    );
  `);

  // Safe non-destructive migration for legacy payment-tied access_codes schema
  const accessCodeCols = db.prepare('PRAGMA table_info(access_codes)').all() as Array<{ name: string; notnull: number }>;
  const hasPaymentIdCol = accessCodeCols.some((c) => c.name === 'payment_id');
  const packageIdNotNull = accessCodeCols.some((c) => c.name === 'package_id' && c.notnull === 1);
  const customerNameNotNull = accessCodeCols.some((c) => c.name === 'customer_name' && c.notnull === 1);

  if (hasPaymentIdCol || packageIdNotNull || customerNameNotNull) {
    db.pragma('foreign_keys = OFF');
    const migrateCodes = db.transaction(() => {
      db.exec(`
        CREATE TABLE access_codes_new (
          id TEXT PRIMARY KEY,
          package_id TEXT,
          customer_name TEXT,
          code_hash TEXT UNIQUE NOT NULL,
          code_prefix_hint TEXT NOT NULL,
          status TEXT NOT NULL CHECK(status IN ('generated', 'issued', 'redeemed', 'revoked', 'expired')) DEFAULT 'generated',
          generated_by TEXT NOT NULL,
          generated_at TEXT NOT NULL,
          issued_at TEXT,
          expires_at TEXT,
          redeemed_at TEXT,
          revoked_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (package_id) REFERENCES card_packages(id)
        );

        INSERT INTO access_codes_new (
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
        ALTER TABLE access_codes_new RENAME TO access_codes;
      `);
    });
    migrateCodes();
    db.pragma('foreign_keys = ON');
  }

  // Safe migration for legacy NULL/missing expiry values on existing codes
  const nullExpiryRows = db
    .prepare("SELECT COUNT(*) as count FROM access_codes WHERE expires_at IS NULL OR TRIM(expires_at) = ''")
    .get() as { count: number };

  if (nullExpiryRows.count > 0) {
    const expiredNow = new Date().toISOString();
    db.prepare(`
      UPDATE access_codes
      SET status = 'expired', updated_at = ?
      WHERE status IN ('generated', 'issued')
        AND (expires_at IS NULL OR TRIM(expires_at) = '')
    `).run(expiredNow);
    console.warn(`[Migration] Found ${nullExpiryRows.count} legacy access code(s) without expiry; unused entries were marked expired.`);
  }

  // Upgrade access_codes schema to enforce NOT NULL expiry + redeemed_at consistency when safe
  const updatedAccessCodeCols = db.prepare('PRAGMA table_info(access_codes)').all() as Array<{ name: string; notnull: number }>;
  const expiresAtNullable = updatedAccessCodeCols.some((c) => c.name === 'expires_at' && c.notnull === 0);
  const stillMissingExpiry = db
    .prepare("SELECT COUNT(*) as count FROM access_codes WHERE expires_at IS NULL OR TRIM(expires_at) = ''")
    .get() as { count: number };
  const redeemedWithoutTs = db
    .prepare("SELECT COUNT(*) as count FROM access_codes WHERE status = 'redeemed' AND (redeemed_at IS NULL OR TRIM(redeemed_at) = '')")
    .get() as { count: number };

  if (expiresAtNullable && stillMissingExpiry.count === 0 && redeemedWithoutTs.count === 0) {
    db.pragma('foreign_keys = OFF');
    const tightenCodes = db.transaction(() => {
      db.exec(`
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
      `);
    });
    tightenCodes();
    db.pragma('foreign_keys = ON');
  }

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_access_codes_code_hash ON access_codes(code_hash);
    CREATE INDEX IF NOT EXISTS idx_access_codes_status_expires ON access_codes(status, expires_at);
    CREATE INDEX IF NOT EXISTS idx_access_codes_created_at ON access_codes(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_redemption_sessions_code_id ON redemption_sessions(access_code_id);
    CREATE INDEX IF NOT EXISTS idx_redemption_sessions_token_hash ON redemption_sessions(secure_session_token_hash);
    CREATE INDEX IF NOT EXISTS idx_greetings_submitted_at ON greetings(submitted_at DESC);
    CREATE INDEX IF NOT EXISTS idx_greetings_status ON greetings(status);
  `);

  // Safe non-destructive migration for greetings schema (nullable package_id + 'approved' status)
  const greetingsMeta = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'greetings'").get() as { sql: string } | undefined;
  const greetingsCols = db.prepare('PRAGMA table_info(greetings)').all() as Array<{ name: string; notnull: number }>;
  const greetingsPkgNotNull = greetingsCols.some((c) => c.name === 'package_id' && c.notnull === 1);
  const greetingsMissingApproved = greetingsMeta ? !greetingsMeta.sql.includes("'approved'") : false;

  if (greetingsPkgNotNull || greetingsMissingApproved) {
    db.pragma('foreign_keys = OFF');
    const migrateGreetings = db.transaction(() => {
      db.exec(`
        CREATE TABLE greetings_new (
          id TEXT PRIMARY KEY,
          sender_name TEXT NOT NULL,
          recipient_name TEXT NOT NULL,
          greeting_message TEXT NOT NULL,
          sender_group TEXT,
          recipient_group TEXT,
          access_code_id TEXT UNIQUE NOT NULL,
          package_id TEXT,
          status TEXT NOT NULL CHECK(status IN ('new', 'reviewed', 'approved', 'processed')) DEFAULT 'new',
          submitted_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (access_code_id) REFERENCES access_codes(id),
          FOREIGN KEY (package_id) REFERENCES card_packages(id)
        );

        INSERT INTO greetings_new (
          id, sender_name, recipient_name, greeting_message,
          sender_group, recipient_group, access_code_id, package_id,
          status, submitted_at, updated_at
        )
        SELECT
          id, sender_name, recipient_name, greeting_message,
          sender_group, recipient_group, access_code_id, package_id,
          status, submitted_at, updated_at
        FROM greetings;

        DROP TABLE greetings;
        ALTER TABLE greetings_new RENAME TO greetings;
      `);
    });
    migrateGreetings();
    db.pragma('foreign_keys = ON');
  }

  // Drop obsolete payment_records table only when empty (safe non-destructive cleanup)
  const paymentTable = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'payment_records'").get();
  if (paymentTable) {
    const paymentRowCount = db.prepare('SELECT COUNT(*) as count FROM payment_records').get() as { count: number };
    if (paymentRowCount.count === 0) {
      db.exec('DROP TABLE payment_records');
    }
  }

  db.pragma('foreign_keys = ON');

  // Seed / normalize administrator accounts (never overwrite existing passwords or emails)
  const now = new Date().toISOString();
  const superAdminExists = db.prepare("SELECT * FROM admin_users WHERE role = 'super_admin' LIMIT 1").get() as any;
  if (!superAdminExists) {
    const initialSuperPass = process.env.SUPER_ADMIN_INITIAL_PASSWORD || 'admin123';
    db.prepare(`
      INSERT INTO admin_users (id, email, password_hash, full_name, role, permissions, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'super_admin', ?, 1, ?, ?)
    `).run(
      crypto.randomUUID(),
      'admin@pmc26.org',
      hashPassword(initialSuperPass),
      'PMC Super Admin',
      JSON.stringify(DEFAULT_SUPER_ADMIN_PERMISSIONS),
      now,
      now
    );
  }

  const mediaAdminExists = db.prepare("SELECT * FROM admin_users WHERE role = 'admin' LIMIT 1").get() as any;
  if (!mediaAdminExists) {
    const initialMediaPass = process.env.MEDIA_ADMIN_INITIAL_PASSWORD || 'media123';
    db.prepare(`
      INSERT INTO admin_users (id, email, password_hash, full_name, role, permissions, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'admin', ?, 1, ?, ?)
    `).run(
      crypto.randomUUID(),
      'musab@pmc26.org',
      hashPassword(initialMediaPass),
      'Mus’ab Saheed',
      JSON.stringify(DEFAULT_MEDIA_ADMIN_PERMISSIONS),
      now,
      now
    );
  }

  // Strip obsolete payment permissions from all existing admin records without altering passwords/emails
  const allAdmins = db.prepare('SELECT id, role, permissions FROM admin_users').all() as Array<{
    id: string;
    role: 'super_admin' | 'admin';
    permissions: string;
  }>;
  const updatePermsStmt = db.prepare('UPDATE admin_users SET permissions = ?, updated_at = ? WHERE id = ?');
  for (const admin of allAdmins) {
    const cleaned = sanitizePermissions(admin.permissions, admin.role);
    const cleanedJson = JSON.stringify(cleaned);
    if (cleanedJson !== admin.permissions) {
      updatePermsStmt.run(cleanedJson, now, admin.id);
    }
  }

  // Clean obsolete payment & bank settings from platform_settings
  const deleteSettingStmt = db.prepare('DELETE FROM platform_settings WHERE setting_key = ?');
  for (const key of OBSOLETE_SETTING_KEYS) {
    deleteSettingStmt.run(key);
  }

  // Ensure default operational settings exist
  const defaultSettings = [
    { key: 'whatsapp_number', value: '+234 913 196 5021' },
    { key: 'whatsapp_link', value: 'https://wa.me/2349131965021' },
    { key: 'media_handler_name', value: 'PMC’26 Media Handler' },
    { key: 'support_email', value: 'media@pmc26.org' },
    { key: 'hero_headline', value: 'Make Someone’s PMC’26 Experience More Memorable.' },
    { key: 'hero_subtext', value: 'Create and share a personalised digital greeting with someone special during PMC’26.' },
    {
      key: 'about_text',
      value:
        'PMC’26 Digital Greetings provides a simple way to share thoughtful messages, appreciation and memorable moments with friends, family members and fellow participants. Create a personalised greeting and make someone’s PMC’26 experience more meaningful.',
    },
    {
      key: 'announcement_banner',
      value: 'Welcome to PMC’26 Digital Greetings. For enquiries and support, reach our Media Handler on WhatsApp (+234 913 196 5021).',
    },
    { key: 'greetings_enabled', value: 'true' },
    { key: 'max_message_length', value: '500' },
  ];

  const insertSettingIgnore = db.prepare(`
    INSERT OR IGNORE INTO platform_settings (id, setting_key, setting_value, updated_at)
    VALUES (?, ?, ?, ?)
  `);
  for (const s of defaultSettings) {
    insertSettingIgnore.run(crypto.randomUUID(), s.key, s.value, now);
  }

  // Update stale pre-migration announcement/placeholder WhatsApp values containing payment wording
  const currentAnnouncement = db
    .prepare("SELECT setting_value FROM platform_settings WHERE setting_key = 'announcement_banner'")
    .get() as { setting_value: string } | undefined;
  if (currentAnnouncement && /payment|bank|evidence|receipt|teller/i.test(currentAnnouncement.setting_value)) {
    db.prepare("UPDATE platform_settings SET setting_value = ?, updated_at = ? WHERE setting_key = 'announcement_banner'").run(
      'Welcome to PMC’26 Digital Greetings. For enquiries and support, reach our Media Handler on WhatsApp (+234 913 196 5021).',
      now
    );
  }

  const currentWhatsapp = db
    .prepare("SELECT setting_value FROM platform_settings WHERE setting_key = 'whatsapp_number'")
    .get() as { setting_value: string } | undefined;
  if (currentWhatsapp && /00000|PMC26/i.test(currentWhatsapp.setting_value)) {
    db.prepare("UPDATE platform_settings SET setting_value = ?, updated_at = ? WHERE setting_key = 'whatsapp_number'").run(
      '+234 913 196 5021',
      now
    );
  }

  // Seed default greeting card presentation templates if empty (price = 0, no payment flow)
  const packageCount = db.prepare('SELECT COUNT(*) as count FROM card_packages').get() as { count: number };
  if (packageCount.count === 0) {
    const pkgs = [
      {
        id: crypto.randomUUID(),
        name: 'Classic Digital Greeting',
        description: 'Send a warm, personalised digital greeting card to a camper, friend, or mentor at PMC’26.',
        price: 0,
        features: JSON.stringify([
          'Personalised Sender & Recipient Details',
          'Official PMC’26 Digital Card Design',
          'Direct Media Department Delivery',
        ]),
        submission_limit: 1,
      },
      {
        id: crypto.randomUUID(),
        name: 'Family & Friends Tribute',
        description: 'Share heartfelt appreciation and encouragement with loved ones participating in PMC’26.',
        price: 0,
        features: JSON.stringify([
          'Personalised Greeting Message',
          'Camp Group & Unit Attribution',
          'Official PMC’26 Digital Stamp',
        ]),
        submission_limit: 1,
      },
      {
        id: crypto.randomUUID(),
        name: 'Special Commemorative Card',
        description: 'A distinguished keepsake greeting card template for mentors, guests, and camp leaders.',
        price: 0,
        features: JSON.stringify([
          'Highlighted Commemorative Presentation',
          'Custom Message Preview Before Submit',
          'Print-Ready Media Formatting',
        ]),
        submission_limit: 1,
      },
    ];

    const insertPkg = db.prepare(`
      INSERT INTO card_packages (id, name, description, price, features, submission_limit, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `);
    for (const p of pkgs) {
      insertPkg.run(p.id, p.name, p.description, p.price, p.features, p.submission_limit, now, now);
    }
  }
}

initializeAndMigrateDatabase();

function syncExpiredCodes() {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Fast SQL update for empty/null or normalized UTC ISO past expiries
  db.prepare(`
    UPDATE access_codes
    SET status = 'expired', updated_at = ?
    WHERE status IN ('generated', 'issued')
      AND (expires_at IS NULL OR TRIM(expires_at) = '' OR expires_at <= ?)
  `).run(nowIso, nowIso);

  // Epoch-safe check to handle any non-Z timezone offsets or malformed legacy timestamps
  const candidates = db
    .prepare("SELECT id, expires_at FROM access_codes WHERE status IN ('generated', 'issued')")
    .all() as Array<{ id: string; expires_at: string | null }>;
  const markExpiredStmt = db.prepare("UPDATE access_codes SET status = 'expired', updated_at = ? WHERE id = ? AND status IN ('generated', 'issued')");
  for (const row of candidates) {
    if (isCodeExpired(row.expires_at, nowMs)) {
      markExpiredStmt.run(nowIso, row.id);
    }
  }
}

function getSettingValue(key: string, fallback: string): string {
  const row = db.prepare('SELECT setting_value FROM platform_settings WHERE setting_key = ?').get(key) as
    | { setting_value: string }
    | undefined;
  return row ? row.setting_value : fallback;
}

const activeSessions = new Map<string, { adminId: string; expiresAt: number }>();

function logActivity(
  actorId: string | null,
  actorName: string | null,
  action: string,
  entityType: string,
  entityId: string | null,
  metadata: object = {}
) {
  try {
    db.prepare(`
      INSERT INTO activity_logs (id, actor_id, actor_name, action, entity_type, entity_id, metadata, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      actorId,
      actorName || 'System',
      action,
      entityType,
      entityId,
      JSON.stringify(metadata),
      new Date().toISOString()
    );
  } catch (err) {
    console.error('Failed to log activity:', err);
  }
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }

  const token = authHeader.substring(7).trim();
  const session = activeSessions.get(token);
  if (!session || session.expiresAt < Date.now()) {
    if (session) activeSessions.delete(token);
    return res.status(401).json({ error: 'Session expired. Please sign in again.' });
  }

  const admin = db
    .prepare('SELECT id, email, full_name, role, permissions, is_active FROM admin_users WHERE id = ?')
    .get(session.adminId) as any;

  if (!admin || admin.is_active !== 1) {
    activeSessions.delete(token);
    return res.status(401).json({ error: 'Account is inactive or unavailable. Please sign in again.' });
  }

  req.admin = {
    id: admin.id,
    email: admin.email,
    full_name: admin.full_name,
    role: admin.role,
    permissions: sanitizePermissions(admin.permissions, admin.role),
  };
  req.sessionToken = token;
  next();
}

function requireSuperAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  requireAdmin(req, res, () => {
    if (!req.admin || req.admin.role !== 'super_admin') {
      return res.status(403).json({ error: 'Access denied. Super Admin privileges are required.' });
    }
    next();
  });
}

function revokeAllSessionsForAdmin(adminId: string) {
  for (const [token, sess] of activeSessions.entries()) {
    if (sess.adminId === adminId) {
      activeSessions.delete(token);
    }
  }
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  const verifyCodeRateLimiter = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    max: Math.max(1, parseInt(process.env.RATE_LIMIT_VERIFY_MAX || '20', 10) || 20),
    message: 'Too many access-code verification attempts. Please wait a few minutes and try again.',
  });

  const submitGreetingRateLimiter = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    max: Math.max(1, parseInt(process.env.RATE_LIMIT_SUBMIT_MAX || '20', 10) || 20),
    message: 'Too many greeting submission attempts. Please wait a few minutes and try again.',
  });

  const adminLoginRateLimiter = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    max: Math.max(1, parseInt(process.env.RATE_LIMIT_LOGIN_MAX || '15', 10) || 15),
    message: 'Too many sign-in attempts. Please wait a few minutes and try again.',
  });

  // Baseline security headers
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });

  // ==========================================
  // Public API Routes
  // ==========================================

  app.get('/api/public/settings', (req, res) => {
    try {
      const settings = db.prepare('SELECT setting_key, setting_value FROM platform_settings').all() as Array<{
        setting_key: string;
        setting_value: string;
      }>;
      const settingsObj: Record<string, string> = {};
      for (const s of settings) {
        if (ALLOWED_SETTINGS_KEYS.has(s.setting_key)) {
          settingsObj[s.setting_key] = s.setting_value;
        }
      }
      res.json(settingsObj);
    } catch (err) {
      console.error('Error fetching public settings:', err);
      res.status(500).json({ error: 'Unable to load platform settings' });
    }
  });

  app.post('/api/public/verify-code', verifyCodeRateLimiter, (req, res) => {
    try {
      syncExpiredCodes();

      if (getSettingValue('greetings_enabled', 'true') === 'false') {
        return res.status(403).json({ error: 'Greeting submissions are currently paused. Please check back later.' });
      }

      if (typeof req.body?.code !== 'string') {
        return res.status(400).json({ error: 'Access code is required' });
      }

      const cleanCode = req.body.code.trim().toUpperCase();
      if (!cleanCode || cleanCode.length > 64) {
        return res.status(400).json({ error: 'Please enter a valid access code.' });
      }

      const codeHash = hashCode(cleanCode);
      const record = db.prepare('SELECT * FROM access_codes WHERE code_hash = ?').get(codeHash) as any;

      if (!record) {
        return res.status(404).json({ error: 'The access code you entered is not valid. Please check it and try again.' });
      }

      if (record.status === 'revoked') {
        return res.status(400).json({ error: 'This access code is no longer active. Please contact the Media Department.' });
      }

      if (record.status === 'expired' || isCodeExpired(record.expires_at)) {
        if (record.status === 'generated' || record.status === 'issued') {
          db.prepare("UPDATE access_codes SET status = 'expired', updated_at = ? WHERE id = ? AND status IN ('generated', 'issued')")
            .run(new Date().toISOString(), record.id);
        }
        return res.status(400).json({ error: 'This access code has expired. Please contact the PMC’26 Media Department for assistance.' });
      }

      if (record.status === 'redeemed') {
        return res.status(409).json({ error: 'This access code has already been used. Each access code can only be used once.' });
      }

      const existingGreeting = db.prepare('SELECT id FROM greetings WHERE access_code_id = ?').get(record.id);
      if (existingGreeting) {
        return res.status(409).json({ error: 'This access code has already been used. Each access code can only be used once.' });
      }

      const sessionToken = crypto.randomBytes(32).toString('hex');
      const sessionTokenHash = crypto.createHash('sha256').update(sessionToken).digest('hex');
      const sessionId = crypto.randomUUID();
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 30 * 60 * 1000).toISOString();

      db.prepare(`
        INSERT INTO redemption_sessions (id, access_code_id, secure_session_token_hash, created_at, expires_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(sessionId, record.id, sessionTokenHash, now.toISOString(), expiresAt);

      const pkg = record.package_id
        ? (db.prepare('SELECT id, name, description FROM card_packages WHERE id = ?').get(record.package_id) as any)
        : null;

      res.json({
        success: true,
        sessionToken,
        accessCodeId: record.id,
        customerName: '',
        expiresAt: record.expires_at,
        maxMessageLength: parseInt(getSettingValue('max_message_length', '500'), 10) || 500,
        package: pkg
          ? { id: pkg.id, name: pkg.name, description: pkg.description }
          : null,
      });
    } catch (err) {
      console.error('Error verifying access code:', err);
      res.status(500).json({ error: 'Unable to verify access code right now. Please try again.' });
    }
  });

  app.post('/api/public/submit-greeting', submitGreetingRateLimiter, (req, res) => {
    try {
      syncExpiredCodes();

      if (getSettingValue('greetings_enabled', 'true') === 'false') {
        return res.status(403).json({ error: 'Greeting submissions are currently paused. Please check back later.' });
      }

      const sessionToken = typeof req.body?.sessionToken === 'string' ? req.body.sessionToken : '';
      const accessCodeId = typeof req.body?.accessCodeId === 'string' ? req.body.accessCodeId : '';
      const senderName = typeof req.body?.senderName === 'string' ? req.body.senderName.trim() : '';
      const recipientName = typeof req.body?.recipientName === 'string' ? req.body.recipientName.trim() : '';
      const greetingMessage = typeof req.body?.greetingMessage === 'string' ? req.body.greetingMessage.trim() : '';
      const senderGroup = typeof req.body?.senderGroup === 'string' ? req.body.senderGroup.trim() : '';
      const recipientGroup = typeof req.body?.recipientGroup === 'string' ? req.body.recipientGroup.trim() : '';

      if (!sessionToken || !accessCodeId || !senderName || !recipientName || !greetingMessage) {
        return res.status(400).json({ error: 'Sender name, recipient name, greeting message, and session token are required.' });
      }

      const maxLen = Math.max(50, Math.min(2000, parseInt(getSettingValue('max_message_length', '500'), 10) || 500));
      if (greetingMessage.length > maxLen) {
        return res.status(400).json({ error: `Greeting message must not exceed ${maxLen} characters.` });
      }
      if (senderName.length > 120 || recipientName.length > 120) {
        return res.status(400).json({ error: 'Sender and recipient names must not exceed 120 characters.' });
      }

      const sessionTokenHash = crypto.createHash('sha256').update(sessionToken).digest('hex');

      const submitTx = db.transaction(() => {
        const nowMs = Date.now();
        const now = new Date(nowMs).toISOString();

        const session = db.prepare(`
          SELECT * FROM redemption_sessions
          WHERE access_code_id = ? AND secure_session_token_hash = ? AND consumed_at IS NULL AND invalidated_at IS NULL
        `).get(accessCodeId, sessionTokenHash) as any;

        if (!session) {
          throw new ValidationError('Invalid or expired redemption session. Please verify your access code again.');
        }

        if (isCodeExpired(session.expires_at, nowMs)) {
          throw new ValidationError('Redemption session has expired. Please verify your access code again.');
        }

        const accessCode = db.prepare('SELECT * FROM access_codes WHERE id = ?').get(accessCodeId) as any;
        if (!accessCode) {
          throw new ValidationError('Access code not found.');
        }
        if (accessCode.status === 'revoked') {
          throw new ValidationError('This access code has been revoked and cannot be redeemed.');
        }
        if (accessCode.status === 'expired' || isCodeExpired(accessCode.expires_at, nowMs)) {
          throw new ValidationError('This access code has expired and cannot be redeemed.');
        }
        if (accessCode.status === 'redeemed') {
          throw new ConflictError('This access code has already been redeemed.');
        }

        // Atomic conditional state transition to guarantee single-use redemption under concurrency
        const codeUpdate = db.prepare(`
          UPDATE access_codes
          SET status = 'redeemed', redeemed_at = ?, updated_at = ?
          WHERE id = ?
            AND status IN ('generated', 'issued')
            AND expires_at IS NOT NULL
            AND TRIM(expires_at) != ''
            AND expires_at > ?
        `).run(now, now, accessCodeId, now);

        if (codeUpdate.changes !== 1) {
          throw new ConflictError('This access code has already been used or is no longer active.');
        }

        const sessionUpdate = db.prepare(`
          UPDATE redemption_sessions
          SET consumed_at = ?
          WHERE id = ? AND consumed_at IS NULL AND invalidated_at IS NULL
        `).run(now, session.id);

        if (sessionUpdate.changes !== 1) {
          throw new ConflictError('This redemption session has already been used.');
        }

        const greetingId = crypto.randomUUID();
        db.prepare(`
          INSERT INTO greetings (
            id, sender_name, recipient_name, greeting_message,
            sender_group, recipient_group, access_code_id, package_id,
            status, submitted_at, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)
        `).run(
          greetingId,
          senderName,
          recipientName,
          greetingMessage,
          senderGroup || null,
          recipientGroup || null,
          accessCodeId,
          accessCode.package_id || null,
          now,
          now
        );

        logActivity(null, senderName, 'GREETING_SUBMITTED', 'greeting', greetingId, {
          recipient: recipientName,
          code_hint: accessCode.code_prefix_hint,
        });

        return greetingId;
      });

      const greetingId = submitTx.immediate();
      res.json({ success: true, greetingId, message: 'Your greeting has been successfully submitted!' });
    } catch (err: any) {
      const status = err?.statusCode === 409 ? 409 : err?.statusCode === 400 ? 400 : 400;
      if (err?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(409).json({ error: 'This access code has already been redeemed.' });
      }
      res.status(status).json({ error: err.message || 'Failed to submit greeting' });
    }
  });

  // ==========================================
  // Admin Authentication
  // ==========================================

  app.post('/api/admin/login', adminLoginRateLimiter, (req, res) => {
    try {
      const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!rawEmail.trim() || !password) {
        return res.status(400).json({ error: 'Email and password are required' });
      }

      const cleanEmail = rawEmail.toLowerCase().trim();
      if (!isValidEmail(cleanEmail)) {
        return res.status(400).json({ error: 'Please enter a valid email address' });
      }

      const admin = db
        .prepare('SELECT * FROM admin_users WHERE LOWER(TRIM(email)) = ? AND is_active = 1')
        .get(cleanEmail) as any;

      if (!admin || !verifyPassword(password, admin.password_hash)) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      // Transparent upgrade from legacy unsalted SHA-256 to salted scrypt
      if (!admin.password_hash.includes('$')) {
        db.prepare('UPDATE admin_users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
          hashPassword(password),
          new Date().toISOString(),
          admin.id
        );
      }

      const token = crypto.randomBytes(32).toString('hex');
      const expiresAt = Date.now() + 8 * 60 * 60 * 1000;
      activeSessions.set(token, { adminId: admin.id, expiresAt });

      logActivity(admin.id, admin.full_name, 'ADMIN_LOGIN', 'admin_user', admin.id, { email: admin.email });

      res.json({
        success: true,
        token,
        admin: {
          id: admin.id,
          email: admin.email,
          full_name: admin.full_name,
          role: admin.role,
          permissions: sanitizePermissions(admin.permissions, admin.role),
        },
      });
    } catch (err) {
      console.error('Admin login error:', err);
      res.status(500).json({ error: 'Unable to complete sign in. Please try again.' });
    }
  });

  app.post('/api/admin/logout', (req, res) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7).trim();
      const session = activeSessions.get(token);
      if (session) {
        logActivity(session.adminId, null, 'ADMIN_LOGOUT', 'admin_user', session.adminId, {});
        activeSessions.delete(token);
      }
    }
    res.json({ success: true });
  });

  app.get('/api/admin/me', requireAdmin, (req: AuthenticatedRequest, res) => {
    res.json({ admin: req.admin });
  });

  // ==========================================
  // Admin Dashboard & Operations (Authenticated)
  // ==========================================

  app.get('/api/admin/stats', requireAdmin, (req, res) => {
    try {
      syncExpiredCodes();

      const codesTotal = db.prepare('SELECT COUNT(*) as count FROM access_codes').get() as any;
      const codesGenerated = db.prepare("SELECT COUNT(*) as count FROM access_codes WHERE status = 'generated'").get() as any;
      const codesIssued = db.prepare("SELECT COUNT(*) as count FROM access_codes WHERE status = 'issued'").get() as any;
      const codesRedeemed = db.prepare("SELECT COUNT(*) as count FROM access_codes WHERE status = 'redeemed'").get() as any;
      const codesExpired = db.prepare("SELECT COUNT(*) as count FROM access_codes WHERE status = 'expired'").get() as any;
      const codesRevoked = db.prepare("SELECT COUNT(*) as count FROM access_codes WHERE status = 'revoked'").get() as any;

      const greetingsTotal = db.prepare('SELECT COUNT(*) as count FROM greetings').get() as any;
      const greetingsNew = db.prepare("SELECT COUNT(*) as count FROM greetings WHERE status = 'new'").get() as any;
      const greetingsReviewed = db.prepare("SELECT COUNT(*) as count FROM greetings WHERE status = 'reviewed'").get() as any;
      const greetingsApproved = db.prepare("SELECT COUNT(*) as count FROM greetings WHERE status = 'approved'").get() as any;
      const greetingsProcessed = db.prepare("SELECT COUNT(*) as count FROM greetings WHERE status = 'processed'").get() as any;

      res.json({
        codes: {
          total_count: codesTotal.count || 0,
          unused_count: (codesGenerated.count || 0) + (codesIssued.count || 0),
          generated_count: codesGenerated.count || 0,
          issued_count: codesIssued.count || 0,
          redeemed_count: codesRedeemed.count || 0,
          expired_count: codesExpired.count || 0,
          revoked_count: codesRevoked.count || 0,
        },
        greetings: {
          total_count: greetingsTotal.count || 0,
          new_count: greetingsNew.count || 0,
          reviewed_count: greetingsReviewed.count || 0,
          approved_count: greetingsApproved.count || 0,
          processed_count: greetingsProcessed.count || 0,
        },
      });
    } catch (err) {
      console.error('Error loading stats:', err);
      res.status(500).json({ error: 'Failed to load dashboard statistics' });
    }
  });

  // Card Templates / Packages (presentation-only, no payment/pricing logic)
  app.get('/api/admin/packages', requireAdmin, (req, res) => {
    try {
      const pkgs = db.prepare('SELECT id, name, description, features, submission_limit, status, created_at, updated_at FROM card_packages ORDER BY created_at DESC').all();
      const formatted = pkgs.map((p: any) => ({ ...p, features: JSON.parse(p.features || '[]') }));
      res.json(formatted);
    } catch (err) {
      console.error('Error fetching packages:', err);
      res.status(500).json({ error: 'Failed to load card templates' });
    }
  });

  app.post('/api/admin/packages', requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const features = Array.isArray(req.body?.features) ? req.body.features.filter((f: any) => typeof f === 'string' && f.trim()) : [];
      const submissionLimit = Math.max(1, parseInt(req.body?.submission_limit, 10) || 1);
      const status = req.body?.status === 'inactive' ? 'inactive' : 'active';

      if (!name || !description) {
        return res.status(400).json({ error: 'Template name and description are required' });
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO card_packages (id, name, description, price, features, submission_limit, status, created_at, updated_at)
        VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?)
      `).run(id, name, description, JSON.stringify(features), submissionLimit, status, now, now);

      logActivity(req.admin!.id, req.admin!.full_name, 'TEMPLATE_CREATED', 'card_package', id, { name });
      res.json({ success: true, id });
    } catch (err) {
      console.error('Error creating package:', err);
      res.status(500).json({ error: 'Failed to create card template' });
    }
  });

  app.put('/api/admin/packages/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const existing = db.prepare('SELECT id FROM card_packages WHERE id = ?').get(id);
      if (!existing) {
        return res.status(404).json({ error: 'Card template not found' });
      }

      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const features = Array.isArray(req.body?.features) ? req.body.features.filter((f: any) => typeof f === 'string' && f.trim()) : [];
      const submissionLimit = Math.max(1, parseInt(req.body?.submission_limit, 10) || 1);
      const status = req.body?.status === 'inactive' ? 'inactive' : 'active';

      if (!name || !description) {
        return res.status(400).json({ error: 'Template name and description are required' });
      }

      const now = new Date().toISOString();
      db.prepare(`
        UPDATE card_packages
        SET name = ?, description = ?, features = ?, submission_limit = ?, status = ?, updated_at = ?
        WHERE id = ?
      `).run(name, description, JSON.stringify(features), submissionLimit, status, now, id);

      logActivity(req.admin!.id, req.admin!.full_name, 'TEMPLATE_UPDATED', 'card_package', id, { name, status });
      res.json({ success: true });
    } catch (err) {
      console.error('Error updating package:', err);
      res.status(500).json({ error: 'Failed to update card template' });
    }
  });

  // Direct Access Codes Management (Super Admin & Media Admin)
  app.get('/api/admin/access-codes', requireAdmin, (req, res) => {
    try {
      syncExpiredCodes();

      const codes = db.prepare(`
        SELECT
          ac.id, ac.package_id, ac.customer_name, ac.code_prefix_hint,
          ac.status, ac.generated_by, ac.generated_at, ac.issued_at,
          ac.expires_at, ac.redeemed_at, ac.revoked_at, ac.created_at, ac.updated_at,
          cp.name as package_name,
          g.id as greeting_id
        FROM access_codes ac
        LEFT JOIN card_packages cp ON ac.package_id = cp.id
        LEFT JOIN greetings g ON g.access_code_id = ac.id
        ORDER BY ac.created_at DESC
      `).all();
      const nowMs = Date.now();
      const enriched = codes.map((c: any) => ({
        ...c,
        is_expired: c.status === 'expired' || (c.status !== 'redeemed' && c.status !== 'revoked' && isCodeExpired(c.expires_at, nowMs)),
      }));
      res.json(enriched);
    } catch (err) {
      console.error('Error fetching access codes:', err);
      res.status(500).json({ error: 'Failed to load access codes' });
    }
  });

  app.post('/api/admin/access-codes/generate', requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const countRaw = parseInt(req.body?.count, 10);
      if (isNaN(countRaw) || countRaw < 1 || countRaw > 100) {
        return res.status(400).json({ error: 'Number of codes must be between 1 and 100.' });
      }

      const label = typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 120) : null;
      const packageIdRaw = typeof req.body?.package_id === 'string' ? req.body.package_id.trim() : '';
      let validPackageId: string | null = null;
      if (packageIdRaw) {
        const pkg = db.prepare('SELECT id FROM card_packages WHERE id = ?').get(packageIdRaw) as { id: string } | undefined;
        if (!pkg) {
          return res.status(400).json({ error: 'Selected card template does not exist.' });
        }
        validPackageId = pkg.id;
      }

      // Mandatory expiry date and time (backend-enforced, normalized to UTC ISO-8601)
      const expiryResult = parseAndValidateExpiry(req.body?.expires_at);
      if (!expiryResult.ok) {
        return res.status(400).json({ error: expiryResult.error });
      }
      const expiresAt = expiryResult.iso;

      const now = new Date().toISOString();
      const generatedRawCodes: string[] = [];
      const generatedItems: Array<{
        id: string;
        code: string;
        code_prefix_hint: string;
        status: string;
        generated_at: string;
        expires_at: string;
        customer_name: string | null;
      }> = [];

      const existsStmt = db.prepare('SELECT 1 FROM access_codes WHERE code_hash = ?');
      const insertStmt = db.prepare(`
        INSERT INTO access_codes (
          id, package_id, customer_name, code_hash, code_prefix_hint,
          status, generated_by, generated_at, expires_at, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, 'generated', ?, ?, ?, ?, ?)
      `);

      const generateTx = db.transaction(() => {
        for (let i = 0; i < countRaw; i++) {
          let rawCode = '';
          let part1 = '';
          let codeHash = '';
          let attempts = 0;
          do {
            part1 = generateRandomCodeSegment(4);
            const part2 = generateRandomCodeSegment(4);
            rawCode = `PMC26-${part1}-${part2}`;
            codeHash = hashCode(rawCode);
            attempts++;
            if (attempts > 20) {
              throw new Error('Unable to generate a unique access code. Please retry.');
            }
          } while (existsStmt.get(codeHash));

          const prefixHint = `PMC26-${part1}-****`;
          const codeId = crypto.randomUUID();

          insertStmt.run(
            codeId,
            validPackageId,
            label || null,
            codeHash,
            prefixHint,
            req.admin!.full_name,
            now,
            expiresAt,
            now,
            now
          );

          generatedRawCodes.push(rawCode);
          generatedItems.push({
            id: codeId,
            code: rawCode,
            code_prefix_hint: prefixHint,
            status: 'generated',
            generated_at: now,
            expires_at: expiresAt,
            customer_name: label || null,
          });
        }
      });

      generateTx.immediate();

      logActivity(req.admin!.id, req.admin!.full_name, 'CODES_GENERATED', 'access_code', null, {
        count: countRaw,
        label: label || undefined,
        expires_at: expiresAt || undefined,
      });

      res.json({ success: true, codes: generatedRawCodes, items: generatedItems });
    } catch (err: any) {
      console.error('Error generating access codes:', err);
      res.status(500).json({ error: err.message || 'Failed to generate access codes' });
    }
  });

  app.post('/api/admin/access-codes/:id/issue', requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      syncExpiredCodes();
      const { id } = req.params;
      const now = new Date().toISOString();
      const result = db
        .prepare("UPDATE access_codes SET status = 'issued', issued_at = ?, updated_at = ? WHERE id = ? AND status = 'generated'")
        .run(now, now, id);
      if (result.changes !== 1) {
        return res.status(400).json({ error: 'Only unused generated codes can be marked as issued.' });
      }
      logActivity(req.admin!.id, req.admin!.full_name, 'CODE_ISSUED', 'access_code', id, {});
      res.json({ success: true });
    } catch (err) {
      console.error('Error issuing code:', err);
      res.status(500).json({ error: 'Failed to mark code as issued' });
    }
  });

  app.post('/api/admin/access-codes/:id/revoke', requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      syncExpiredCodes();
      const { id } = req.params;
      const now = new Date().toISOString();
      const result = db
        .prepare("UPDATE access_codes SET status = 'revoked', revoked_at = ?, updated_at = ? WHERE id = ? AND status IN ('generated', 'issued')")
        .run(now, now, id);
      if (result.changes !== 1) {
        return res.status(400).json({ error: 'Only unused active codes can be revoked.' });
      }
      // Invalidate any open unconsumed redemption sessions for this revoked code
      db.prepare('UPDATE redemption_sessions SET invalidated_at = ? WHERE access_code_id = ? AND consumed_at IS NULL').run(now, id);

      logActivity(req.admin!.id, req.admin!.full_name, 'CODE_REVOKED', 'access_code', id, {});
      res.json({ success: true });
    } catch (err) {
      console.error('Error revoking code:', err);
      res.status(500).json({ error: 'Failed to revoke code' });
    }
  });

  // Greetings Inbox
  app.get('/api/admin/greetings', requireAdmin, (req, res) => {
    try {
      const greetings = db.prepare(`
        SELECT g.*, cp.name as package_name, ac.code_prefix_hint
        FROM greetings g
        LEFT JOIN card_packages cp ON g.package_id = cp.id
        LEFT JOIN access_codes ac ON g.access_code_id = ac.id
        ORDER BY g.submitted_at DESC
      `).all();
      res.json(greetings);
    } catch (err) {
      console.error('Error fetching greetings:', err);
      res.status(500).json({ error: 'Failed to load greetings inbox' });
    }
  });

  app.put('/api/admin/greetings/:id/status', requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const { status } = req.body;
      if (!['new', 'reviewed', 'approved', 'processed'].includes(status)) {
        return res.status(400).json({ error: 'Invalid greeting status' });
      }

      const now = new Date().toISOString();
      const result = db.prepare('UPDATE greetings SET status = ?, updated_at = ? WHERE id = ?').run(status, now, id);
      if (result.changes !== 1) {
        return res.status(404).json({ error: 'Greeting not found' });
      }

      logActivity(req.admin!.id, req.admin!.full_name, 'GREETING_STATUS_UPDATED', 'greeting', id, { status });
      res.json({ success: true });
    } catch (err) {
      console.error('Error updating greeting status:', err);
      res.status(500).json({ error: 'Failed to update greeting status' });
    }
  });

  // Settings & Page Editor (Both admins can edit operational/public settings; allowlisted keys only)
  app.get('/api/admin/settings', requireAdmin, (req, res) => {
    try {
      const settings = db
        .prepare('SELECT id, setting_key, setting_value, updated_by, updated_at FROM platform_settings')
        .all() as Array<{ setting_key: string }>;
      res.json(settings.filter((s) => ALLOWED_SETTINGS_KEYS.has(s.setting_key)));
    } catch (err) {
      console.error('Error loading admin settings:', err);
      res.status(500).json({ error: 'Failed to load settings' });
    }
  });

  app.put('/api/admin/settings', requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const items = req.body?.settings;
      if (!Array.isArray(items)) {
        return res.status(400).json({ error: 'Invalid settings payload' });
      }

      const updates: Array<{ key: string; value: string }> = [];
      for (const s of items) {
        const key = typeof s?.setting_key === 'string' ? s.setting_key.trim() : '';
        const value = typeof s?.setting_value === 'string' ? s.setting_value.trim() : String(s?.setting_value ?? '').trim();

        if (!ALLOWED_SETTINGS_KEYS.has(key)) {
          continue;
        }
        if (key === 'whatsapp_link' && value !== '' && !isValidHttpUrl(value)) {
          return res.status(400).json({ error: 'WhatsApp link must be a valid https:// or http:// URL.' });
        }
        if (key === 'support_email' && value !== '' && !isValidEmail(value)) {
          return res.status(400).json({ error: 'Support email must be a valid email address.' });
        }
        if (key === 'max_message_length') {
          const num = parseInt(value, 10);
          if (isNaN(num) || num < 50 || num > 2000) {
            return res.status(400).json({ error: 'Maximum message length must be between 50 and 2000 characters.' });
          }
          updates.push({ key, value: String(num) });
          continue;
        }
        if (key === 'greetings_enabled') {
          updates.push({ key, value: value === 'false' ? 'false' : 'true' });
          continue;
        }
        updates.push({ key, value });
      }

      const now = new Date().toISOString();
      const upsert = db.prepare(`
        INSERT INTO platform_settings (id, setting_key, setting_value, updated_by, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(setting_key) DO UPDATE SET
          setting_value = excluded.setting_value,
          updated_by = excluded.updated_by,
          updated_at = excluded.updated_at
      `);

      const tx = db.transaction(() => {
        for (const u of updates) {
          upsert.run(crypto.randomUUID(), u.key, u.value, req.admin!.full_name, now);
        }
      });
      tx();

      logActivity(req.admin!.id, req.admin!.full_name, 'SETTINGS_UPDATED', 'platform_settings', null, {
        keys: updates.map((u) => u.key),
      });
      res.json({ success: true });
    } catch (err) {
      console.error('Error saving settings:', err);
      res.status(500).json({ error: 'Failed to save platform settings' });
    }
  });

  // Activity Logs
  app.get('/api/admin/activity-logs', requireAdmin, (req, res) => {
    try {
      const logs = db.prepare('SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT 150').all();
      const formatted = logs.map((l: any) => ({ ...l, metadata: JSON.parse(l.metadata || '{}') }));
      res.json(formatted);
    } catch (err) {
      console.error('Error fetching activity logs:', err);
      res.status(500).json({ error: 'Failed to load activity logs' });
    }
  });

  // ==========================================
  // Super Admin Only Endpoints
  // ==========================================

  app.get('/api/admin/users', requireSuperAdmin, (req, res) => {
    try {
      const admins = db
        .prepare('SELECT id, email, full_name, role, permissions, is_active, created_at, updated_at FROM admin_users ORDER BY created_at ASC')
        .all();
      const formatted = admins.map((a: any) => ({
        ...a,
        permissions: sanitizePermissions(a.permissions, a.role),
      }));
      res.json(formatted);
    } catch (err) {
      console.error('Error listing admins:', err);
      res.status(500).json({ error: 'Failed to load administrators' });
    }
  });

  app.post('/api/admin/users', requireSuperAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const fullName = typeof req.body?.full_name === 'string' ? req.body.full_name.trim() : '';
      const role: 'super_admin' | 'admin' = req.body?.role === 'super_admin' ? 'super_admin' : 'admin';

      if (!rawEmail.trim() || !password || !fullName) {
        return res.status(400).json({ error: 'Email, password, and full name are required' });
      }
      if (password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters long' });
      }

      const cleanEmail = rawEmail.toLowerCase().trim();
      if (!isValidEmail(cleanEmail)) {
        return res.status(400).json({ error: 'Please enter a valid email address' });
      }

      const existing = db.prepare('SELECT id FROM admin_users WHERE LOWER(TRIM(email)) = ?').get(cleanEmail);
      if (existing) {
        return res.status(400).json({ error: 'An administrator with this email address already exists' });
      }

      const defaultPerms = role === 'super_admin' ? DEFAULT_SUPER_ADMIN_PERMISSIONS : DEFAULT_MEDIA_ADMIN_PERMISSIONS;
      const perms = sanitizePermissions(
        req.body?.permissions ? JSON.stringify(req.body.permissions) : JSON.stringify(defaultPerms),
        role
      );

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO admin_users (id, email, password_hash, full_name, role, permissions, is_active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
      `).run(id, cleanEmail, hashPassword(password), fullName, role, JSON.stringify(perms), now, now);

      logActivity(req.admin!.id, req.admin!.full_name, 'ADMIN_CREATED', 'admin_user', id, { email: cleanEmail, role });
      res.json({ success: true, id });
    } catch (err) {
      console.error('Error creating admin:', err);
      res.status(500).json({ error: 'Failed to create administrator' });
    }
  });

  app.put('/api/admin/users/:id', requireSuperAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const admin = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(id) as any;
      if (!admin) {
        return res.status(404).json({ error: 'Administrator not found' });
      }

      let cleanEmail = admin.email;
      if (typeof req.body?.email === 'string' && req.body.email.trim() !== '') {
        cleanEmail = req.body.email.toLowerCase().trim();
        if (!isValidEmail(cleanEmail)) {
          return res.status(400).json({ error: 'Please enter a valid email address' });
        }
        const existing = db
          .prepare('SELECT id FROM admin_users WHERE LOWER(TRIM(email)) = ? AND id != ?')
          .get(cleanEmail, id);
        if (existing) {
          return res.status(400).json({ error: 'Another administrator with this email address already exists' });
        }
      }

      const newFullName =
        typeof req.body?.full_name === 'string' && req.body.full_name.trim() !== ''
          ? req.body.full_name.trim()
          : admin.full_name;
      const newRole: 'super_admin' | 'admin' =
        req.body?.role === 'super_admin' || req.body?.role === 'admin' ? req.body.role : admin.role;
      const newIsActive = typeof req.body?.is_active === 'number' ? (req.body.is_active === 1 ? 1 : 0) : admin.is_active;

      if (admin.id === req.admin!.id && newIsActive === 0) {
        return res.status(400).json({ error: 'You cannot deactivate your own active Super Admin account.' });
      }

      const newPerms = JSON.stringify(sanitizePermissions(admin.permissions, newRole));
      const now = new Date().toISOString();

      if (typeof req.body?.password === 'string' && req.body.password.trim() !== '') {
        if (req.body.password.length < 6) {
          return res.status(400).json({ error: 'Password must be at least 6 characters long' });
        }
        db.prepare(`
          UPDATE admin_users
          SET email = ?, full_name = ?, role = ?, permissions = ?, is_active = ?, password_hash = ?, updated_at = ?
          WHERE id = ?
        `).run(cleanEmail, newFullName, newRole, newPerms, newIsActive, hashPassword(req.body.password), now, id);
        revokeAllSessionsForAdmin(id);
      } else {
        db.prepare(`
          UPDATE admin_users
          SET email = ?, full_name = ?, role = ?, permissions = ?, is_active = ?, updated_at = ?
          WHERE id = ?
        `).run(cleanEmail, newFullName, newRole, newPerms, newIsActive, now, id);
        if (newIsActive === 0) {
          revokeAllSessionsForAdmin(id);
        }
      }

      logActivity(req.admin!.id, req.admin!.full_name, 'ADMIN_UPDATED', 'admin_user', id, {
        email: cleanEmail,
        role: newRole,
        is_active: newIsActive,
      });
      res.json({ success: true });
    } catch (err) {
      console.error('Error updating admin:', err);
      res.status(500).json({ error: 'Failed to update administrator' });
    }
  });

  app.post('/api/admin/users/:id/reset-password', requireSuperAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const newPassword = typeof req.body?.new_password === 'string' ? req.body.new_password : '';
      if (newPassword.length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters long' });
      }

      const admin = db.prepare('SELECT id, email FROM admin_users WHERE id = ?').get(id) as any;
      if (!admin) {
        return res.status(404).json({ error: 'Administrator not found' });
      }

      const now = new Date().toISOString();
      db.prepare('UPDATE admin_users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
        hashPassword(newPassword),
        now,
        id
      );
      revokeAllSessionsForAdmin(id);

      logActivity(req.admin!.id, req.admin!.full_name, 'ADMIN_PASSWORD_RESET', 'admin_user', id, { email: admin.email });
      res.json({ success: true, message: 'Password reset successfully' });
    } catch (err) {
      console.error('Error resetting admin password:', err);
      res.status(500).json({ error: 'Failed to reset password' });
    }
  });

  // Consistent WAL-safe Database Backup (Super Admin only)
  app.get('/api/admin/backup', requireSuperAdmin, async (req: AuthenticatedRequest, res) => {
    const tmpBackupPath = path.join(os.tmpdir(), `pmc26_backup_${crypto.randomUUID()}.db`);
    try {
      await db.backup(tmpBackupPath);
      const downloadName = `pmc26_backup_${new Date().toISOString().split('T')[0]}.db`;
      logActivity(req.admin!.id, req.admin!.full_name, 'DATABASE_BACKUP_DOWNLOADED', 'database', null, {});
      res.download(tmpBackupPath, downloadName, () => {
        fs.unlink(tmpBackupPath, () => {});
      });
    } catch (err) {
      fs.unlink(tmpBackupPath, () => {});
      console.error('Backup error:', err);
      res.status(500).json({ error: 'Failed to create database backup' });
    }
  });

  // Ensure unknown API routes always return JSON instead of HTML/plain text
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  return app;
}

async function startServer() {
  const app = createApiApp();

  // Vite integration in development / static serving in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const staticDir = fs.existsSync(path.resolve(__dirname, 'index.html'))
      ? __dirname
      : path.resolve(__dirname, 'dist');
    app.use(express.static(staticDir));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(staticDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => {
    console.log(`PMC’26 Digital Greetings Platform running on http://localhost:${port}`);
  });
}

const isDirectExecution =
  !process.env.VERCEL &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  process.on('SIGINT', () => {
    db.close();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    db.close();
    process.exit(0);
  });

  startServer();
}
