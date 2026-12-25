/**
 * Safe, non-destructive, idempotent migration script:
 * Copies existing records from SQLite (pmc26_platform.db) into Supabase PostgreSQL (DATABASE_URL).
 *
 * Usage:
 *   DATABASE_URL="postgres://..." npm run migrate:postgres
 *   DATABASE_URL="postgres://..." npm run migrate:postgres -- --source path/to/backup.db
 *
 * Guarantees:
 * - Never deletes or modifies the source SQLite database.
 * - Never overwrites existing PostgreSQL rows (uses ON CONFLICT DO NOTHING).
 * - Prints before/after row counts for verification.
 */
import 'dotenv/config';
import Database from 'better-sqlite3';
import pg from 'pg';
import fs from 'fs';
import path from 'path';
import { POSTGRES_SCHEMA_SQL } from '../server/db.js';

const { Pool } = pg;

interface TableConfig {
  name: string;
  columns: string[];
  conflictColumn: string;
}

const TABLES: TableConfig[] = [
  {
    name: 'admin_users',
    columns: ['id', 'email', 'password_hash', 'full_name', 'role', 'permissions', 'is_active', 'created_at', 'updated_at'],
    conflictColumn: 'id',
  },
  {
    name: 'card_packages',
    columns: ['id', 'name', 'description', 'price', 'features', 'submission_limit', 'status', 'created_at', 'updated_at'],
    conflictColumn: 'id',
  },
  {
    name: 'access_codes',
    columns: [
      'id',
      'package_id',
      'customer_name',
      'code_hash',
      'code_prefix_hint',
      'status',
      'generated_by',
      'generated_at',
      'issued_at',
      'expires_at',
      'redeemed_at',
      'revoked_at',
      'created_at',
      'updated_at',
    ],
    conflictColumn: 'id',
  },
  {
    name: 'greetings',
    columns: [
      'id',
      'sender_name',
      'recipient_name',
      'greeting_message',
      'sender_group',
      'recipient_group',
      'access_code_id',
      'package_id',
      'status',
      'submitted_at',
      'updated_at',
    ],
    conflictColumn: 'id',
  },
  {
    name: 'redemption_sessions',
    columns: ['id', 'access_code_id', 'secure_session_token_hash', 'created_at', 'expires_at', 'consumed_at', 'invalidated_at'],
    conflictColumn: 'id',
  },
  {
    name: 'platform_settings',
    columns: ['id', 'setting_key', 'setting_value', 'updated_by', 'updated_at'],
    conflictColumn: 'setting_key',
  },
  {
    name: 'activity_logs',
    columns: ['id', 'actor_id', 'actor_name', 'action', 'entity_type', 'entity_id', 'metadata', 'created_at'],
    conflictColumn: 'id',
  },
];

function parseSourcePath(): string {
  const idx = process.argv.indexOf('--source');
  if (idx !== -1 && process.argv[idx + 1]) {
    return path.resolve(process.argv[idx + 1]);
  }
  return path.resolve(process.env.DATABASE_PATH || 'pmc26_platform.db');
}

async function main() {
  const databaseUrl = (process.env.DATABASE_URL || '').trim();
  if (!databaseUrl) {
    console.error('ERROR: DATABASE_URL environment variable is required.');
    process.exit(1);
  }

  const sourcePath = parseSourcePath();
  if (!fs.existsSync(sourcePath)) {
    console.error(`ERROR: Source SQLite database not found at ${sourcePath}`);
    process.exit(1);
  }

  const isLocal = databaseUrl.includes('localhost') || databaseUrl.includes('127.0.0.1');
  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: isLocal && process.env.PG_SSL !== 'true' ? false : { rejectUnauthorized: process.env.PG_SSL_REJECT_UNAUTHORIZED === 'true' },
  });

  const sqlite = new Database(sourcePath, { readonly: true });

  try {
    console.log(`Source SQLite (read-only): ${sourcePath}`);
    console.log('Ensuring PostgreSQL schema exists...');
    await pool.query(POSTGRES_SCHEMA_SQL);

    const report: Array<{ table: string; sqliteCount: number; inserted: number; pgTotal: number }> = [];

    for (const table of TABLES) {
      const exists = sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(table.name);
      if (!exists) {
        report.push({ table: table.name, sqliteCount: 0, inserted: 0, pgTotal: 0 });
        continue;
      }

      const rows = sqlite.prepare(`SELECT ${table.columns.join(', ')} FROM ${table.name}`).all() as Record<string, any>[];
      let inserted = 0;

      const placeholders = table.columns.map((_, i) => `$${i + 1}`).join(', ');
      const insertSql = `
        INSERT INTO ${table.name} (${table.columns.join(', ')})
        VALUES (${placeholders})
        ON CONFLICT (${table.conflictColumn}) DO NOTHING
      `;

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        for (const row of rows) {
          // Skip legacy access codes with missing expires_at to satisfy NOT NULL constraint safely
          if (table.name === 'access_codes' && (!row.expires_at || String(row.expires_at).trim() === '')) {
            console.warn(`Skipping access_code id=${row.id} because expires_at is missing.`);
            continue;
          }
          const values = table.columns.map((col) => (row[col] === undefined ? null : row[col]));
          const result = await client.query(insertSql, values);
          inserted += result.rowCount ?? 0;
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }

      const pgCountRes = await pool.query(`SELECT COUNT(*)::int AS count FROM ${table.name}`);
      report.push({
        table: table.name,
        sqliteCount: rows.length,
        inserted,
        pgTotal: pgCountRes.rows[0].count,
      });
    }

    console.log('\nMigration Verification Summary:');
    console.table(report);
    console.log('Migration complete. Source SQLite database was not modified.');
  } finally {
    sqlite.close();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
