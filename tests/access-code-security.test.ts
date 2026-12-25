import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';
import Database from 'better-sqlite3';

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
  dbPath: string;
}

async function waitForHealth(baseUrl: string, timeoutMs = 15000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/public/settings`);
      if (res.ok) return;
    } catch {
      // Wait for server to bind
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for test server at ${baseUrl}`);
}

async function startTestServer(dbPath: string, port: number, extraEnv: Record<string, string> = {}): Promise<ServerHandle> {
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
      RATE_LIMIT_VERIFY_MAX: extraEnv.RATE_LIMIT_VERIFY_MAX || '200',
      RATE_LIMIT_SUBMIT_MAX: extraEnv.RATE_LIMIT_SUBMIT_MAX || '200',
      RATE_LIMIT_LOGIN_MAX: extraEnv.RATE_LIMIT_LOGIN_MAX || '200',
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
  return { proc, baseUrl, dbPath };
}

async function stopTestServer(handle: ServerHandle): Promise<void> {
  const pid = handle.proc.pid;
  if (!pid || handle.proc.exitCode !== null) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        // already exited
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

async function jsonReq(baseUrl: string, route: string, opts: RequestInit = {}) {
  const res = await fetch(`${baseUrl}${route}`, opts);
  const text = await res.text();
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {
    // non-JSON
  }
  return { status: res.status, body, headers: res.headers };
}

function futureIso(hours = 24): string {
  return new Date(Date.now() + hours * 3600 * 1000).toISOString();
}

function cleanupDbFiles(dbPath: string) {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.unlinkSync(`${dbPath}${suffix}`);
    } catch {
      // ignore if missing
    }
  }
}

