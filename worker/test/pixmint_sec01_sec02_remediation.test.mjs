import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workerRoot = path.resolve(__dirname, '..');

process.env.NODE_ENV = 'test';

const bundlePath = path.join(workerRoot, 'node_modules', '.test_pixmint_sec_remediation_bundle.mjs');
esbuild.buildSync({
  entryPoints: [path.join(workerRoot, 'src', 'index.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: true,
  outfile: bundlePath,
});

const {
  default: app,
  pixmintApp,
  mapToBotUserRole,
  resolvePixmintUser,
  retrieveKnowledge,
  checkChatAuthorization,
} = await import(`file://${bundlePath}`);

function createIsolatedTestDb() {
  const db = new DatabaseSync(':memory:');
  const migrationsDir = path.join(workerRoot, 'migrations');
  const migrationFiles = fs.readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of migrationFiles) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    db.exec(sql);
  }

  const d1 = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              const stmt = db.prepare(sql);
              return stmt.get(...args) || null;
            },
            async all() {
              const stmt = db.prepare(sql);
              return { results: stmt.all(...args) };
            },
            async run() {
              const stmt = db.prepare(sql);
              const info = stmt.run(...args);
              return { meta: { changes: info.changes, last_row_id: Number(info.lastInsertRowid) } };
            },
          };
        },
        async first() {
          const stmt = db.prepare(sql);
          return stmt.get() || null;
        },
        async all() {
          const stmt = db.prepare(sql);
          return { results: stmt.all() };
        },
        async run() {
          const stmt = db.prepare(sql);
          const info = stmt.run();
          return { meta: { changes: info.changes, last_row_id: Number(info.lastInsertRowid) } };
        },
      };
    },
  };

  return { rawDb: db, d1 };
}

function createMockEnv(d1) {
  return {
    DB: d1,
    ENVIRONMENT: 'test',
    ALLOWED_ORIGINS: 'http://localhost:3000,https://admin-web-eight-wine.vercel.app',
    AI_PROVIDER: 'local_grounded',
  };
}

function seedUser(rawDb, { id, email, role, name = 'User', status = 'ACTIVE', verification = 'APPROVED' }) {
  rawDb.exec(`
    INSERT INTO users (id, email, role, name, status, verification_status)
    VALUES ('${id}', '${email}', '${role}', '${name}', '${status}', '${verification}')
    ON CONFLICT(id) DO UPDATE SET email=excluded.email, role=excluded.role, status=excluded.status;
  `);
  if (role === 'STUDENT' || role === 'DRAUGHTSMAN') {
    rawDb.prepare(`
      INSERT OR IGNORE INTO subscription_entitlements (id, user_id, role, provider, status, starts_at, expires_at, is_complimentary, grant_reason)
      VALUES (?, ?, ?, 'ADMIN_COMP', 'ACTIVE', datetime('now', '-1 day'), datetime('now', '+365 days'), 1, 'Test fixture entitlement')
    `).run(`ent-${id}`, id, role);
  }
}

