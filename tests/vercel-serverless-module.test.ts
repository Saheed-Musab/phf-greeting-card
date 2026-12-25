import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const ROOT_DIR = process.cwd();
const ESBUILD_BIN = path.join(ROOT_DIR, 'node_modules', '.bin', 'esbuild');

function createTempTaskDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  fs.mkdirSync(path.join(dir, 'api'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ type: 'module' }));
  fs.symlinkSync(path.join(ROOT_DIR, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
  return dir;
}

describe('Vercel Serverless ESM Module Resolution', () => {
  it('api/index.ts uses explicit .js extension for ../server import', () => {
    const source = fs.readFileSync(path.join(ROOT_DIR, 'api', 'index.ts'), 'utf8');
    assert.match(source, /from\s+['"]\.\.\/server\.js['"]/);
    assert.doesNotMatch(source, /from\s+['"]\.\.\/server['"]/);
  });

  it('reproduces ERR_MODULE_NOT_FOUND when extensionless ../server is used in native Node ESM', () => {
    const taskDir = createTempTaskDir('pmc26-vercel-repro-');
    try {
      fs.writeFileSync(path.join(taskDir, 'server.js'), 'export function createApiApp() { return () => {}; }\n');
      fs.writeFileSync(
        path.join(taskDir, 'api', 'index.js'),
        "import { createApiApp } from '../server';\nexport default createApiApp();\n"
      );

      const res = spawnSync(process.execPath, ['-e', "import('./api/index.js')"], {
        cwd: taskDir,
        encoding: 'utf8',
      });

      assert.notEqual(res.status, 0, 'Expected extensionless ESM import to fail in native Node.js');
      assert.match(res.stderr, /ERR_MODULE_NOT_FOUND/);
      assert.match(res.stderr, /Cannot find module '.*\/server'/);
    } finally {
      fs.rmSync(taskDir, { recursive: true, force: true });
    }
  });

  it('built /var/task layout loads api/index.js -> ../server.js under native Node ESM with zero listener startup and working routes', () => {
    const taskDir = createTempTaskDir('pmc26-vercel-task-');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pmc26-vercel-tmp-'));
    try {
      // Build server.js identically to vercel.json buildCommand (npm run build:vercel)
      execFileSync(
        ESBUILD_BIN,
        [
          path.join(ROOT_DIR, 'server.ts'),
          '--bundle',
          '--platform=node',
          '--target=es2022',
          '--format=esm',
          '--packages=external',
          `--outfile=${path.join(taskDir, 'server.js')}`,
        ],
        { cwd: ROOT_DIR }
      );

      // Compile api/index.ts while keeping ../server.js external (mirrors Vercel @vercel/node output)
      execFileSync(
        ESBUILD_BIN,
        [
          path.join(ROOT_DIR, 'api', 'index.ts'),
          '--bundle',
          '--platform=node',
          '--target=es2022',
          '--format=esm',
          '--external:../server.js',
          `--outfile=${path.join(taskDir, 'api', 'index.js')}`,
        ],
        { cwd: ROOT_DIR }
      );

      // Include database files just like vercel.json includeFiles
      for (const dbFile of ['pmc26_platform.db', 'pmc26_platform.db-wal', 'pmc26_platform.db-shm']) {
        const src = path.join(ROOT_DIR, dbFile);
        if (fs.existsSync(src)) {
          fs.copyFileSync(src, path.join(taskDir, dbFile));
        }
      }

      const runnerScript = `
        import http from 'node:http';
        import assert from 'node:assert/strict';

        const origListen = http.Server.prototype.listen;
        let listenCalls = 0;
        http.Server.prototype.listen = function (...args) {
          listenCalls++;
          return origListen.apply(this, args);
        };

        const mod = await import('./api/index.js');
        const handler = mod.default;
        assert.equal(typeof handler, 'function', 'Default export must be an Express app handler');
        assert.equal(listenCalls, 0, 'Importing api/index.js must not call app.listen()');

        // Restore listen for ephemeral in-process HTTP verification
        http.Server.prototype.listen = origListen;
        const server = http.createServer(handler);
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
        const addr = server.address();
        const base = 'http://127.0.0.1:' + addr.port;

        try {
          const settingsRes = await fetch(base + '/api/public/settings');
          assert.equal(settingsRes.status, 200);
          assert.match(settingsRes.headers.get('content-type') || '', /application\\/json/);
          const settings = await settingsRes.json();
          assert.ok('hero_headline' in settings, 'Expected hero_headline in public settings');

          const loginRes = await fetch(base + '/api/admin/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: 'nobody@example.com', password: 'wrong' }),
          });
          assert.equal(loginRes.status, 401);
          assert.match(loginRes.headers.get('content-type') || '', /application\\/json/);
          const loginBody = await loginRes.json();
          assert.equal(loginBody.error, 'Invalid email or password');

          const meRes = await fetch(base + '/api/admin/me');
          assert.equal(meRes.status, 401);
          assert.match(meRes.headers.get('content-type') || '', /application\\/json/);

          const missingRes = await fetch(base + '/api/does-not-exist');
          assert.equal(missingRes.status, 404);
          assert.match(missingRes.headers.get('content-type') || '', /application\\/json/);

          console.log('VERCEL_RUNTIME_SIMULATION_OK');
        } finally {
          await new Promise((resolve) => server.close(resolve));
        }
      `;

      const res = spawnSync(process.execPath, ['--input-type=module', '-e', runnerScript], {
        cwd: taskDir,
        env: { ...process.env, VERCEL: '1', TMPDIR: tmpDir, NODE_ENV: 'production' },
        encoding: 'utf8',
      });

      assert.equal(
        res.status,
        0,
        `Native Node ESM serverless simulation failed.\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`
      );
      assert.match(res.stdout, /VERCEL_RUNTIME_SIMULATION_OK/);
    } finally {
      fs.rmSync(taskDir, { recursive: true, force: true });
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