describe('PMC26 Stage 1 — Access-Code Security & Concurrency Suite', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pmc26-stage1-'));
  const dbPath = path.join(tmpDir, 'test.db');
  let port = 0;

  let server: ServerHandle;
  let saToken = '';
  let maToken = '';
  let redeemedCode = '';
  let redeemedCodeId = '';

  before(async () => {
    port = await getFreePort();
    server = await startTestServer(dbPath, port);

    const saLogin = await jsonReq(server.baseUrl, '/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@pmc26.org', password: process.env.SUPER_ADMIN_INITIAL_PASSWORD || 'admin123' }),
    });
    assert.equal(saLogin.status, 200);
    saToken = saLogin.body.token;

    const maLogin = await jsonReq(server.baseUrl, '/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'musab@pmc26.org', password: process.env.MEDIA_ADMIN_INITIAL_PASSWORD || 'media123' }),
    });
    assert.equal(maLogin.status, 200);
    maToken = maLogin.body.token;
  });

  after(async () => {
    await stopTestServer(server);
    cleanupDbFiles(dbPath);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('1 & 8. A valid unused code submits a greeting and is permanently redeemed', async () => {
    const gen = await jsonReq(server.baseUrl, '/api/admin/access-codes/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${saToken}` },
      body: JSON.stringify({ count: 1, label: 'Valid Single', expires_at: futureIso(48) }),
    });
    assert.equal(gen.status, 200);
    assert.equal(gen.body.codes.length, 1);
    redeemedCode = gen.body.codes[0];
    redeemedCodeId = gen.body.items[0].id;

    // Verify response must NOT leak internal admin label or code_hash
    const verify = await jsonReq(server.baseUrl, '/api/public/verify-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: redeemedCode }),
    });
    assert.equal(verify.status, 200);
    assert.equal(verify.body.customerName, '');
    assert.equal('code_hash' in verify.body, false);

    const submit = await jsonReq(server.baseUrl, '/api/public/submit-greeting', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionToken: verify.body.sessionToken,
        accessCodeId: verify.body.accessCodeId,
        senderName: 'Amina Bello',
        recipientName: 'Fatima Musa',
        greetingMessage: 'Wishing you a blessed PMC26!',
      }),
    });
    assert.equal(submit.status, 200);
    assert.ok(submit.body.greetingId);

    const db = new Database(dbPath, { readonly: true });
    const row = db.prepare('SELECT status, redeemed_at FROM access_codes WHERE id = ?').get(redeemedCodeId) as any;
    const greeting = db.prepare('SELECT id, access_code_id FROM greetings WHERE access_code_id = ?').get(redeemedCodeId) as any;
    db.close();
    assert.equal(row.status, 'redeemed');
    assert.ok(row.redeemed_at);
    assert.equal(greeting.id, submit.body.greetingId);
  });

  it('2. An expired code cannot verify or submit a greeting', async () => {
    const gen = await jsonReq(server.baseUrl, '/api/admin/access-codes/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${maToken}` },
      body: JSON.stringify({ count: 1, expires_at: futureIso(1) }),
    });
    const code = gen.body.codes[0];
    const id = gen.body.items[0].id;

    // Obtain valid session BEFORE expiry
    const verifyBefore = await jsonReq(server.baseUrl, '/api/public/verify-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    assert.equal(verifyBefore.status, 200);

    // Backdate expiry into the past directly in DB
    const db = new Database(dbPath);
    db.prepare('UPDATE access_codes SET expires_at = ? WHERE id = ?').run(new Date(Date.now() - 10_000).toISOString(), id);
    db.close();

    // Both submit (with previously opened session) and verify must reject
    const submitAfterExpiry = await jsonReq(server.baseUrl, '/api/public/submit-greeting', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionToken: verifyBefore.body.sessionToken,
        accessCodeId: verifyBefore.body.accessCodeId,
        senderName: 'Late Sender',
        recipientName: 'Late Recipient',
        greetingMessage: 'Should be rejected as expired',
      }),
    });
    assert.equal(submitAfterExpiry.status, 400);

    const verifyAfterExpiry = await jsonReq(server.baseUrl, '/api/public/verify-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    assert.equal(verifyAfterExpiry.status, 400);

    const dbCheck = new Database(dbPath, { readonly: true });
    const statusRow = dbCheck.prepare('SELECT status FROM access_codes WHERE id = ?').get(id) as any;
    const greetingCount = dbCheck.prepare('SELECT COUNT(*) as c FROM greetings WHERE access_code_id = ?').get(id) as any;
    dbCheck.close();
    assert.equal(statusRow.status, 'expired');
    assert.equal(greetingCount.c, 0);
  });

  it('3. A redeemed code cannot verify or submit another greeting', async () => {
    const verify = await jsonReq(server.baseUrl, '/api/public/verify-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: redeemedCode }),
    });
    assert.equal(verify.status, 409);

    const submit = await jsonReq(server.baseUrl, '/api/public/submit-greeting', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionToken: '0'.repeat(64),
        accessCodeId: redeemedCodeId,
        senderName: 'Reuse',
        recipientName: 'Attempt',
        greetingMessage: 'Must fail',
      }),
    });
    assert.ok(submit.status === 400 || submit.status === 409);
  });

  it('4. Invalid and malformed codes are rejected without leaking sensitive data', async () => {
    const invalid = await jsonReq(server.baseUrl, '/api/public/verify-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'PMC26-XXXX-0000' }),
    });
    assert.equal(invalid.status, 404);
    assert.equal(JSON.stringify(invalid.body).includes('code_hash'), false);

    const nonString = await jsonReq(server.baseUrl, '/api/public/verify-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: { $ne: '' } }),
    });
    assert.equal(nonString.status, 400);
  });

  it('5 & 6. Code generation rejects missing, blank, date-only, invalid calendar, or past expiry', async () => {
    const invalidExpiries: Array<unknown> = [
      undefined,
      null,
      '',
      '   ',
      '2027-12-31', // missing time & timezone
      '2027-02-30T10:00:00Z', // impossible calendar date
      'not-a-timestamp',
      new Date(Date.now() - 60_000).toISOString(), // past
    ];

    for (const badExpiry of invalidExpiries) {
      const payload: any = { count: 1 };
      if (badExpiry !== undefined) payload.expires_at = badExpiry;
      const res = await jsonReq(server.baseUrl, '/api/admin/access-codes/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${saToken}` },
        body: JSON.stringify(payload),
      });
      assert.equal(res.status, 400, `Expected 400 for expires_at=${String(badExpiry)}, got ${res.status}`);
    }

    // Valid ISO with explicit non-UTC timezone offset must be accepted and normalized to UTC Z
    const offsetRes = await jsonReq(server.baseUrl, '/api/admin/access-codes/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${saToken}` },
      body: JSON.stringify({ count: 1, expires_at: '2029-01-15T14:30:00+01:00' }),
    });
    assert.equal(offsetRes.status, 200);
    assert.equal(offsetRes.body.items[0].expires_at, '2029-01-15T13:30:00.000Z');
  });

  it('7. Failed greeting submissions do not consume the access code', async () => {
    const gen = await jsonReq(server.baseUrl, '/api/admin/access-codes/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${maToken}` },
      body: JSON.stringify({ count: 1, expires_at: futureIso(12) }),
    });
    const code = gen.body.codes[0];

    const verify = await jsonReq(server.baseUrl, '/api/public/verify-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    assert.equal(verify.status, 200);

    // Blank sender name
    const bad1 = await jsonReq(server.baseUrl, '/api/public/submit-greeting', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionToken: verify.body.sessionToken,
        accessCodeId: verify.body.accessCodeId,
        senderName: '   ',
        recipientName: 'Rec',
        greetingMessage: 'Msg',
      }),
    });
    assert.equal(bad1.status, 400);

    // Message exceeding max length
    const bad2 = await jsonReq(server.baseUrl, '/api/public/submit-greeting', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionToken: verify.body.sessionToken,
        accessCodeId: verify.body.accessCodeId,
        senderName: 'Sender',
        recipientName: 'Rec',
        greetingMessage: 'A'.repeat(1000),
      }),
    });
    assert.equal(bad2.status, 400);

    // Subsequent valid submit with the SAME session succeeds
    const good = await jsonReq(server.baseUrl, '/api/public/submit-greeting', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionToken: verify.body.sessionToken,
        accessCodeId: verify.body.accessCodeId,
        senderName: 'Valid Retry',
        recipientName: 'Recipient',
        greetingMessage: 'Now valid!',
      }),
    });
    assert.equal(good.status, 200);
  });

  it('9 & 10. Simultaneous redemption requests yield exactly one greeting and zero duplicates', async () => {
    const gen = await jsonReq(server.baseUrl, '/api/admin/access-codes/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${saToken}` },
      body: JSON.stringify({ count: 1, expires_at: futureIso(24) }),
    });
    const code = gen.body.codes[0];
    const codeId = gen.body.items[0].id;

    // Open 10 independent sessions (simulating multiple browsers/tabs)
    const verifies = await Promise.all(
      Array.from({ length: 10 }, () =>
        jsonReq(server.baseUrl, '/api/public/verify-code', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code }),
        })
      )
    );
    assert.ok(verifies.every((v) => v.status === 200));

    // Fire 10 simultaneous greeting submissions
    const submissions = await Promise.all(
      verifies.map((v, i) =>
        jsonReq(server.baseUrl, '/api/public/submit-greeting', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionToken: v.body.sessionToken,
            accessCodeId: v.body.accessCodeId,
            senderName: `Concurrent ${i}`,
            recipientName: 'Camp Friend',
            greetingMessage: `Race test message ${i}`,
          }),
        })
      )
    );

    const successes = submissions.filter((s) => s.status === 200);
    const conflicts = submissions.filter((s) => s.status === 409);
    assert.equal(successes.length, 1);
    assert.equal(conflicts.length, 9);

    const db = new Database(dbPath, { readonly: true });
    const countRow = db.prepare('SELECT COUNT(*) as c FROM greetings WHERE access_code_id = ?').get(codeId) as any;
    const codeRow = db.prepare('SELECT status FROM access_codes WHERE id = ?').get(codeId) as any;
    db.close();
    assert.equal(countRow.c, 1);
    assert.equal(codeRow.status, 'redeemed');
  });

  it('11. Redeemed code remains redeemed after actual server restart', async () => {
    await stopTestServer(server);
    server = await startTestServer(dbPath, port);

    // Re-login after restart
    const saLogin = await jsonReq(server.baseUrl, '/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@pmc26.org', password: process.env.SUPER_ADMIN_INITIAL_PASSWORD || 'admin123' }),
    });
    saToken = saLogin.body.token;
    const maLogin = await jsonReq(server.baseUrl, '/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'musab@pmc26.org', password: process.env.MEDIA_ADMIN_INITIAL_PASSWORD || 'media123' }),
    });
    maToken = maLogin.body.token;

    const retry = await jsonReq(server.baseUrl, '/api/public/verify-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: redeemedCode }),
    });
    assert.equal(retry.status, 409);
  });

  it('12. Tampered request parameters cannot bypass single-use redemption', async () => {
    const tampered = await jsonReq(server.baseUrl, '/api/public/verify-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: redeemedCode.toLowerCase(),
        status: 'generated',
        expires_at: '2099-12-31T23:59:59Z',
        bypass: true,
        force: true,
      }),
    });
    assert.equal(tampered.status, 409);
  });

  it('13. Administrators can view code status, expiry timestamp, and linked greeting ID (no hashes)', async () => {
    const res = await jsonReq(server.baseUrl, '/api/admin/access-codes', {
      headers: { Authorization: `Bearer ${maToken}` },
    });
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body) && res.body.length > 0);
    const redeemedItem = res.body.find((c: any) => c.id === redeemedCodeId);
    assert.ok(redeemedItem);
    assert.equal(redeemedItem.status, 'redeemed');
    assert.ok(redeemedItem.expires_at);
    assert.ok(redeemedItem.redeemed_at);
    assert.ok(redeemedItem.greeting_id);
    assert.equal('code_hash' in redeemedItem, false);
  });

  it('14. Existing Super Admin and Media Admin RBAC permissions remain enforced', async () => {
    const unauth = await jsonReq(server.baseUrl, '/api/admin/access-codes');
    assert.equal(unauth.status, 401);

    const maUsers = await jsonReq(server.baseUrl, '/api/admin/users', {
      headers: { Authorization: `Bearer ${maToken}` },
    });
    assert.equal(maUsers.status, 403);

    const maBackup = await jsonReq(server.baseUrl, '/api/admin/backup', {
      headers: { Authorization: `Bearer ${maToken}` },
    });
    assert.equal(maBackup.status, 403);

    const saUsers = await jsonReq(server.baseUrl, '/api/admin/users', {
      headers: { Authorization: `Bearer ${saToken}` },
    });
    assert.equal(saUsers.status, 200);
  });

  it('Bonus: Rate limiting blocks brute-force verify-code attempts with HTTP 429', async () => {
    const rlDbPath = path.join(tmpDir, 'rl.db');
    const rlPort = await getFreePort();
    const rlServer = await startTestServer(rlDbPath, rlPort, { RATE_LIMIT_VERIFY_MAX: '5' });
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 6; i++) {
        const r = await jsonReq(rlServer.baseUrl, '/api/public/verify-code', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: `PMC26-BAD${i}-0000` }),
        });
        statuses.push(r.status);
      }
      assert.equal(statuses[5], 429);
    } finally {
      await stopTestServer(rlServer);
      cleanupDbFiles(rlDbPath);
    }
  });

  it('Bonus: Legacy database codes without expiry are automatically marked expired and rejected', async () => {
    const legacyDbPath = path.join(tmpDir, 'legacy.db');
    const rawCode = 'PMC26-LEGA-9999';
    const hash = crypto.createHash('sha256').update(rawCode).digest('hex');
    const now = new Date().toISOString();

    const legacyDb = new Database(legacyDbPath);
    legacyDb.exec(`
      CREATE TABLE access_codes (
        id TEXT PRIMARY KEY,
        package_id TEXT,
        customer_name TEXT,
        code_hash TEXT UNIQUE NOT NULL,
        code_prefix_hint TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'generated',
        generated_by TEXT NOT NULL,
        generated_at TEXT NOT NULL,
        issued_at TEXT,
        expires_at TEXT,
        redeemed_at TEXT,
        revoked_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    legacyDb
      .prepare(
        `INSERT INTO access_codes (id, code_hash, code_prefix_hint, status, generated_by, generated_at, expires_at, created_at, updated_at)
         VALUES ('legacy-1', ?, 'PMC26-LEGA-****', 'generated', 'Legacy Admin', ?, NULL, ?, ?)`
      )
      .run(hash, now, now, now);
    legacyDb.close();

    const legacyPort = await getFreePort();
    const legacyServer = await startTestServer(legacyDbPath, legacyPort);
    try {
      const verify = await jsonReq(legacyServer.baseUrl, '/api/public/verify-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: rawCode }),
      });
      assert.equal(verify.status, 400);

      const checkDb = new Database(legacyDbPath, { readonly: true });
      const row = checkDb.prepare('SELECT status FROM access_codes WHERE id = ?').get('legacy-1') as any;
      checkDb.close();
      assert.equal(row.status, 'expired');
    } finally {
      await stopTestServer(legacyServer);
      cleanupDbFiles(legacyDbPath);
    }
  });
});
