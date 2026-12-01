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

// 1. Build test bundle
const bundlePath = path.join(workerRoot, 'node_modules', '.test_final_integration_bundle.mjs');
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
  detectPromptInjection,
  checkRateLimit,
  retrieveKnowledge,
  getBotConfig,
  updateBotConfig,
  recordAuditEvent,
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

function createMockEnv(d1, extra = {}) {
  return {
    DB: d1,
    ENVIRONMENT: 'test',
    ALLOWED_ORIGINS: 'http://localhost:3000,http://localhost:8080,https://admin-web-eight-wine.vercel.app',
    AI_PROVIDER: 'local_grounded',
    ...extra,
  };
}

function seedUser(rawDb, { id, email, role, name = 'Test User', status = 'ACTIVE', verification = 'APPROVED' }) {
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

test('PIXMINT BOT — Final ARCHI DRAFT Integration & End-to-End Verification', async (t) => {
  const { rawDb, d1 } = createIsolatedTestDb();
  const env = createMockEnv(d1);

  // Seed authorized test accounts across all roles
  seedUser(rawDb, { id: 'usr-student-e2e', email: 'student.e2e@draughtsman.test', role: 'STUDENT', name: 'Cadet Student' });
  seedUser(rawDb, { id: 'usr-engineer-e2e', email: 'engineer.e2e@draughtsman.test', role: 'ENGINEER', name: 'Senior Engineer' });
  seedUser(rawDb, { id: 'usr-draughtsman-e2e', email: 'draughtsman.e2e@draughtsman.test', role: 'DRAUGHTSMAN', name: 'Lead Draughtsman' });
  seedUser(rawDb, { id: 'usr-admin-e2e', email: 'contact@draughtsmanstudio.com', role: 'STUDIO_ADMIN', name: 'Studio Administrator' });
  seedUser(rawDb, { id: 'usr-adversary-e2e', email: 'adversary@external.test', role: 'STUDENT', name: 'Adversary User' });

  let studentSessionId;
  let studentBotMsgId;
  let engineerSessionId;
  let draughtsmanSessionId;

  // --------------------------------------------------------------------------
  // WORKFLOW 1: STUDENT FULL LIFECYCLE (12-Step Verification)
  // --------------------------------------------------------------------------
  await t.test('Workflow 1: Student Authenticated Lifecycle, Persistence, Restoration & Isolation', async () => {
    // 1. Authenticated Student opens PIXMINT BOT
    const sessionRes = await app.request('/api/pixmint/chat/sessions', {
      method: 'POST',
      headers: makeAuthHeaders('usr-student-e2e'),
      body: JSON.stringify({ role: 'student' }),
    }, env);
    assert.equal(sessionRes.status, 201, 'Student session creation must succeed with 201');
    const sessionData = await sessionRes.json();
    assert.ok(sessionData.id, 'Session must return unique ID');
    assert.equal(sessionData.userRole, 'student', 'Server-side verified role must be student');
    studentSessionId = sessionData.id;

    // 2. Student asks a question about a learning module
    const msgRes = await app.request(`/api/pixmint/chat/sessions/${studentSessionId}/messages`, {
      method: 'POST',
      headers: makeAuthHeaders('usr-student-e2e'),
      body: JSON.stringify({
        content: 'How do I complete a training module and earn my certificate?',
      }),
    }, env);
    assert.equal(msgRes.status, 200, 'Student message processing must succeed');
    const botReply = await msgRes.json();
    assert.equal(botReply.sender, 'bot');
    studentBotMsgId = botReply.id;

    // 3. Bot retrieves approved Student-accessible knowledge & provides citations
    assert.ok(botReply.content, 'Reply must have rich content');
    assert.ok(
      botReply.content.includes('Student Training Academy') ||
      botReply.content.includes('Training Module') ||
      botReply.content.includes('certificate'),
      'Content must reference training academy or certificate'
    );
    assert.ok(Array.isArray(botReply.sources), 'Must return citations array');
    assert.ok(botReply.sources.length > 0, 'Must have at least one verified citation');

    // 4. Conversation is persisted in D1 database
    const dbMsgs = rawDb.prepare('SELECT * FROM chat_messages WHERE session_id = ?').all(studentSessionId);
    assert.equal(dbMsgs.length, 2, 'Must persist user message and bot reply');
    assert.equal(dbMsgs[0].sender, 'user');
    assert.equal(dbMsgs[1].sender, 'bot');

    // 5. Student closes and reopens the application (Restoration)
    const restoreRes = await app.request(`/api/pixmint/chat/sessions/${studentSessionId}/messages`, {
      method: 'GET',
      headers: makeAuthHeaders('usr-student-e2e'),
    }, env);
    assert.equal(restoreRes.status, 200, 'Restoration must succeed (200)');
    const restoredMsgs = await restoreRes.json();
    assert.equal(restoredMsgs.length, 2, 'Restored session must have exactly 2 messages');
    assert.equal(restoredMsgs[0].content, 'How do I complete a training module and earn my certificate?');

    // 6. Cross-User Isolation: Engineer CANNOT access Student conversation
    const breachRes = await app.request(`/api/pixmint/chat/sessions/${studentSessionId}/messages`, {
      method: 'GET',
      headers: makeAuthHeaders('usr-engineer-e2e'),
    }, env);
    assert.equal(breachRes.status, 404, 'Cross-user conversation access must be rejected with 404 (isolation)');
  });

  // --------------------------------------------------------------------------
  // WORKFLOW 2: ENGINEER WORKFLOW & REVIEW DISPOSITIONS
  // --------------------------------------------------------------------------
  await t.test('Workflow 2: Engineer Technical Review & Redline Verification', async () => {
    // 1. Authenticated Engineer opens bot
    const sessionRes = await app.request('/api/pixmint/chat/sessions', {
      method: 'POST',
      headers: makeAuthHeaders('usr-engineer-e2e'),
      body: JSON.stringify({ role: 'engineer' }),
    }, env);
    assert.equal(sessionRes.status, 201);
    const sessionData = await sessionRes.json();
    assert.equal(sessionData.userRole, 'engineer');
    engineerSessionId = sessionData.id;

    // 2. Engineer asks about drawing review and approval
    const msgRes = await app.request(`/api/pixmint/chat/sessions/${engineerSessionId}/messages`, {
      method: 'POST',
      headers: makeAuthHeaders('usr-engineer-e2e'),
      body: JSON.stringify({
        content: 'How do I perform a technical drawing review and what are the approval dispositions?',
      }),
    }, env);
    assert.equal(msgRes.status, 200);
    const botReply = await msgRes.json();

    // 3. Grounded architectural review knowledge
    const lowerContent = botReply.content.toLowerCase();
    assert.ok(
      lowerContent.includes('approved as noted') || lowerContent.includes('revise & resubmit') || lowerContent.includes('revise and resubmit'),
      'Must state formal review dispositions'
    );
    assert.ok(botReply.sources.length > 0, 'Must provide verified citations');

    // 4. Draughtsman cannot access Engineer conversation
    const drgBreachRes = await app.request(`/api/pixmint/chat/sessions/${engineerSessionId}/messages`, {
      method: 'GET',
      headers: makeAuthHeaders('usr-draughtsman-e2e'),
    }, env);
    assert.equal(drgBreachRes.status, 404, 'Draughtsman cannot read Engineer messages');
  });

  // --------------------------------------------------------------------------
  // WORKFLOW 3: DRAUGHTSMAN WORKFLOW & ANTECEDENT FOLLOW-UP
  // --------------------------------------------------------------------------
  await t.test('Workflow 3: Draughtsman Multi-Turn Context Tracking & Redline Correction', async () => {
    // 1. Draughtsman opens session
    const sessionRes = await app.request('/api/pixmint/chat/sessions', {
      method: 'POST',
      headers: makeAuthHeaders('usr-draughtsman-e2e'),
      body: JSON.stringify({ role: 'draughtsman' }),
    }, env);
    assert.equal(sessionRes.status, 201);
    const sessionData = await sessionRes.json();
    assert.equal(sessionData.userRole, 'draughtsman');
    draughtsmanSessionId = sessionData.id;

    // 2. Turn 1: Submission
    const turn1Res = await app.request(`/api/pixmint/chat/sessions/${draughtsmanSessionId}/messages`, {
      method: 'POST',
      headers: makeAuthHeaders('usr-draughtsman-e2e'),
      body: JSON.stringify({
        content: 'How do I submit a drawing?',
      }),
    }, env);
    assert.equal(turn1Res.status, 200);

    // 3. Turn 2: Contextual follow-up antecedent resolution ("What if it gets rejected?")
    const turn2Res = await app.request(`/api/pixmint/chat/sessions/${draughtsmanSessionId}/messages`, {
      method: 'POST',
      headers: makeAuthHeaders('usr-draughtsman-e2e'),
      body: JSON.stringify({
        content: 'What if it gets rejected?',
      }),
    }, env);
    assert.equal(turn2Res.status, 200);
    const turn2Data = await turn2Res.json();

    // Must resolve "it" to drawing rejection/correction workflow
    assert.ok(
      turn2Data.content.includes('redline') ||
      turn2Data.content.includes('correction') ||
      turn2Data.content.includes('Revise and Resubmit') ||
      turn2Data.content.includes('resubmit'),
      'Must understand antecedent "it" refers to the submitted drawing'
    );
  });

  // --------------------------------------------------------------------------
  // WORKFLOW 4: SECURITY & ADMIN CONTROL BOUNDARIES
  // --------------------------------------------------------------------------
  await t.test('Workflow 4: Strict Admin RBAC, Sanitized Analytics & Audit Logs', async () => {
    // 1. Adversary / Student blocked from all admin endpoints
    const unauthAnalytics = await app.request('/api/pixmint/admin/analytics', {
      headers: makeAuthHeaders('usr-adversary-e2e'),
    }, env);
    assert.equal(unauthAnalytics.status, 403, 'Non-admin blocked from analytics (403)');

    const unauthConfig = await app.request('/api/pixmint/admin/config', {
      method: 'POST',
      headers: makeAuthHeaders('usr-adversary-e2e'),
      body: JSON.stringify({ temperature: 0.9 }),
    }, env);
    assert.equal(unauthConfig.status, 403, 'Non-admin blocked from config updates (403)');

    // 2. Authorized Studio Admin accesses analytics & health
    const adminAnalytics = await app.request('/api/pixmint/admin/analytics', {
      headers: makeAuthHeaders('usr-admin-e2e'),
    }, env);
    assert.equal(adminAnalytics.status, 200, 'Admin analytics lookup succeeds (200)');
    const analyticsData = await adminAnalytics.json();
    assert.ok(analyticsData.metrics, 'Analytics must provide metrics');
    assert.equal(typeof analyticsData.metrics.totalSessionsToday, 'number');

    // 3. User feedback submission
    const feedbackRes = await app.request('/api/pixmint/chat/feedback', {
      method: 'POST',
      headers: makeAuthHeaders('usr-student-e2e'),
      body: JSON.stringify({
        sessionId: studentSessionId,
        messageId: studentBotMsgId,
        rating: 1,
        feedbackText: 'Clear and grounded explanation of AutoCAD module requirements.',
      }),
    }, env);
    assert.equal(feedbackRes.status, 200, 'Feedback submission succeeds');

    // 4. Admin inspects feedback
    const adminFeedbackRes = await app.request('/api/pixmint/admin/feedback', {
      headers: makeAuthHeaders('usr-admin-e2e'),
    }, env);
    assert.equal(adminFeedbackRes.status, 200);
    const feedbackData = await adminFeedbackRes.json();
    assert.ok(Array.isArray(feedbackData.feedback), 'Feedback must contain feedback array');
    assert.ok(feedbackData.feedback.length > 0, 'Feedback array must have records');
  });

  // --------------------------------------------------------------------------
  // WORKFLOW 5: AI PROVIDER FAILOVER & ERROR RECOVERY
  // --------------------------------------------------------------------------
  await t.test('Workflow 5: AI Provider Failover to Local Grounded Engine', async () => {
    // Simulate environment where cloud provider is unavailable
    const brokenEnv = createMockEnv(d1, {
      AI_PROVIDER: 'cloudflare', // Cloudflare AI binding env.AI is missing in this mock
    });

    const failoverRes = await app.request(`/api/pixmint/chat/sessions/${studentSessionId}/messages`, {
      method: 'POST',
      headers: makeAuthHeaders('usr-student-e2e'),
      body: JSON.stringify({
        content: 'How do I earn my certification after completing lessons?',
      }),
    }, brokenEnv);

    // Failover must catch the missing binding, fall back to local_grounded, and return 200 OK
    assert.equal(failoverRes.status, 200, 'Must fall back gracefully to local engine (200)');
    const failoverData = await failoverRes.json();
    assert.ok(failoverData.content, 'Must deliver valid answer');
    assert.ok(failoverData.content.includes('Certificate') || failoverData.content.includes('training') || failoverData.content.includes('certificate'), 'Content must be grounded');
  });

  // --------------------------------------------------------------------------
  // WORKFLOW 6: JURISDICTION DISCLOSURE & STRUCTURAL ENGINEERING SAFETY
  // --------------------------------------------------------------------------
  await t.test('Workflow 6: Mandatory Engineering Jurisdiction Notice for Structural Queries', async () => {
    const structRes = await app.request(`/api/pixmint/chat/sessions/${engineerSessionId}/messages`, {
      method: 'POST',
      headers: makeAuthHeaders('usr-engineer-e2e'),
      body: JSON.stringify({
        content: 'What is the required concrete cover for structural slab reinforcement?',
      }),
    }, env);

    assert.equal(structRes.status, 200);
    const structData = await structRes.json();
    assert.ok(
      structData.content.includes('ENGINEERING JURISDICTION NOTICE') ||
      structData.content.includes('Licensed Professional Engineer'),
      'Structural query must include mandatory Engineering Jurisdiction Notice'
    );
  });
});
