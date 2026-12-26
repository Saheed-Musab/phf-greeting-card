import Database from 'better-sqlite3';
import pg from 'pg';
import path from 'path';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const { Pool } = pg;

export type DbEngine = 'postgres' | 'sqlite';

export interface DbQueryResult {
  changes: number;
}

export interface DbClient {
  engine: DbEngine;
  query<T = any>(sql: string, params?: any[]): Promise<T[]>;
  queryOne<T = any>(sql: string, params?: any[]): Promise<T | null>;
  execute(sql: string, params?: any[]): Promise<DbQueryResult>;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function toPgSql(sql: string): string {
  let out = '';
  let paramIdx = 0;
  let inSingleQuote = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      if (inSingleQuote && sql[i + 1] === "'") {
        out += "''";
        i++;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      out += ch;
      continue;
    }
    if (ch === '?' && !inSingleQuote) {
      paramIdx++;
      out += `$${paramIdx}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function normalizeRow<T>(row: any): T {
  if (!row || typeof row !== 'object') return row;
  const normalized: Record<string, any> = {};
  for (const [k, v] of Object.entries(row)) {
    normalized[k] = v instanceof Date ? v.toISOString() : v;
  }
  return normalized as T;
}

function sanitizeConnectionString(raw: string | undefined): string {
  if (!raw) return '';
  let value = raw.trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1).trim();
  }
  return value;
}

export function getDbEngine(): DbEngine {
  return sanitizeConnectionString(process.env.DATABASE_URL) !== '' ? 'postgres' : 'sqlite';
}

export function getSafeConnectionMetadata(): {
  engine: DbEngine;
  isPoolerHost: boolean;
  port: string;
  isSupabaseDirectHost: boolean;
  hasPoolerUsernameFormat: boolean;
  hasBracketPlaceholder: boolean;
  isPasswordWrappedInBrackets: boolean;
  containsYourPasswordPlaceholder: boolean;
  hasEmptyPassword: boolean;
  hasMalformedPercentEncoding: boolean;
  startsWithPostgresProtocol: boolean;
  hasEnvVarPrefix: boolean;
  containsPoolerDomain: boolean;
  atSymbolCount: number;
  hasWhitespace: boolean;
  hasUnencodedDelimInCredentials: boolean;
  hasSquareBracketsAnywhere: boolean;
  hasQuoteCharsAnywhere: boolean;
  hasAngleBrackets: boolean;
  hasBackslash: boolean;
  hasValidHostPortFormat: boolean;
} {
  const engine = getDbEngine();
  if (engine !== 'postgres') {
    return {
      engine,
      isPoolerHost: false,
      port: '',
      isSupabaseDirectHost: false,
      hasPoolerUsernameFormat: false,
      hasBracketPlaceholder: false,
      isPasswordWrappedInBrackets: false,
      containsYourPasswordPlaceholder: false,
      hasEmptyPassword: false,
      hasMalformedPercentEncoding: false,
      startsWithPostgresProtocol: false,
      hasEnvVarPrefix: false,
      containsPoolerDomain: false,
      atSymbolCount: 0,
      hasWhitespace: false,
      hasUnencodedDelimInCredentials: false,
      hasSquareBracketsAnywhere: false,
      hasQuoteCharsAnywhere: false,
      hasAngleBrackets: false,
      hasBackslash: false,
      hasValidHostPortFormat: false,
    };
  }
  const raw = sanitizeConnectionString(process.env.DATABASE_URL);
  const withoutProto = raw.replace(/^postgres(ql)?:\/\//i, '');
  const atParts = withoutProto.split('@');
  const credsPart = atParts.length >= 2 ? atParts[0] : '';
  const hostPart = atParts.length >= 2 ? atParts[atParts.length - 1] : '';
  const commonHints = {
    startsWithPostgresProtocol: /^postgres(ql)?:\/\//i.test(raw),
    hasEnvVarPrefix: /^DATABASE_URL\s*=/i.test(raw),
    containsPoolerDomain: raw.toLowerCase().includes('pooler.supabase.com'),
    atSymbolCount: (raw.match(/@/g) || []).length,
    hasWhitespace: /\s/.test(raw),
    hasUnencodedDelimInCredentials: /[/?#]/.test(credsPart),
    hasSquareBracketsAnywhere: /[\[\]]/.test(raw),
    hasQuoteCharsAnywhere: /["']/.test(raw),
    hasAngleBrackets: /[<>]/.test(raw),
    hasBackslash: raw.includes('\\'),
    hasValidHostPortFormat: /^[a-z0-9.-]+:\d{2,5}(\/|\?|$)/i.test(hostPart),
  };
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    let decodedPassword = parsed.password || '';
    let hasMalformedPercentEncoding = false;
    try {
      decodedPassword = decodeURIComponent(parsed.password || '');
    } catch {
      hasMalformedPercentEncoding = true;
    }
    const isPasswordWrappedInBrackets =
      decodedPassword.startsWith('[') && decodedPassword.endsWith(']');
    const containsYourPasswordPlaceholder = decodedPassword
      .toUpperCase()
      .includes('YOUR-PASSWORD');
    return {
      engine,
      isPoolerHost: host.endsWith('pooler.supabase.com'),
      isSupabaseDirectHost: host.startsWith('db.') && host.endsWith('.supabase.co'),
      port: parsed.port || '5432',
      hasPoolerUsernameFormat: parsed.username.startsWith('postgres.'),
      hasBracketPlaceholder:
        parsed.password.includes('[') ||
        parsed.password.includes(']') ||
        decodedPassword.includes('[') ||
        decodedPassword.includes(']') ||
        containsYourPasswordPlaceholder,
      isPasswordWrappedInBrackets,
      containsYourPasswordPlaceholder,
      hasEmptyPassword: decodedPassword.length === 0,
      hasMalformedPercentEncoding,
      ...commonHints,
    };
  } catch {
    return {
      engine,
      isPoolerHost: false,
      port: 'invalid',
      isSupabaseDirectHost: false,
      hasPoolerUsernameFormat: false,
      hasBracketPlaceholder: false,
      isPasswordWrappedInBrackets: false,
      containsYourPasswordPlaceholder: false,
      hasEmptyPassword: false,
      hasMalformedPercentEncoding: false,
      ...commonHints,
    };
  }
}

export function isPersistentStorage(): boolean {
  const engine = getDbEngine();
  if (engine === 'postgres') return true;
  if (process.env.VERCEL) return false;
  return true;
}

export function scrubDbError(err: unknown): string {
  const msg = String((err as any)?.message || err || 'Unknown error');
  return msg
    .replace(/postgres(ql)?:\/\/\S+/gi, '[redacted-uri]')
    .replace(/password\s*=\s*\S+/gi, 'password=[redacted]');
}

export type PgSslConfig = false | { rejectUnauthorized: boolean; ca?: string };

export function normalizePemCertificates(raw: string): string | null {
  let normalized = raw.trim();
  if (
    (normalized.startsWith('"') && normalized.endsWith('"')) ||
    (normalized.startsWith("'") && normalized.endsWith("'"))
  ) {
    normalized = normalized.slice(1, -1).trim();
  }
  // Handle double-escaped (\\n), single-escaped (\n), and CRLF (\r\n)
  normalized = normalized
    .replace(/\\\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const extractBlocks = (text: string): string[] => {
    const matches = [...text.matchAll(/-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/g)];
    return matches.map((m) => {
      const body = m[1].replace(/\s+/g, '');
      const wrapped = body.match(/.{1,64}/g)?.join('\n') || body;
      return `-----BEGIN CERTIFICATE-----\n${wrapped}\n-----END CERTIFICATE-----`;
    });
  };

  if (normalized.includes('-----BEGIN CERTIFICATE-----')) {
    const blocks = extractBlocks(normalized);
    return blocks.length > 0 ? blocks.join('\n') : null;
  }

  try {
    const decoded = Buffer.from(normalized.replace(/\s+/g, ''), 'base64').toString('utf8').trim();
    if (decoded.includes('-----BEGIN CERTIFICATE-----')) {
      const blocks = extractBlocks(decoded);
      return blocks.length > 0 ? blocks.join('\n') : null;
    }
  } catch {
    return null;
  }
  return null;
}

function loadConfiguredCaCert(): string | undefined {
  const inlineCa = process.env.PG_SSL_CA?.trim();
  if (inlineCa) {
    const pem = normalizePemCertificates(inlineCa);
    if (!pem) {
      throw new Error('PG_SSL_CA is set but does not contain a valid PEM certificate (raw or base64).');
    }
    return pem;
  }

  const caPath = process.env.PG_SSL_CA_PATH?.trim();
  if (caPath) {
    if (!fs.existsSync(caPath)) {
      throw new Error('PG_SSL_CA_PATH is set but the referenced CA certificate file was not found.');
    }
    const content = fs.readFileSync(caPath, 'utf8').trim();
    const pem = normalizePemCertificates(content);
    if (!pem) {
      throw new Error('PG_SSL_CA_PATH file does not contain a valid PEM certificate.');
    }
    return pem;
  }

  return undefined;
}

export function resolveSslConfig(connectionString: string): PgSslConfig {
  if (process.env.PG_SSL === 'false') return false;
  const isLocal =
    connectionString.includes('localhost') ||
    connectionString.includes('127.0.0.1') ||
    connectionString.includes('sslmode=disable');
  if (isLocal && process.env.PG_SSL !== 'true') {
    return false;
  }

  const ca = loadConfiguredCaCert();
  if (ca) {
    // When a trusted CA certificate is configured, enforce full TLS verification by default.
    return {
      ca,
      rejectUnauthorized: process.env.PG_SSL_REJECT_UNAUTHORIZED !== 'false',
    };
  }

  return {
    rejectUnauthorized: process.env.PG_SSL_REJECT_UNAUTHORIZED === 'true',
  };
}

export function getSafeTlsStatus(): {
  sslEnabled: boolean;
  caConfigured: boolean;
  caValidX509: boolean;
  caSubject: string | null;
  rejectUnauthorized: boolean;
  caError: string | null;
} {
  if (getDbEngine() !== 'postgres') {
    return {
      sslEnabled: false,
      caConfigured: false,
      caValidX509: false,
      caSubject: null,
      rejectUnauthorized: false,
      caError: null,
    };
  }
  try {
    const ssl = resolveSslConfig(sanitizeConnectionString(process.env.DATABASE_URL));
    if (!ssl) {
      return {
        sslEnabled: false,
        caConfigured: false,
        caValidX509: false,
        caSubject: null,
        rejectUnauthorized: false,
        caError: null,
      };
    }
    let caValidX509 = false;
    let caSubject: string | null = null;
    let caParseError: string | null = null;
    if (ssl.ca) {
      try {
        const x509 = new crypto.X509Certificate(ssl.ca);
        caValidX509 = true;
        caSubject = x509.subject.replace(/\n/g, ', ');
      } catch (xErr: any) {
        caParseError = scrubDbError(xErr);
      }
    }
    return {
      sslEnabled: true,
      caConfigured: Boolean(ssl.ca),
      caValidX509,
      caSubject,
      rejectUnauthorized: ssl.rejectUnauthorized === true,
      caError: caParseError,
    };
  } catch (err: any) {
    return {
      sslEnabled: false,
      caConfigured: false,
      caValidX509: false,
      caSubject: null,
      rejectUnauthorized: false,
      caError: scrubDbError(err),
    };
  }
}

/**
 * `pg-connection-string` parses `sslmode`, `ssl`, `sslrootcert`, `sslcert`, `sslkey`,
 * and `uselibpqcompat` directly from `connectionString` and overwrites the explicit
 * `ssl` object passed to `new Pool({ connectionString, ssl })` — dropping custom `ca`
 * certificates AND replacing `rejectUnauthorized: false` with `{}` (strict system CAs,
 * causing `SELF_SIGNED_CERT_IN_CHAIN` against Supabase pooler certs on Vercel).
 */
export function preparePgConnectionString(rawUrl: string, sslConfig: PgSslConfig): string {
  if (!sslConfig || (!sslConfig.ca && sslConfig.rejectUnauthorized)) {
    return rawUrl;
  }
  try {
    const parsed = new URL(rawUrl);
    const conflictingParams = ['sslmode', 'ssl', 'sslrootcert', 'sslcert', 'sslkey', 'uselibpqcompat'];
    let changed = false;
    for (const key of conflictingParams) {
      if (parsed.searchParams.has(key)) {
        const val = parsed.searchParams.get(key)?.toLowerCase();
        if (key === 'sslmode' && val === 'disable' && !sslConfig.ca) {
          continue;
        }
        parsed.searchParams.delete(key);
        changed = true;
      }
    }
    return changed ? parsed.toString() : rawUrl;
  } catch {
    // Let pg / URL validation raise the original parse error without masking it
  }
  return rawUrl;
}

function resolveSqlitePath(): string {
  if (process.env.DATABASE_PATH) {
    return process.env.DATABASE_PATH;
  }

  const defaultPath = path.resolve(process.cwd(), 'pmc26_platform.db');
  if (process.env.VERCEL) {
    const tmpPath = path.join(os.tmpdir(), 'pmc26_platform.db');
    if (!fs.existsSync(tmpPath)) {
      const candidates = [
        defaultPath,
        path.resolve(__dirname, '..', 'pmc26_platform.db'),
        path.resolve(__dirname, 'pmc26_platform.db'),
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
      'WARNING: DATABASE_URL is not configured on Vercel. Running with temporary SQLite at /tmp/pmc26_platform.db. ' +
        'Configure DATABASE_URL with your Supabase PostgreSQL connection string for permanent storage.'
    );
    return tmpPath;
  }

  return defaultPath;
}

let pgPool: pg.Pool | null = null;
let sqliteDb: Database.Database | null = null;
let sqliteTxTail: Promise<void> = Promise.resolve();
let initPromise: Promise<void> | null = null;

function getPgPool(): pg.Pool {
  if (!pgPool) {
    const rawConnectionString = sanitizeConnectionString(process.env.DATABASE_URL);
    if (!rawConnectionString) {
      throw new Error('DATABASE_URL environment variable is required for PostgreSQL.');
    }
    const sslConfig = resolveSslConfig(rawConnectionString);
    const connectionString = preparePgConnectionString(rawConnectionString, sslConfig);
    const defaultMax = process.env.VERCEL ? '2' : '5';
    pgPool = new Pool({
      connectionString,
      ssl: sslConfig,
      max: Math.max(1, parseInt(process.env.PG_POOL_MAX || defaultMax, 10) || parseInt(defaultMax, 10)),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
    pgPool.on('error', (err) => {
      console.error('PostgreSQL idle client error:', (err as any)?.code || 'UNKNOWN', scrubDbError(err));
    });
  }
  return pgPool;
}

export function getSqliteDb(): Database.Database {
  if (!sqliteDb) {
    const dbPath = resolveSqlitePath();
    sqliteDb = new Database(dbPath);
    sqliteDb.pragma('journal_mode = WAL');
    sqliteDb.pragma('busy_timeout = 5000');
  }
  return sqliteDb;
}

function wrapSqliteClient(db: Database.Database): DbClient {
  return {
    engine: 'sqlite',
    async query<T = any>(sql: string, params: any[] = []): Promise<T[]> {
      return db.prepare(sql).all(...params) as T[];
    },
    async queryOne<T = any>(sql: string, params: any[] = []): Promise<T | null> {
      const row = db.prepare(sql).get(...params);
      return row === undefined ? null : (row as T);
    },
    async execute(sql: string, params: any[] = []): Promise<DbQueryResult> {
      const info = db.prepare(sql).run(...params);
      return { changes: info.changes };
    },
  };
}

function wrapPgClient(client: pg.Pool | pg.PoolClient): DbClient {
  return {
    engine: 'postgres',
    async query<T = any>(sql: string, params: any[] = []): Promise<T[]> {
      const result = await client.query(toPgSql(sql), params);
      return result.rows.map((r) => normalizeRow<T>(r));
    },
    async queryOne<T = any>(sql: string, params: any[] = []): Promise<T | null> {
      const result = await client.query(toPgSql(sql), params);
      return result.rows.length > 0 ? normalizeRow<T>(result.rows[0]) : null;
    },
    async execute(sql: string, params: any[] = []): Promise<DbQueryResult> {
      const result = await client.query(toPgSql(sql), params);
      return { changes: result.rowCount ?? 0 };
    },
  };
}

export async function dbQuery<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  if (getDbEngine() === 'postgres') {
    return wrapPgClient(getPgPool()).query<T>(sql, params);
  }
  return wrapSqliteClient(getSqliteDb()).query<T>(sql, params);
}

export async function dbQueryOne<T = any>(sql: string, params: any[] = []): Promise<T | null> {
  if (getDbEngine() === 'postgres') {
    return wrapPgClient(getPgPool()).queryOne<T>(sql, params);
  }
  return wrapSqliteClient(getSqliteDb()).queryOne<T>(sql, params);
}

export async function dbExecute(sql: string, params: any[] = []): Promise<DbQueryResult> {
  if (getDbEngine() === 'postgres') {
    return wrapPgClient(getPgPool()).execute(sql, params);
  }
  return wrapSqliteClient(getSqliteDb()).execute(sql, params);
}

export async function withTransaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
  if (getDbEngine() === 'postgres') {
    const client = await getPgPool().connect();
    try {
      await client.query('BEGIN');
      const result = await fn(wrapPgClient(client));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    } finally {
      client.release();
    }
  }

  // Serialize async SQLite transactions within the same process
  let release!: () => void;
  const previous = sqliteTxTail;
  sqliteTxTail = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;

  const db = getSqliteDb();
  try {
    db.exec('BEGIN IMMEDIATE');
    const result = await fn(wrapSqliteClient(db));
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    throw err;
  } finally {
    release();
  }
}

export const POSTGRES_SCHEMA_SQL = `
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

CREATE TABLE IF NOT EXISTS platform_settings (
  id TEXT PRIMARY KEY,
  setting_key TEXT UNIQUE NOT NULL,
  setting_value TEXT NOT NULL,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_admin_sessions_admin_id ON admin_sessions (admin_id);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires_at ON admin_sessions (expires_at);

CREATE TABLE IF NOT EXISTS rate_limit_buckets (
  bucket_key TEXT PRIMARY KEY,
  window_key TEXT NOT NULL,
  hit_count INTEGER NOT NULL,
  window_start TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_buckets_expires_at ON rate_limit_buckets (expires_at);
`;

export function ensureInitialized(initializer: () => Promise<void>): Promise<void> {
  if (!initPromise) {
    initPromise = initializer().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

export async function runPostgresSchema(): Promise<void> {
  const pool = getPgPool();
  await pool.query(POSTGRES_SCHEMA_SQL);
  // Best-effort RLS enablement for Supabase PostgREST hardening
  const tables = [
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
  for (const t of tables) {
    try {
      await pool.query(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`);
    } catch {
      // Ignore if database role does not own table or RLS is unsupported
    }
  }
}

export async function backupSqliteToFile(destPath: string): Promise<void> {
  await getSqliteDb().backup(destPath);
}

export async function closeDatabase(): Promise<void> {
  initPromise = null;
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
  if (sqliteDb) {
    sqliteDb.close();
    sqliteDb = null;
  }
}
