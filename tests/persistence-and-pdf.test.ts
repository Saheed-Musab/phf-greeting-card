import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import zlib from 'node:zlib';
import { normalizePemCertificates, preparePgConnectionString, resolveSslConfig, scrubDbError, toPgSql } from '../server/db.js';
import { generateGreetingsPdfBuffer } from '../server/pdfGenerator.js';

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (addr && typeof addr === 'object') {
        const port = addr.port;
        srv.close(() => resolve(port));
      } else {
        srv.close(() => reject(new Error('Unable to allocate free port')));
      }
    });
  });
}

interface ServerHandle {
  proc: ChildProcess;
  baseUrl: string;
}

async function waitForHealth(baseUrl: string, timeoutMs = 15000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/public/settings`);
      if (res.ok) return;
    } catch {
      // Wait for boot
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for test server at ${baseUrl}`);
}

async function startServer(dbPath: string, port: number, extraEnv: Record<string, string> = {}): Promise<ServerHandle> {
  const baseUrl = `http://127.0.0.1:${port}`;
  const tsxBin = path.resolve(process.cwd(), 'node_modules', '.bin', 'tsx');
  const proc = spawn(tsxBin, ['server.ts'], {
    cwd: process.cwd(),
    detached: true,
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'production',
      DATABASE_PATH: dbPath,
      DATABASE_URL: '',
      RATE_LIMIT_VERIFY_MAX: '200',
      RATE_LIMIT_SUBMIT_MAX: '200',
      RATE_LIMIT_LOGIN_MAX: '200',
      ...extraEnv,
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  proc.stderr?.on('data', (d) => {
    stderr += d.toString();
  });
  try {
    await waitForHealth(baseUrl);
  } catch (err) {
    if (proc.pid) {
      try {
        process.kill(-proc.pid, 'SIGKILL');
      } catch {
        // ignore
      }
    }
    throw new Error(`${(err as Error).message}\n${stderr}`);
  }
  return { proc, baseUrl };
}

async function stopServer(handle: ServerHandle): Promise<void> {
  const pid = handle.proc.pid;
  if (!pid || handle.proc.exitCode !== null) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        // ignore
      }
      resolve();
    }, 2000);
    handle.proc.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      process.kill(-pid, 'SIGTERM');
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

function countPdfPages(pdfBuffer: Buffer): number {
  const raw = pdfBuffer.toString('latin1');
  const matches = raw.match(/\/Type\s*\/Page\b(?!s)/g);
  return matches ? matches.length : 0;
}

function extractPdfText(pdfBuffer: Buffer): string {
  const raw = pdfBuffer.toString('latin1');
  const parts: string[] = [];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamRegex.exec(raw)) !== null) {
    const chunk = Buffer.from(match[1], 'latin1');
    try {
      const inflated = zlib.inflateSync(chunk).toString('latin1');
      parts.push(inflated);
    } catch {
      parts.push(match[1]);
    }
  }
  return parts.join('\n');
}

function decodePdfHexOrLiteralStrings(streamText: string): string {
  // PDFKit encodes kerned text runs as [<hex> offset <hex> ...] TJ arrays
  const lines: string[] = [];
  const tjArrayRegex = /\[([^\]]*)\]\s*TJ/g;
  let arrMatch: RegExpExecArray | null;
  while ((arrMatch = tjArrayRegex.exec(streamText)) !== null) {
    const inner = arrMatch[1];
    let run = '';
    const tokenRegex = /<([0-9A-Fa-f]+)>|\(([^()]*)\)/g;
    let tok: RegExpExecArray | null;
    while ((tok = tokenRegex.exec(inner)) !== null) {
      if (tok[1] && tok[1].length % 2 === 0) {
        run += Buffer.from(tok[1], 'hex').toString('latin1');
      } else if (tok[2]) {
        run += tok[2];
      }
    }
    if (run) lines.push(run);
  }
  return lines.join('\n');
}

