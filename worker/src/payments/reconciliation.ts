import { ANNUAL_ACCESS_CURRENCY, ANNUAL_ACCESS_PRICE_PAISE } from './types';

export interface ReconciliationAnomaly {
  category:
    | 'CAPTURED_PAYMENT_WITHOUT_ENTITLEMENT'
    | 'ENTITLEMENT_WITHOUT_CAPTURED_PAYMENT'
    | 'DUPLICATE_PROVIDER_PAYMENT_ID'
    | 'AMOUNT_MISMATCH'
    | 'CURRENCY_MISMATCH'
    | 'UNPROCESSED_WEBHOOK_EVENT'
    | 'REFUNDED_WITHOUT_ENTITLEMENT_UPDATE'
    | 'EXPIRED_REGISTRATION_INTENT'
    | 'INCOMPLETE_PAID_REGISTRATION';
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  recordId: string;
  userId?: string | null;
  role?: string | null;
  details: string;
  createdAt?: string | null;
}

export interface ReconciliationReport {
  generatedAt: string;
  healthy: boolean;
  totalAnomalies: number;
  summary: Record<ReconciliationAnomaly['category'], number>;
  anomalies: ReconciliationAnomaly[];
}

/**
 * Executes comprehensive reconciliation checks across all payment, webhook,
 * registration intent, and subscription entitlement ledgers in D1.
 */
