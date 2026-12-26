import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import {
  DbClient,
  backupSqliteToFile,
  closeDatabase,
  dbExecute,
  dbQuery,
  dbQueryOne,
  ensureInitialized,
  getDbEngine,
  getSafeConnectionMetadata,
  getSafeTlsStatus,
  getSqliteDb,
  isPersistentStorage,
  runPostgresSchema,
  scrubDbError,
  withTransaction,
} from './server/db.js';
import { PdfCardLayout, PdfGreetingRecord, generateGreetingsPdfBuffer } from './server/pdfGenerator.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface AdminSessionPayload {
  id: string;
  email: string;
  full_name: string;
  role: 'super_admin' | 'admin';
  permissions: Record<string, boolean>;
}

interface AuthenticatedRequest extends Request {
  admin?: AdminSessionPayload;
  sessionTokenHash?: string;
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
const SESSION_TTL_MS = Math.max(1, parseInt(process.env.SESSION_TTL_HOURS || '8', 10) || 8) * 60 * 60 * 1000;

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

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function hashCode(code: string): string {
  return sha256Hex(code.trim().toUpperCase());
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
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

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

function createPersistentRateLimiter(options: {
  namespace: string;
  windowMs: number;
  max: number;
  message: string;
}) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const rawIp = req.ip || req.socket.remoteAddress || 'unknown';
      const clientHash = sha256Hex(`${options.namespace}:${rawIp}`).slice(0, 32);
      const bucketKey = `${options.namespace}:${clientHash}`;
      const nowMs = Date.now();
      const windowStartMs = Math.floor(nowMs / options.windowMs) * options.windowMs;
      const windowEndMs = windowStartMs + options.windowMs;
      const windowKey = String(windowStartMs);
      const windowStartIso = new Date(windowStartMs).toISOString();
      const expiresAtIso = new Date(windowEndMs).toISOString();

      let hitCount = 1;
      if (getDbEngine() === 'postgres') {
        const row = await dbQueryOne<{ hit_count: number }>(
          `
          INSERT INTO rate_limit_buckets (bucket_key, window_key, hit_count, window_start, expires_at)
          VALUES (?, ?, 1, ?, ?)
          ON CONFLICT (bucket_key) DO UPDATE SET
            hit_count = CASE
              WHEN rate_limit_buckets.window_key = EXCLUDED.window_key THEN rate_limit_buckets.hit_count + 1
              ELSE 1
            END,
            window_key = EXCLUDED.window_key,
            window_start = CASE
              WHEN rate_limit_buckets.window_key = EXCLUDED.window_key THEN rate_limit_buckets.window_start
              ELSE EXCLUDED.window_start
            END,
            expires_at = EXCLUDED.expires_at
          RETURNING hit_count
          `,
          [bucketKey, windowKey, windowStartIso, expiresAtIso]
        );
        hitCount = Number(row?.hit_count || 1);
      } else {
        hitCount = await withTransaction(async (tx) => {
          const existing = await tx.queryOne<{ window_key: string; hit_count: number }>(
            'SELECT window_key, hit_count FROM rate_limit_buckets WHERE bucket_key = ?',
            [bucketKey]
          );
          if (existing && existing.window_key === windowKey) {
            const nextCount = Number(existing.hit_count) + 1;
            await tx.execute(
              'UPDATE rate_limit_buckets SET hit_count = ?, expires_at = ? WHERE bucket_key = ?',
              [nextCount, expiresAtIso, bucketKey]
            );
            return nextCount;
          }
          await tx.execute(
            `
            INSERT INTO rate_limit_buckets (bucket_key, window_key, hit_count, window_start, expires_at)
            VALUES (?, ?, 1, ?, ?)
            ON CONFLICT(bucket_key) DO UPDATE SET
              window_key = excluded.window_key,
              hit_count = 1,
              window_start = excluded.window_start,
              expires_at = excluded.expires_at
            `,
            [bucketKey, windowKey, windowStartIso, expiresAtIso]
          );
          return 1;
        });
      }

      // Opportunistic expired bucket cleanup (~2% of calls)
      if (Math.random() < 0.02) {
        dbExecute('DELETE FROM rate_limit_buckets WHERE expires_at < ?', [new Date(nowMs).toISOString()]).catch(() => {});
      }

      if (hitCount > options.max) {
        const retryAfterSec = Math.max(1, Math.ceil((windowEndMs - nowMs) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        return res.status(429).json({ error: options.message });
      }
      next();
    } catch (err) {
      console.error('Rate limiter storage error:', err);
      next();
    }
  };
}

function initializeSqliteSchemaAndMigrations() {
  const db = getSqliteDb();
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

    CREATE TABLE IF NOT EXISTS admin_sessions (
      token_hash TEXT PRIMARY KEY,
      admin_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      FOREIGN KEY (admin_id) REFERENCES admin_users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS rate_limit_buckets (
      bucket_key TEXT PRIMARY KEY,
      window_key TEXT NOT NULL,
      hit_count INTEGER NOT NULL,
      window_start TEXT NOT NULL,
      expires_at TEXT NOT NULL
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
    CREATE INDEX IF NOT EXISTS idx_admin_sessions_admin_id ON admin_sessions(admin_id);
    CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires_at ON admin_sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_rate_limit_buckets_expires_at ON rate_limit_buckets(expires_at);
  `);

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

  const paymentTable = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'payment_records'").get();
  if (paymentTable) {
    const paymentRowCount = db.prepare('SELECT COUNT(*) as count FROM payment_records').get() as { count: number };
    if (paymentRowCount.count === 0) {
      db.exec('DROP TABLE payment_records');
    }
  }

  db.pragma('foreign_keys = ON');
}

async function seedDefaultRecords() {
  const engine = getDbEngine();
  const now = new Date().toISOString();

  // Seed default administrator accounts only when missing (never overwrite existing passwords or emails)
  const superAdminExists = await dbQueryOne("SELECT id FROM admin_users WHERE role = 'super_admin' LIMIT 1");
  if (!superAdminExists) {
    const initialSuperPass = process.env.SUPER_ADMIN_INITIAL_PASSWORD || 'admin123';
    await dbExecute(
      `
      INSERT INTO admin_users (id, email, password_hash, full_name, role, permissions, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'super_admin', ?, 1, ?, ?)
      `,
      [
        crypto.randomUUID(),
        'admin@pmc26.org',
        hashPassword(initialSuperPass),
        'PMC Super Admin',
        JSON.stringify(DEFAULT_SUPER_ADMIN_PERMISSIONS),
        now,
        now,
      ]
    );
  }

  const mediaAdminExists = await dbQueryOne("SELECT id FROM admin_users WHERE role = 'admin' LIMIT 1");
  if (!mediaAdminExists) {
    const initialMediaPass = process.env.MEDIA_ADMIN_INITIAL_PASSWORD || 'media123';
    await dbExecute(
      `
      INSERT INTO admin_users (id, email, password_hash, full_name, role, permissions, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'admin', ?, 1, ?, ?)
      `,
      [
        crypto.randomUUID(),
        'musab@pmc26.org',
        hashPassword(initialMediaPass),
        'Mus’ab Saheed',
        JSON.stringify(DEFAULT_MEDIA_ADMIN_PERMISSIONS),
        now,
        now,
      ]
    );
  }

  // Strip obsolete payment permissions without altering passwords or emails
  const allAdmins = await dbQuery<{ id: string; role: 'super_admin' | 'admin'; permissions: string }>(
    'SELECT id, role, permissions FROM admin_users'
  );
  for (const admin of allAdmins) {
    const cleanedJson = JSON.stringify(sanitizePermissions(admin.permissions, admin.role));
    if (cleanedJson !== admin.permissions) {
      await dbExecute('UPDATE admin_users SET permissions = ?, updated_at = ? WHERE id = ?', [cleanedJson, now, admin.id]);
    }
  }

  // Remove obsolete payment & bank settings
  for (const key of OBSOLETE_SETTING_KEYS) {
    await dbExecute('DELETE FROM platform_settings WHERE setting_key = ?', [key]);
  }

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

  const insertSettingSql =
    engine === 'postgres'
      ? `
        INSERT INTO platform_settings (id, setting_key, setting_value, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT (setting_key) DO NOTHING
        `
      : `
        INSERT OR IGNORE INTO platform_settings (id, setting_key, setting_value, updated_at)
        VALUES (?, ?, ?, ?)
        `;

  for (const s of defaultSettings) {
    await dbExecute(insertSettingSql, [crypto.randomUUID(), s.key, s.value, now]);
  }

  const currentAnnouncement = await dbQueryOne<{ setting_value: string }>(
    "SELECT setting_value FROM platform_settings WHERE setting_key = 'announcement_banner'"
  );
  if (currentAnnouncement && /payment|bank|evidence|receipt|teller/i.test(currentAnnouncement.setting_value)) {
    await dbExecute("UPDATE platform_settings SET setting_value = ?, updated_at = ? WHERE setting_key = 'announcement_banner'", [
      'Welcome to PMC’26 Digital Greetings. For enquiries and support, reach our Media Handler on WhatsApp (+234 913 196 5021).',
      now,
    ]);
  }

  const currentWhatsapp = await dbQueryOne<{ setting_value: string }>(
    "SELECT setting_value FROM platform_settings WHERE setting_key = 'whatsapp_number'"
  );
  if (currentWhatsapp && /00000|PMC26/i.test(currentWhatsapp.setting_value)) {
    await dbExecute("UPDATE platform_settings SET setting_value = ?, updated_at = ? WHERE setting_key = 'whatsapp_number'", [
      '+234 913 196 5021',
      now,
    ]);
  }

  const packageCount = await dbQueryOne<{ count: number | string }>('SELECT COUNT(*) as count FROM card_packages');
  if (Number(packageCount?.count || 0) === 0) {
    const pkgs = [
      {
        id: crypto.randomUUID(),
        name: 'Classic Digital Greeting',
        description: 'Send a warm, personalised digital greeting card to a camper, friend, or mentor at PMC’26.',
        features: JSON.stringify([
          'Personalised Sender & Recipient Details',
          'Official PMC’26 Digital Card Design',
          'Direct Media Department Delivery',
        ]),
      },
      {
        id: crypto.randomUUID(),
        name: 'Family & Friends Tribute',
        description: 'Share heartfelt appreciation and encouragement with loved ones participating in PMC’26.',
        features: JSON.stringify([
          'Personalised Greeting Message',
          'Camp Group & Unit Attribution',
          'Official PMC’26 Digital Stamp',
        ]),
      },
      {
        id: crypto.randomUUID(),
        name: 'Special Commemorative Card',
        description: 'A distinguished keepsake greeting card template for mentors, guests, and camp leaders.',
        features: JSON.stringify([
          'Highlighted Commemorative Presentation',
          'Custom Message Preview Before Submit',
          'Print-Ready Media Formatting',
        ]),
      },
    ];

    for (const p of pkgs) {
      await dbExecute(
        `
        INSERT INTO card_packages (id, name, description, price, features, submission_limit, status, created_at, updated_at)
        VALUES (?, ?, ?, 0, ?, 1, 'active', ?, ?)
        `,
        [p.id, p.name, p.description, p.features, now, now]
      );
    }
  }
}

export async function initializeAndMigrateDatabase(): Promise<void> {
  return ensureInitialized(async () => {
    if (getDbEngine() === 'postgres') {
      await runPostgresSchema();
    } else {
      initializeSqliteSchemaAndMigrations();
    }
    await seedDefaultRecords();
  });
}

async function syncExpiredCodes(): Promise<void> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (getDbEngine() === 'postgres') {
    await dbExecute(
      `
      UPDATE access_codes
      SET status = 'expired', updated_at = ?
      WHERE status IN ('generated', 'issued')
        AND expires_at <= ?
      `,
      [nowIso, nowIso]
    );
    return;
  }

  // SQLite: handle empty/null or normalized UTC ISO past expiries + epoch-safe fallback
  await dbExecute(
    `
    UPDATE access_codes
    SET status = 'expired', updated_at = ?
    WHERE status IN ('generated', 'issued')
      AND (expires_at IS NULL OR TRIM(expires_at) = '' OR expires_at <= ?)
    `,
    [nowIso, nowIso]
  );

  const candidates = await dbQuery<{ id: string; expires_at: string | null }>(
    "SELECT id, expires_at FROM access_codes WHERE status IN ('generated', 'issued')"
  );
  for (const row of candidates) {
    if (isCodeExpired(row.expires_at, nowMs)) {
      await dbExecute(
        "UPDATE access_codes SET status = 'expired', updated_at = ? WHERE id = ? AND status IN ('generated', 'issued')",
        [nowIso, row.id]
      );
    }
  }
}

async function getSettingValue(key: string, fallback: string): Promise<string> {
  const row = await dbQueryOne<{ setting_value: string }>(
    'SELECT setting_value FROM platform_settings WHERE setting_key = ?',
    [key]
  );
  return row ? row.setting_value : fallback;
}

async function logActivity(
  actorId: string | null,
  actorName: string | null,
  action: string,
  entityType: string,
  entityId: string | null,
  metadata: object = {},
  tx?: DbClient
) {
  try {
    const sql = `
      INSERT INTO activity_logs (id, actor_id, actor_name, action, entity_type, entity_id, metadata, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `;
    const params = [
      crypto.randomUUID(),
      actorId,
      actorName || 'System',
      action,
      entityType,
      entityId,
      JSON.stringify(metadata),
      new Date().toISOString(),
    ];
    if (tx) {
      await tx.execute(sql, params);
    } else {
      await dbExecute(sql, params);
    }
  } catch (err) {
    console.error('Failed to log activity:', err);
  }
}

async function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }

    const token = authHeader.substring(7).trim();
    if (!token) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }

    const tokenHash = sha256Hex(token);
    const nowIso = new Date().toISOString();

    const session = await dbQueryOne<{
      admin_id: string;
      expires_at: string;
      revoked_at: string | null;
      id: string;
      email: string;
      full_name: string;
      role: 'super_admin' | 'admin';
      permissions: string;
      is_active: number;
    }>(
      `
      SELECT s.admin_id, s.expires_at, s.revoked_at,
             a.id, a.email, a.full_name, a.role, a.permissions, a.is_active
      FROM admin_sessions s
      INNER JOIN admin_users a ON a.id = s.admin_id
      WHERE s.token_hash = ?
      `,
      [tokenHash]
    );

    if (!session || session.revoked_at || Date.parse(session.expires_at) <= Date.now()) {
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }

    if (Number(session.is_active) !== 1) {
      await dbExecute('UPDATE admin_sessions SET revoked_at = ? WHERE token_hash = ?', [nowIso, tokenHash]);
      return res.status(401).json({ error: 'Account is inactive or unavailable. Please sign in again.' });
    }

    req.admin = {
      id: session.id,
      email: session.email,
      full_name: session.full_name,
      role: session.role,
      permissions: sanitizePermissions(session.permissions, session.role),
    };
    req.sessionTokenHash = tokenHash;
    next();
  } catch (err: any) {
    console.error('Authentication check error:', {
      engine: getDbEngine(),
      errorCode: err?.code || 'UNKNOWN',
      errorMessage: scrubDbError(err),
    });
    res.status(503).json({ error: 'Unable to verify authentication right now. Please try again.' });
  }
}

function requireSuperAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  requireAdmin(req, res, () => {
    if (!req.admin || req.admin.role !== 'super_admin') {
      return res.status(403).json({ error: 'Access denied. Super Admin privileges are required.' });
    }
    next();
  });
}

async function revokeAllSessionsForAdmin(adminId: string) {
  await dbExecute('UPDATE admin_sessions SET revoked_at = ? WHERE admin_id = ? AND revoked_at IS NULL', [
    new Date().toISOString(),
    adminId,
  ]);
}

interface GreetingQueryFilters {
  search?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  selectedIds?: string[];
}

function buildGreetingFilterClause(filters: GreetingQueryFilters): { whereSql: string; params: any[] } | { error: string } {
  const clauses: string[] = [];
  const params: any[] = [];

  if (filters.selectedIds && filters.selectedIds.length > 0) {
    const cleanIds = filters.selectedIds
      .filter((id) => typeof id === 'string' && id.trim().length > 0 && id.length <= 128)
      .slice(0, 1000);
    if (cleanIds.length === 0) {
      return { error: 'No valid greeting IDs were selected for export.' };
    }
    clauses.push(`g.id IN (${cleanIds.map(() => '?').join(', ')})`);
    params.push(...cleanIds);
  }

  if (filters.status && filters.status !== 'all') {
    if (!['new', 'reviewed', 'approved', 'processed'].includes(filters.status)) {
      return { error: 'Invalid greeting status filter.' };
    }
    clauses.push('g.status = ?');
    params.push(filters.status);
  }

  if (filters.dateFrom && filters.dateFrom.trim() !== '') {
    const df = filters.dateFrom.trim();
    if (!DATE_ONLY_RE.test(df)) {
      return { error: 'Start date must be in YYYY-MM-DD format.' };
    }
    clauses.push('g.submitted_at >= ?');
    params.push(`${df}T00:00:00.000Z`);
  }

  if (filters.dateTo && filters.dateTo.trim() !== '') {
    const dt = filters.dateTo.trim();
    if (!DATE_ONLY_RE.test(dt)) {
      return { error: 'End date must be in YYYY-MM-DD format.' };
    }
    clauses.push('g.submitted_at <= ?');
    params.push(`${dt}T23:59:59.999Z`);
  }

  if (filters.dateFrom && filters.dateTo && filters.dateFrom.trim() > filters.dateTo.trim()) {
    return { error: 'Start date cannot be later than end date.' };
  }

  if (filters.search && filters.search.trim() !== '') {
    const pattern = `%${filters.search.trim().toLowerCase()}%`;
    clauses.push(
      "(LOWER(g.sender_name) LIKE ? OR LOWER(g.recipient_name) LIKE ? OR LOWER(g.greeting_message) LIKE ? OR LOWER(COALESCE(ac.code_prefix_hint, '')) LIKE ?)"
    );
    params.push(pattern, pattern, pattern, pattern);
  }

  return {
    whereSql: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
    params,
  };
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  const verifyCodeRateLimiter = createPersistentRateLimiter({
    namespace: 'verify-code',
    windowMs: 5 * 60 * 1000,
    max: Math.max(1, parseInt(process.env.RATE_LIMIT_VERIFY_MAX || '20', 10) || 20),
    message: 'Too many access-code verification attempts. Please wait a few minutes and try again.',
  });

  const submitGreetingRateLimiter = createPersistentRateLimiter({
    namespace: 'submit-greeting',
    windowMs: 5 * 60 * 1000,
    max: Math.max(1, parseInt(process.env.RATE_LIMIT_SUBMIT_MAX || '20', 10) || 20),
    message: 'Too many greeting submission attempts. Please wait a few minutes and try again.',
  });

  const adminLoginRateLimiter = createPersistentRateLimiter({
    namespace: 'admin-login',
    windowMs: 5 * 60 * 1000,
    max: Math.max(1, parseInt(process.env.RATE_LIMIT_LOGIN_MAX || '15', 10) || 15),
    message: 'Too many sign-in attempts. Please wait a few minutes and try again.',
  });

  // Baseline security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });

  // Lazy database bootstrap for serverless cold starts (runs once per warm instance)
  app.use('/api', async (_req, res, next) => {
    try {
      await initializeAndMigrateDatabase();
      next();
    } catch (err: any) {
      const safeErrMsg = scrubDbError(err);
      const meta = getSafeConnectionMetadata();
      const errCode = err?.code || 'UNKNOWN';
      console.error('Database initialization error:', {
        engine: meta.engine,
        isPoolerHost: meta.isPoolerHost,
        port: meta.port,
        hasPoolerUsernameFormat: meta.hasPoolerUsernameFormat,
        isPasswordWrappedInBrackets: meta.isPasswordWrappedInBrackets,
        errorCode: errCode,
        errorMessage: safeErrMsg,
      });
      const isAuthFailure = errCode === '28P01';
      const isInvalidUrl = errCode === 'ERR_INVALID_URL' || meta.port === 'invalid';
      const isConnRefused = errCode === 'ECONNREFUSED' || errCode === 'ENETUNREACH' || errCode === 'EHOSTUNREACH';
      const isTlsError =
        errCode === 'SELF_SIGNED_CERT_IN_CHAIN' ||
        errCode === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' ||
        errCode === 'DEPTH_ZERO_SELF_SIGNED_CERT' ||
        errCode === 'CERT_HAS_EXPIRED';
      const message = isInvalidUrl
        ? meta.hasEnvVarPrefix
          ? 'DATABASE_URL secret value starts with "DATABASE_URL=". Remove the leading "DATABASE_URL=" prefix so the value starts directly with postgresql://.'
          : !meta.startsWithPostgresProtocol
            ? 'DATABASE_URL must be the full URI starting with postgresql:// (or postgres://), not just the password or hostname.'
            : meta.atSymbolCount > 1
              ? 'DATABASE_URL contains multiple "@" characters. URL-encode any "@" inside your password as %40.'
              : meta.hasUnencodedDelimInCredentials
                ? 'DATABASE_URL password contains an unencoded "/", "?", or "#" character, which breaks URI parsing. URL-encode "/" as %2F, "?" as %3F, and "#" as %23 (or reset your Supabase database password to letters and numbers only).'
                : meta.hasWhitespace
                  ? 'DATABASE_URL contains whitespace or a line break. Remove any spaces/newlines (or encode spaces as %20).'
                  : 'DATABASE_URL is not a valid PostgreSQL URI. Verify it follows postgresql://postgres.<project-ref>:<url-encoded-password>@<region>.pooler.supabase.com:6543/postgres.'
        : isTlsError
          ? 'Database TLS certificate verification failed (SELF_SIGNED_CERT_IN_CHAIN). Preferred fix: configure PG_SSL_CA with the Supabase root CA certificate (PEM or base64) and redeploy. This build also strips conflicting ?sslmode=require overrides from DATABASE_URL.'
          : isAuthFailure
            ? meta.hasBracketPlaceholder
              ? 'Database authentication failed because DATABASE_URL still contains square brackets ([ or ]) or the [YOUR-PASSWORD] placeholder. Replace the entire [YOUR-PASSWORD] segment with your actual Supabase database password (without brackets, URL-encoding special characters like @, #, ?, %).'
              : 'Database authentication failed for DATABASE_URL. Verify the database password (URL-encode special characters like @, #, ?) and Supabase pooler username (postgres.<project-ref>).'
            : isConnRefused
              ? 'Could not reach the PostgreSQL server (connection refused / IPv6 unreachable). In Supabase, switch DATABASE_URL from the direct db.*.supabase.co:5432 URI to the IPv4-compatible Transaction Pooler URI (port 6543) under Connect.'
              : 'Database service is currently unavailable. Please verify DATABASE_URL configuration and try again.';
      res.status(503).json({
        error: message,
        diagnostics: {
          ...meta,
          tls: getSafeTlsStatus(),
          errorCode: errCode,
          errorMessage: safeErrMsg,
        },
      });
    }
  });

  // ==========================================
  // Public API Routes
  // ==========================================

  app.get('/api/public/settings', async (_req, res) => {
    try {
      const settings = await dbQuery<{ setting_key: string; setting_value: string }>(
        'SELECT setting_key, setting_value FROM platform_settings'
      );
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

  app.post('/api/public/verify-code', verifyCodeRateLimiter, async (req, res) => {
    try {
      await syncExpiredCodes();

      if ((await getSettingValue('greetings_enabled', 'true')) === 'false') {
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
      const record = await dbQueryOne<any>('SELECT * FROM access_codes WHERE code_hash = ?', [codeHash]);

      if (!record) {
        return res.status(404).json({ error: 'The access code you entered is not valid. Please check it and try again.' });
      }

      if (record.status === 'revoked') {
        return res.status(400).json({ error: 'This access code is no longer active. Please contact the Media Department.' });
      }

      if (record.status === 'expired' || isCodeExpired(record.expires_at)) {
        if (record.status === 'generated' || record.status === 'issued') {
          await dbExecute(
            "UPDATE access_codes SET status = 'expired', updated_at = ? WHERE id = ? AND status IN ('generated', 'issued')",
            [new Date().toISOString(), record.id]
          );
        }
        return res.status(400).json({ error: 'This access code has expired. Please contact the PMC’26 Media Department for assistance.' });
      }

      if (record.status === 'redeemed') {
        return res.status(409).json({ error: 'This access code has already been used. Each access code can only be used once.' });
      }

      const existingGreeting = await dbQueryOne('SELECT id FROM greetings WHERE access_code_id = ?', [record.id]);
      if (existingGreeting) {
        return res.status(409).json({ error: 'This access code has already been used. Each access code can only be used once.' });
      }

      const sessionToken = crypto.randomBytes(32).toString('hex');
      const sessionTokenHash = sha256Hex(sessionToken);
      const sessionId = crypto.randomUUID();
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 30 * 60 * 1000).toISOString();

      await dbExecute(
        `
        INSERT INTO redemption_sessions (id, access_code_id, secure_session_token_hash, created_at, expires_at)
        VALUES (?, ?, ?, ?, ?)
        `,
        [sessionId, record.id, sessionTokenHash, now.toISOString(), expiresAt]
      );

      const pkg = record.package_id
        ? await dbQueryOne<{ id: string; name: string; description: string }>(
            'SELECT id, name, description FROM card_packages WHERE id = ?',
            [record.package_id]
          )
        : null;

      res.json({
        success: true,
        sessionToken,
        accessCodeId: record.id,
        customerName: '',
        expiresAt: record.expires_at,
        maxMessageLength: parseInt(await getSettingValue('max_message_length', '500'), 10) || 500,
        package: pkg ? { id: pkg.id, name: pkg.name, description: pkg.description } : null,
      });
    } catch (err) {
      console.error('Error verifying access code:', err);
      res.status(500).json({ error: 'Unable to verify access code right now. Please try again.' });
    }
  });

  app.post('/api/public/submit-greeting', submitGreetingRateLimiter, async (req, res) => {
    try {
      // Fail loudly on Vercel if permanent PostgreSQL storage is not configured
      if (process.env.VERCEL && !isPersistentStorage()) {
        return res.status(503).json({
          error:
            'Permanent database storage is not yet configured on this deployment. Please set DATABASE_URL in Vercel environment variables before submitting greetings.',
        });
      }

      await syncExpiredCodes();

      if ((await getSettingValue('greetings_enabled', 'true')) === 'false') {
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

      const maxLen = Math.max(50, Math.min(2000, parseInt(await getSettingValue('max_message_length', '500'), 10) || 500));
      if (greetingMessage.length > maxLen) {
        return res.status(400).json({ error: `Greeting message must not exceed ${maxLen} characters.` });
      }
      if (senderName.length > 120 || recipientName.length > 120) {
        return res.status(400).json({ error: 'Sender and recipient names must not exceed 120 characters.' });
      }

      const sessionTokenHash = sha256Hex(sessionToken);

      const greetingId = await withTransaction(async (tx) => {
        const nowMs = Date.now();
        const now = new Date(nowMs).toISOString();

        const session = await tx.queryOne<any>(
          `
          SELECT * FROM redemption_sessions
          WHERE access_code_id = ? AND secure_session_token_hash = ? AND consumed_at IS NULL AND invalidated_at IS NULL
          `,
          [accessCodeId, sessionTokenHash]
        );

        if (!session) {
          throw new ValidationError('Invalid or expired redemption session. Please verify your access code again.');
        }

        if (isCodeExpired(session.expires_at, nowMs)) {
          throw new ValidationError('Redemption session has expired. Please verify your access code again.');
        }

        // Lock row in PostgreSQL to eliminate any concurrent race window
        const selectCodeSql =
          tx.engine === 'postgres'
            ? 'SELECT * FROM access_codes WHERE id = ? FOR UPDATE'
            : 'SELECT * FROM access_codes WHERE id = ?';
        const accessCode = await tx.queryOne<any>(selectCodeSql, [accessCodeId]);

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

        const updateCodeSql =
          tx.engine === 'postgres'
            ? `
              UPDATE access_codes
              SET status = 'redeemed', redeemed_at = ?, updated_at = ?
              WHERE id = ?
                AND status IN ('generated', 'issued')
                AND expires_at > ?
              `
            : `
              UPDATE access_codes
              SET status = 'redeemed', redeemed_at = ?, updated_at = ?
              WHERE id = ?
                AND status IN ('generated', 'issued')
                AND expires_at IS NOT NULL
                AND TRIM(expires_at) != ''
                AND expires_at > ?
              `;

        const codeUpdate = await tx.execute(updateCodeSql, [now, now, accessCodeId, now]);
        if (codeUpdate.changes !== 1) {
          throw new ConflictError('This access code has already been used or is no longer active.');
        }

        const sessionUpdate = await tx.execute(
          `
          UPDATE redemption_sessions
          SET consumed_at = ?
          WHERE id = ? AND consumed_at IS NULL AND invalidated_at IS NULL
          `,
          [now, session.id]
        );
        if (sessionUpdate.changes !== 1) {
          throw new ConflictError('This redemption session has already been used.');
        }

        const newGreetingId = crypto.randomUUID();
        await tx.execute(
          `
          INSERT INTO greetings (
            id, sender_name, recipient_name, greeting_message,
            sender_group, recipient_group, access_code_id, package_id,
            status, submitted_at, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)
          `,
          [
            newGreetingId,
            senderName,
            recipientName,
            greetingMessage,
            senderGroup || null,
            recipientGroup || null,
            accessCodeId,
            accessCode.package_id || null,
            now,
            now,
          ]
        );

        await logActivity(
          null,
          senderName,
          'GREETING_SUBMITTED',
          'greeting',
          newGreetingId,
          { recipient: recipientName, code_hint: accessCode.code_prefix_hint },
          tx
        );

        return newGreetingId;
      });

      res.json({ success: true, greetingId, message: 'Your greeting has been successfully submitted!' });
    } catch (err: any) {
      if (err?.code === 'SQLITE_CONSTRAINT_UNIQUE' || err?.code === '23505') {
        return res.status(409).json({ error: 'This access code has already been redeemed.' });
      }
      const status = err?.statusCode === 409 ? 409 : err?.statusCode === 400 ? 400 : 500;
      if (status === 500) {
        console.error('Error submitting greeting:', err);
      }
      res.status(status).json({ error: err?.message || 'Failed to save greeting. Please try again.' });
    }
  });

  // ==========================================
  // Admin Authentication (Durable Sessions)
  // ==========================================

  app.post('/api/admin/login', adminLoginRateLimiter, async (req, res) => {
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

      const admin = await dbQueryOne<any>(
        'SELECT * FROM admin_users WHERE LOWER(TRIM(email)) = ? AND is_active = 1',
        [cleanEmail]
      );

      if (!admin || !verifyPassword(password, admin.password_hash)) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      // Transparent upgrade from legacy unsalted SHA-256 to salted scrypt
      if (!admin.password_hash.includes('$')) {
        await dbExecute('UPDATE admin_users SET password_hash = ?, updated_at = ? WHERE id = ?', [
          hashPassword(password),
          new Date().toISOString(),
          admin.id,
        ]);
      }

      const token = crypto.randomBytes(32).toString('hex');
      const tokenHash = sha256Hex(token);
      const now = new Date();
      const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();

      await dbExecute(
        `
        INSERT INTO admin_sessions (token_hash, admin_id, created_at, expires_at)
        VALUES (?, ?, ?, ?)
        `,
        [tokenHash, admin.id, now.toISOString(), expiresAt]
      );

      // Opportunistic expired session cleanup
      dbExecute('DELETE FROM admin_sessions WHERE expires_at < ? OR revoked_at IS NOT NULL', [
        new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString(),
      ]).catch(() => {});

      await logActivity(admin.id, admin.full_name, 'ADMIN_LOGIN', 'admin_user', admin.id, { email: admin.email });

      res.json({
        success: true,
        token,
        expiresAt,
        admin: {
          id: admin.id,
          email: admin.email,
          full_name: admin.full_name,
          role: admin.role,
          permissions: sanitizePermissions(admin.permissions, admin.role),
        },
      });
    } catch (err: any) {
      console.error('Admin login error:', {
        engine: getDbEngine(),
        errorCode: err?.code || 'UNKNOWN',
        errorMessage: scrubDbError(err),
      });
      res.status(500).json({ error: 'Unable to complete sign in. Please try again.' });
    }
  });

  app.post('/api/admin/logout', async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.substring(7).trim();
        if (token) {
          const tokenHash = sha256Hex(token);
          const session = await dbQueryOne<{ admin_id: string }>(
            'SELECT admin_id FROM admin_sessions WHERE token_hash = ? AND revoked_at IS NULL',
            [tokenHash]
          );
          if (session) {
            await dbExecute('UPDATE admin_sessions SET revoked_at = ? WHERE token_hash = ?', [
              new Date().toISOString(),
              tokenHash,
            ]);
            await logActivity(session.admin_id, null, 'ADMIN_LOGOUT', 'admin_user', session.admin_id, {});
          }
        }
      }
      res.json({ success: true });
    } catch (err) {
      console.error('Admin logout error:', err);
      res.json({ success: true });
    }
  });

  app.get('/api/admin/me', requireAdmin, (req: AuthenticatedRequest, res) => {
    res.json({
      admin: req.admin,
      storage: { engine: getDbEngine(), persistent: isPersistentStorage() },
    });
  });

  // ==========================================
  // Admin Dashboard & Operations (Authenticated)
  // ==========================================

  app.get('/api/admin/stats', requireAdmin, async (_req, res) => {
    try {
      await syncExpiredCodes();

      const codesTotal = await dbQueryOne<{ count: number | string }>('SELECT COUNT(*) as count FROM access_codes');
      const codesGenerated = await dbQueryOne<{ count: number | string }>("SELECT COUNT(*) as count FROM access_codes WHERE status = 'generated'");
      const codesIssued = await dbQueryOne<{ count: number | string }>("SELECT COUNT(*) as count FROM access_codes WHERE status = 'issued'");
      const codesRedeemed = await dbQueryOne<{ count: number | string }>("SELECT COUNT(*) as count FROM access_codes WHERE status = 'redeemed'");
      const codesExpired = await dbQueryOne<{ count: number | string }>("SELECT COUNT(*) as count FROM access_codes WHERE status = 'expired'");
      const codesRevoked = await dbQueryOne<{ count: number | string }>("SELECT COUNT(*) as count FROM access_codes WHERE status = 'revoked'");

      const greetingsTotal = await dbQueryOne<{ count: number | string }>('SELECT COUNT(*) as count FROM greetings');
      const greetingsNew = await dbQueryOne<{ count: number | string }>("SELECT COUNT(*) as count FROM greetings WHERE status = 'new'");
      const greetingsReviewed = await dbQueryOne<{ count: number | string }>("SELECT COUNT(*) as count FROM greetings WHERE status = 'reviewed'");
      const greetingsApproved = await dbQueryOne<{ count: number | string }>("SELECT COUNT(*) as count FROM greetings WHERE status = 'approved'");
      const greetingsProcessed = await dbQueryOne<{ count: number | string }>("SELECT COUNT(*) as count FROM greetings WHERE status = 'processed'");

      res.json({
        storage: {
          engine: getDbEngine(),
          persistent: isPersistentStorage(),
        },
        codes: {
          total_count: Number(codesTotal?.count || 0),
          unused_count: Number(codesGenerated?.count || 0) + Number(codesIssued?.count || 0),
          generated_count: Number(codesGenerated?.count || 0),
          issued_count: Number(codesIssued?.count || 0),
          redeemed_count: Number(codesRedeemed?.count || 0),
          expired_count: Number(codesExpired?.count || 0),
          revoked_count: Number(codesRevoked?.count || 0),
        },
        greetings: {
          total_count: Number(greetingsTotal?.count || 0),
          new_count: Number(greetingsNew?.count || 0),
          reviewed_count: Number(greetingsReviewed?.count || 0),
          approved_count: Number(greetingsApproved?.count || 0),
          processed_count: Number(greetingsProcessed?.count || 0),
        },
      });
    } catch (err) {
      console.error('Error loading stats:', err);
      res.status(500).json({ error: 'Failed to load dashboard statistics' });
    }
  });

  // Card Templates / Packages
  app.get('/api/admin/packages', requireAdmin, async (_req, res) => {
    try {
      const pkgs = await dbQuery<any>(
        'SELECT id, name, description, features, submission_limit, status, created_at, updated_at FROM card_packages ORDER BY created_at DESC'
      );
      const formatted = pkgs.map((p) => ({ ...p, features: JSON.parse(p.features || '[]') }));
      res.json(formatted);
    } catch (err) {
      console.error('Error fetching packages:', err);
      res.status(500).json({ error: 'Failed to load card templates' });
    }
  });

  app.post('/api/admin/packages', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const features = Array.isArray(req.body?.features)
        ? req.body.features.filter((f: any) => typeof f === 'string' && f.trim())
        : [];
      const submissionLimit = Math.max(1, parseInt(req.body?.submission_limit, 10) || 1);
      const status = req.body?.status === 'inactive' ? 'inactive' : 'active';

      if (!name || !description) {
        return res.status(400).json({ error: 'Template name and description are required' });
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      await dbExecute(
        `
        INSERT INTO card_packages (id, name, description, price, features, submission_limit, status, created_at, updated_at)
        VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?)
        `,
        [id, name, description, JSON.stringify(features), submissionLimit, status, now, now]
      );

      await logActivity(req.admin!.id, req.admin!.full_name, 'TEMPLATE_CREATED', 'card_package', id, { name });
      res.json({ success: true, id });
    } catch (err) {
      console.error('Error creating package:', err);
      res.status(500).json({ error: 'Failed to create card template' });
    }
  });

  app.put('/api/admin/packages/:id', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const existing = await dbQueryOne('SELECT id FROM card_packages WHERE id = ?', [id]);
      if (!existing) {
        return res.status(404).json({ error: 'Card template not found' });
      }

      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const features = Array.isArray(req.body?.features)
        ? req.body.features.filter((f: any) => typeof f === 'string' && f.trim())
        : [];
      const submissionLimit = Math.max(1, parseInt(req.body?.submission_limit, 10) || 1);
      const status = req.body?.status === 'inactive' ? 'inactive' : 'active';

      if (!name || !description) {
        return res.status(400).json({ error: 'Template name and description are required' });
      }

      const now = new Date().toISOString();
      await dbExecute(
        `
        UPDATE card_packages
        SET name = ?, description = ?, features = ?, submission_limit = ?, status = ?, updated_at = ?
        WHERE id = ?
        `,
        [name, description, JSON.stringify(features), submissionLimit, status, now, id]
      );

      await logActivity(req.admin!.id, req.admin!.full_name, 'TEMPLATE_UPDATED', 'card_package', id, { name, status });
      res.json({ success: true });
    } catch (err) {
      console.error('Error updating package:', err);
      res.status(500).json({ error: 'Failed to update card template' });
    }
  });

  // Direct Access Codes Management
  app.get('/api/admin/access-codes', requireAdmin, async (_req, res) => {
    try {
      await syncExpiredCodes();

      const codes = await dbQuery<any>(
        `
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
        `
      );
      const nowMs = Date.now();
      const enriched = codes.map((c) => ({
        ...c,
        is_expired: c.status === 'expired' || (c.status !== 'redeemed' && c.status !== 'revoked' && isCodeExpired(c.expires_at, nowMs)),
      }));
      res.json(enriched);
    } catch (err) {
      console.error('Error fetching access codes:', err);
      res.status(500).json({ error: 'Failed to load access codes' });
    }
  });

  app.post('/api/admin/access-codes/generate', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const countRaw = parseInt(req.body?.count, 10);
      if (isNaN(countRaw) || countRaw < 1 || countRaw > 100) {
        return res.status(400).json({ error: 'Number of codes must be between 1 and 100.' });
      }

      const label = typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 120) : null;
      const packageIdRaw = typeof req.body?.package_id === 'string' ? req.body.package_id.trim() : '';
      let validPackageId: string | null = null;
      if (packageIdRaw) {
        const pkg = await dbQueryOne<{ id: string }>('SELECT id FROM card_packages WHERE id = ?', [packageIdRaw]);
        if (!pkg) {
          return res.status(400).json({ error: 'Selected card template does not exist.' });
        }
        validPackageId = pkg.id;
      }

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

      await withTransaction(async (tx) => {
        for (let i = 0; i < countRaw; i++) {
          let rawCode = '';
          let part1 = '';
          let codeHash = '';
          let attempts = 0;
          while (true) {
            part1 = generateRandomCodeSegment(4);
            const part2 = generateRandomCodeSegment(4);
            rawCode = `PMC26-${part1}-${part2}`;
            codeHash = hashCode(rawCode);
            const exists = await tx.queryOne('SELECT 1 FROM access_codes WHERE code_hash = ?', [codeHash]);
            if (!exists) break;
            attempts++;
            if (attempts > 20) {
              throw new Error('Unable to generate a unique access code. Please retry.');
            }
          }

          const prefixHint = `PMC26-${part1}-****`;
          const codeId = crypto.randomUUID();

          await tx.execute(
            `
            INSERT INTO access_codes (
              id, package_id, customer_name, code_hash, code_prefix_hint,
              status, generated_by, generated_at, expires_at, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, 'generated', ?, ?, ?, ?, ?)
            `,
            [
              codeId,
              validPackageId,
              label || null,
              codeHash,
              prefixHint,
              req.admin!.full_name,
              now,
              expiresAt,
              now,
              now,
            ]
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

        await logActivity(
          req.admin!.id,
          req.admin!.full_name,
          'CODES_GENERATED',
          'access_code',
          null,
          { count: countRaw, label: label || undefined, expires_at: expiresAt || undefined },
          tx
        );
      });

      res.json({ success: true, codes: generatedRawCodes, items: generatedItems });
    } catch (err: any) {
      console.error('Error generating access codes:', err);
      res.status(500).json({ error: err.message || 'Failed to generate access codes' });
    }
  });

  app.post('/api/admin/access-codes/:id/issue', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      await syncExpiredCodes();
      const { id } = req.params;
      const now = new Date().toISOString();
      const result = await dbExecute(
        "UPDATE access_codes SET status = 'issued', issued_at = ?, updated_at = ? WHERE id = ? AND status = 'generated'",
        [now, now, id]
      );
      if (result.changes !== 1) {
        return res.status(400).json({ error: 'Only unused generated codes can be marked as issued.' });
      }
      await logActivity(req.admin!.id, req.admin!.full_name, 'CODE_ISSUED', 'access_code', id, {});
      res.json({ success: true });
    } catch (err) {
      console.error('Error issuing code:', err);
      res.status(500).json({ error: 'Failed to mark code as issued' });
    }
  });

  app.post('/api/admin/access-codes/:id/revoke', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      await syncExpiredCodes();
      const { id } = req.params;
      const now = new Date().toISOString();
      const result = await dbExecute(
        "UPDATE access_codes SET status = 'revoked', revoked_at = ?, updated_at = ? WHERE id = ? AND status IN ('generated', 'issued')",
        [now, now, id]
      );
      if (result.changes !== 1) {
        return res.status(400).json({ error: 'Only unused active codes can be revoked.' });
      }
      await dbExecute(
        'UPDATE redemption_sessions SET invalidated_at = ? WHERE access_code_id = ? AND consumed_at IS NULL',
        [now, id]
      );
      await logActivity(req.admin!.id, req.admin!.full_name, 'CODE_REVOKED', 'access_code', id, {});
      res.json({ success: true });
    } catch (err) {
      console.error('Error revoking code:', err);
      res.status(500).json({ error: 'Failed to revoke code' });
    }
  });

  // Greetings Inbox (Supports server-side search, status filter, date range & pagination;
  // returns legacy array when paginated=true is omitted so existing consumers stay compatible.)
  app.get('/api/admin/greetings', requireAdmin, async (req, res) => {
    try {
      const filters = buildGreetingFilterClause({
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
        dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
      });

      if ('error' in filters) {
        return res.status(400).json({ error: filters.error });
      }

      const paginated = req.query.paginated === 'true' || req.query.page !== undefined;
      if (!paginated) {
        const greetings = await dbQuery<any>(
          `
          SELECT g.*, cp.name as package_name, ac.code_prefix_hint
          FROM greetings g
          LEFT JOIN card_packages cp ON g.package_id = cp.id
          LEFT JOIN access_codes ac ON g.access_code_id = ac.id
          ${filters.whereSql}
          ORDER BY g.submitted_at DESC, g.id DESC
          `,
          filters.params
        );
        return res.json(greetings);
      }

      const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
      const pageSize = Math.max(1, Math.min(100, parseInt(String(req.query.pageSize || '20'), 10) || 20));
      const offset = (page - 1) * pageSize;

      const countRow = await dbQueryOne<{ count: number | string }>(
        `
        SELECT COUNT(*) as count
        FROM greetings g
        LEFT JOIN access_codes ac ON g.access_code_id = ac.id
        ${filters.whereSql}
        `,
        filters.params
      );
      const total = Number(countRow?.count || 0);
      const totalPages = Math.max(1, Math.ceil(total / pageSize));

      const items = await dbQuery<any>(
        `
        SELECT g.*, cp.name as package_name, ac.code_prefix_hint
        FROM greetings g
        LEFT JOIN card_packages cp ON g.package_id = cp.id
        LEFT JOIN access_codes ac ON g.access_code_id = ac.id
        ${filters.whereSql}
        ORDER BY g.submitted_at DESC, g.id DESC
        LIMIT ? OFFSET ?
        `,
        [...filters.params, pageSize, offset]
      );

      res.json({
        items,
        total,
        page,
        pageSize,
        totalPages,
        storage: {
          engine: getDbEngine(),
          persistent: isPersistentStorage(),
        },
      });
    } catch (err) {
      console.error('Error fetching greetings:', err);
      res.status(503).json({
        error: 'Unable to load greetings from the database. Please verify database connectivity and try again.',
      });
    }
  });

  app.put('/api/admin/greetings/:id/status', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const { status } = req.body;
      if (!['new', 'reviewed', 'approved', 'processed'].includes(status)) {
        return res.status(400).json({ error: 'Invalid greeting status' });
      }

      const now = new Date().toISOString();
      const result = await dbExecute('UPDATE greetings SET status = ?, updated_at = ? WHERE id = ?', [status, now, id]);
      if (result.changes !== 1) {
        return res.status(404).json({ error: 'Greeting not found' });
      }

      await logActivity(req.admin!.id, req.admin!.full_name, 'GREETING_STATUS_UPDATED', 'greeting', id, { status });
      res.json({ success: true });
    } catch (err) {
      console.error('Error updating greeting status:', err);
      res.status(500).json({ error: 'Failed to update greeting status' });
    }
  });

  // PDF Export Preview (returns exact persistent count & PDF page count)
  app.post('/api/admin/greetings/export-preview', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const canExport =
        req.admin!.role === 'super_admin' ||
        Boolean(req.admin!.permissions.export_reports) ||
        Boolean(req.admin!.permissions.manage_greetings);
      if (!canExport) {
        return res.status(403).json({ error: 'You do not have permission to export greetings.' });
      }

      const mode = req.body?.mode === 'selected' ? 'selected' : 'all';
      const layout: PdfCardLayout = Number(req.body?.layout) === 4 ? 4 : 2;
      const selectedIds = mode === 'selected' && Array.isArray(req.body?.selectedIds) ? req.body.selectedIds : undefined;

      if (mode === 'selected' && (!selectedIds || selectedIds.length === 0)) {
        return res.json({ totalCount: 0, pageCount: 0, layout });
      }

      const filters = buildGreetingFilterClause({
        search: typeof req.body?.search === 'string' ? req.body.search : undefined,
        status: typeof req.body?.status === 'string' ? req.body.status : undefined,
        dateFrom: typeof req.body?.dateFrom === 'string' ? req.body.dateFrom : undefined,
        dateTo: typeof req.body?.dateTo === 'string' ? req.body.dateTo : undefined,
        selectedIds,
      });

      if ('error' in filters) {
        return res.status(400).json({ error: filters.error });
      }

      const countRow = await dbQueryOne<{ count: number | string }>(
        `
        SELECT COUNT(*) as count
        FROM greetings g
        LEFT JOIN access_codes ac ON g.access_code_id = ac.id
        ${filters.whereSql}
        `,
        filters.params
      );
      const totalCount = Number(countRow?.count || 0);
      const pageCount = totalCount > 0 ? Math.ceil(totalCount / layout) : 0;

      res.json({ totalCount, pageCount, layout });
    } catch (err) {
      console.error('Error previewing PDF export:', err);
      res.status(500).json({ error: 'Failed to calculate PDF export preview.' });
    }
  });

  // PDF Export Download (batched persistent DB reads -> multi-page A4 greeting cards PDF)
  app.post('/api/admin/greetings/export-pdf', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const canExport =
        req.admin!.role === 'super_admin' ||
        Boolean(req.admin!.permissions.export_reports) ||
        Boolean(req.admin!.permissions.manage_greetings);
      if (!canExport) {
        return res.status(403).json({ error: 'You do not have permission to export greetings.' });
      }

      const mode = req.body?.mode === 'selected' ? 'selected' : 'all';
      const layout: PdfCardLayout = Number(req.body?.layout) === 4 ? 4 : 2;
      const selectedIds = mode === 'selected' && Array.isArray(req.body?.selectedIds) ? req.body.selectedIds : undefined;

      if (mode === 'selected' && (!selectedIds || selectedIds.length === 0)) {
        return res.status(400).json({ error: 'Please select at least one greeting to export.' });
      }

      const filters = buildGreetingFilterClause({
        search: typeof req.body?.search === 'string' ? req.body.search : undefined,
        status: typeof req.body?.status === 'string' ? req.body.status : undefined,
        dateFrom: typeof req.body?.dateFrom === 'string' ? req.body.dateFrom : undefined,
        dateTo: typeof req.body?.dateTo === 'string' ? req.body.dateTo : undefined,
        selectedIds,
      });

      if ('error' in filters) {
        return res.status(400).json({ error: filters.error });
      }

      // Fetch ALL matching greetings in controlled batches with stable ordering
      const BATCH_SIZE = 100;
      const allGreetings: PdfGreetingRecord[] = [];
      let offset = 0;
      while (true) {
        const batch = await dbQuery<PdfGreetingRecord>(
          `
          SELECT g.id, g.sender_name, g.recipient_name, g.greeting_message,
                 g.sender_group, g.recipient_group, g.submitted_at, g.status
          FROM greetings g
          LEFT JOIN access_codes ac ON g.access_code_id = ac.id
          ${filters.whereSql}
          ORDER BY g.submitted_at DESC, g.id DESC
          LIMIT ? OFFSET ?
          `,
          [...filters.params, BATCH_SIZE, offset]
        );
        if (batch.length === 0) break;
        allGreetings.push(...batch);
        if (batch.length < BATCH_SIZE) break;
        offset += BATCH_SIZE;
      }

      if (allGreetings.length === 0) {
        return res.status(400).json({ error: 'No matching greetings found to export.' });
      }

      const dateSlug = new Date().toISOString().split('T')[0];
      const filename =
        mode === 'selected'
          ? `PMC26_Selected_Greetings_${dateSlug}.pdf`
          : `PMC26_All_Greetings_${dateSlug}.pdf`;

      const pdfBuffer = await generateGreetingsPdfBuffer(allGreetings, {
        layout,
        title: mode === 'selected' ? "PMC'26 Selected Greetings" : "PMC'26 All Greetings",
        exportedAt: new Date().toISOString(),
      });

      await logActivity(req.admin!.id, req.admin!.full_name, 'GREETINGS_PDF_EXPORTED', 'greeting', null, {
        mode,
        layout,
        count: allGreetings.length,
        pages: Math.ceil(allGreetings.length / layout),
        filename,
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(pdfBuffer.length));
      res.setHeader('X-Exported-Count', String(allGreetings.length));
      res.setHeader('X-Exported-Pages', String(Math.ceil(allGreetings.length / layout)));
      res.end(pdfBuffer);
    } catch (err) {
      console.error('Error generating greetings PDF:', err);
      res.status(500).json({ error: 'Failed to generate greetings PDF. Please try again.' });
    }
  });

  // Settings & Page Editor
  app.get('/api/admin/settings', requireAdmin, async (_req, res) => {
    try {
      const settings = await dbQuery<{ setting_key: string }>(
        'SELECT id, setting_key, setting_value, updated_by, updated_at FROM platform_settings'
      );
      res.json(settings.filter((s) => ALLOWED_SETTINGS_KEYS.has(s.setting_key)));
    } catch (err) {
      console.error('Error loading admin settings:', err);
      res.status(500).json({ error: 'Failed to load settings' });
    }
  });

  app.put('/api/admin/settings', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const items = req.body?.settings;
      if (!Array.isArray(items)) {
        return res.status(400).json({ error: 'Invalid settings payload' });
      }

      const updates: Array<{ key: string; value: string }> = [];
      for (const s of items) {
        const key = typeof s?.setting_key === 'string' ? s.setting_key.trim() : '';
        const value = typeof s?.setting_value === 'string' ? s.setting_value.trim() : String(s?.setting_value ?? '').trim();

        if (!ALLOWED_SETTINGS_KEYS.has(key)) continue;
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
      await withTransaction(async (tx) => {
        for (const u of updates) {
          await tx.execute(
            `
            INSERT INTO platform_settings (id, setting_key, setting_value, updated_by, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(setting_key) DO UPDATE SET
              setting_value = excluded.setting_value,
              updated_by = excluded.updated_by,
              updated_at = excluded.updated_at
            `,
            [crypto.randomUUID(), u.key, u.value, req.admin!.full_name, now]
          );
        }
      });

      await logActivity(req.admin!.id, req.admin!.full_name, 'SETTINGS_UPDATED', 'platform_settings', null, {
        keys: updates.map((u) => u.key),
      });
      res.json({ success: true });
    } catch (err) {
      console.error('Error saving settings:', err);
      res.status(500).json({ error: 'Failed to save platform settings' });
    }
  });

  // Activity Logs
  app.get('/api/admin/activity-logs', requireAdmin, async (_req, res) => {
    try {
      const logs = await dbQuery<any>('SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT 150');
      const formatted = logs.map((l) => ({ ...l, metadata: JSON.parse(l.metadata || '{}') }));
      res.json(formatted);
    } catch (err) {
      console.error('Error fetching activity logs:', err);
      res.status(500).json({ error: 'Failed to load activity logs' });
    }
  });

  // ==========================================
  // Super Admin Only Endpoints
  // ==========================================

  app.get('/api/admin/users', requireSuperAdmin, async (_req, res) => {
    try {
      const admins = await dbQuery<any>(
        'SELECT id, email, full_name, role, permissions, is_active, created_at, updated_at FROM admin_users ORDER BY created_at ASC'
      );
      const formatted = admins.map((a) => ({
        ...a,
        permissions: sanitizePermissions(a.permissions, a.role),
      }));
      res.json(formatted);
    } catch (err) {
      console.error('Error listing admins:', err);
      res.status(500).json({ error: 'Failed to load administrators' });
    }
  });

  app.post('/api/admin/users', requireSuperAdmin, async (req: AuthenticatedRequest, res) => {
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

      const existing = await dbQueryOne('SELECT id FROM admin_users WHERE LOWER(TRIM(email)) = ?', [cleanEmail]);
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
      await dbExecute(
        `
        INSERT INTO admin_users (id, email, password_hash, full_name, role, permissions, is_active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
        `,
        [id, cleanEmail, hashPassword(password), fullName, role, JSON.stringify(perms), now, now]
      );

      await logActivity(req.admin!.id, req.admin!.full_name, 'ADMIN_CREATED', 'admin_user', id, { email: cleanEmail, role });
      res.json({ success: true, id });
    } catch (err) {
      console.error('Error creating admin:', err);
      res.status(500).json({ error: 'Failed to create administrator' });
    }
  });

  app.put('/api/admin/users/:id', requireSuperAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const admin = await dbQueryOne<any>('SELECT * FROM admin_users WHERE id = ?', [id]);
      if (!admin) {
        return res.status(404).json({ error: 'Administrator not found' });
      }

      let cleanEmail = admin.email;
      if (typeof req.body?.email === 'string' && req.body.email.trim() !== '') {
        cleanEmail = req.body.email.toLowerCase().trim();
        if (!isValidEmail(cleanEmail)) {
          return res.status(400).json({ error: 'Please enter a valid email address' });
        }
        const existing = await dbQueryOne('SELECT id FROM admin_users WHERE LOWER(TRIM(email)) = ? AND id != ?', [
          cleanEmail,
          id,
        ]);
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
        await dbExecute(
          `
          UPDATE admin_users
          SET email = ?, full_name = ?, role = ?, permissions = ?, is_active = ?, password_hash = ?, updated_at = ?
          WHERE id = ?
          `,
          [cleanEmail, newFullName, newRole, newPerms, newIsActive, hashPassword(req.body.password), now, id]
        );
        await revokeAllSessionsForAdmin(id);
      } else {
        await dbExecute(
          `
          UPDATE admin_users
          SET email = ?, full_name = ?, role = ?, permissions = ?, is_active = ?, updated_at = ?
          WHERE id = ?
          `,
          [cleanEmail, newFullName, newRole, newPerms, newIsActive, now, id]
        );
        if (newIsActive === 0) {
          await revokeAllSessionsForAdmin(id);
        }
      }

      await logActivity(req.admin!.id, req.admin!.full_name, 'ADMIN_UPDATED', 'admin_user', id, {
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

  app.post('/api/admin/users/:id/reset-password', requireSuperAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const newPassword = typeof req.body?.new_password === 'string' ? req.body.new_password : '';
      if (newPassword.length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters long' });
      }

      const admin = await dbQueryOne<{ id: string; email: string }>('SELECT id, email FROM admin_users WHERE id = ?', [id]);
      if (!admin) {
        return res.status(404).json({ error: 'Administrator not found' });
      }

      const now = new Date().toISOString();
      await dbExecute('UPDATE admin_users SET password_hash = ?, updated_at = ? WHERE id = ?', [
        hashPassword(newPassword),
        now,
        id,
      ]);
      await revokeAllSessionsForAdmin(id);

      await logActivity(req.admin!.id, req.admin!.full_name, 'ADMIN_PASSWORD_RESET', 'admin_user', id, { email: admin.email });
      res.json({ success: true, message: 'Password reset successfully' });
    } catch (err) {
      console.error('Error resetting admin password:', err);
      res.status(500).json({ error: 'Failed to reset password' });
    }
  });

  // Database Backup (Super Admin only — WAL-safe .db snapshot on SQLite, JSON archive on PostgreSQL)
  app.get('/api/admin/backup', requireSuperAdmin, async (req: AuthenticatedRequest, res) => {
    const dateSlug = new Date().toISOString().split('T')[0];

    if (getDbEngine() === 'postgres') {
      try {
        const snapshot = {
          exported_at: new Date().toISOString(),
          engine: 'postgres',
          admin_users: await dbQuery('SELECT id, email, full_name, role, permissions, is_active, created_at, updated_at FROM admin_users'),
          card_packages: await dbQuery('SELECT * FROM card_packages'),
          access_codes: await dbQuery(
            'SELECT id, package_id, customer_name, code_prefix_hint, status, generated_by, generated_at, issued_at, expires_at, redeemed_at, revoked_at, created_at, updated_at FROM access_codes'
          ),
          greetings: await dbQuery('SELECT * FROM greetings'),
          platform_settings: await dbQuery('SELECT * FROM platform_settings'),
          activity_logs: await dbQuery('SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT 1000'),
        };
        await logActivity(req.admin!.id, req.admin!.full_name, 'DATABASE_BACKUP_DOWNLOADED', 'database', null, {
          format: 'json',
        });
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Content-Disposition', `attachment; filename="pmc26_backup_${dateSlug}.json"`);
        return res.send(JSON.stringify(snapshot, null, 2));
      } catch (err) {
        console.error('PostgreSQL backup error:', err);
        return res.status(500).json({ error: 'Failed to export database snapshot' });
      }
    }

    const tmpBackupPath = path.join(os.tmpdir(), `pmc26_backup_${crypto.randomUUID()}.db`);
    try {
      await backupSqliteToFile(tmpBackupPath);
      const downloadName = `pmc26_backup_${dateSlug}.db`;
      await logActivity(req.admin!.id, req.admin!.full_name, 'DATABASE_BACKUP_DOWNLOADED', 'database', null, {
        format: 'sqlite',
      });
      res.download(tmpBackupPath, downloadName, () => {
        fs.unlink(tmpBackupPath, () => {});
      });
    } catch (err) {
      fs.unlink(tmpBackupPath, () => {});
      console.error('Backup error:', err);
      res.status(500).json({ error: 'Failed to create database backup' });
    }
  });

  // Database Health & Persistence Verification (Super Admin only — zero secrets exposed)
  app.get('/api/admin/db-health', requireSuperAdmin, async (_req: AuthenticatedRequest, res) => {
    const expectedTables = [
      'admin_users',
      'card_packages',
      'access_codes',
      'greetings',
      'redemption_sessions',
      'activity_logs',
      'platform_settings',
      'admin_sessions',
      'rate_limit_buckets',
    ];
    try {
      const meta = getSafeConnectionMetadata();
      const selectOne = await dbQueryOne<{ ok: number }>('SELECT 1 AS ok');
      let existingTables: string[] = [];
      if (meta.engine === 'postgres') {
        const rows = await dbQuery<{ table_name: string }>(
          `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`
        );
        existingTables = rows.map((r) => r.table_name);
      } else {
        const rows = await dbQuery<{ name: string }>(
          `SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`
        );
        existingTables = rows.map((r) => r.name);
      }
      const missingTables = expectedTables.filter((t) => !existingTables.includes(t));
      res.json({
        engine: meta.engine,
        isPoolerHost: meta.isPoolerHost,
        port: meta.port,
        hasPoolerUsernameFormat: meta.hasPoolerUsernameFormat,
        isSupabaseDirectHost: meta.isSupabaseDirectHost,
        tls: getSafeTlsStatus(),
        selectOneOk: Number(selectOne?.ok) === 1,
        expectedTables,
        existingTables: expectedTables.filter((t) => existingTables.includes(t)),
        missingTables,
        allTablesPresent: missingTables.length === 0,
      });
    } catch (err: any) {
      const safeErrMsg = String(err?.message || err || 'Unknown error').replace(/postgres(ql)?:\/\/\S+/gi, '[redacted]');
      res.status(503).json({
        error: safeErrMsg,
        errorCode: err?.code || 'UNKNOWN',
      });
    }
  });

  app.post('/api/admin/db-health/verify', requireSuperAdmin, async (req: AuthenticatedRequest, res) => {
    const tempCodeId = `verify-code-${crypto.randomUUID()}`;
    const tempGreetingId = `verify-greeting-${crypto.randomUUID()}`;
    const tempCodeHash = crypto.createHash('sha256').update(`verify-${crypto.randomUUID()}`).digest('hex');
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    const testSender = 'PG Verification Sender';
    const testRecipient = 'PG Verification Recipient';
    const testMessage = `Verification probe ${tempGreetingId}`;
    let inserted = false;
    let retrieved = false;
    let deleted = false;
    let retrievedMatches = false;

    try {
      await dbExecute(
        `
        INSERT INTO access_codes (id, package_id, customer_name, code_hash, code_prefix_hint, status, generated_by, generated_at, expires_at, redeemed_at, created_at, updated_at)
        VALUES (?, NULL, ?, ?, ?, 'redeemed', ?, ?, ?, ?, ?, ?)
        `,
        [tempCodeId, 'DB Health Check', tempCodeHash, 'VERIFY', req.admin!.id, now, expiresAt, now, now, now]
      );

      await dbExecute(
        `
        INSERT INTO greetings (id, sender_name, recipient_name, greeting_message, sender_group, recipient_group, access_code_id, package_id, status, submitted_at, updated_at)
        VALUES (?, ?, ?, ?, 'QA', 'QA', ?, NULL, 'new', ?, ?)
        `,
        [tempGreetingId, testSender, testRecipient, testMessage, tempCodeId, now, now]
      );
      inserted = true;

      const row = await dbQueryOne<{
        id: string;
        sender_name: string;
        recipient_name: string;
        greeting_message: string;
      }>('SELECT id, sender_name, recipient_name, greeting_message FROM greetings WHERE id = ?', [tempGreetingId]);

      if (row) {
        retrieved = true;
        retrievedMatches =
          row.id === tempGreetingId &&
          row.sender_name === testSender &&
          row.recipient_name === testRecipient &&
          row.greeting_message === testMessage;
      }

      const delG = await dbExecute('DELETE FROM greetings WHERE id = ?', [tempGreetingId]);
      const delC = await dbExecute('DELETE FROM access_codes WHERE id = ?', [tempCodeId]);
      const afterDelete = await dbQueryOne<{ id: string }>('SELECT id FROM greetings WHERE id = ?', [tempGreetingId]);
      deleted = delG.changes === 1 && delC.changes === 1 && afterDelete === null;

      return res.json({
        engine: getDbEngine(),
        inserted,
        retrieved,
        retrievedMatches,
        deleted,
      });
    } catch (err: any) {
      try {
        await dbExecute('DELETE FROM greetings WHERE id = ?', [tempGreetingId]);
        await dbExecute('DELETE FROM access_codes WHERE id = ?', [tempCodeId]);
      } catch {
        // best-effort cleanup on failure
      }
      const safeErrMsg = String(err?.message || err || 'Unknown error').replace(/postgres(ql)?:\/\/\S+/gi, '[redacted]');
      return res.status(500).json({
        error: safeErrMsg,
        errorCode: err?.code || 'UNKNOWN',
        inserted,
        retrieved,
        retrievedMatches,
        deleted,
      });
    }
  });

  // Ensure unknown API routes always return JSON instead of HTML/plain text
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  return app;
}

async function startServer() {
  try {
    await initializeAndMigrateDatabase();
  } catch (err: any) {
    console.error('Database initialization failed at startup (server will stay online and return 503 for /api until resolved):', err?.message || err);
    if (err?.code === '28P01') {
      console.error(
        'Hint: Verify your DATABASE_URL password is correct, URL-encode any special characters (@, #, ?, /), ' +
          'and use the Supabase pooler username format (postgres.<project-ref>) if connecting via the pooler host.'
      );
    } else if (err?.code === 'ECONNREFUSED' || err?.code === 'ENETUNREACH' || err?.code === 'EHOSTUNREACH') {
      console.error(
        'Hint: Supabase direct connections (db.<project-ref>.supabase.co:5432) use IPv6, which is often unreachable in serverless/container environments. ' +
          'Use the IPv4-compatible Transaction Pooler URI (port 6543) from Supabase Connect settings.'
      );
    }
  }
  const app = createApiApp();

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
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(staticDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => {
    console.log(`PMC’26 Digital Greetings Platform running on http://localhost:${port} (engine: ${getDbEngine()})`);
  });
}

const isDirectExecution =
  !process.env.VERCEL &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  process.on('SIGINT', async () => {
    await closeDatabase();
    process.exit(0);
  });
  process.on('SIGTERM', async () => {
    await closeDatabase();
    process.exit(0);
  });

  startServer().catch((err) => {
    console.error('Fatal server startup error:', err);
    process.exit(1);
  });
}