describe('PMC26 Persistent Storage, Durable Sessions & PDF Greeting Card Export', () => {
  let tmpDir: string;
  let dbPath: string;
  let server: ServerHandle;
  let superToken: string;
  let mediaToken: string;
  const submittedGreetingIds: string[] = [];

  const sampleGreetings = [
    {
      senderName: 'Amina Bello',
      senderGroup: 'Al-Fajr House',
      recipientName: 'Zainab Musa',
      recipientGroup: 'Camp Leadership',
      greetingMessage: 'BarakAllahu feekum for your inspiring mentorship during PMC 26!\nMay Allah reward you abundantly.',
    },
    {
      senderName: 'Yusuf Ibrahim',
      senderGroup: 'Parents Unit',
      recipientName: 'Fatima Yusuf',
      recipientGroup: 'Juniors Wing',
      greetingMessage: 'We are so proud of your dedication and kindness. Enjoy every memorable moment at camp!',
    },
    {
      senderName: 'Khadijah Sani',
      senderGroup: 'Media Crew',
      recipientName: 'Abdullahi Lawal',
      recipientGroup: 'Logistics Team',
      greetingMessage: 'JazakAllahu Khayran for keeping everything running smoothly from dawn till dusk.',
    },
    {
      senderName: 'Umar Farooq',
      senderGroup: 'Family & Friends',
      recipientName: 'Maryam Umar',
      recipientGroup: 'Seniors Wing',
      greetingMessage: 'Sending warm prayers, love, and encouragement to you and all your teammates this week.',
    },
    {
      senderName: 'Hauwa Ahmed',
      senderGroup: 'Alumni Network',
      recipientName: 'Ibrahim Garba',
      recipientGroup: 'Mentors Circle',
      greetingMessage: 'Thank you for being a steady guide and role model for the next generation.\n\nWarm regards always!',
    },
    {
      senderName: 'Salman Idris',
      senderGroup: 'Study Circle',
      recipientName: 'Halima Idris',
      recipientGroup: 'Juniors Wing',
      greetingMessage: 'May this camp strengthen your faith, friendships, and joy. Have a blessed PMC 26!',
    },
  ];

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pmc26-persist-pdf-'));
    dbPath = path.join(tmpDir, 'test.db');
    server = await startServer(dbPath, await getFreePort());

    const saRes = await fetch(`${server.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@pmc26.org', password: process.env.SUPER_ADMIN_INITIAL_PASSWORD || 'admin123' }),
    });
    assert.equal(saRes.status, 200);
    superToken = ((await saRes.json()) as any).token;

    const maRes = await fetch(`${server.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'musab@pmc26.org', password: process.env.MEDIA_ADMIN_INITIAL_PASSWORD || 'media123' }),
    });
    assert.equal(maRes.status, 200);
    mediaToken = ((await maRes.json()) as any).token;
  });

  after(async () => {
    await stopServer(server);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('toPgSql converts unquoted ? placeholders to $1..$N without corrupting quoted literals', () => {
    const sql = "SELECT * FROM t WHERE a = ? AND note = 'what?' AND b = ? AND esc = 'it''s?' AND c = ?";
    assert.equal(
      toPgSql(sql),
      "SELECT * FROM t WHERE a = $1 AND note = 'what?' AND b = $2 AND esc = 'it''s?' AND c = $3"
    );
  });

  it('submits 6 greetings and retrieves them with pagination, search, and filters', async () => {
    const futureExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const genRes = await fetch(`${server.baseUrl}/api/admin/access-codes/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({ count: sampleGreetings.length, label: 'PDF Test Batch', expires_at: futureExpiry }),
    });
    assert.equal(genRes.status, 200);
    const genBody = (await genRes.json()) as any;
    assert.equal(genBody.items.length, sampleGreetings.length);

    for (let i = 0; i < sampleGreetings.length; i++) {
      const verifyRes = await fetch(`${server.baseUrl}/api/public/verify-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: genBody.items[i].code }),
      });
      assert.equal(verifyRes.status, 200);
      const verifyBody = (await verifyRes.json()) as any;

      const submitRes = await fetch(`${server.baseUrl}/api/public/submit-greeting`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionToken: verifyBody.sessionToken,
          accessCodeId: verifyBody.accessCodeId,
          ...sampleGreetings[i],
        }),
      });
      assert.equal(submitRes.status, 200);
      const submitBody = (await submitRes.json()) as any;
      assert.ok(submitBody.greetingId);
      submittedGreetingIds.push(submitBody.greetingId);
    }

    // Paginated retrieval
    const page1Res = await fetch(`${server.baseUrl}/api/admin/greetings?paginated=true&page=1&pageSize=4`, {
      headers: { Authorization: `Bearer ${mediaToken}` },
    });
    assert.equal(page1Res.status, 200);
    const page1 = (await page1Res.json()) as any;
    assert.equal(page1.total, 6);
    assert.equal(page1.totalPages, 2);
    assert.equal(page1.items.length, 4);

    // Search by recipient
    const searchRes = await fetch(`${server.baseUrl}/api/admin/greetings?paginated=true&search=Zainab`, {
      headers: { Authorization: `Bearer ${superToken}` },
    });
    assert.equal(searchRes.status, 200);
    const searchBody = (await searchRes.json()) as any;
    assert.equal(searchBody.total, 1);
    assert.equal(searchBody.items[0].recipient_name, 'Zainab Musa');
  });

  it('persists submitted greetings AND durable admin sessions across a full server restart', async () => {
    await stopServer(server);
    server = await startServer(dbPath, await getFreePort());

    // Existing Bearer token must remain valid after restart (DB-backed admin_sessions)
    const meRes = await fetch(`${server.baseUrl}/api/admin/me`, {
      headers: { Authorization: `Bearer ${superToken}` },
    });
    assert.equal(meRes.status, 200);

    const inboxRes = await fetch(`${server.baseUrl}/api/admin/greetings?paginated=true&page=1&pageSize=20`, {
      headers: { Authorization: `Bearer ${superToken}` },
    });
    assert.equal(inboxRes.status, 200);
    const inbox = (await inboxRes.json()) as any;
    assert.equal(inbox.total, 6);

    // Logout must revoke session persistently
    const logoutRes = await fetch(`${server.baseUrl}/api/admin/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${mediaToken}` },
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await fetch(`${server.baseUrl}/api/admin/me`, {
      headers: { Authorization: `Bearer ${mediaToken}` },
    });
    assert.equal(afterLogout.status, 401);
  });

  it('enforces authorization on PDF export endpoints', async () => {
    const unauth = await fetch(`${server.baseUrl}/api/admin/greetings/export-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'all', layout: 2 }),
    });
    assert.equal(unauth.status, 401);
  });

  it('exports all 6 greetings in 2-up layout (3 A4 pages) with verbatim content and intact DB records', async () => {
    const previewRes = await fetch(`${server.baseUrl}/api/admin/greetings/export-preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({ mode: 'all', layout: 2 }),
    });
    assert.equal(previewRes.status, 200);
    const preview = (await previewRes.json()) as any;
    assert.equal(preview.totalCount, 6);
    assert.equal(preview.pageCount, 3);

    const pdfRes = await fetch(`${server.baseUrl}/api/admin/greetings/export-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({ mode: 'all', layout: 2 }),
    });
    assert.equal(pdfRes.status, 200);
    assert.match(pdfRes.headers.get('content-type') || '', /application\/pdf/);
    assert.match(pdfRes.headers.get('content-disposition') || '', /PMC26_All_Greetings_\d{4}-\d{2}-\d{2}\.pdf/);
    assert.equal(pdfRes.headers.get('x-exported-count'), '6');
    assert.equal(pdfRes.headers.get('x-exported-pages'), '3');

    const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    assert.equal(pdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.equal(countPdfPages(pdfBuf), 3);

    const extracted = decodePdfHexOrLiteralStrings(extractPdfText(pdfBuf));
    for (const g of sampleGreetings) {
      assert.ok(extracted.includes(g.recipientName), `Missing recipient ${g.recipientName} in 2-up PDF`);
      assert.ok(extracted.includes(g.senderName), `Missing sender ${g.senderName} in 2-up PDF`);
    }

    // Export must never delete or mutate greetings
    const afterRes = await fetch(`${server.baseUrl}/api/admin/greetings?paginated=true`, {
      headers: { Authorization: `Bearer ${superToken}` },
    });
    assert.equal(((await afterRes.json()) as any).total, 6);
  });

  it('exports all 6 greetings in 4-up layout (2 A4 pages, partial final page without fake cards)', async () => {
    const pdfRes = await fetch(`${server.baseUrl}/api/admin/greetings/export-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({ mode: 'all', layout: 4 }),
    });
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get('x-exported-pages'), '2');

    const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    assert.equal(pdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.equal(countPdfPages(pdfBuf), 2);
  });

  it('exports only selected greetings when mode=selected', async () => {
    const selectedIds = submittedGreetingIds.slice(0, 3);
    const pdfRes = await fetch(`${server.baseUrl}/api/admin/greetings/export-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({ mode: 'selected', selectedIds, layout: 2 }),
    });
    assert.equal(pdfRes.status, 200);
    assert.match(pdfRes.headers.get('content-disposition') || '', /PMC26_Selected_Greetings_\d{4}-\d{2}-\d{2}\.pdf/);
    assert.equal(pdfRes.headers.get('x-exported-count'), '3');
    assert.equal(pdfRes.headers.get('x-exported-pages'), '2');

    const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    assert.equal(countPdfPages(pdfBuf), 2);
    const extracted = decodePdfHexOrLiteralStrings(extractPdfText(pdfBuf));
    assert.ok(extracted.includes('Zainab Musa'));
    assert.ok(extracted.includes('Fatima Yusuf'));
    assert.ok(extracted.includes('Abdullahi Lawal'));
    assert.ok(!extracted.includes('Halima Idris'), 'Unselected greeting should not appear in selected export');
  });

  it('generateGreetingsPdfBuffer handles very long multi-line messages without overflowing page count', async () => {
    const longMsg = Array.from({ length: 12 }, (_, i) => `Line ${i + 1}: May peace, barakah, and joy stay with you always.`).join('\n');
    const buf = await generateGreetingsPdfBuffer(
      [
        {
          id: 'long-1',
          sender_name: 'Long Sender',
          recipient_name: 'Long Recipient',
          greeting_message: longMsg,
          submitted_at: new Date().toISOString(),
        },
      ],
      { layout: 2 }
    );
    assert.equal(buf.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.equal(countPdfPages(buf), 1);
  });

  it('preparePgConnectionString strips conflicting SSL params when ca or rejectUnauthorized=false is set', () => {
    const uri =
      'postgresql://postgres.ref:SecretPass@aws-0-eu.pooler.supabase.com:6543/postgres?pgbouncer=true&sslmode=require&ssl=true&uselibpqcompat=true';
    const strippedFallback = preparePgConnectionString(uri, { rejectUnauthorized: false });
    assert.ok(!strippedFallback.includes('sslmode='), 'sslmode should be stripped when rejectUnauthorized is false');
    assert.ok(!strippedFallback.includes('ssl='), 'ssl param should be stripped when rejectUnauthorized is false');
    assert.ok(!strippedFallback.includes('uselibpqcompat='), 'uselibpqcompat should be stripped');
    assert.ok(strippedFallback.includes('pgbouncer=true'), 'pgbouncer param should be preserved');

    const strippedWithCa = preparePgConnectionString(uri, { ca: '-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----', rejectUnauthorized: true });
    assert.ok(!strippedWithCa.includes('sslmode='), 'sslmode must be stripped so pg does not drop explicit ca option');
    assert.ok(strippedWithCa.includes('pgbouncer=true'), 'pgbouncer param should be preserved');

    const preserved = preparePgConnectionString(uri, { rejectUnauthorized: true });
    assert.ok(preserved.includes('sslmode=require'), 'sslmode must be preserved when strict mode has no custom ca');
  });

  it('resolveSslConfig enforces strict verification when PG_SSL_CA is provided (escaped PEM and base64)', () => {
    const prevCa = process.env.PG_SSL_CA;
    const prevReject = process.env.PG_SSL_REJECT_UNAUTHORIZED;
    const prevSsl = process.env.PG_SSL;
    const samplePem = '-----BEGIN CERTIFICATE-----\nMIIBTESTCERT\n-----END CERTIFICATE-----';
    const remoteUri = 'postgresql://postgres.ref:Secret@aws-0-eu.pooler.supabase.com:6543/postgres';

    try {
      delete process.env.PG_SSL;
      delete process.env.PG_SSL_REJECT_UNAUTHORIZED;

      // Single-line escaped \n PEM (common in Vercel env vars)
      process.env.PG_SSL_CA = samplePem.replace(/\n/g, '\\n');
      const cfgEscaped = resolveSslConfig(remoteUri);
      assert.ok(cfgEscaped && typeof cfgEscaped === 'object');
      assert.equal(cfgEscaped.rejectUnauthorized, true);
      assert.equal(cfgEscaped.ca, samplePem);

      // Base64-encoded PEM
      process.env.PG_SSL_CA = Buffer.from(samplePem, 'utf8').toString('base64');
      const cfgB64 = resolveSslConfig(remoteUri);
      assert.ok(cfgB64 && typeof cfgB64 === 'object');
      assert.equal(cfgB64.rejectUnauthorized, true);
      assert.equal(cfgB64.ca, samplePem);

      // Without PG_SSL_CA, honors PG_SSL_REJECT_UNAUTHORIZED explicitly
      delete process.env.PG_SSL_CA;
      process.env.PG_SSL_REJECT_UNAUTHORIZED = 'true';
      const cfgStrict = resolveSslConfig(remoteUri);
      assert.deepEqual(cfgStrict, { rejectUnauthorized: true });

      process.env.PG_SSL_REJECT_UNAUTHORIZED = 'false';
      const cfgEncryptedFallback = resolveSslConfig(remoteUri);
      assert.deepEqual(cfgEncryptedFallback, { rejectUnauthorized: false });
    } finally {
      if (prevCa === undefined) delete process.env.PG_SSL_CA;
      else process.env.PG_SSL_CA = prevCa;
      if (prevReject === undefined) delete process.env.PG_SSL_REJECT_UNAUTHORIZED;
      else process.env.PG_SSL_REJECT_UNAUTHORIZED = prevReject;
      if (prevSsl === undefined) delete process.env.PG_SSL;
      else process.env.PG_SSL = prevSsl;
    }
  });

  it('normalizePemCertificates handles space-collapsed, double-escaped, and CRLF PEM strings', () => {
    const body = 'MIIBTESTCERTDATA'.repeat(6);
    const wrappedBody = body.match(/.{1,64}/g)!.join('\n');
    const expected = `-----BEGIN CERTIFICATE-----\n${wrappedBody}\n-----END CERTIFICATE-----`;

    // Space-collapsed single line (e.g., when a secret input strips newlines)
    const spaceCollapsed = `-----BEGIN CERTIFICATE----- ${body} -----END CERTIFICATE-----`;
    assert.equal(normalizePemCertificates(spaceCollapsed), expected);

    // Double-escaped \\n
    const doubleEscaped = `-----BEGIN CERTIFICATE-----\\\\n${body}\\\\n-----END CERTIFICATE-----`;
    assert.equal(normalizePemCertificates(doubleEscaped), expected);

    // CRLF endings
    const crlf = `-----BEGIN CERTIFICATE-----\r\n${wrappedBody.replace(/\n/g, '\r\n')}\r\n-----END CERTIFICATE-----`;
    assert.equal(normalizePemCertificates(crlf), expected);
  });

  it('scrubDbError redacts PostgreSQL connection URIs and inline passwords', () => {
    const leaked = new Error('Connection failed for postgresql://postgres.abc:SuperSecret@host:6543/db password=TopSecret');
    const safe = scrubDbError(leaked);
    assert.ok(!safe.includes('SuperSecret'));
    assert.ok(!safe.includes('TopSecret'));
    assert.ok(safe.includes('[redacted-uri]'));
    assert.ok(safe.includes('password=[redacted]'));
  });
});
