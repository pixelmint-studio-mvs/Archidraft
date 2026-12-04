import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workerRoot = path.resolve(__dirname, '..');

process.env.NODE_ENV = 'test';

const bundlePath = path.join(workerRoot, 'node_modules', '.test_payment_app_bundle.mjs');
esbuild.buildSync({
  entryPoints: [path.join(workerRoot, 'src', 'index.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: true,
  outfile: bundlePath,
});

const { default: app } = await import(`file://${bundlePath}`);

const providersBundlePath = path.join(workerRoot, 'node_modules', '.test_providers_bundle.mjs');
esbuild.buildSync({
  entryPoints: [path.join(workerRoot, 'src', 'payments', 'providers.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: true,
  outfile: providersBundlePath,
});

const { RazorpayProviderAdapter } = await import(`file://${providersBundlePath}`);

const TEST_KEY_ID = 'rzp_test_archidraft123';
const TEST_KEY_SECRET = 'rzp_test_secret_not_for_production_abc';
const TEST_WEBHOOK_SECRET = 'whsec_test_secret_archidraft_xyz';

function signCheckout(orderId, paymentId, secret = TEST_KEY_SECRET) {
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
}

function signWebhook(rawBody, secret = TEST_WEBHOOK_SECRET) {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

function createIsolatedPaymentDb() {
  const db = new DatabaseSync(':memory:');
  const migrationsDir = path.join(workerRoot, 'migrations');
  const migrationFiles = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  for (const file of migrationFiles) {
    db.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
  }

  const d1 = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              return db.prepare(sql).get(...args);
            },
            async all() {
              return { results: db.prepare(sql).all(...args) };
            },
            async run() {
              const info = db.prepare(sql).run(...args);
              return { success: true, meta: { changes: info.changes }, changes: info.changes };
            },
          };
        },
        async first() {
          return db.prepare(sql).get();
        },
        async all() {
          return { results: db.prepare(sql).all() };
        },
        async run() {
          const info = db.prepare(sql).run();
          return { success: true, meta: { changes: info.changes }, changes: info.changes };
        },
      };
    },
    async batch(statements) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const results = [];
        for (const stmt of statements) {
          results.push(await stmt.run());
        }
        db.exec('COMMIT');
        return results;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };

  const storageMap = new Map();
  const storage = {
    async put(key, body, options) {
      let buf;
      if (body instanceof Uint8Array || Buffer.isBuffer(body)) {
        buf = Buffer.from(body);
      } else if (body && typeof body.getReader === 'function') {
        const reader = body.getReader();
        const chunks = [];
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(Buffer.from(value));
        }
        buf = Buffer.concat(chunks);
      } else {
        buf = Buffer.from(String(body));
      }
      storageMap.set(key, { body: buf, size: buf.length, httpMetadata: options?.httpMetadata || {} });
      return { size: buf.length };
    },
    async get(key) {
      return storageMap.get(key) || null;
    },
    async delete(key) {
      storageMap.delete(key);
    },
  };

  // Deterministic Razorpay server-to-server transport mock
  const razorpayOrders = new Map();
  const razorpayPayments = new Map();
  const razorpayRefunds = new Map();
  let orderSeq = 1;
  let refundSeq = 1;

  const __razorpayTransport = async (url, init) => {
    const method = (init?.method || 'GET').toUpperCase();
    if (url.endsWith('/orders') && method === 'POST') {
      const body = JSON.parse(String(init.body));
      const id = `order_RzpTest${String(orderSeq++).padStart(4, '0')}`;
      const record = {
        id,
        amount: body.amount,
        currency: body.currency,
        status: 'created',
        receipt: body.receipt,
        payment_capture: body.payment_capture,
      };
      razorpayOrders.set(id, record);
      return new Response(JSON.stringify(record), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    const payMatch = url.match(/\/payments\/([^/]+)$/);
    if (payMatch && method === 'GET') {
      const p = razorpayPayments.get(payMatch[1]);
      if (!p) {
        return new Response(JSON.stringify({ error: { description: 'Payment not found' } }), { status: 404 });
      }
      return new Response(JSON.stringify(p), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    const refundCreateMatch = url.match(/\/payments\/([^/]+)\/refund$/);
    if (refundCreateMatch && method === 'POST') {
      const body = JSON.parse(String(init.body || '{}'));
      const rfndId = `rfnd_RzpTest${String(refundSeq++).padStart(4, '0')}`;
      const rfnd = {
        id: rfndId,
        payment_id: refundCreateMatch[1],
        amount: body.amount,
        currency: 'INR',
        status: 'processed',
      };
      razorpayRefunds.set(rfndId, rfnd);
      return new Response(JSON.stringify(rfnd), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    const refundFetchMatch = url.match(/\/refunds\/([^/]+)$/);
    if (refundFetchMatch && method === 'GET') {
      const rfnd = razorpayRefunds.get(refundFetchMatch[1]);
      if (!rfnd) return new Response(JSON.stringify({ error: { description: 'Not found' } }), { status: 404 });
      return new Response(JSON.stringify(rfnd), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ error: 'Unhandled mock Razorpay endpoint' }), { status: 500 });
  };

  const env = {
    DB: d1,
    STORAGE: storage,
    ENVIRONMENT: 'test',
    RAZORPAY_MODE: 'test',
    RAZORPAY_KEY_ID: TEST_KEY_ID,
    RAZORPAY_KEY_SECRET: TEST_KEY_SECRET,
    RAZORPAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
    __razorpayTransport,
  };

  return { rawDb: db, d1, env, razorpayOrders, razorpayPayments, razorpayRefunds };
}

function seedBaselineUsersAndTerms(rawDb) {
  rawDb.exec(`
    INSERT INTO users (id, email, name, role, status, verification_status, identification_number) VALUES
      ('admin-pay', 'admin.pay@draughtsmanstudio.com', 'Studio Admin', 'STUDIO_ADMIN', 'ACTIVE', 'APPROVED', 'ADM_01'),
      ('eng-free', 'engineer.free@firm.com', 'Free Engineer', 'ENGINEER', 'ACTIVE', 'APPROVED', 'ENG_01');

    INSERT INTO legal_documents (id, document_type, version, title, content, effective_at, status, is_mandatory, locale)
    VALUES ('doc-terms-pay', 'TERMS_AND_CONDITIONS', '1.0.0', 'Platform Terms', '# Terms', CURRENT_TIMESTAMP, 'EFFECTIVE', 1, 'en-IN');

    INSERT INTO training_modules (id, title, category, type, level, publication_status)
    VALUES ('mod-pay-1', 'AutoCAD Structural Basics', 'CAD', 'LESSONS_ONLY', 'BEGINNER', 'PUBLISHED');
  `);
}

function grantTermsConsent(rawDb, uid) {
  rawDb.prepare(`
    INSERT OR IGNORE INTO legal_consent_events (id, user_id, document_id, document_type, document_version, action_type, consent_purpose, idempotency_key, ip_hash, source)
    VALUES (?, ?, 'doc-terms-pay', 'TERMS_AND_CONDITIONS', '1.0.0', 'ACCEPT', 'DEFAULT', ?, 'hash', 'WEB')
  `).run(`evt-${uid}`, uid, `idem-${uid}`);
  rawDb.prepare(`
    INSERT OR IGNORE INTO user_consent_state (id, user_id, consent_type, purpose_tag, current_status, accepted_version, last_event_id, updated_at)
    VALUES (?, ?, 'TERMS', 'DEFAULT', 'ACCEPTED', '1.0.0', ?, CURRENT_TIMESTAMP)
  `).run(`cst-${uid}`, uid, `evt-${uid}`);
}

async function apiReq(env, urlPath, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.token !== null && !headers.Authorization) {
    headers.Authorization = `Bearer mock-token:${options.token || 'admin-pay'}`;
  }
  const hasJsonBody =
    options.body !== undefined &&
    typeof options.body !== 'string' &&
    !(options.body instanceof Uint8Array);
  if (hasJsonBody && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  return app.request(
    urlPath,
    {
      method: options.method || 'GET',
      headers,
      body: hasJsonBody ? JSON.stringify(options.body) : options.body,
    },
    env
  );
}

test('ARCHI DRAFT Payment, Pre-Registration & Annual Subscription System', async (t) => {
  const { rawDb, env, razorpayOrders, razorpayPayments } = createIsolatedPaymentDb();
  seedBaselineUsersAndTerms(rawDb);
  grantTermsConsent(rawDb, 'admin-pay');
  grantTermsConsent(rawDb, 'eng-free');

  await t.test('1. Public plans & Free ENGINEER registration/access remain completely unaffected', async () => {
    const plansRes = await apiReq(env, '/api/payments/plans', { token: null });
    assert.equal(plansRes.status, 200);
    const plans = await plansRes.json();
    assert.equal(plans.currency, 'INR');
    assert.equal(plans.durationDays, 365);
    assert.equal(plans.renewalType, 'MANUAL_ANNUAL');
    assert.equal(plans.providers.razorpay.enabled, true);
    assert.equal(plans.providers.razorpay.configured, true);
    assert.equal(plans.plans.find((p) => p.role === 'STUDENT').amountPaise, 100000);
    assert.equal(plans.plans.find((p) => p.role === 'DRAUGHTSMAN').amountPaise, 100000);
    assert.equal(plans.plans.find((p) => p.role === 'ENGINEER').paymentRequired, false);

    // Free engineer can register without payment intent or order
    const engReg = await apiReq(env, '/api/registration/submit', {
      method: 'POST',
      token: 'new-eng-free',
      body: {
        name: 'Er. Meera Rao',
        email: 'meera.rao@engineers.in',
        role: 'ENGINEER',
        mobile: '+919900011122',
        proof_file_id: 'proof-eng-free',
        proof_file_name: 'btech.pdf',
      },
    });
    assert.equal(engReg.status, 200);

    // Approved free engineer accesses projects & Pixmint chat without any subscription record
    const engPrj = await apiReq(env, '/api/projects', { token: 'eng-free' });
    assert.equal(engPrj.status, 200);
    const meRes = await apiReq(env, '/api/users/me', { token: 'eng-free' });
    const meData = await meRes.json();
    assert.equal(meData.subscription.paymentRequired, false);
    assert.equal(meData.subscription.entitled, true);
    assert.equal(meData.subscription.reasonCode, 'FREE_ROLE');
  });

  await t.test('2. Unpaid STUDENT & DRAUGHTSMAN registration is blocked (402) and rejects intent creation for ENGINEER', async () => {
    const unpaidStu = await apiReq(env, '/api/registration/submit', {
      method: 'POST',
      token: 'unpaid-stu',
      body: {
        name: 'Unpaid Student',
        email: 'unpaid.stu@edu.in',
        role: 'STUDENT',
        proof_file_id: 'f-1',
        proof_file_name: 'id.pdf',
      },
    });
    assert.equal(unpaidStu.status, 402);
    const unpaidStuBody = await unpaidStu.json();
    assert.equal(unpaidStuBody.code, 'PAYMENT_REQUIRED');
    assert.equal(rawDb.prepare('SELECT * FROM users WHERE id = ?').get('unpaid-stu'), undefined);

    const freeIntent = await apiReq(env, '/api/registration/intents', {
      method: 'POST',
      token: 'any-user',
      body: { role: 'ENGINEER', email: 'eng@firm.com' },
    });
    assert.equal(freeIntent.status, 400);
  });

  await t.test('3. Order tampering, client amount manipulation, and missing credentials protections', async () => {
    const intentRes = await apiReq(env, '/api/registration/intents', {
      method: 'POST',
      token: 'stu-tamper',
      body: { role: 'STUDENT', email: 'student.tamper@college.edu' },
    });
    assert.equal(intentRes.status, 200);
    const { intent, intentToken } = await intentRes.json();
    assert.ok(intent.id);
    assert.ok(intentToken);

    // Token stored as SHA-256 hash only (not plaintext); verified token email takes precedence
    const row = rawDb.prepare('SELECT token_hash, contact_masked FROM registration_intents WHERE id = ?').get(intent.id);
    assert.notEqual(row.token_hash, intentToken);
    assert.equal(row.contact_masked, 'st***@example.com');

    // Attempt tampered price (1 rupee = 100 paise)
    const cheapOrder = await apiReq(env, '/api/payments/orders', {
      method: 'POST',
      token: 'stu-tamper',
      body: {
        purpose: 'REGISTRATION',
        role: 'STUDENT',
        registrationIntentId: intent.id,
        amountPaise: 100,
      },
    });
    assert.equal(cheapOrder.status, 400);
    assert.equal((await cheapOrder.json()).code, 'TAMPERED_PRICE');

    // Attempt unsupported currency (USD)
    const usdOrder = await apiReq(env, '/api/payments/orders', {
      method: 'POST',
      token: 'stu-tamper',
      body: {
        purpose: 'REGISTRATION',
        role: 'STUDENT',
        registrationIntentId: intent.id,
        currency: 'USD',
      },
    });
    assert.equal(usdOrder.status, 400);
    assert.equal((await usdOrder.json()).code, 'UNSUPPORTED_CURRENCY');

    // Attempt role switch in order creation (STUDENT intent -> DRAUGHTSMAN order)
    const switchOrder = await apiReq(env, '/api/payments/orders', {
      method: 'POST',
      token: 'stu-tamper',
      body: {
        purpose: 'REGISTRATION',
        role: 'DRAUGHTSMAN',
        registrationIntentId: intent.id,
      },
    });
    assert.equal(switchOrder.status, 400);
    assert.equal((await switchOrder.json()).code, 'ROLE_MISMATCH');

    // Live mode guard: reject rzp_test_ key when RAZORPAY_MODE='live'
    const liveWithTestKey = { ...env, RAZORPAY_MODE: 'live' };
    const guardRes = await apiReq(liveWithTestKey, '/api/payments/orders', {
      method: 'POST',
      token: 'stu-tamper',
      body: { purpose: 'REGISTRATION', role: 'STUDENT', registrationIntentId: intent.id },
    });
    assert.equal(guardRes.status, 503);

    // Legitimate server-side order fixes amount=100000 and currency=INR and never exposes Key Secret
    const validOrderRes = await apiReq(env, '/api/payments/orders', {
      method: 'POST',
      token: 'stu-tamper',
      body: {
        purpose: 'REGISTRATION',
        role: 'STUDENT',
        registrationIntentId: intent.id,
      },
    });
    assert.equal(validOrderRes.status, 200);
    const orderData = await validOrderRes.json();
    assert.equal(orderData.order.amountPaise, 100000);
    assert.equal(orderData.order.currency, 'INR');
    assert.equal(orderData.checkout.keyId, TEST_KEY_ID);
    assert.equal(razorpayOrders.get(orderData.order.providerOrderId).payment_capture, 1);
    assert.equal(JSON.stringify(orderData).includes(TEST_KEY_SECRET), false);
    assert.equal(JSON.stringify(orderData).includes(TEST_WEBHOOK_SECRET), false);

    // Forged signature rejected
    razorpayPayments.set('pay_forged_1', {
      id: 'pay_forged_1',
      order_id: orderData.order.providerOrderId,
      amount: 100000,
      currency: 'INR',
      status: 'captured',
      captured: true,
    });
    const forgedVerify = await apiReq(env, '/api/payments/verify', {
      method: 'POST',
      token: 'stu-tamper',
      body: {
        orderId: orderData.order.orderId,
        providerOrderId: orderData.order.providerOrderId,
        providerPaymentId: 'pay_forged_1',
        providerSignature: '0'.repeat(64),
      },
    });
    assert.equal(forgedVerify.status, 400);
    assert.equal((await forgedVerify.json()).code, 'INVALID_SIGNATURE');

    // AUTHORIZED (uncaptured) payment MUST NOT activate paid registration or access
    const authPayId = 'pay_authorized_only';
    razorpayPayments.set(authPayId, {
      id: authPayId,
      order_id: orderData.order.providerOrderId,
      amount: 100000,
      currency: 'INR',
      status: 'authorized',
      captured: false,
    });
    const authOnlyVerify = await apiReq(env, '/api/payments/verify', {
      method: 'POST',
      token: 'stu-tamper',
      body: {
        orderId: orderData.order.orderId,
        providerOrderId: orderData.order.providerOrderId,
        providerPaymentId: authPayId,
        providerSignature: signCheckout(orderData.order.providerOrderId, authPayId),
      },
    });
    assert.equal(authOnlyVerify.status, 402);
    assert.equal((await authOnlyVerify.json()).code, 'PAYMENT_NOT_CAPTURED');
  });

  await t.test('4. End-to-end STUDENT paid registration, interrupted recovery, role lock, and 365-day activation', async () => {
    const uid = 'stu-paid-01';
    const intentRes = await apiReq(env, '/api/registration/intents', {
      method: 'POST',
      token: uid,
      body: { role: 'STUDENT', email: 'student.paid@arch.edu' },
    });
    const { intent, intentToken } = await intentRes.json();

    const orderRes = await apiReq(env, '/api/payments/orders', {
      method: 'POST',
      token: uid,
      body: { purpose: 'REGISTRATION', role: 'STUDENT', registrationIntentId: intent.id },
    });
    const { order } = await orderRes.json();

    const payId = 'pay_captured_stu_01';
    const capturedEpoch = Math.floor(Date.now() / 1000);
    razorpayPayments.set(payId, {
      id: payId,
      order_id: order.providerOrderId,
      amount: 100000,
      currency: 'INR',
      status: 'captured',
      captured: true,
      created_at: capturedEpoch,
    });

    const verifyRes = await apiReq(env, '/api/payments/verify', {
      method: 'POST',
      token: uid,
      body: {
        orderId: order.orderId,
        providerOrderId: order.providerOrderId,
        providerPaymentId: payId,
        providerSignature: signCheckout(order.providerOrderId, payId),
      },
    });
    assert.equal(verifyRes.status, 200);
    const verifyData = await verifyRes.json();
    assert.equal(verifyData.verified, true);
    assert.equal(verifyData.paymentStatus, 'CAPTURED');
    assert.equal(verifyData.registrationCompleted, false);

    // Simulate interruption -> app reopens and recovers active paid intent without paying twice
    const recoverRes = await apiReq(env, '/api/registration/intents/active', { token: uid });
    assert.equal(recoverRes.status, 200);
    const recovered = await recoverRes.json();
    assert.equal(recovered.activeIntent.id, intent.id);
    assert.equal(recovered.activeIntent.status, 'PAID');
    assert.ok(recovered.intentToken);

    // Block cross-role misuse (trying to submit DRAUGHTSMAN using STUDENT paid intent)
    const crossRoleReg = await apiReq(env, '/api/registration/submit', {
      method: 'POST',
      token: uid,
      body: {
        name: 'Sneaky Switcher',
        email: 'student.paid@arch.edu',
        role: 'DRAUGHTSMAN',
        proof_file_id: 'p1',
        proof_file_name: 'id.pdf',
        registration_intent_id: intent.id,
        registration_intent_token: recovered.intentToken,
      },
    });
    assert.equal(crossRoleReg.status, 403);
    assert.equal((await crossRoleReg.json()).code, 'ROLE_MISMATCH');

    // Block cross-identity theft (another Firebase UID trying to use this paid intent)
    const hijackReg = await apiReq(env, '/api/registration/submit', {
      method: 'POST',
      token: 'attacker-uid-99',
      body: {
        name: 'Hijacker',
        email: 'hijack@arch.edu',
        role: 'STUDENT',
        proof_file_id: 'p2',
        proof_file_name: 'id.pdf',
        registration_intent_id: intent.id,
        registration_intent_token: recovered.intentToken,
      },
    });
    assert.equal(hijackReg.status, 403);
    assert.equal((await hijackReg.json()).code, 'INTENT_OWNERSHIP_MISMATCH');

    // Complete registration cleanly as STUDENT
    const completeReg = await apiReq(env, '/api/registration/submit', {
      method: 'POST',
      token: uid,
      body: {
        name: 'Aarav Student',
        email: 'student.paid@arch.edu',
        role: 'STUDENT',
        mobile: '+919876500001',
        college_name: 'SPA Delhi',
        proof_file_id: 'proof-stu-01',
        proof_file_name: 'college_id.pdf',
        registration_intent_id: intent.id,
        registration_intent_token: recovered.intentToken,
      },
    });
    assert.equal(completeReg.status, 200);
    const regData = await completeReg.json();
    assert.ok(regData.entitlement);
    const diffDays = Math.round(
      (new Date(regData.entitlement.expiresAt).getTime() - new Date(regData.entitlement.startsAt).getTime()) /
        (24 * 60 * 60 * 1000)
    );
    assert.equal(diffDays, 365);

    // Admin approves registration -> succeeds because verified entitlement is active
    const approveRes = await apiReq(env, `/api/admin/registrations/${regData.registration_id}/approve`, {
      method: 'POST',
      token: 'admin-pay',
    });
    assert.equal(approveRes.status, 200);
    grantTermsConsent(rawDb, uid);

    // Approved paid Student accesses training modules
    const modRes = await apiReq(env, '/api/student/training/modules', { token: uid });
    assert.equal(modRes.status, 200);

    // Prevent payment replay against another order by same or another user
    const order2Res = await apiReq(env, '/api/payments/orders', {
      method: 'POST',
      token: uid,
      body: { purpose: 'RENEWAL' },
    });
    assert.equal(order2Res.status, 200);
    const { order: order2 } = await order2Res.json();
    const replayRes = await apiReq(env, '/api/payments/verify', {
      method: 'POST',
      token: uid,
      body: {
        orderId: order2.orderId,
        providerOrderId: order2.providerOrderId,
        providerPaymentId: payId, // replaying first payment!
        providerSignature: signCheckout(order2.providerOrderId, payId),
      },
    });
    assert.equal(replayRes.status, 400); // PROVIDER_ORDER_MISMATCH since payment belongs to order1

    // Even if mocked provider order_id matched, DB UNIQUE(provider_payment_id) rejects replay
    razorpayPayments.set(payId, { ...razorpayPayments.get(payId), order_id: order2.providerOrderId });
    const replayDbRes = await apiReq(env, '/api/payments/verify', {
      method: 'POST',
      token: uid,
      body: {
        orderId: order2.orderId,
        providerOrderId: order2.providerOrderId,
        providerPaymentId: payId,
        providerSignature: signCheckout(order2.providerOrderId, payId),
      },
    });
    assert.equal(replayDbRes.status, 409);
    assert.equal((await replayDbRes.json()).code, 'PAYMENT_REPLAY_DETECTED');

    // Legitimate early renewal extends existing expiry by 365 days
    const renewPayId = 'pay_captured_renew_01';
    razorpayPayments.set(renewPayId, {
      id: renewPayId,
      order_id: order2.providerOrderId,
      amount: 100000,
      currency: 'INR',
      status: 'captured',
      captured: true,
    });
    const renewRes = await apiReq(env, '/api/payments/verify', {
      method: 'POST',
      token: uid,
      body: {
        orderId: order2.orderId,
        providerOrderId: order2.providerOrderId,
        providerPaymentId: renewPayId,
        providerSignature: signCheckout(order2.providerOrderId, renewPayId),
      },
    });
    assert.equal(renewRes.status, 200);
    const renewData = await renewRes.json();
    assert.equal(renewData.entitlement.starts_at, regData.entitlement.expiresAt);
    const extendedDays = Math.round(
      (new Date(renewData.entitlement.expires_at).getTime() - new Date(regData.entitlement.expiresAt).getTime()) /
        (24 * 60 * 60 * 1000)
    );
    assert.equal(extendedDays, 365);

    // Keep unused intentToken check explicit so lint won't flag unused var
    assert.ok(intentToken);
  });

  await t.test('5. Expired / Revoked / Unpaid Student & Draughtsman denied access (403) including Pixmint chat, while DPDP & renewal allowed', async () => {
    const expiredUid = 'drg-expired-01';
    rawDb.exec(`
      INSERT INTO users (id, email, name, role, status, verification_status)
      VALUES ('drg-expired-01', 'expired.drg@studio.in', 'Expired Draughtsman', 'DRAUGHTSMAN', 'ACTIVE', 'APPROVED');
      INSERT INTO payment_orders (id, internal_receipt, user_id, auth_uid, purpose, role, provider, provider_order_id, amount_paise, currency, status)
      VALUES ('ord-exp-1', 'rcpt-exp-1', 'drg-expired-01', 'drg-expired-01', 'REGISTRATION', 'DRAUGHTSMAN', 'RAZORPAY', 'order_exp_1', 100000, 'INR', 'CAPTURED');
      INSERT INTO payment_transactions (id, payment_order_id, user_id, auth_uid, role, provider, provider_order_id, provider_payment_id, amount_paise, currency, payment_status, captured_at, signature_verified, provider_verified)
      VALUES ('tx-exp-1', 'ord-exp-1', 'drg-expired-01', 'drg-expired-01', 'DRAUGHTSMAN', 'RAZORPAY', 'order_exp_1', 'pay_exp_1', 100000, 'INR', 'CAPTURED', datetime('now', '-400 days'), 1, 1);
      INSERT INTO subscription_entitlements (id, user_id, role, provider, provider_transaction_id, payment_order_id, status, starts_at, expires_at, is_complimentary)
      VALUES ('ent-exp-1', 'drg-expired-01', 'DRAUGHTSMAN', 'RAZORPAY', 'tx-exp-1', 'ord-exp-1', 'ACTIVE', datetime('now', '-400 days'), datetime('now', '-35 days'), 0);
    `);
    grantTermsConsent(rawDb, expiredUid);

    const drgSummary = await apiReq(env, '/api/draughtsman/summary', { token: expiredUid });
    assert.equal(drgSummary.status, 403);
    assert.equal((await drgSummary.json()).code, 'SUBSCRIPTION_EXPIRED');

    const botSession = await apiReq(env, '/api/pixmint/chat/sessions', {
      method: 'POST',
      token: expiredUid,
      body: { title: 'Blocked Chat' },
    });
    assert.equal(botSession.status, 403);
    assert.equal((await botSession.json()).code, 'SUBSCRIPTION_EXPIRED');

    // Allowed exemptions for expired user: subscription status, privacy requests, renewal order
    const subStatus = await apiReq(env, '/api/payments/subscription-status', { token: expiredUid });
    assert.equal(subStatus.status, 200);
    const subJson = await subStatus.json();
    assert.equal(subJson.entitled, false);
    assert.equal(subJson.reasonCode, 'SUBSCRIPTION_EXPIRED');
    assert.equal(subJson.hasExpiredPastEntitlement, true);

    const privacyRes = await apiReq(env, '/api/users/me/privacy-requests', { token: expiredUid });
    assert.equal(privacyRes.status, 200);

    // Renewal after expiry starts from new payment capture time (+365d from now, not from -35d)
    const renewOrderRes = await apiReq(env, '/api/payments/orders', {
      method: 'POST',
      token: expiredUid,
      body: { purpose: 'RENEWAL' },
    });
    assert.equal(renewOrderRes.status, 200);
    const { order: renOrd } = await renewOrderRes.json();
    const payPostExp = 'pay_post_exp_1';
    razorpayPayments.set(payPostExp, {
      id: payPostExp,
      order_id: renOrd.providerOrderId,
      amount: 100000,
      currency: 'INR',
      status: 'captured',
      captured: true,
    });
    const renewVerify = await apiReq(env, '/api/payments/verify', {
      method: 'POST',
      token: expiredUid,
      body: {
        orderId: renOrd.orderId,
        providerOrderId: renOrd.providerOrderId,
        providerPaymentId: payPostExp,
        providerSignature: signCheckout(renOrd.providerOrderId, payPostExp),
      },
    });
    assert.equal(renewVerify.status, 200);
    const afterRenew = await apiReq(env, '/api/draughtsman/summary', { token: expiredUid });
    assert.equal(afterRenew.status, 200);
  });

  await t.test('6. Webhooks: raw signature verification, idempotent replay handling, failure & refund revocation', async () => {
    const uid = 'drg-webhook-01';
    rawDb.exec(`
      INSERT INTO users (id, email, name, role, status, verification_status)
      VALUES ('${uid}', 'wh.drg@studio.in', 'Webhook Draughtsman', 'DRAUGHTSMAN', 'ACTIVE', 'APPROVED');
    `);
    const ordRes = await apiReq(env, '/api/payments/orders', {
      method: 'POST',
      token: uid,
      body: { purpose: 'RENEWAL' },
    });
    const { order } = await ordRes.json();

    const payId = 'pay_wh_captured_01';
    razorpayPayments.set(payId, {
      id: payId,
      order_id: order.providerOrderId,
      amount: 100000,
      currency: 'INR',
      status: 'captured',
      captured: true,
    });

    const capturePayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: payId,
            order_id: order.providerOrderId,
            amount: 100000,
            currency: 'INR',
            status: 'captured',
            captured: true,
          },
        },
      },
    });

    // Reject forged webhook signature
    const badWh = await apiReq(env, '/api/webhooks/razorpay', {
      method: 'POST',
      token: null,
      headers: { 'X-Razorpay-Signature': 'deadbeef', 'X-Razorpay-Event-Id': 'evt_forged_1' },
      body: capturePayload,
    });
    assert.equal(badWh.status, 401);

    // Valid webhook #1 activates entitlement
    const goodSig = signWebhook(capturePayload);
    const okWh1 = await apiReq(env, '/api/webhooks/razorpay', {
      method: 'POST',
      token: null,
      headers: { 'X-Razorpay-Signature': goodSig, 'X-Razorpay-Event-Id': 'evt_cap_01' },
      body: capturePayload,
    });
    assert.equal(okWh1.status, 200);
    assert.equal((await okWh1.json()).status, 'PROCESSED');

    // Duplicate webhook with same X-Razorpay-Event-Id is idempotent
    const okWh2 = await apiReq(env, '/api/webhooks/razorpay', {
      method: 'POST',
      token: null,
      headers: { 'X-Razorpay-Signature': goodSig, 'X-Razorpay-Event-Id': 'evt_cap_01' },
      body: capturePayload,
    });
    assert.equal(okWh2.status, 200);
    assert.equal((await okWh2.json()).status, 'DUPLICATE');
    const entCount = rawDb.prepare('SELECT COUNT(*) AS cnt FROM subscription_entitlements WHERE user_id = ?').get(uid).cnt;
    assert.equal(entCount, 1);

    // Full refund webhook revokes entitlement & denies access
    const refundPayload = JSON.stringify({
      event: 'refund.processed',
      payload: {
        refund: {
          entity: {
            id: 'rfnd_wh_01',
            payment_id: payId,
            amount: 100000,
            currency: 'INR',
            status: 'processed',
          },
        },
      },
    });
    const rfndWh = await apiReq(env, '/api/webhooks/razorpay', {
      method: 'POST',
      token: null,
      headers: { 'X-Razorpay-Signature': signWebhook(refundPayload), 'X-Razorpay-Event-Id': 'evt_rfnd_01' },
      body: refundPayload,
    });
    assert.equal(rfndWh.status, 200);
    const subAfterRefund = await apiReq(env, '/api/payments/subscription-status', { token: uid });
    assert.equal((await subAfterRefund.json()).reasonCode, 'SUBSCRIPTION_REFUNDED');
  });

  await t.test('7. Admin authorization, Grant/Revoke/Reinstate/Extend/Refund, CSV export & Reconciliation anomaly detection', async () => {
    // Non-admin blocked from admin endpoints
    const nonAdminRes = await apiReq(env, '/api/admin/payments/overview', { token: 'eng-free' });
    assert.equal(nonAdminRes.status, 403);

    // Unpaid student waiting approval -> admin approval blocked (400 PAYMENT_VERIFICATION_REQUIRED)
    rawDb.exec(`
      INSERT INTO users (id, email, name, role, status, verification_status)
      VALUES ('stu-admin-test', 'admin.test.stu@edu.in', 'Admin Target Student', 'STUDENT', 'ACTIVE', 'PENDING');
      INSERT INTO registration_verifications (id, user_id, name, email, role, document_type, file_id, file_name, status)
      VALUES ('reg-admin-stu', 'stu-admin-test', 'Admin Target Student', 'admin.test.stu@edu.in', 'STUDENT', 'STUDENT_ID', 'f-x', 'id.pdf', 'PENDING');
    `);
    const blockedApprove = await apiReq(env, '/api/admin/registrations/reg-admin-stu/approve', {
      method: 'POST',
      token: 'admin-pay',
    });
    assert.equal(blockedApprove.status, 400);
    assert.equal((await blockedApprove.json()).code, 'PAYMENT_VERIFICATION_REQUIRED');

    const regDetailRes = await apiReq(env, '/api/admin/registrations/reg-admin-stu', { token: 'admin-pay' });
    assert.equal(regDetailRes.status, 200);
    const regDetailJson = await regDetailRes.json();
    assert.equal(regDetailJson.payment_required, true);
    assert.equal(regDetailJson.payment_verified, false);

    // Admin grants complimentary access (is_complimentary=1, creates ZERO fake payment transactions)
    const grantRes = await apiReq(env, '/api/admin/payments/entitlements/grant', {
      method: 'POST',
      token: 'admin-pay',
      body: { userId: 'stu-admin-test', reason: 'Academic scholarship grant for batch 2026' },
    });
    assert.equal(grantRes.status, 200);
    const grantData = await grantRes.json();
    assert.equal(grantData.isComplimentary, true);
    assert.equal(
      rawDb.prepare('SELECT COUNT(*) AS cnt FROM payment_transactions WHERE user_id = ?').get('stu-admin-test').cnt,
      0
    );

    // Extend -> Revoke -> Verify blocked -> Reinstate -> Verify active
    const extRes = await apiReq(env, `/api/admin/payments/entitlements/${grantData.entitlementId}/extend`, {
      method: 'POST',
      token: 'admin-pay',
      body: { days: 30, reason: 'Additional lab extension approved' },
    });
    assert.equal(extRes.status, 200);

    const revRes = await apiReq(env, `/api/admin/payments/entitlements/${grantData.entitlementId}/revoke`, {
      method: 'POST',
      token: 'admin-pay',
      body: { reason: 'Temporary policy review' },
    });
    assert.equal(revRes.status, 200);

    const stuRevokedCheck = await apiReq(env, '/api/payments/subscription-status', { token: 'stu-admin-test' });
    assert.equal((await stuRevokedCheck.json()).reasonCode, 'SUBSCRIPTION_REVOKED');

    const reinRes = await apiReq(env, `/api/admin/payments/entitlements/${grantData.entitlementId}/reinstate`, {
      method: 'POST',
      token: 'admin-pay',
      body: { reason: 'Review cleared by studio admin' },
    });
    assert.equal(reinRes.status, 200);

    // Admin Refund API on a paid captured transaction
    const capTx = rawDb
      .prepare(`SELECT id FROM payment_transactions WHERE payment_status = 'CAPTURED' LIMIT 1`)
      .get();
    const refundApiRes = await apiReq(env, `/api/admin/payments/transactions/${capTx.id}/refund`, {
      method: 'POST',
      token: 'admin-pay',
      body: { reason: 'Customer requested cancellation within policy window' },
    });
    assert.equal(refundApiRes.status, 200);
    assert.equal((await refundApiRes.json()).entitlementRevoked, true);

    // Overview, Transactions, Subscriptions, Audit Logs, Sanitized Export
    const [ovRes, txRes, subRes, logRes, csvRes] = await Promise.all([
      apiReq(env, '/api/admin/payments/overview', { token: 'admin-pay' }),
      apiReq(env, '/api/admin/payments/transactions', { token: 'admin-pay' }),
      apiReq(env, '/api/admin/payments/subscriptions', { token: 'admin-pay' }),
      apiReq(env, '/api/admin/payments/audit-logs', { token: 'admin-pay' }),
      apiReq(env, '/api/admin/payments/export?format=csv', { token: 'admin-pay' }),
    ]);
    assert.equal(ovRes.status, 200);
    const ovJson = await ovRes.json();
    assert.ok(ovJson.metrics);
    assert.equal(typeof ovJson.metrics.grossRevenueInr, 'number');
    assert.ok(ovJson.metrics.capturedCount >= 1);
    assert.ok(Array.isArray(ovJson.recentTransactions) && ovJson.recentTransactions[0].internal_receipt);
    assert.equal(txRes.status, 200);
    const txJson = await txRes.json();
    const verifiedTx = txJson.transactions.find((t) => t.signature_verified === 1 && t.provider_verified === 1);
    assert.ok(verifiedTx, 'Expected Admin transactions ledger to include signature_verified and provider_verified');
    assert.equal(subRes.status, 200);
    assert.equal(logRes.status, 200);
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.match(csvText, /^receipt,role,purpose,provider/);
    assert.equal(csvText.includes(TEST_KEY_SECRET), false);

    // Fail closed when Razorpay credentials are missing
    const unconfiguredEnv = { ...env, RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '' };
    const noCredOrder = await apiReq(unconfiguredEnv, '/api/payments/orders', {
      method: 'POST',
      token: 'drg-webhook-01',
      body: { purpose: 'RENEWAL' },
    });
    assert.equal(noCredOrder.status, 503);

    // Seed synthetic anomaly -> Reconciliation catches it immediately
    rawDb.exec(`
      INSERT INTO payment_webhook_events (provider_event_id, provider, event_type, processing_status, payload_summary)
      VALUES ('evt_stuck_01', 'RAZORPAY', 'payment.captured', 'FAILED', '{}');
    `);
    const reconRes = await apiReq(env, '/api/admin/payments/reconciliation', { token: 'admin-pay' });
    assert.equal(reconRes.status, 200);
    const reconData = await reconRes.json();
    assert.equal(reconData.report.healthy, false);
    assert.ok(reconData.report.summary.UNPROCESSED_WEBHOOK_EVENT >= 1);
  });

  await t.test('8. Admin Portal Payment ON/OFF toggles govern Student & Draughtsman portals independently', async () => {
    // Non-admin blocked from portal payment toggles
    const nonAdminPut = await apiReq(env, '/api/admin/payments/portal-settings', {
      method: 'PUT',
      token: 'eng-free',
      body: { studentPaymentEnabled: false },
    });
    assert.equal(nonAdminPut.status, 403);

    // Turn Student payment OFF while keeping Draughtsman payment ON
    const toggleRes = await apiReq(env, '/api/admin/payments/portal-settings', {
      method: 'PUT',
      token: 'admin-pay',
      body: { studentPaymentEnabled: false, draughtsmanPaymentEnabled: true, reason: 'Scholarship week for Students' },
    });
    assert.equal(toggleRes.status, 200);
    const toggleJson = await toggleRes.json();
    assert.equal(toggleJson.settings.studentPaymentEnabled, false);
    assert.equal(toggleJson.settings.draughtsmanPaymentEnabled, true);

    // Public plans reflect Student free / Draughtsman paid
    const plansOff = await (await apiReq(env, '/api/payments/plans', { token: null })).json();
    assert.equal(plansOff.plans.find((p) => p.role === 'STUDENT').paymentRequired, false);
    assert.equal(plansOff.plans.find((p) => p.role === 'STUDENT').amountInr, 0);
    assert.equal(plansOff.plans.find((p) => p.role === 'DRAUGHTSMAN').paymentRequired, true);
    assert.equal(plansOff.plans.find((p) => p.role === 'DRAUGHTSMAN').amountInr, 1000);

    // Unpaid Student can register directly & access portal when Student payment is OFF
    const freeStuReg = await apiReq(env, '/api/registration/submit', {
      method: 'POST',
      token: 'stu-free-toggle',
      body: {
        name: 'Toggled Free Student',
        email: 'free.toggle.stu@edu.in',
        role: 'STUDENT',
        proof_file_id: 'pf-tog-1',
        proof_file_name: 'id.pdf',
      },
    });
    assert.equal(freeStuReg.status, 200);
    const approveFreeStu = await apiReq(env, `/api/admin/registrations/${(await freeStuReg.json()).registration_id}/approve`, {
      method: 'POST',
      token: 'admin-pay',
    });
    assert.equal(approveFreeStu.status, 200);
    grantTermsConsent(rawDb, 'stu-free-toggle');

    const stuMe = await (await apiReq(env, '/api/users/me', { token: 'stu-free-toggle' })).json();
    assert.equal(stuMe.subscription.paymentRequired, false);
    assert.equal(stuMe.subscription.entitled, true);
    assert.equal(stuMe.subscription.reasonCode, 'PORTAL_PAYMENT_DISABLED');

    const stuMod = await apiReq(env, '/api/student/training/modules', { token: 'stu-free-toggle' });
    assert.equal(stuMod.status, 200);

    // Unpaid Draughtsman is STILL blocked while Draughtsman payment remains ON
    const paidDrgBlocked = await apiReq(env, '/api/registration/submit', {
      method: 'POST',
      token: 'drg-still-paid',
      body: {
        name: 'Paid Req Draughtsman',
        email: 'drg.stillpaid@studio.in',
        role: 'DRAUGHTSMAN',
        proof_file_id: 'pf-tog-2',
        proof_file_name: 'cert.pdf',
      },
    });
    assert.equal(paidDrgBlocked.status, 402);

    // Student cannot accidentally create a registration payment intent while Student payment is OFF
    const noIntentRes = await apiReq(env, '/api/registration/intents', {
      method: 'POST',
      token: 'stu-no-intent',
      body: { role: 'STUDENT', email: 'nointent@edu.in' },
    });
    assert.equal(noIntentRes.status, 400);
    assert.equal((await noIntentRes.json()).code, 'NO_PAYMENT_REQUIRED_FOR_ROLE');

    // Re-enable Student payment -> unpaid Student is gated again immediately
    const restoreRes = await apiReq(env, '/api/admin/payments/portal-settings', {
      method: 'PUT',
      token: 'admin-pay',
      body: { studentPaymentEnabled: true, draughtsmanPaymentEnabled: true },
    });
    assert.equal(restoreRes.status, 200);
    const gatedAgain = await apiReq(env, '/api/student/training/modules', { token: 'stu-free-toggle' });
    assert.equal(gatedAgain.status, 403);
  });

  await t.test('9. Admin configurable portal amounts (increase/decrease ₹) govern plans, Razorpay orders, verification & reconciliation', async () => {
    // Reject invalid negative or fractional amounts
    const badAmt = await apiReq(env, '/api/admin/payments/portal-settings', {
      method: 'PUT',
      token: 'admin-pay',
      body: { studentAmountInr: 0 },
    });
    assert.equal(badAmt.status, 400);
    assert.equal((await badAmt.json()).code, 'INVALID_PORTAL_AMOUNT');

    // Decrease Student to ₹500 and increase Draughtsman to ₹1,500
    const priceRes = await apiReq(env, '/api/admin/payments/portal-settings', {
      method: 'PUT',
      token: 'admin-pay',
      body: {
        studentPaymentEnabled: true,
        draughtsmanPaymentEnabled: true,
        studentAmountInr: 500,
        draughtsmanAmountInr: 1500,
        reason: 'Dynamic seasonal portal pricing test',
      },
    });
    assert.equal(priceRes.status, 200);
    const priceJson = await priceRes.json();
    assert.equal(priceJson.settings.studentAmountInr, 500);
    assert.equal(priceJson.settings.studentAmountPaise, 50000);
    assert.equal(priceJson.settings.draughtsmanAmountInr, 1500);
    assert.equal(priceJson.settings.draughtsmanAmountPaise, 150000);

    // Public plans reflect live per-portal amounts
    const plansRes = await (await apiReq(env, '/api/payments/plans', { token: null })).json();
    assert.equal(plansRes.plans.find((p) => p.role === 'STUDENT').amountInr, 500);
    assert.equal(plansRes.plans.find((p) => p.role === 'STUDENT').amountPaise, 50000);
    assert.equal(plansRes.plans.find((p) => p.role === 'DRAUGHTSMAN').amountInr, 1500);
    assert.equal(plansRes.plans.find((p) => p.role === 'DRAUGHTSMAN').amountPaise, 150000);

    // Create Student registration intent & order -> expects 50000 paise (stale 100000 rejected)
    const stuUid = 'stu-dyn-500';
    const intentRes = await apiReq(env, '/api/registration/intents', {
      method: 'POST',
      token: stuUid,
      body: { role: 'STUDENT', email: 'dyn500@edu.in' },
    });
    assert.equal(intentRes.status, 200);
    const { intent, intentToken } = await intentRes.json();
    assert.equal(intent.amountInr, 500);
    assert.equal(intent.amountPaise, 50000);

    const staleTamper = await apiReq(env, '/api/payments/orders', {
      method: 'POST',
      token: stuUid,
      body: { purpose: 'REGISTRATION', role: 'STUDENT', registrationIntentId: intent.id, intentToken, amountPaise: 100000 },
    });
    assert.equal(staleTamper.status, 400);
    assert.equal((await staleTamper.json()).code, 'TAMPERED_PRICE');

    const dynOrderRes = await apiReq(env, '/api/payments/orders', {
      method: 'POST',
      token: stuUid,
      body: { purpose: 'REGISTRATION', role: 'STUDENT', registrationIntentId: intent.id, intentToken },
    });
    assert.equal(dynOrderRes.status, 200);
    const dynOrderJson = await dynOrderRes.json();
    assert.equal(dynOrderJson.order.amountInr, 500);
    assert.equal(dynOrderJson.order.amountPaise, 50000);
    assert.equal(razorpayOrders.get(dynOrderJson.order.providerOrderId).amount, 50000);

    // Capture ₹500 payment, verify & complete registration -> granted access & healthy reconciliation
    const payId500 = 'pay_dyn_500_ok';
    razorpayPayments.set(payId500, {
      id: payId500,
      order_id: dynOrderJson.order.providerOrderId,
      amount: 50000,
      currency: 'INR',
      status: 'captured',
      captured: true,
    });
    const verifyRes = await apiReq(env, '/api/payments/verify', {
      method: 'POST',
      token: stuUid,
      body: {
        orderId: dynOrderJson.order.orderId,
        providerOrderId: dynOrderJson.order.providerOrderId,
        providerPaymentId: payId500,
        providerSignature: signCheckout(dynOrderJson.order.providerOrderId, payId500),
      },
    });
    assert.equal(verifyRes.status, 200);
    assert.equal((await verifyRes.json()).verified, true);

    const regSubmitRes = await apiReq(env, '/api/registration/submit', {
      method: 'POST',
      token: stuUid,
      body: {
        name: 'Dynamic 500 Student',
        email: 'dyn500@edu.in',
        role: 'STUDENT',
        proof_file_id: 'pf-dyn-500',
        proof_file_name: 'id.pdf',
        registrationIntentId: intent.id,
        registrationIntentToken: intentToken,
      },
    });
    assert.equal(regSubmitRes.status, 200);

    // Reconciliation must treat the ₹500 order+transaction pair as healthy (0 AMOUNT_MISMATCH)
    const reconRes = await (await apiReq(env, '/api/admin/payments/reconciliation', { token: 'admin-pay' })).json();
    assert.equal(reconRes.report.summary.AMOUNT_MISMATCH, 0);

    // Arbitrary (non-100-multiple) custom amounts: decrease Student to ₹347 and increase Draughtsman to ₹1,249
    const fracReject = await apiReq(env, '/api/admin/payments/portal-settings', {
      method: 'PUT',
      token: 'admin-pay',
      body: { studentAmountInr: 347.5 },
    });
    assert.equal(fracReject.status, 400);
    assert.equal((await fracReject.json()).code, 'INVALID_PORTAL_AMOUNT');

    const arbitraryRes = await apiReq(env, '/api/admin/payments/portal-settings', {
      method: 'PUT',
      token: 'admin-pay',
      body: {
        studentAmountInr: 347,
        draughtsmanAmountInr: 1249,
        reason: 'Custom arbitrary INR fee verification',
      },
    });
    assert.equal(arbitraryRes.status, 200);
    const arbitraryJson = await arbitraryRes.json();
    assert.equal(arbitraryJson.settings.studentAmountInr, 347);
    assert.equal(arbitraryJson.settings.studentAmountPaise, 34700);
    assert.equal(arbitraryJson.settings.draughtsmanAmountInr, 1249);
    assert.equal(arbitraryJson.settings.draughtsmanAmountPaise, 124900);

    const arbitraryPlans = await (await apiReq(env, '/api/payments/plans', { token: null })).json();
    assert.equal(arbitraryPlans.plans.find((p) => p.role === 'STUDENT').amountInr, 347);
    assert.equal(arbitraryPlans.plans.find((p) => p.role === 'DRAUGHTSMAN').amountInr, 1249);

    const stu347Uid = 'stu-dyn-347';
    const intent347Res = await apiReq(env, '/api/registration/intents', {
      method: 'POST',
      token: stu347Uid,
      body: { role: 'STUDENT', email: 'dyn347@edu.in' },
    });
    assert.equal(intent347Res.status, 200);
    const { intent: intent347, intentToken: token347 } = await intent347Res.json();
    assert.equal(intent347.amountInr, 347);
    assert.equal(intent347.amountPaise, 34700);

    const order347Res = await apiReq(env, '/api/payments/orders', {
      method: 'POST',
      token: stu347Uid,
      body: { purpose: 'REGISTRATION', role: 'STUDENT', registrationIntentId: intent347.id, intentToken: token347 },
    });
    assert.equal(order347Res.status, 200);
    const order347Json = await order347Res.json();
    assert.equal(order347Json.order.amountInr, 347);
    assert.equal(order347Json.order.amountPaise, 34700);
    assert.equal(razorpayOrders.get(order347Json.order.providerOrderId).amount, 34700);

    // Restore ₹1,000 defaults
    await apiReq(env, '/api/admin/payments/portal-settings', {
      method: 'PUT',
      token: 'admin-pay',
      body: { studentAmountInr: 1000, draughtsmanAmountInr: 1000 },
    });
  });

  await t.test('11. Webhooks: order.paid activates entitlement and duplicate delivery stays idempotent', async () => {
    const uid = 'stu-order-paid-wh';
    rawDb.exec(`
      INSERT INTO users (id, email, name, role, status, verification_status)
      VALUES ('${uid}', 'orderpaid.stu@edu.in', 'OrderPaid Student', 'STUDENT', 'ACTIVE', 'APPROVED');
    `);
    grantTermsConsent(rawDb, uid);

    const ordRes = await apiReq(env, '/api/payments/orders', {
      method: 'POST',
      token: uid,
      body: { purpose: 'RENEWAL' },
    });
    assert.equal(ordRes.status, 200);
    const { order } = await ordRes.json();

    const payId = 'pay_order_paid_wh_01';
    razorpayPayments.set(payId, {
      id: payId,
      order_id: order.providerOrderId,
      amount: order.amountPaise,
      currency: 'INR',
      status: 'captured',
      captured: true,
    });

    const orderPaidPayload = JSON.stringify({
      event: 'order.paid',
      payload: {
        payment: {
          entity: {
            id: payId,
            order_id: order.providerOrderId,
            amount: order.amountPaise,
            currency: 'INR',
            status: 'captured',
          },
        },
        order: {
          entity: {
            id: order.providerOrderId,
            amount: order.amountPaise,
            currency: 'INR',
            status: 'paid',
          },
        },
      },
    });
    const orderPaidSig = signWebhook(orderPaidPayload);

    const wh1 = await apiReq(env, '/api/webhooks/razorpay', {
      method: 'POST',
      token: null,
      headers: {
        'X-Razorpay-Signature': orderPaidSig,
        'X-Razorpay-Event-Id': 'evt_order_paid_dup_01',
      },
      body: orderPaidPayload,
    });
    assert.equal(wh1.status, 200);
    const wh1Json = await wh1.json();
    assert.equal(wh1Json.success, true);
    assert.equal(wh1Json.status, 'PROCESSED');

    // Entitled access is now active
    const summaryRes = await apiReq(env, '/api/users/me', { token: uid });
    assert.equal(summaryRes.status, 200);
    const summaryData = await summaryRes.json();
    assert.equal(summaryData.subscription.entitled, true);
    assert.equal(summaryData.subscription.status, 'ACTIVE');

    // Duplicate delivery with same event ID and again with different event ID must stay idempotent
    const whDupSameId = await apiReq(env, '/api/webhooks/razorpay', {
      method: 'POST',
      token: null,
      headers: {
        'X-Razorpay-Signature': orderPaidSig,
        'X-Razorpay-Event-Id': 'evt_order_paid_dup_01',
      },
      body: orderPaidPayload,
    });
    assert.equal(whDupSameId.status, 200);
    const whDupSameJson = await whDupSameId.json();
    assert.equal(whDupSameJson.success, true);
    assert.equal(whDupSameJson.status, 'DUPLICATE');

    const whDupNewId = await apiReq(env, '/api/webhooks/razorpay', {
      method: 'POST',
      token: null,
      headers: {
        'X-Razorpay-Signature': orderPaidSig,
        'X-Razorpay-Event-Id': 'evt_order_paid_dup_02',
      },
      body: orderPaidPayload,
    });
    assert.equal(whDupNewId.status, 200);

    const txCountRow = rawDb
      .prepare('SELECT COUNT(*) AS cnt FROM payment_transactions WHERE provider_payment_id = ?')
      .get(payId);
    assert.equal(Number(txCountRow.cnt), 1);

    const subCountRow = rawDb
      .prepare('SELECT COUNT(*) AS cnt FROM subscription_entitlements WHERE user_id = ?')
      .get(uid);
    assert.equal(Number(subCountRow.cnt), 1);
  });

  await t.test('12. Webhooks: payment.failed updates pending orders and never overwrites CAPTURED/REFUNDED/PARTIALLY_REFUNDED/DISPUTED', async () => {
    const intentRes = await apiReq(env, '/api/registration/intents', {
      method: 'POST',
      token: 'stu-fail-guard',
      body: { role: 'STUDENT', email: 'fail.guard@college.edu' },
    });
    assert.equal(intentRes.status, 200);
    const { intent, intentToken } = await intentRes.json();

    const failOrdRes = await apiReq(env, '/api/payments/orders', {
      method: 'POST',
      token: 'stu-fail-guard',
      body: {
        purpose: 'REGISTRATION',
        role: 'STUDENT',
        registrationIntentId: intent.id,
        intentToken,
      },
    });
    assert.equal(failOrdRes.status, 200);
    const { order: failOrder } = await failOrdRes.json();

    const failPayload = JSON.stringify({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_failed_pending_01',
            order_id: failOrder.providerOrderId,
            amount: failOrder.amountPaise,
            currency: 'INR',
            status: 'failed',
            error_description: 'Authentication failed at bank',
          },
        },
      },
    });
    const failWhRes = await apiReq(env, '/api/webhooks/razorpay', {
      method: 'POST',
      token: null,
      headers: {
        'X-Razorpay-Signature': signWebhook(failPayload),
        'X-Razorpay-Event-Id': 'evt_fail_pending_01',
      },
      body: failPayload,
    });
    assert.equal(failWhRes.status, 200);

    const updatedFailOrd = rawDb
      .prepare('SELECT status FROM payment_orders WHERE id = ?')
      .get(failOrder.orderId);
    assert.equal(updatedFailOrd.status, 'FAILED');
    const updatedIntent = rawDb
      .prepare('SELECT payment_status FROM registration_intents WHERE id = ?')
      .get(intent.id);
    assert.equal(updatedIntent.payment_status, 'FAILED');

    // Terminal / protected states must NEVER be overwritten by a delayed/replayed payment.failed webhook
    const protectedStates = ['CAPTURED', 'REFUNDED', 'PARTIALLY_REFUNDED', 'DISPUTED'];
    for (let i = 0; i < protectedStates.length; i += 1) {
      const targetState = protectedStates[i];
      const protOrdId = `ord_prot_${i}`;
      const protProvOrdId = `order_prot_${i}`;
      rawDb
        .prepare(
          `INSERT INTO payment_orders (
            id, internal_receipt, user_id, auth_uid, role, purpose, provider, provider_order_id,
            amount_paise, currency, status, registration_intent_id
          ) VALUES (?, ?, 'stu-order-paid-wh', 'stu-order-paid-wh', 'STUDENT', 'RENEWAL', 'RAZORPAY', ?, 100000, 'INR', ?, NULL)`
        )
        .run(protOrdId, `rcpt_prot_${i}`, protProvOrdId, targetState);

      const protFailPayload = JSON.stringify({
        event: 'payment.failed',
        payload: {
          payment: {
            entity: {
              id: `pay_prot_fail_${i}`,
              order_id: protProvOrdId,
              amount: 100000,
              currency: 'INR',
              status: 'failed',
              error_description: 'Out-of-order delayed fail event',
            },
          },
        },
      });

      const protRes = await apiReq(env, '/api/webhooks/razorpay', {
        method: 'POST',
        token: null,
        headers: {
          'X-Razorpay-Signature': signWebhook(protFailPayload),
          'X-Razorpay-Event-Id': `evt_prot_fail_${i}`,
        },
        body: protFailPayload,
      });
      assert.equal(protRes.status, 200);

      const afterRow = rawDb
        .prepare('SELECT status FROM payment_orders WHERE id = ?')
        .get(protOrdId);
      assert.equal(
        afterRow.status,
        targetState,
        `payment.failed must not overwrite order in ${targetState} status`
      );
      const txRow = rawDb
        .prepare('SELECT id FROM payment_transactions WHERE provider_payment_id = ?')
        .get(`pay_prot_fail_${i}`);
      assert.equal(txRow, undefined);
    }
  });

  await t.test('13. Environment guards: production rejects rzp_test_ keys, staging rejects rzp_live_ keys, and public plans expose keyId only', async () => {
    const uid = 'stu-env-guard';
    rawDb.exec(`
      INSERT INTO users (id, email, name, role, status, verification_status)
      VALUES ('${uid}', 'envguard.stu@edu.in', 'EnvGuard Student', 'STUDENT', 'ACTIVE', 'APPROVED');
    `);
    grantTermsConsent(rawDb, uid);

    // Production environment with test key must fail closed at provider adapter
    const prodAdapter = new RazorpayProviderAdapter(async () => {
      throw new Error('Transport must not be called when live credentials validation fails');
    });
    await assert.rejects(
      () =>
        prodAdapter.createOrder(
          {
            ...env,
            ENVIRONMENT: 'production',
            RAZORPAY_MODE: 'live',
            RAZORPAY_KEY_ID: TEST_KEY_ID,
          },
          { amountPaise: 100000, currency: 'INR', receipt: 'rcpt_prod_guard', notes: {} }
        ),
      (err) => err?.code === 'INVALID_LIVE_CREDENTIALS' && err?.httpStatus === 503
    );

    // Live mode HTTP route with rzp_test_ key also rejects with 503 INVALID_LIVE_CREDENTIALS
    const liveWithTestKeyEnv = {
      ...env,
      ENVIRONMENT: 'test',
      RAZORPAY_MODE: 'live',
      RAZORPAY_KEY_ID: TEST_KEY_ID,
    };
    const prodBadOrderRes = await apiReq(liveWithTestKeyEnv, '/api/payments/orders', {
      method: 'POST',
      token: uid,
      body: { purpose: 'RENEWAL' },
    });
    assert.equal(prodBadOrderRes.status, 503);
    const prodBadJson = await prodBadOrderRes.json();
    assert.equal(prodBadJson.code, 'INVALID_LIVE_CREDENTIALS');

    // Staging/test environment must reject rzp_live_ keys to preserve staging isolation
    const stagingWithLiveKeyEnv = {
      ...env,
      ENVIRONMENT: 'staging',
      RAZORPAY_MODE: 'test',
      RAZORPAY_KEY_ID: 'rzp_live_forbidden_staging_123',
    };
    const stagingBadOrderRes = await apiReq(stagingWithLiveKeyEnv, '/api/payments/orders', {
      method: 'POST',
      token: uid,
      body: { purpose: 'RENEWAL' },
    });
    assert.equal(stagingBadOrderRes.status, 503);
    const stagingBadJson = await stagingBadOrderRes.json();
    assert.equal(stagingBadJson.code, 'LIVE_KEY_IN_TEST_ENV');

    // Live mode accepts rzp_live_ key and exposes only public keyId (never secrets)
    const liveSecret = 'live_secret_must_never_leak_987';
    const liveWebhookSecret = 'live_wh_secret_must_never_leak_654';
    const livePublicKeyId = 'rzp_live_public_test_456';
    const liveModeEnv = {
      ...env,
      ENVIRONMENT: 'test',
      RAZORPAY_MODE: 'live',
      RAZORPAY_KEY_ID: livePublicKeyId,
      RAZORPAY_KEY_SECRET: liveSecret,
      RAZORPAY_WEBHOOK_SECRET: liveWebhookSecret,
    };
    const livePlansRes = await apiReq(liveModeEnv, '/api/payments/plans', { token: null });
    assert.equal(livePlansRes.status, 200);
    const livePlansJson = await livePlansRes.json();
    assert.equal(livePlansJson.providers.razorpay.keyId, livePublicKeyId);
    assert.equal(livePlansJson.providers.razorpay.configured, true);
    assert.equal(JSON.stringify(livePlansJson).includes(liveSecret), false);
    assert.equal(JSON.stringify(livePlansJson).includes(liveWebhookSecret), false);

    const liveOrderRes = await apiReq(liveModeEnv, '/api/payments/orders', {
      method: 'POST',
      token: uid,
      body: { purpose: 'RENEWAL' },
    });
    assert.equal(liveOrderRes.status, 200);
    const liveOrderJson = await liveOrderRes.json();
    assert.equal(liveOrderJson.checkout.keyId, livePublicKeyId);
    assert.equal(JSON.stringify(liveOrderJson).includes(liveSecret), false);
    assert.equal(JSON.stringify(liveOrderJson).includes(liveWebhookSecret), false);
  });

  await t.test('14. Security hardening: HTTP security headers present and payment endpoints enforce per-user rate limit', async () => {
    const uid = 'stu-rate-limit-guard';
    rawDb.exec(`
      INSERT INTO users (id, email, name, role, status, verification_status)
      VALUES ('${uid}', 'ratelimit.stu@edu.in', 'RateLimit Student', 'STUDENT', 'ACTIVE', 'APPROVED');
    `);
    grantTermsConsent(rawDb, uid);

    const hdrRes = await apiReq(env, '/api/payments/plans', { token: null });
    assert.equal(hdrRes.status, 200);
    assert.equal(hdrRes.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(hdrRes.headers.get('X-Frame-Options'), 'DENY');
    assert.equal(hdrRes.headers.get('Referrer-Policy'), 'strict-origin-when-cross-origin');
    assert.equal(hdrRes.headers.get('Permissions-Policy'), 'geolocation=(), camera=(), microphone=()');

    const rlEnv = {
      ...env,
      __enableRateLimitInTest: true,
    };

    for (let i = 0; i < 30; i += 1) {
      const okRes = await apiReq(rlEnv, '/api/payments/orders', {
        method: 'POST',
        token: uid,
        body: { purpose: 'RENEWAL' },
      });
      assert.equal(okRes.status, 200, `Request ${i + 1}/30 should succeed before rate limit kicks in`);
    }

    const blockedRes = await apiReq(rlEnv, '/api/payments/orders', {
      method: 'POST',
      token: uid,
      body: { purpose: 'RENEWAL' },
    });
    assert.equal(blockedRes.status, 429);
    assert.ok(Number(blockedRes.headers.get('Retry-After')) >= 1);
    const blockedJson = await blockedRes.json();
    assert.equal(blockedJson.code, 'RATE_LIMIT_EXCEEDED');
  });

  await t.test('15. Staged pre-payment registration auto-queues into Admin Console on webhook capture and blocks duplicate approved emails', async () => {
    // 15A. Approved account cannot accidentally create a duplicate REGISTRATION payment intent
    const dupRes = await apiReq(env, '/api/registration/intents', {
      method: 'POST',
      token: 'stu-rate-limit-guard',
      body: {
        role: 'STUDENT',
        email: 'ratelimit.stu@edu.in',
        name: 'Already Approved Student',
      },
    });
    assert.equal(dupRes.status, 409);
    assert.equal((await dupRes.json()).code, 'ACCOUNT_ALREADY_REGISTERED');

    // 15B. Brand-new student uploads proof BEFORE checkout, stages intent, and Razorpay webhook captures payment
    const newUid = 'stu-staged-webhook-01';
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2D, 0x31, 0x2E, 0x34]);
    const proofRes = await apiReq(env, '/api/registration/proof', {
      method: 'POST',
      token: newUid,
      headers: {
        'X-File-Name': 'new_student_id.pdf',
        'Content-Type': 'application/pdf',
        'Content-Length': String(pdfBytes.length),
      },
      body: pdfBytes,
    });
    assert.equal(proofRes.status, 200);
    const proofJson = await proofRes.json();

    const stagedIntentRes = await apiReq(env, '/api/registration/intents', {
      method: 'POST',
      token: newUid,
      body: {
        role: 'STUDENT',
        name: 'Zaid New Student',
        email: 'zaid.new@college.edu',
        mobile: '+919988776655',
        proof_file_id: proofJson.file_id,
        proof_file_name: proofJson.file_name,
        proof_file_size: proofJson.file_size,
        proof_content_type: proofJson.content_type,
        proof_object_key: proofJson.object_key,
        proof_document_type: 'STUDENT_ID',
      },
    });
    assert.equal(stagedIntentRes.status, 200);
    const { intent: stagedIntent, intentToken: stagedToken } = await stagedIntentRes.json();

    const orderRes = await apiReq(env, '/api/payments/orders', {
      method: 'POST',
      token: newUid,
      body: {
        purpose: 'REGISTRATION',
        role: 'STUDENT',
        registrationIntentId: stagedIntent.id,
        intentToken: stagedToken,
      },
    });
    assert.equal(orderRes.status, 200);
    const { order: stagedOrder } = await orderRes.json();

    // Simulate mobile UPI QR payment captured ONLY via Razorpay webhook (browser closed before /verify or /submit)
    const whPaymentId = 'pay_staged_wh_001';
    razorpayPayments.set(whPaymentId, {
      id: whPaymentId,
      order_id: stagedOrder.providerOrderId,
      amount: stagedOrder.amountPaise,
      currency: 'INR',
      status: 'captured',
      captured: true,
      created_at: Math.floor(Date.now() / 1000),
    });

    const whPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: whPaymentId,
            order_id: stagedOrder.providerOrderId,
            amount: stagedOrder.amountPaise,
            currency: 'INR',
            status: 'captured',
            created_at: Math.floor(Date.now() / 1000),
          },
        },
      },
    });
    const whRes = await apiReq(env, '/api/webhooks/razorpay', {
      method: 'POST',
      token: null,
      headers: {
        'X-Razorpay-Signature': signWebhook(whPayload),
        'X-Razorpay-Event-Id': 'evt_staged_wh_001',
      },
      body: whPayload,
    });
    assert.equal(whRes.status, 200);

    // Immediately verify Admin Console Registrations queue has the new student PENDING with verified payment!
    const adminRegsRes = await apiReq(env, '/api/admin/registrations?status=PENDING', {
      token: 'admin-pay',
    });
    assert.equal(adminRegsRes.status, 200);
    const adminRegs = await adminRegsRes.json();
    const queuedStu = adminRegs.find((r) => r.email === 'zaid.new@college.edu');
    assert.ok(queuedStu, 'New student must immediately appear in Admin Console Pending Review queue upon webhook capture');
    assert.equal(queuedStu.status, 'PENDING');
    assert.equal(queuedStu.payment_verified, true);
    assert.equal(queuedStu.file_name, 'new_student_id.pdf');
    assert.ok(queuedStu.identification_number?.startsWith('ST_'));

    // Also verify Subscriptions registry immediately shows the user's name & email (not null)
    const subsRes = await apiReq(env, '/api/admin/payments/subscriptions?search=zaid.new@college.edu', {
      token: 'admin-pay',
    });
    assert.equal(subsRes.status, 200);
    const subsJson = await subsRes.json();
    assert.equal(subsJson.subscriptions.length, 1);
    assert.equal(subsJson.subscriptions[0].user_email, 'zaid.new@college.edu');
    assert.equal(subsJson.subscriptions[0].verification_status, 'PENDING');

    // Subsequent browser /api/registration/submit call is 100% idempotent (no duplicate queue row)
    const idempSubmit = await apiReq(env, '/api/registration/submit', {
      method: 'POST',
      token: newUid,
      body: {
        name: 'Zaid New Student',
        email: 'zaid.new@college.edu',
        role: 'STUDENT',
        mobile: '+919988776655',
        proof_file_id: proofJson.file_id,
        proof_file_name: proofJson.file_name,
        proof_file_size: proofJson.file_size,
        proof_content_type: proofJson.content_type,
        proof_object_key: proofJson.object_key,
        proof_document_type: 'STUDENT_ID',
        registration_intent_id: stagedIntent.id,
        registration_intent_token: stagedToken,
      },
    });
    assert.equal(idempSubmit.status, 200);
    const regCount = rawDb
      .prepare('SELECT COUNT(*) AS cnt FROM registration_verifications WHERE user_id = ?')
      .get(newUid).cnt;
    assert.equal(regCount, 1, 'Must not create duplicate registration_verifications rows');
  });
});