function makeAuthHeaders(uid, extra = {}) {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer mock-token:${uid}`,
    ...extra,
  };
}

test('PIXMINT BOT — SEC-01 & SEC-02 P0 Security Remediation Verification Suite', async (t) => {
  const { rawDb, d1 } = createIsolatedTestDb();
  const env = createMockEnv(d1);

  // Seed authorized test users
  seedUser(rawDb, { id: 'usr-admin-auth', email: 'verified-admin@example.com', role: 'STUDIO_ADMIN' });
  seedUser(rawDb, { id: 'usr-engineer-auth', email: 'verified-engineer@example.com', role: 'ENGINEER' });
  seedUser(rawDb, { id: 'usr-draughtsman-auth', email: 'verified-draughtsman@example.com', role: 'DRAUGHTSMAN' });
  seedUser(rawDb, { id: 'usr-student-auth', email: 'verified-student@example.com', role: 'STUDENT' });

  // Seed unauthorized / privilege escalation test users
  seedUser(rawDb, { id: 'usr-client-1', email: 'client@example.com', role: 'CLIENT' });
  seedUser(rawDb, { id: 'usr-spoofed-domain', email: 'attacker@draughtsmanstudio.com', role: 'STUDENT' });
  seedUser(rawDb, { id: 'usr-spoofed-hardcoded', email: 'zedsuo125@gmail.com', role: 'DRAUGHTSMAN' });
  seedUser(rawDb, { id: 'usr-unknown-role', email: 'unknown@example.com', role: 'EXTERNAL_CONTRACTOR' });

  // ============================================================================
  // SEC-01: CLIENT ROLE PRIVILEGE ESCALATION
  // ============================================================================

  await t.test('SEC-01.1: mapToBotUserRole maps CLIENT to guest (not engineer)', () => {
    assert.equal(mapToBotUserRole('CLIENT'), 'guest');
    assert.equal(mapToBotUserRole('client'), 'guest');
    assert.equal(mapToBotUserRole('Client'), 'guest');
  });

  await t.test('SEC-01.2: CLIENT role cannot inherit ENGINEER permissions in resolvePixmintUser', async () => {
    const user = await resolvePixmintUser(d1, 'usr-client-1');
    assert.equal(user.rawRole, 'CLIENT');
    assert.equal(user.role, 'guest');
    assert.notEqual(user.role, 'engineer');
  });

  await t.test('SEC-01.3: CLIENT role is strictly denied access to PIXMINT BOT chat endpoints (403)', async () => {
    // 1. Suggestions endpoint
    const sugRes = await app.request('/api/pixmint/chat/suggestions', {
      headers: makeAuthHeaders('usr-client-1'),
    }, env);
    assert.equal(sugRes.status, 403, 'CLIENT must be rejected from chat suggestions');
    const sugBody = await sugRes.json();
    assert.equal(sugBody.code, 'FORBIDDEN');
    assert.match(sugBody.error, /CLIENT role is not supported/i);

    // 2. Session creation endpoint
    const sessRes = await app.request('/api/pixmint/chat/sessions', {
      method: 'POST',
      headers: makeAuthHeaders('usr-client-1'),
      body: JSON.stringify({ title: 'Client Session Attempt' }),
    }, env);
    assert.equal(sessRes.status, 403, 'CLIENT must be rejected from creating sessions');
    const sessBody = await sessRes.json();
    assert.equal(sessBody.code, 'FORBIDDEN');

    // 3. Backward-compatible /api/chat/suggestions alias
    const aliasSugRes = await app.request('/api/chat/suggestions', {
      headers: makeAuthHeaders('usr-client-1'),
    }, env);
    assert.equal(aliasSugRes.status, 403, 'CLIENT must be rejected on legacy /api/chat/suggestions alias');

    // 4. Backward-compatible /api/chat/sessions alias
    const aliasSessRes = await app.request('/api/chat/sessions', {
      method: 'POST',
      headers: makeAuthHeaders('usr-client-1'),
      body: JSON.stringify({ title: 'Client Session Attempt' }),
    }, env);
    assert.equal(aliasSessRes.status, 403, 'CLIENT must be rejected on legacy /api/chat/sessions alias');
  });

  await t.test('SEC-01.4: CLIENT cannot access engineer-only knowledge chunks', () => {
    // Querying engineer-specific drawing review / redline knowledge with 'guest' role
    const clientRetrieval = retrieveKnowledge('How do I review structural drawings and add redline annotations?', 'guest');
    // Chunks restricted to ['engineer', 'admin'] must NEVER be returned to guest/client
    for (const chunk of clientRetrieval.chunks) {
      assert.ok(chunk.allowedRoles.includes('guest'), `Chunk ${chunk.id} should not be visible to guest`);
    }

    // Contrast with authorized engineer
    const engineerRetrieval = retrieveKnowledge('How do I review structural drawings and add redline annotations?', 'engineer');
    assert.ok(engineerRetrieval.chunks.length > 0, 'Engineer must successfully retrieve review knowledge');
    assert.ok(engineerRetrieval.chunks.some(c => c.allowedRoles.includes('engineer')));
  });

  await t.test('SEC-01.5: CLIENT cannot access Studio Admin functionality (403)', async () => {
    const adminRes = await app.request('/api/pixmint/admin/analytics', {
      headers: makeAuthHeaders('usr-client-1'),
    }, env);
    assert.equal(adminRes.status, 403);
    const err = await adminRes.json();
    assert.equal(err.code, 'FORBIDDEN');
  });

  await t.test('SEC-01.6: Legitimate roles (ENGINEER, DRAUGHTSMAN, STUDENT, STUDIO_ADMIN) retain permissions', async () => {
    // 1. ENGINEER can access suggestions & create session
    const engSugRes = await app.request('/api/pixmint/chat/suggestions', {
      headers: makeAuthHeaders('usr-engineer-auth'),
    }, env);
    assert.equal(engSugRes.status, 200, 'ENGINEER must access suggestions');

    const engSessRes = await app.request('/api/pixmint/chat/sessions', {
      method: 'POST',
      headers: makeAuthHeaders('usr-engineer-auth'),
      body: JSON.stringify({ title: 'Engineer Technical Session' }),
    }, env);
    assert.ok([200, 201].includes(engSessRes.status), 'ENGINEER must create sessions');

    // 2. DRAUGHTSMAN can access suggestions & create session
    const drgSugRes = await app.request('/api/pixmint/chat/suggestions', {
      headers: makeAuthHeaders('usr-draughtsman-auth'),
    }, env);
    assert.equal(drgSugRes.status, 200, 'DRAUGHTSMAN must access suggestions');

    // 3. STUDENT can access suggestions & create session
    const stuSugRes = await app.request('/api/pixmint/chat/suggestions', {
      headers: makeAuthHeaders('usr-student-auth'),
    }, env);
    assert.equal(stuSugRes.status, 200, 'STUDENT must access suggestions');

    // 4. STUDIO_ADMIN can access suggestions, sessions, and admin endpoints
    const admSugRes = await app.request('/api/pixmint/chat/suggestions', {
      headers: makeAuthHeaders('usr-admin-auth'),
    }, env);
    assert.equal(admSugRes.status, 200, 'STUDIO_ADMIN must access suggestions');

    const admConfigRes = await app.request('/api/pixmint/admin/config', {
      headers: makeAuthHeaders('usr-admin-auth'),
    }, env);
    assert.equal(admConfigRes.status, 200, 'STUDIO_ADMIN must access admin config');
  });

  await t.test('SEC-01.7: Unknown roles and missing roles fail closed (403)', async () => {
    // Unknown role: EXTERNAL_CONTRACTOR
    const unkRes = await app.request('/api/pixmint/chat/suggestions', {
      headers: makeAuthHeaders('usr-unknown-role'),
    }, env);
    assert.equal(unkRes.status, 403, 'Unknown roles must fail closed with 403');
    const unkBody = await unkRes.json();
    assert.equal(unkBody.code, 'FORBIDDEN');

    // Missing user record in D1
    const missingRes = await app.request('/api/pixmint/chat/suggestions', {
      headers: makeAuthHeaders('usr-does-not-exist-in-d1'),
    }, env);
    assert.equal(missingRes.status, 403, 'Missing user record must fail closed with 403');
  });

  // ============================================================================
  // SEC-02: EMAIL-BASED STUDIO ADMIN PRIVILEGE ESCALATION
  // ============================================================================

  await t.test('SEC-02.1: Matching company-domain email without admin D1 role is NOT an admin', async () => {
    // usr-spoofed-domain has email attacker@draughtsmanstudio.com, but D1 role is STUDENT
    const user = await resolvePixmintUser(d1, 'usr-spoofed-domain');
    assert.equal(user.role, 'student', 'Role must remain STUDENT despite company email domain');
    assert.notEqual(user.role, 'admin', 'User must NOT be promoted to admin based on email domain');

    // Attempt calling admin endpoint
    const adminRes = await app.request('/api/pixmint/admin/analytics', {
      headers: makeAuthHeaders('usr-spoofed-domain'),
    }, env);
    assert.equal(adminRes.status, 403, 'Domain match without admin role must be rejected from admin (403)');
    const err = await adminRes.json();
    assert.equal(err.code, 'FORBIDDEN');
    assert.equal(err.userRole, 'student');
  });

  await t.test('SEC-02.2: Previously hardcoded email without admin D1 role is NOT an admin', async () => {
    // usr-spoofed-hardcoded has email zedsuo125@gmail.com, but D1 role is DRAUGHTSMAN
    const user = await resolvePixmintUser(d1, 'usr-spoofed-hardcoded');
    assert.equal(user.role, 'draughtsman', 'Role must remain DRAUGHTSMAN despite hardcoded email');
    assert.notEqual(user.role, 'admin', 'User must NOT be promoted to admin based on email');

    // Attempt calling admin endpoint
    const adminRes = await app.request('/api/pixmint/admin/config', {
      headers: makeAuthHeaders('usr-spoofed-hardcoded'),
    }, env);
    assert.equal(adminRes.status, 403, 'Hardcoded email without admin role must be rejected from admin (403)');
    const err = await adminRes.json();
    assert.equal(err.code, 'FORBIDDEN');
    assert.equal(err.userRole, 'draughtsman');
  });

  await t.test('SEC-02.3: Explicitly assigned STUDIO_ADMIN in D1 is authorized', async () => {
    // usr-admin-auth has email verified-admin@example.com (non-company email), but D1 role is STUDIO_ADMIN
    const user = await resolvePixmintUser(d1, 'usr-admin-auth');
    assert.equal(user.role, 'admin', 'Authoritative D1 STUDIO_ADMIN role must map to admin');

    const adminRes = await app.request('/api/pixmint/admin/analytics', {
      headers: makeAuthHeaders('usr-admin-auth'),
    }, env);
    assert.equal(adminRes.status, 200, 'Explicit D1 admin must access admin endpoints');
  });

  await t.test('SEC-02.4: Non-admin roles (ENGINEER, DRAUGHTSMAN, STUDENT, CLIENT) cannot access Studio Admin', async () => {
    const rolesToTest = [
      { id: 'usr-engineer-auth', name: 'ENGINEER' },
      { id: 'usr-draughtsman-auth', name: 'DRAUGHTSMAN' },
      { id: 'usr-student-auth', name: 'STUDENT' },
      { id: 'usr-client-1', name: 'CLIENT' },
    ];

    for (const r of rolesToTest) {
      const res = await app.request('/api/pixmint/admin/analytics', {
        headers: makeAuthHeaders(r.id),
      }, env);
      assert.equal(res.status, 403, `${r.name} must be blocked from admin endpoints`);
    }
  });

  await t.test('SEC-02.5: Client-supplied role tampering cannot grant privileges', async () => {
    // Attacker token supplies custom claim role: 'STUDIO_ADMIN' or admin: true,
    // but D1 database user has role: 'STUDENT'
    const studentUser = await resolvePixmintUser(d1, 'usr-student-auth', {
      role: 'STUDIO_ADMIN',
      admin: true,
      email: 'verified-student@example.com',
    });
    assert.equal(studentUser.role, 'student', 'Tampered token claims must NOT override D1 database role');
    assert.notEqual(studentUser.role, 'admin');

    const adminRes = await app.request('/api/pixmint/admin/config', {
      headers: makeAuthHeaders('usr-student-auth', {
        'X-Injected-Role': 'STUDIO_ADMIN',
      }),
    }, env);
    assert.equal(adminRes.status, 403, 'Injected client claims must not grant admin access');
  });

  await t.test('SEC-02.6: General platform middleware does not auto-promote users with admin emails', async () => {
    // Verify that making requests to general endpoints does NOT execute UPDATE users SET role = 'STUDIO_ADMIN'
    const beforeUser = await d1.prepare('SELECT role, verification_status FROM users WHERE id = ?').bind('usr-spoofed-domain').first();
    assert.equal(beforeUser.role, 'STUDENT');

    // Make authenticated request
    const meRes = await app.request('/api/users/me', {
      headers: makeAuthHeaders('usr-spoofed-domain'),
    }, env);
    assert.ok([200, 403, 404].includes(meRes.status));

    const afterUser = await d1.prepare('SELECT role, verification_status FROM users WHERE id = ?').bind('usr-spoofed-domain').first();
    assert.equal(afterUser.role, 'STUDENT', 'User role in D1 must NOT be modified to STUDIO_ADMIN by middleware');
    assert.notEqual(afterUser.role, 'STUDIO_ADMIN');
  });
});