export async function runPaymentReconciliation(db: D1Database): Promise<ReconciliationReport> {
  const anomalies: ReconciliationAnomaly[] = [];
  const summary: Record<ReconciliationAnomaly['category'], number> = {
    CAPTURED_PAYMENT_WITHOUT_ENTITLEMENT: 0,
    ENTITLEMENT_WITHOUT_CAPTURED_PAYMENT: 0,
    DUPLICATE_PROVIDER_PAYMENT_ID: 0,
    AMOUNT_MISMATCH: 0,
    CURRENCY_MISMATCH: 0,
    UNPROCESSED_WEBHOOK_EVENT: 0,
    REFUNDED_WITHOUT_ENTITLEMENT_UPDATE: 0,
    EXPIRED_REGISTRATION_INTENT: 0,
    INCOMPLETE_PAID_REGISTRATION: 0,
  };

  // 1. Captured payment on a completed/registered user without an active/linked entitlement
  const capturedWithoutEnt = await db
    .prepare(
      `SELECT pt.id, pt.user_id, pt.auth_uid, pt.role, pt.provider_payment_id, pt.captured_at, po.purpose
       FROM payment_transactions pt
       JOIN payment_orders po ON pt.payment_order_id = po.id
       LEFT JOIN subscription_entitlements se ON se.provider_transaction_id = pt.id
       WHERE pt.payment_status = 'CAPTURED'
         AND pt.user_id IS NOT NULL
         AND se.id IS NULL`
    )
    .all<any>();

  for (const row of capturedWithoutEnt.results || []) {
    summary.CAPTURED_PAYMENT_WITHOUT_ENTITLEMENT++;
    anomalies.push({
      category: 'CAPTURED_PAYMENT_WITHOUT_ENTITLEMENT',
      severity: 'CRITICAL',
      recordId: row.id,
      userId: row.user_id,
      role: row.role,
      details: `Captured payment ${row.provider_payment_id || row.id} (${row.purpose}) has user_id=${row.user_id} but zero linked entitlement.`,
      createdAt: row.captured_at,
    });
  }

  // 2. Non-complimentary entitlement without a verified CAPTURED payment transaction
  const entWithoutPayment = await db
    .prepare(
      `SELECT se.id, se.user_id, se.role, se.provider, se.provider_transaction_id, se.created_at,
              pt.payment_status, pt.provider_verified
       FROM subscription_entitlements se
       LEFT JOIN payment_transactions pt ON se.provider_transaction_id = pt.id
       WHERE se.is_complimentary = 0
         AND se.status = 'ACTIVE'
         AND (pt.id IS NULL OR pt.payment_status != 'CAPTURED' OR pt.provider_verified != 1)`
    )
    .all<any>();

  for (const row of entWithoutPayment.results || []) {
    summary.ENTITLEMENT_WITHOUT_CAPTURED_PAYMENT++;
    anomalies.push({
      category: 'ENTITLEMENT_WITHOUT_CAPTURED_PAYMENT',
      severity: 'CRITICAL',
      recordId: row.id,
      userId: row.user_id,
      role: row.role,
      details: `Active entitlement ${row.id} lacks a verified CAPTURED payment (status=${row.payment_status || 'MISSING'}).`,
      createdAt: row.created_at,
    });
  }

  // 3. Duplicate provider payment IDs (defensive check alongside UNIQUE index)
  const dupPayments = await db
    .prepare(
      `SELECT provider_payment_id, COUNT(*) AS cnt
       FROM payment_transactions
       WHERE provider_payment_id IS NOT NULL
       GROUP BY provider_payment_id
       HAVING COUNT(*) > 1`
    )
    .all<any>();

  for (const row of dupPayments.results || []) {
    summary.DUPLICATE_PROVIDER_PAYMENT_ID++;
    anomalies.push({
      category: 'DUPLICATE_PROVIDER_PAYMENT_ID',
      severity: 'CRITICAL',
      recordId: row.provider_payment_id,
      details: `Provider payment ID ${row.provider_payment_id} appears ${row.cnt} times in payment_transactions.`,
    });
  }

  // 4. Amount mismatches (transaction amount vs its authoritative order amount)
  const amountMismatches = await db
    .prepare(
      `SELECT pt.id, pt.user_id, pt.role, pt.amount_paise, po.amount_paise AS order_amount_paise, pt.payment_status, pt.created_at
       FROM payment_transactions pt
       LEFT JOIN payment_orders po ON pt.payment_order_id = po.id
       WHERE pt.amount_paise != COALESCE(po.amount_paise, ?)
          OR pt.amount_paise < 100`
    )
    .bind(ANNUAL_ACCESS_PRICE_PAISE)
    .all<any>();

  for (const row of amountMismatches.results || []) {
    const expectedPaise = row.order_amount_paise || ANNUAL_ACCESS_PRICE_PAISE;
    summary.AMOUNT_MISMATCH++;
    anomalies.push({
      category: 'AMOUNT_MISMATCH',
      severity: 'HIGH',
      recordId: row.id,
      userId: row.user_id,
      role: row.role,
      details: `Transaction ${row.id} recorded ${row.amount_paise} paise (expected ${expectedPaise} paise).`,
      createdAt: row.created_at,
    });
  }

  // 5. Currency mismatches (expected INR)
  const currencyMismatches = await db
    .prepare(
      `SELECT id, user_id, role, currency, created_at
       FROM payment_transactions
       WHERE UPPER(currency) != ?`
    )
    .bind(ANNUAL_ACCESS_CURRENCY)
    .all<any>();

  for (const row of currencyMismatches.results || []) {
    summary.CURRENCY_MISMATCH++;
    anomalies.push({
      category: 'CURRENCY_MISMATCH',
      severity: 'HIGH',
      recordId: row.id,
      userId: row.user_id,
      role: row.role,
      details: `Transaction ${row.id} has unexpected currency '${row.currency}' (expected ${ANNUAL_ACCESS_CURRENCY}).`,
      createdAt: row.created_at,
    });
  }

  // 6. Unprocessed or failed webhook events
  const unprocessedWebhooks = await db
    .prepare(
      `SELECT provider_event_id, event_type, processing_status, failure_reason, received_at
       FROM payment_webhook_events
       WHERE processing_status IN ('RECEIVED', 'FAILED')`
    )
    .all<any>();

  for (const row of unprocessedWebhooks.results || []) {
    summary.UNPROCESSED_WEBHOOK_EVENT++;
    anomalies.push({
      category: 'UNPROCESSED_WEBHOOK_EVENT',
      severity: row.processing_status === 'FAILED' ? 'HIGH' : 'MEDIUM',
      recordId: row.provider_event_id,
      details: `Webhook event ${row.event_type} (${row.provider_event_id}) in state ${row.processing_status}${row.failure_reason ? `: ${row.failure_reason}` : ''}.`,
      createdAt: row.received_at,
    });
  }

  // 7. Refunded transactions whose entitlement is still ACTIVE
  const refundedStillActive = await db
    .prepare(
      `SELECT pt.id AS tx_id, pt.user_id, pt.role, se.id AS entitlement_id, pt.refunded_at
       FROM payment_transactions pt
       JOIN subscription_entitlements se ON se.provider_transaction_id = pt.id
       WHERE pt.payment_status = 'REFUNDED' AND se.status = 'ACTIVE'`
    )
    .all<any>();

  for (const row of refundedStillActive.results || []) {
    summary.REFUNDED_WITHOUT_ENTITLEMENT_UPDATE++;
    anomalies.push({
      category: 'REFUNDED_WITHOUT_ENTITLEMENT_UPDATE',
      severity: 'CRITICAL',
      recordId: row.tx_id,
      userId: row.user_id,
      role: row.role,
      details: `Refunded payment ${row.tx_id} still has ACTIVE entitlement ${row.entitlement_id}.`,
      createdAt: row.refunded_at,
    });
  }

  // 8. Expired registration intents (unpaid & past expiry)
  const nowIso = new Date().toISOString();
  const expiredIntents = await db
    .prepare(
      `SELECT id, auth_uid, role, contact_masked, expires_at, created_at
       FROM registration_intents
       WHERE (status = 'EXPIRED' OR (status = 'AWAITING_PAYMENT' AND expires_at <= ?))`
    )
    .bind(nowIso)
    .all<any>();

  for (const row of expiredIntents.results || []) {
    summary.EXPIRED_REGISTRATION_INTENT++;
    anomalies.push({
      category: 'EXPIRED_REGISTRATION_INTENT',
      severity: 'LOW',
      recordId: row.id,
      userId: row.auth_uid,
      role: row.role,
      details: `Abandoned/expired registration intent ${row.id} (${row.contact_masked || row.auth_uid}) expired at ${row.expires_at}.`,
      createdAt: row.created_at,
    });
  }

  // 9. Paid registration intents where customer paid ₹1,000 but registration has not completed yet
  const incompletePaid = await db
    .prepare(
      `SELECT ri.id, ri.auth_uid, ri.role, ri.contact_masked, ri.payment_order_id, ri.updated_at,
              pt.provider_payment_id
       FROM registration_intents ri
       LEFT JOIN payment_transactions pt ON pt.payment_order_id = ri.payment_order_id AND pt.payment_status = 'CAPTURED'
       WHERE ri.status = 'PAID' AND ri.completed_at IS NULL`
    )
    .all<any>();

  for (const row of incompletePaid.results || []) {
    summary.INCOMPLETE_PAID_REGISTRATION++;
    anomalies.push({
      category: 'INCOMPLETE_PAID_REGISTRATION',
      severity: 'HIGH',
      recordId: row.id,
      userId: row.auth_uid,
      role: row.role,
      details: `Customer paid via ${row.provider_payment_id || row.payment_order_id} (${row.contact_masked || row.auth_uid}) for ${row.role} but registration submission was interrupted.`,
      createdAt: row.updated_at,
    });
  }

  const criticalOrHighCount = anomalies.filter(
    (a) => a.severity === 'CRITICAL' || a.severity === 'HIGH'
  ).length;

  return {
    generatedAt: nowIso,
    healthy: criticalOrHighCount === 0,
    totalAnomalies: anomalies.length,
    summary,
    anomalies,
  };
}
