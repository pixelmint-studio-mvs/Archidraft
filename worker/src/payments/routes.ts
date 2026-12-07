import type { Context, Hono } from 'hono';
import {
  ANNUAL_ACCESS_CURRENCY,
  ANNUAL_ACCESS_DAYS,
  ANNUAL_ACCESS_PRICE_INR,
  ANNUAL_ACCESS_PRICE_PAISE,
  INTENT_TTL_HOURS,
  type OrderPurpose,
  type PaidRole,
  type PaymentBindings,
  type PaymentOrderRecord,
  type PaymentProviderName,
  type PaymentTransactionRecord,
  type RegistrationIntentRecord,
  type StagedRegistrationFulfillmentHandler,
  type SubscriptionEntitlementRecord,
  isFreeRole,
  isPaidRole,
  maskEmailOrContact,
} from './types';
import { generateSecureToken, sha256Hex } from './crypto';
import { PaymentProviderError, type RazorpayTransport, getPaymentProviderAdapter } from './providers';
import { checkRateLimit } from '../pixmint/security';
import {
  MAX_PORTAL_AMOUNT_INR,
  MIN_PORTAL_AMOUNT_INR,
  activatePaidEntitlementAtomic,
  addDaysUtcIso,
  checkSubscriptionEntitlement,
  executeDbBatch,
  expireStaleRegistrationIntents,
  getPortalPaymentSettings,
  getRoleAmountInrFromSettings,
  getRoleAmountPaiseFromSettings,
  isPaymentRequiredForRole,
  isRolePaymentEnabledInSettings,
  recordPaymentAudit,
} from './entitlements';
import { runPaymentReconciliation } from './reconciliation';

let activeStagedRegistrationHandler: StagedRegistrationFulfillmentHandler | undefined;
const stagedSchemaEnsuredDbs = new WeakSet<object>();

export async function ensureStagedRegistrationIntentColumns(db: D1Database): Promise<void> {
  if (db && typeof db === 'object' && stagedSchemaEnsuredDbs.has(db as object)) {
    return;
  }
  const cols = [
    'ALTER TABLE registration_intents ADD COLUMN staged_name TEXT',
    'ALTER TABLE registration_intents ADD COLUMN staged_email TEXT',
    'ALTER TABLE registration_intents ADD COLUMN staged_mobile TEXT',
    'ALTER TABLE registration_intents ADD COLUMN staged_proof_file_id TEXT',
    'ALTER TABLE registration_intents ADD COLUMN staged_proof_file_name TEXT',
    'ALTER TABLE registration_intents ADD COLUMN staged_proof_file_size INTEGER',
    'ALTER TABLE registration_intents ADD COLUMN staged_proof_content_type TEXT',
    'ALTER TABLE registration_intents ADD COLUMN staged_proof_object_key TEXT',
    'ALTER TABLE registration_intents ADD COLUMN staged_proof_document_type TEXT',
    'ALTER TABLE registration_intents ADD COLUMN auto_registration_id TEXT',
  ];
  for (const sql of cols) {
    try {
      await db.prepare(sql).run();
    } catch {
      // Column already exists
    }
  }
  if (db && typeof db === 'object') {
    stagedSchemaEnsuredDbs.add(db as object);
  }
}

async function maybeFulfillStagedRegistration(
  db: D1Database,
  order: PaymentOrderRecord,
  transaction: PaymentTransactionRecord
): Promise<{ registrationId: string; entitlement: SubscriptionEntitlementRecord | null } | null> {
  if (order.purpose !== 'REGISTRATION' || !order.registration_intent_id || !activeStagedRegistrationHandler) {
    return null;
  }
  try {
    await ensureStagedRegistrationIntentColumns(db);
    const intent = await db
      .prepare('SELECT * FROM registration_intents WHERE id = ?')
      .bind(order.registration_intent_id)
      .first<RegistrationIntentRecord>();
    if (
      !intent ||
      !intent.staged_name ||
      !intent.staged_email ||
      (!intent.staged_proof_file_id && !intent.staged_proof_object_key)
    ) {
      return null;
    }
    return await activeStagedRegistrationHandler(db, { order, transaction, intent });
  } catch (err) {
    console.warn('[Payments] Staged registration auto-fulfillment warning:', err);
    return null;
  }
}

async function getD1User(db: D1Database, uid: string) {
  return await db.prepare('SELECT * FROM users WHERE id = ?').bind(uid).first<any>();
}

function enforcePaymentRateLimit(
  c: Context<any>,
  uid: string,
  action: 'intent' | 'order' | 'verify',
  limitPerMinute = 30
) {
  const isCfWorker = typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers';
  const isTestRuntime = !isCfWorker && typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';
  if (isTestRuntime && (c.env as any)?.__enableRateLimitInTest !== true) {
    return null;
  }
  const rl = checkRateLimit(`pay:${action}:${uid}`, limitPerMinute);
  if (!rl.allowed) {
    c.header('Retry-After', String(Math.ceil(rl.resetMs / 1000)));
    return c.json(
      {
        error: 'Too many payment requests. Please wait a moment and try again.',
        code: 'RATE_LIMIT_EXCEEDED',
      },
      429
    );
  }
  return null;
}

function getRazorpayTransport(env: PaymentBindings): RazorpayTransport | undefined {
  const isCfWorker = typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers';
  if (isCfWorker || env?.ENVIRONMENT === 'production') {
    return undefined;
  }
  const maybeTransport = (env as any)?.__razorpayTransport;
  return typeof maybeTransport === 'function' ? maybeTransport : undefined;
}

async function requireAdmin(c: Context<any>) {
  const uid = c.get('uid');
  if (!uid) {
    return { ok: false as const, res: c.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401) };
  }
  const user = await getD1User(c.env.DB, uid);
  if (!user || !['STUDIO_ADMIN', 'ADMIN'].includes(String(user.role || '').toUpperCase())) {
    return {
      ok: false as const,
      res: c.json({ error: 'Forbidden: Studio Admin authorization required.', code: 'FORBIDDEN' }, 403),
    };
  }
  return { ok: true as const, uid, user };
}

/**
 * Processes a signature-verified Razorpay webhook event payload idempotently.
 */
export async function processRazorpayWebhookPayload(
  db: D1Database,
  env: PaymentBindings,
  rawBody: string,
  providerEventId: string
): Promise<{ status: 'PROCESSED' | 'DUPLICATE' | 'IGNORED'; eventType: string; message: string }> {
  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    throw new PaymentProviderError('Invalid webhook JSON payload.', 'INVALID_WEBHOOK_JSON', 400);
  }

  const eventType = String(payload?.event || '').trim();
  if (!eventType) {
    throw new PaymentProviderError('Missing webhook event type.', 'INVALID_WEBHOOK_EVENT', 400);
  }

  const paymentEntity = payload?.payload?.payment?.entity;
  const orderEntity = payload?.payload?.order?.entity;
  const refundEntity = payload?.payload?.refund?.entity;
  const disputeEntity = payload?.payload?.dispute?.entity;

  const providerOrderId: string | null =
    paymentEntity?.order_id || orderEntity?.id || refundEntity?.payment_id || null;
  const providerPaymentId: string | null =
    paymentEntity?.id || refundEntity?.payment_id || disputeEntity?.payment_id || null;

  // Safe non-PII payload summary for troubleshooting
  const summary = JSON.stringify({
    event: eventType,
    order_id: providerOrderId,
    payment_id: providerPaymentId,
    amount: paymentEntity?.amount ?? orderEntity?.amount ?? refundEntity?.amount ?? null,
    currency: paymentEntity?.currency ?? orderEntity?.currency ?? null,
    status: paymentEntity?.status ?? orderEntity?.status ?? refundEntity?.status ?? null,
  });

  // 1. Strict Event Idempotency Check + Reservation
  const existingEvent = await db
    .prepare('SELECT * FROM payment_webhook_events WHERE provider_event_id = ?')
    .bind(providerEventId)
    .first<{ provider_event_id: string; processing_status: string }>();

  if (existingEvent && existingEvent.processing_status === 'PROCESSED') {
    return {
      status: 'DUPLICATE',
      eventType,
      message: 'Webhook event already processed.',
    };
  }

  if (!existingEvent) {
    try {
      await db
        .prepare(
          `INSERT INTO payment_webhook_events (
            provider_event_id, provider, event_type, provider_order_id, provider_payment_id,
            processing_status, payload_summary
          ) VALUES (?, 'RAZORPAY', ?, ?, ?, 'RECEIVED', ?)`
        )
        .bind(providerEventId, eventType, providerOrderId, providerPaymentId, summary)
        .run();
    } catch (err: any) {
      if (String(err?.message || '').includes('UNIQUE')) {
        const raced = await db
          .prepare('SELECT processing_status FROM payment_webhook_events WHERE provider_event_id = ?')
          .bind(providerEventId)
          .first<{ processing_status: string }>();
        if (raced?.processing_status === 'PROCESSED') {
          return { status: 'DUPLICATE', eventType, message: 'Duplicate event safely ignored.' };
        }
      } else {
        throw err;
      }
    }
  }

  try {
    if (eventType === 'payment.captured' || eventType === 'order.paid') {
      const targetOrderId = paymentEntity?.order_id || orderEntity?.id;
      const targetPaymentId = paymentEntity?.id;
      if (!targetOrderId) {
        await markWebhookIgnored(db, providerEventId, 'Missing order_id in captured/paid event.');
        return { status: 'IGNORED', eventType, message: 'Missing order_id.' };
      }

      const order = await db
        .prepare('SELECT * FROM payment_orders WHERE provider_order_id = ?')
        .bind(targetOrderId)
        .first<PaymentOrderRecord>();

      if (!order) {
        await markWebhookIgnored(db, providerEventId, `Order ${targetOrderId} does not belong to ARCHI DRAFT.`);
        return { status: 'IGNORED', eventType, message: 'Unknown order.' };
      }

      // Amount & currency integrity check (validate against stored authoritative D1 order amount)
      const expectedOrderPaise = Number(order.amount_paise || ANNUAL_ACCESS_PRICE_PAISE);
      const expectedOrderCurrency = (order.currency || ANNUAL_ACCESS_CURRENCY).toUpperCase();
      const evtAmount = Number(paymentEntity?.amount ?? orderEntity?.amount_paid ?? orderEntity?.amount ?? 0);
      const evtCurrency = String(paymentEntity?.currency ?? orderEntity?.currency ?? '').toUpperCase();
      if (evtAmount !== expectedOrderPaise || evtCurrency !== expectedOrderCurrency) {
        await markWebhookFailed(
          db,
          providerEventId,
          `Amount/currency mismatch in webhook: ${evtAmount} ${evtCurrency} (expected ${expectedOrderPaise} ${expectedOrderCurrency})`
        );
        await recordPaymentAudit(db, {
          action: 'WEBHOOK_INTEGRITY_REJECTED',
          targetUserId: order.user_id || order.auth_uid,
          paymentId: targetPaymentId,
          metadata: { eventType, providerEventId, evtAmount, evtCurrency, expectedOrderPaise },
        });
        return { status: 'IGNORED', eventType, message: 'Amount or currency mismatch.' };
      }

      // Cross-verify against Razorpay API when targetPaymentId is available and transport/credentials exist
      const adapter = getPaymentProviderAdapter('RAZORPAY', getRazorpayTransport(env));
      let capturedAtIso =
        typeof paymentEntity?.created_at === 'number'
          ? new Date(paymentEntity.created_at * 1000).toISOString()
          : new Date().toISOString();

      if (targetPaymentId && adapter.isConfigured(env)) {
        const liveDetails = await adapter.fetchPaymentStatus(env, targetPaymentId);
        if (
          !liveDetails.captured ||
          liveDetails.status !== 'CAPTURED' ||
          liveDetails.providerOrderId !== order.provider_order_id ||
          liveDetails.amountPaise !== expectedOrderPaise ||
          liveDetails.currency !== expectedOrderCurrency
        ) {
          await markWebhookFailed(
            db,
            providerEventId,
            `Authoritative Razorpay status verification failed: status=${liveDetails.status}, amount=${liveDetails.amountPaise}`
          );
          return { status: 'IGNORED', eventType, message: 'Live verification did not confirm capture.' };
        }
        if (liveDetails.capturedAtIso) capturedAtIso = liveDetails.capturedAtIso;
      }

      // Persist / upsert captured transaction & fulfill intent or entitlement idempotently
      await recordCapturedPaymentAndFulfill(db, {
        order,
        providerPaymentId: targetPaymentId || `rzp_ordpay_${order.provider_order_id}`,
        providerEventId,
        capturedAtIso,
        signatureVerified: true,
        providerVerified: true,
        source: 'WEBHOOK',
      });
    } else if (eventType === 'payment.failed') {
      const targetOrderId = paymentEntity?.order_id;
      const targetPaymentId = paymentEntity?.id;
      if (targetOrderId) {
        const order = await db
          .prepare('SELECT * FROM payment_orders WHERE provider_order_id = ?')
          .bind(targetOrderId)
          .first<PaymentOrderRecord>();

        const protectedOrderStatuses = new Set([
          'CAPTURED',
          'REFUNDED',
          'PARTIALLY_REFUNDED',
          'DISPUTED',
        ]);
        const failEligibleStatuses = new Set([
          'CREATED',
          'ATTEMPTED',
          'AUTHORIZED',
          'FAILED',
        ]);

        if (
          order &&
          !protectedOrderStatuses.has(order.status) &&
          failEligibleStatuses.has(order.status)
        ) {
          const failReason = String(
            paymentEntity?.error_description || paymentEntity?.error_reason || 'Payment failed'
          ).slice(0, 300);

          const orderUpdate = await db
            .prepare(
              `UPDATE payment_orders
               SET status = 'FAILED', updated_at = CURRENT_TIMESTAMP
               WHERE id = ?
                 AND status IN ('CREATED', 'ATTEMPTED', 'AUTHORIZED', 'FAILED')
                 AND status NOT IN ('CAPTURED', 'REFUNDED', 'PARTIALLY_REFUNDED', 'DISPUTED')`
            )
            .bind(order.id)
            .run();

          if (orderUpdate?.meta?.changes === undefined || orderUpdate.meta.changes > 0) {
            if (targetPaymentId) {
              await db
                .prepare(
                  `INSERT OR IGNORE INTO payment_transactions (
                    id, payment_order_id, user_id, auth_uid, role, provider,
                    provider_order_id, provider_payment_id, provider_event_id,
                    amount_paise, currency, payment_status, failure_reason, signature_verified, provider_verified
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'FAILED', ?, 1, 1)`
                )
                .bind(
                  `ptx-${crypto.randomUUID()}`,
                  order.id,
                  order.user_id,
                  order.auth_uid,
                  order.role,
                  order.provider,
                  order.provider_order_id,
                  targetPaymentId,
                  providerEventId,
                  Number(paymentEntity?.amount || order.amount_paise),
                  String(paymentEntity?.currency || order.currency).toUpperCase(),
                  failReason
                )
                .run();
            }

            if (order.registration_intent_id) {
              await db
                .prepare(
                  `UPDATE registration_intents SET payment_status = 'FAILED', updated_at = CURRENT_TIMESTAMP
                   WHERE id = ?
                     AND status = 'AWAITING_PAYMENT'
                     AND payment_status NOT IN ('CAPTURED', 'REFUNDED', 'PARTIALLY_REFUNDED', 'DISPUTED')`
                )
                .bind(order.registration_intent_id)
                .run();
            }

            await recordPaymentAudit(db, {
              action: 'PAYMENT_FAILED_WEBHOOK',
              targetUserId: order.user_id || order.auth_uid,
              paymentId: targetPaymentId,
              metadata: { orderId: order.id, failReason, providerEventId },
            });
          }
        }
      }
    } else if (eventType === 'refund.processed') {
      const targetPaymentId = refundEntity?.payment_id;
      const refundId = refundEntity?.id;
      const refundAmountPaise = Number(refundEntity?.amount || 0);
      if (targetPaymentId) {
        const tx = await db
          .prepare('SELECT * FROM payment_transactions WHERE provider_payment_id = ?')
          .bind(targetPaymentId)
          .first<PaymentTransactionRecord>();
        if (tx) {
          const isFullRefund = refundAmountPaise >= tx.amount_paise;
          const nextStatus = isFullRefund ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
          await db
            .prepare(
              `UPDATE payment_transactions
               SET payment_status = ?, refunded_at = CURRENT_TIMESTAMP, refund_id = ?, refund_amount_paise = ?, updated_at = CURRENT_TIMESTAMP
               WHERE id = ?`
            )
            .bind(nextStatus, refundId || null, refundAmountPaise, tx.id)
            .run();

          await db
            .prepare(`UPDATE payment_orders SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
            .bind(nextStatus, tx.payment_order_id)
            .run();

          if (isFullRefund) {
            await db
              .prepare(
                `UPDATE subscription_entitlements
                 SET status = 'REFUNDED', revoked_at = CURRENT_TIMESTAMP,
                     revocation_reason = COALESCE(revocation_reason, 'Payment refunded via Razorpay'),
                     updated_at = CURRENT_TIMESTAMP
                 WHERE provider_transaction_id = ?`
              )
              .bind(tx.id)
              .run();

            await db
              .prepare(
                `UPDATE registration_intents
                 SET payment_status = 'REFUNDED', status = CASE WHEN status = 'PAID' THEN 'CANCELLED' ELSE status END, updated_at = CURRENT_TIMESTAMP
                 WHERE payment_order_id = ?`
              )
              .bind(tx.payment_order_id)
              .run();
          }

          await recordPaymentAudit(db, {
            action: 'REFUND_PROCESSED_WEBHOOK',
            targetUserId: tx.user_id || tx.auth_uid,
            paymentId: tx.id,
            metadata: { refundId, refundAmountPaise, nextStatus, providerEventId },
          });
        }
      }
    } else if (eventType === 'payment.dispute.created') {
      const targetPaymentId = disputeEntity?.payment_id || paymentEntity?.id;
      if (targetPaymentId) {
        const tx = await db
          .prepare('SELECT * FROM payment_transactions WHERE provider_payment_id = ?')
          .bind(targetPaymentId)
          .first<PaymentTransactionRecord>();
        if (tx) {
          await db
            .prepare(`UPDATE payment_transactions SET payment_status = 'DISPUTED', updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
            .bind(tx.id)
            .run();
          await db
            .prepare(`UPDATE payment_orders SET status = 'DISPUTED', updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
            .bind(tx.payment_order_id)
            .run();
          await recordPaymentAudit(db, {
            action: 'PAYMENT_DISPUTE_CREATED',
            targetUserId: tx.user_id || tx.auth_uid,
            paymentId: tx.id,
            metadata: { disputeId: disputeEntity?.id || null, providerEventId },
          });
        }
      }
    }

    await db
      .prepare(
        `UPDATE payment_webhook_events
         SET processing_status = 'PROCESSED', processed_at = CURRENT_TIMESTAMP
         WHERE provider_event_id = ?`
      )
      .bind(providerEventId)
      .run();

    return {
      status: 'PROCESSED',
      eventType,
      message: `Webhook ${eventType} processed safely.`,
    };
  } catch (err: any) {
    await markWebhookFailed(db, providerEventId, String(err?.message || 'Webhook processing error').slice(0, 300));
    throw err;
  }
}

async function markWebhookIgnored(db: D1Database, eventId: string, reason: string) {
  await db
    .prepare(
      `UPDATE payment_webhook_events SET processing_status = 'IGNORED', failure_reason = ?, processed_at = CURRENT_TIMESTAMP WHERE provider_event_id = ?`
    )
    .bind(reason, eventId)
    .run();
}

async function markWebhookFailed(db: D1Database, eventId: string, reason: string) {
  await db
    .prepare(
      `UPDATE payment_webhook_events SET processing_status = 'FAILED', failure_reason = ? WHERE provider_event_id = ?`
    )
    .bind(reason, eventId)
    .run();
}

async function recordCapturedPaymentAndFulfill(
  db: D1Database,
  params: {
    order: PaymentOrderRecord;
    providerPaymentId: string;
    providerEventId?: string | null;
    capturedAtIso: string;
    signatureVerified: boolean;
    providerVerified: boolean;
    source: 'VERIFY_ENDPOINT' | 'WEBHOOK';
  }
): Promise<{
  transaction: PaymentTransactionRecord;
  entitlement: SubscriptionEntitlementRecord | null;
  alreadyProcessed: boolean;
}> {
  const { order } = params;

  // Check if this providerPaymentId already exists (replay vs idempotent self-retry)
  const existingTxByProviderId = await db
    .prepare('SELECT * FROM payment_transactions WHERE provider_payment_id = ?')
    .bind(params.providerPaymentId)
    .first<PaymentTransactionRecord>();

  if (existingTxByProviderId) {
    if (existingTxByProviderId.payment_order_id !== order.id) {
      throw new PaymentProviderError(
        'Payment transaction ID already consumed by another order (replay rejected).',
        'PAYMENT_REPLAY_DETECTED',
        409
      );
    }

    // Ensure order & intent & entitlement are synchronized without double activation
    if (order.status !== 'CAPTURED') {
      await db
        .prepare(`UPDATE payment_orders SET status = 'CAPTURED', updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .bind(order.id)
        .run();
    }

    let entitlement: SubscriptionEntitlementRecord | null = null;
    if (order.purpose === 'RENEWAL' && order.user_id) {
      const act = await activatePaidEntitlementAtomic(db, {
        userId: order.user_id,
        role: order.role,
        provider: order.provider,
        transactionId: existingTxByProviderId.id,
        paymentOrderId: order.id,
        capturedAtIso: existingTxByProviderId.captured_at || params.capturedAtIso,
        source: params.source,
      });
      entitlement = act.entitlement;
    } else if (order.registration_intent_id) {
      await db
        .prepare(
          `UPDATE registration_intents
           SET payment_status = 'CAPTURED',
               status = CASE WHEN status = 'COMPLETED' THEN 'COMPLETED' ELSE 'PAID' END,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        )
        .bind(order.registration_intent_id)
        .run();
      if (order.user_id) {
        const act = await activatePaidEntitlementAtomic(db, {
          userId: order.user_id,
          role: order.role,
          provider: order.provider,
          transactionId: existingTxByProviderId.id,
          paymentOrderId: order.id,
          capturedAtIso: existingTxByProviderId.captured_at || params.capturedAtIso,
          source: params.source,
        });
        entitlement = act.entitlement;
      } else {
        const autoReg = await maybeFulfillStagedRegistration(db, order, existingTxByProviderId);
        if (autoReg?.entitlement) {
          entitlement = autoReg.entitlement;
        }
      }
    }

    return {
      transaction: existingTxByProviderId,
      entitlement,
      alreadyProcessed: true,
    };
  }

  // Also check if order was already captured under another payment ID
  if (order.status === 'CAPTURED') {
    const priorTx = await db
      .prepare(`SELECT * FROM payment_transactions WHERE payment_order_id = ? AND payment_status = 'CAPTURED' LIMIT 1`)
      .bind(order.id)
      .first<PaymentTransactionRecord>();
    if (priorTx) {
      return {
        transaction: priorTx,
        entitlement: null,
        alreadyProcessed: true,
      };
    }
  }

  const txId = `ptx-${crypto.randomUUID()}`;
  const statements: any[] = [
    db
      .prepare(
        `INSERT INTO payment_transactions (
          id, payment_order_id, user_id, auth_uid, role, provider,
          provider_order_id, provider_payment_id, provider_event_id,
          amount_paise, currency, payment_status, captured_at,
          signature_verified, provider_verified
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CAPTURED', ?, ?, ?)`
      )
      .bind(
        txId,
        order.id,
        order.user_id,
        order.auth_uid,
        order.role,
        order.provider,
        order.provider_order_id,
        params.providerPaymentId,
        params.providerEventId ?? null,
        order.amount_paise,
        order.currency,
        params.capturedAtIso,
        params.signatureVerified ? 1 : 0,
        params.providerVerified ? 1 : 0
      ),
    db
      .prepare(`UPDATE payment_orders SET status = 'CAPTURED', updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
      .bind(order.id),
    db
      .prepare(
        `INSERT INTO payment_audit_log (
          id, actor_user_id, actor_role, action, target_user_id, payment_id, metadata
        ) VALUES (?, ?, ?, 'PAYMENT_CAPTURED', ?, ?, ?)`
      )
      .bind(
        `pa-${crypto.randomUUID()}`,
        order.auth_uid,
        order.role,
        order.user_id || order.auth_uid,
        txId,
        JSON.stringify({
          source: params.source,
          orderId: order.id,
          providerOrderId: order.provider_order_id,
          providerPaymentId: params.providerPaymentId,
          amountPaise: order.amount_paise,
          currency: order.currency,
          purpose: order.purpose,
        })
      ),
  ];

  if (order.registration_intent_id) {
    // Extend intent lifetime by 7 days upon capture so customer can always finish registration safely
    const recoveryExpiry = addDaysUtcIso(new Date().toISOString(), 7);
    statements.push(
      db
        .prepare(
          `UPDATE registration_intents
           SET payment_order_id = ?, payment_status = 'CAPTURED',
               status = CASE WHEN status = 'COMPLETED' THEN 'COMPLETED' ELSE 'PAID' END,
               expires_at = CASE WHEN expires_at < ? THEN ? ELSE expires_at END,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        )
        .bind(order.id, recoveryExpiry, recoveryExpiry, order.registration_intent_id)
    );
  }

  try {
    await executeDbBatch(db, statements);
  } catch (err: any) {
    if (String(err?.message || '').includes('UNIQUE constraint failed')) {
      const existing = await db
        .prepare('SELECT * FROM payment_transactions WHERE provider_payment_id = ?')
        .bind(params.providerPaymentId)
        .first<PaymentTransactionRecord>();
      if (existing && existing.payment_order_id === order.id) {
        return { transaction: existing, entitlement: null, alreadyProcessed: true };
      }
      throw new PaymentProviderError('Duplicate provider payment ID rejected.', 'PAYMENT_REPLAY_DETECTED', 409);
    }
    throw err;
  }

  const txRow = await db
    .prepare('SELECT * FROM payment_transactions WHERE id = ?')
    .bind(txId)
    .first<PaymentTransactionRecord>();

  let entitlement: SubscriptionEntitlementRecord | null = null;
  if (order.user_id) {
    const existingUser = await getD1User(db, order.user_id);
    if (existingUser && isPaidRole(existingUser.role)) {
      const act = await activatePaidEntitlementAtomic(db, {
        userId: order.user_id,
        role: existingUser.role as PaidRole,
        provider: order.provider,
        transactionId: txId,
        paymentOrderId: order.id,
        capturedAtIso: params.capturedAtIso,
        source: params.source,
      });
      entitlement = act.entitlement;
    }
  } else if (txRow) {
    const autoReg = await maybeFulfillStagedRegistration(db, order, txRow);
    if (autoReg?.entitlement) {
      entitlement = autoReg.entitlement;
    }
  }

  return {
    transaction: txRow!,
    entitlement,
    alreadyProcessed: false,
  };
}

export function registerPaymentRoutes(
  app: Hono<any>,
  options?: { onStagedRegistrationCaptured?: StagedRegistrationFulfillmentHandler }
): void {
  if (options?.onStagedRegistrationCaptured) {
    activeStagedRegistrationHandler = options.onStagedRegistrationCaptured;
  }
  // 1. Public plan catalog (no secrets exposed; reflects live Student/Draughtsman ON/OFF switches)
  app.get('/api/payments/plans', async (c) => {
    const env = c.env as PaymentBindings;
    const db = c.env.DB as D1Database;
    const razorpay = getPaymentProviderAdapter('RAZORPAY', getRazorpayTransport(env));
    const portalSettings = await getPortalPaymentSettings(db);
    return c.json({
      currency: ANNUAL_ACCESS_CURRENCY,
      durationDays: ANNUAL_ACCESS_DAYS,
      renewalType: 'MANUAL_ANNUAL',
      portalPaymentSettings: {
        studentPaymentEnabled: portalSettings.studentPaymentEnabled,
        draughtsmanPaymentEnabled: portalSettings.draughtsmanPaymentEnabled,
        studentAmountInr: portalSettings.studentAmountInr,
        studentAmountPaise: portalSettings.studentAmountPaise,
        draughtsmanAmountInr: portalSettings.draughtsmanAmountInr,
        draughtsmanAmountPaise: portalSettings.draughtsmanAmountPaise,
      },
      plans: [
        {
          role: 'STUDENT',
          name: 'Student Annual Access',
          amountPaise: portalSettings.studentPaymentEnabled ? portalSettings.studentAmountPaise : 0,
          amountInr: portalSettings.studentPaymentEnabled ? portalSettings.studentAmountInr : 0,
          configuredAmountPaise: portalSettings.studentAmountPaise,
          configuredAmountInr: portalSettings.studentAmountInr,
          currency: ANNUAL_ACCESS_CURRENCY,
          durationDays: portalSettings.studentPaymentEnabled ? ANNUAL_ACCESS_DAYS : null,
          paymentRequired: portalSettings.studentPaymentEnabled,
        },
        {
          role: 'DRAUGHTSMAN',
          name: 'Draughtsman Annual Access',
          amountPaise: portalSettings.draughtsmanPaymentEnabled ? portalSettings.draughtsmanAmountPaise : 0,
          amountInr: portalSettings.draughtsmanPaymentEnabled ? portalSettings.draughtsmanAmountInr : 0,
          configuredAmountPaise: portalSettings.draughtsmanAmountPaise,
          configuredAmountInr: portalSettings.draughtsmanAmountInr,
          currency: ANNUAL_ACCESS_CURRENCY,
          durationDays: portalSettings.draughtsmanPaymentEnabled ? ANNUAL_ACCESS_DAYS : null,
          paymentRequired: portalSettings.draughtsmanPaymentEnabled,
        },
        {
          role: 'ENGINEER',
          name: 'Engineer / Architect Access',
          amountPaise: 0,
          amountInr: 0,
          configuredAmountPaise: 0,
          configuredAmountInr: 0,
          currency: ANNUAL_ACCESS_CURRENCY,
          durationDays: null,
          paymentRequired: false,
        },
      ],
      providers: {
        razorpay: {
          enabled: razorpay.isConfigured(env),
          configured: razorpay.isConfigured(env),
          keyId: razorpay.getPublicClientKey(env),
        },
        googlePlay: {
          alternativeBillingEnrolled: env?.GOOGLE_PLAY_ALTERNATIVE_BILLING_ENROLLED === 'true',
          billingCompliantOnly: true,
        },
        appleIap: {
          externalPurchaseEnrolled: env?.APPLE_EXTERNAL_PURCHASE_ENROLLED === 'true',
          storeKitCompliantOnly: true,
        },
      },
    });
  });

  // 2. Create or recover pre-registration intent (authenticated Firebase session, before D1 user activation)
  app.post('/api/registration/intents', async (c) => {
    const uid = c.get('uid');
    if (!uid) return c.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);

    const rlLimited = enforcePaymentRateLimit(c, uid, 'intent', 30);
    if (rlLimited) return rlLimited;

    const db = c.env.DB as D1Database;
    await ensureStagedRegistrationIntentColumns(db);
    await expireStaleRegistrationIntents(db);

    const body = await c.req.json().catch(() => ({}));
    const requestedRole = String(body.role || '').trim().toUpperCase();
    const stagedSrc = body.stagedRegistration && typeof body.stagedRegistration === 'object'
      ? body.stagedRegistration
      : body;
    const stagedName = stagedSrc.name ? String(stagedSrc.name).trim() : null;
    const stagedEmail = (stagedSrc.email || body.email) ? String(stagedSrc.email || body.email).trim() : null;
    const stagedMobile = (stagedSrc.mobile || body.mobile) ? String(stagedSrc.mobile || body.mobile).trim() : null;
    const stagedProofFileId = stagedSrc.proof_file_id ? String(stagedSrc.proof_file_id).trim() : null;
    const stagedProofFileName = stagedSrc.proof_file_name ? String(stagedSrc.proof_file_name).trim() : null;
    const stagedProofFileSize = stagedSrc.proof_file_size !== undefined && stagedSrc.proof_file_size !== null
      ? Number(stagedSrc.proof_file_size)
      : null;
    const stagedProofContentType = stagedSrc.proof_content_type ? String(stagedSrc.proof_content_type).trim() : null;
    const stagedProofObjectKey = stagedSrc.proof_object_key ? String(stagedSrc.proof_object_key).trim() : null;
    const stagedProofDocType = stagedSrc.proof_document_type ? String(stagedSrc.proof_document_type).trim() : null;

    if (isFreeRole(requestedRole)) {
      return c.json(
        {
          error: `${requestedRole} registration does not require payment or a paid registration intent.`,
          code: 'NO_PAYMENT_REQUIRED_FOR_ROLE',
        },
        400
      );
    }

    if (!isPaidRole(requestedRole)) {
      return c.json(
        {
          error: 'Invalid role. Only STUDENT and DRAUGHTSMAN require annual membership registration.',
          code: 'INVALID_ROLE',
        },
        400
      );
    }

    const portalSettings = await getPortalPaymentSettings(db);
    if (!isRolePaymentEnabledInSettings(portalSettings, requestedRole)) {
      return c.json(
        {
          error: `${requestedRole} portal payment requirement is currently turned OFF by Studio Admin. Complete registration directly without paying.`,
          code: 'NO_PAYMENT_REQUIRED_FOR_ROLE',
        },
        400
      );
    }

    const roleAmountInr = getRoleAmountInrFromSettings(portalSettings, requestedRole);
    const roleAmountPaise = roleAmountInr * 100;

    // Prevent accidental duplicate registration payment for an already-registered D1 account
    if (stagedEmail) {
      const otherEmailOwner = await db
        .prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id != ?')
        .bind(stagedEmail, uid)
        .first<{ id: string }>();
      if (otherEmailOwner) {
        return c.json(
          {
            error: 'An account with this email address already exists. Please sign in instead.',
            code: 'EMAIL_ALREADY_REGISTERED',
          },
          409
        );
      }
    }
    const existingAccount = await getD1User(db, uid);
    if (existingAccount) {
      const verStatus = String(existingAccount.verification_status || 'APPROVED').toUpperCase();
      if (verStatus === 'APPROVED') {
        return c.json(
          {
            error: 'An approved account with this email already exists. Please sign in to access or renew your membership.',
            code: 'ACCOUNT_ALREADY_REGISTERED',
          },
          409
        );
      }
      if (verStatus === 'PENDING') {
        return c.json(
          {
            error: 'Your registration has already been submitted and is pending admin review.',
            code: 'REGISTRATION_ALREADY_PENDING',
          },
          409
        );
      }
    }

    // Prevent switching roles on an already-PAID intent owned by this user
    const existingPaidIntent = await db
      .prepare(
        `SELECT * FROM registration_intents
         WHERE auth_uid = ? AND status = 'PAID' AND expires_at > ?
         ORDER BY created_at DESC LIMIT 1`
      )
      .bind(uid, new Date().toISOString())
      .first<RegistrationIntentRecord>();

    if (existingPaidIntent) {
      if (existingPaidIntent.role !== requestedRole) {
        return c.json(
          {
            error: `You already have a captured membership payment intent for ${existingPaidIntent.role}. Role cannot be changed after payment without support intervention.`,
            code: 'PAID_INTENT_ROLE_LOCKED',
            paidRole: existingPaidIntent.role,
            intentId: existingPaidIntent.id,
          },
          409
        );
      }

      // Issue fresh recovery token hash bound to verified identity so user can resume safely
      const recoveryToken = generateSecureToken(32);
      const tokenHash = await sha256Hex(recoveryToken);
      await db
        .prepare(
          `UPDATE registration_intents
           SET token_hash = ?,
               staged_name = COALESCE(?, staged_name),
               staged_email = COALESCE(?, staged_email),
               staged_mobile = COALESCE(?, staged_mobile),
               staged_proof_file_id = COALESCE(?, staged_proof_file_id),
               staged_proof_file_name = COALESCE(?, staged_proof_file_name),
               staged_proof_file_size = COALESCE(?, staged_proof_file_size),
               staged_proof_content_type = COALESCE(?, staged_proof_content_type),
               staged_proof_object_key = COALESCE(?, staged_proof_object_key),
               staged_proof_document_type = COALESCE(?, staged_proof_document_type),
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        )
        .bind(
          tokenHash,
          stagedName,
          stagedEmail,
          stagedMobile,
          stagedProofFileId,
          stagedProofFileName,
          stagedProofFileSize,
          stagedProofContentType,
          stagedProofObjectKey,
          stagedProofDocType,
          existingPaidIntent.id
        )
        .run();

      const paidOrder = existingPaidIntent.payment_order_id
        ? await db
            .prepare('SELECT amount_paise FROM payment_orders WHERE id = ?')
            .bind(existingPaidIntent.payment_order_id)
            .first<{ amount_paise?: number | null }>()
        : null;
      const paidPaise = Number(paidOrder?.amount_paise || roleAmountPaise);

      return c.json({
        success: true,
        resumedPaidIntent: true,
        intent: {
          id: existingPaidIntent.id,
          role: existingPaidIntent.role,
          status: existingPaidIntent.status,
          paymentStatus: existingPaidIntent.payment_status,
          paymentOrderId: existingPaidIntent.payment_order_id,
          expiresAt: existingPaidIntent.expires_at,
          amountPaise: paidPaise,
          amountInr: Math.round(paidPaise / 100),
          currency: ANNUAL_ACCESS_CURRENCY,
          durationDays: ANNUAL_ACCESS_DAYS,
        },
        intentToken: recoveryToken,
      });
    }

    // Cancel prior unpaid intents for this auth_uid so only one active checkout intent exists
    await db
      .prepare(
        `UPDATE registration_intents SET status = 'CANCELLED', updated_at = CURRENT_TIMESTAMP
         WHERE auth_uid = ? AND status = 'AWAITING_PAYMENT'`
      )
      .bind(uid)
      .run();

    const tokenPayload = (c.get('tokenPayload') as any) || {};
    const contactRaw = String(tokenPayload.email || body.email || body.mobile || uid).trim().toLowerCase();
    const contactIdentifierHash = await sha256Hex(contactRaw);
    const contactMasked = maskEmailOrContact(tokenPayload.email || body.email || body.mobile);
    const rawToken = generateSecureToken(32);
    const tokenHash = await sha256Hex(rawToken);
    const intentId = `rint-${crypto.randomUUID()}`;
    const expiresAt = new Date(Date.now() + INTENT_TTL_HOURS * 60 * 60 * 1000).toISOString();

    await db
      .prepare(
        `INSERT INTO registration_intents (
          id, auth_uid, role, contact_identifier_hash, contact_masked, token_hash,
          payment_status, status, expires_at,
          staged_name, staged_email, staged_mobile,
          staged_proof_file_id, staged_proof_file_name, staged_proof_file_size,
          staged_proof_content_type, staged_proof_object_key, staged_proof_document_type
        ) VALUES (?, ?, ?, ?, ?, ?, 'PENDING', 'AWAITING_PAYMENT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        intentId,
        uid,
        requestedRole,
        contactIdentifierHash,
        contactMasked,
        tokenHash,
        expiresAt,
        stagedName,
        stagedEmail,
        stagedMobile,
        stagedProofFileId,
        stagedProofFileName,
        stagedProofFileSize,
        stagedProofContentType,
        stagedProofObjectKey,
        stagedProofDocType
      )
      .run();

    await recordPaymentAudit(db, {
      actorUserId: uid,
      actorRole: requestedRole,
      action: 'REGISTRATION_INTENT_CREATED',
      targetUserId: uid,
      metadata: { intentId, role: requestedRole, amountInr: roleAmountInr, expiresAt },
    });

    return c.json({
      success: true,
      resumedPaidIntent: false,
      intent: {
        id: intentId,
        role: requestedRole,
        status: 'AWAITING_PAYMENT',
        paymentStatus: 'PENDING',
        paymentOrderId: null,
        expiresAt,
        amountPaise: roleAmountPaise,
        amountInr: roleAmountInr,
        currency: ANNUAL_ACCESS_CURRENCY,
        durationDays: ANNUAL_ACCESS_DAYS,
      },
      intentToken: rawToken,
    });
  });

  // 3. Recover active registration intent (supports resume after checkout/app interruption)
  app.get('/api/registration/intents/active', async (c) => {
    const uid = c.get('uid');
    if (!uid) return c.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);

    const db = c.env.DB as D1Database;
    await expireStaleRegistrationIntents(db);

    const nowIso = new Date().toISOString();
    const intent = await db
      .prepare(
        `SELECT * FROM registration_intents
         WHERE auth_uid = ? AND status IN ('PAID', 'AWAITING_PAYMENT') AND expires_at > ?
         ORDER BY CASE WHEN status = 'PAID' THEN 0 ELSE 1 END, created_at DESC LIMIT 1`
      )
      .bind(uid, nowIso)
      .first<RegistrationIntentRecord>();

    if (!intent) {
      return c.json({ activeIntent: null });
    }

    let recoveryToken: string | null = null;
    if (intent.status === 'PAID') {
      recoveryToken = generateSecureToken(32);
      const tokenHash = await sha256Hex(recoveryToken);
      await db
        .prepare(`UPDATE registration_intents SET token_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .bind(tokenHash, intent.id)
        .run();
    }

    const portalSettings = await getPortalPaymentSettings(db);
    const activeOrder = intent.payment_order_id
      ? await db
          .prepare('SELECT amount_paise FROM payment_orders WHERE id = ?')
          .bind(intent.payment_order_id)
          .first<{ amount_paise?: number | null }>()
      : null;
    const intentAmountPaise = Number(
      activeOrder?.amount_paise || getRoleAmountPaiseFromSettings(portalSettings, intent.role)
    );

    return c.json({
      activeIntent: {
        id: intent.id,
        role: intent.role,
        status: intent.status,
        paymentStatus: intent.payment_status,
        paymentOrderId: intent.payment_order_id,
        expiresAt: intent.expires_at,
        contactMasked: intent.contact_masked,
        amountPaise: intentAmountPaise,
        amountInr: Math.round(intentAmountPaise / 100),
        currency: ANNUAL_ACCESS_CURRENCY,
        durationDays: ANNUAL_ACCESS_DAYS,
      },
      intentToken: recoveryToken,
    });
  });

  // 4. Create Razorpay Order server-side using authoritative configured portal pricing
  app.post('/api/payments/orders', async (c) => {
    const uid = c.get('uid');
    if (!uid) return c.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);

    const rlLimited = enforcePaymentRateLimit(c, uid, 'order', 30);
    if (rlLimited) return rlLimited;

    const db = c.env.DB as D1Database;
    const env = c.env as PaymentBindings;
    await expireStaleRegistrationIntents(db);

    const body = await c.req.json().catch(() => ({}));
    const purpose = String(body.purpose || 'REGISTRATION').trim().toUpperCase() as OrderPurpose;
    const provider = String(body.provider || 'RAZORPAY').trim().toUpperCase() as PaymentProviderName;

    if (body.currency !== undefined && String(body.currency).trim().toUpperCase() !== ANNUAL_ACCESS_CURRENCY) {
      return c.json(
        {
          error: 'Unsupported currency. Only INR is accepted.',
          code: 'UNSUPPORTED_CURRENCY',
        },
        400
      );
    }

    if (!['REGISTRATION', 'RENEWAL'].includes(purpose)) {
      return c.json({ error: 'Invalid payment order purpose.', code: 'INVALID_PURPOSE' }, 400);
    }

    if (!['RAZORPAY', 'GOOGLE_PLAY', 'APPLE_IAP'].includes(provider)) {
      return c.json({ error: 'Unsupported payment provider.', code: 'UNSUPPORTED_PROVIDER' }, 400);
    }

    let authoritativeRole: PaidRole;
    let registrationIntentId: string | null = null;
    let d1UserId: string | null = null;

    if (purpose === 'REGISTRATION') {
      const intentId = String(body.registrationIntentId || '').trim();
      if (!intentId) {
        return c.json({ error: 'registrationIntentId is required for registration payment.', code: 'INTENT_REQUIRED' }, 400);
      }

      const intent = await db
        .prepare('SELECT * FROM registration_intents WHERE id = ?')
        .bind(intentId)
        .first<RegistrationIntentRecord>();

      if (!intent) {
        return c.json({ error: 'Registration intent not found.', code: 'INTENT_NOT_FOUND' }, 404);
      }

      if (intent.auth_uid !== uid) {
        return c.json({ error: 'Forbidden: Registration intent belongs to another identity.', code: 'FORBIDDEN' }, 403);
      }

      if (body.intentToken) {
        const providedHash = await sha256Hex(String(body.intentToken));
        if (providedHash !== intent.token_hash) {
          return c.json({ error: 'Invalid registration intent token.', code: 'INVALID_INTENT_TOKEN' }, 403);
        }
      }

      if (intent.status === 'EXPIRED' || new Date(intent.expires_at).getTime() <= Date.now()) {
        return c.json({ error: 'Registration intent has expired. Please start a new intent.', code: 'INTENT_EXPIRED' }, 410);
      }

      if (intent.status === 'COMPLETED') {
        return c.json({ error: 'Registration intent already completed.', code: 'INTENT_ALREADY_USED' }, 409);
      }

      if (intent.status === 'PAID' || intent.payment_status === 'CAPTURED') {
        return c.json(
          {
            error: 'Payment has already been captured for this registration intent. Resume registration instead.',
            code: 'ALREADY_PAID',
            registrationIntentId: intent.id,
          },
          409
        );
      }

      if (intent.status === 'CANCELLED') {
        return c.json({ error: 'Registration intent was cancelled.', code: 'INTENT_CANCELLED' }, 409);
      }

      if (body.role && String(body.role).trim().toUpperCase() !== intent.role) {
        return c.json(
          {
            error: `Requested role does not match registration intent role (${intent.role}).`,
            code: 'ROLE_MISMATCH',
          },
          400
        );
      }

      authoritativeRole = intent.role;
      registrationIntentId = intent.id;
    } else {
      // RENEWAL
      const existingUser = await getD1User(db, uid);
      if (!existingUser) {
        return c.json({ error: 'Registered user account not found for renewal.', code: 'USER_NOT_FOUND' }, 404);
      }
      const userRoleUpper = String(existingUser.role || '').toUpperCase();
      if (isFreeRole(userRoleUpper)) {
        return c.json(
          {
            error: `${userRoleUpper} accounts do not require paid subscription renewal.`,
            code: 'NO_PAYMENT_REQUIRED_FOR_ROLE',
          },
          400
        );
      }
      if (!isPaidRole(userRoleUpper)) {
        return c.json({ error: 'Invalid account role for renewal.', code: 'FORBIDDEN' }, 403);
      }
      if (body.role && String(body.role).trim().toUpperCase() !== userRoleUpper) {
        return c.json({ error: 'Cannot pay renewal for a different role.', code: 'ROLE_MISMATCH' }, 400);
      }
      authoritativeRole = userRoleUpper;
      d1UserId = uid;
    }

    const portalSettings = await getPortalPaymentSettings(db);
    if (!isRolePaymentEnabledInSettings(portalSettings, authoritativeRole)) {
      return c.json(
        {
          error: `${authoritativeRole} portal payment is currently turned OFF by Studio Admin.`,
          code: 'NO_PAYMENT_REQUIRED_FOR_ROLE',
        },
        400
      );
    }

    const authoritativeAmountInr = getRoleAmountInrFromSettings(portalSettings, authoritativeRole);
    const authoritativeAmountPaise = authoritativeAmountInr * 100;

    // Never trust client-supplied price; explicitly reject tampering attempts
    if (
      (body.amount !== undefined &&
        Number(body.amount) !== authoritativeAmountInr &&
        Number(body.amount) !== authoritativeAmountPaise) ||
      (body.amountPaise !== undefined && Number(body.amountPaise) !== authoritativeAmountPaise)
    ) {
      return c.json(
        {
          error: `Invalid payment amount. Membership fee for ${authoritativeRole} is set at ₹${authoritativeAmountInr.toLocaleString('en-IN')} (${authoritativeAmountPaise} paise) server-side.`,
          code: 'TAMPERED_PRICE',
        },
        400
      );
    }

    const adapter = getPaymentProviderAdapter(provider, getRazorpayTransport(env));
    if (!adapter.isConfigured(env)) {
      return c.json(
        {
          error: `${provider} credentials are not configured on the server.`,
          code: 'PAYMENT_PROVIDER_NOT_CONFIGURED',
        },
        503
      );
    }

    const orderId = `ord-${crypto.randomUUID()}`;
    const internalReceipt = `AD-${authoritativeRole.slice(0, 3)}-${Date.now().toString(36).toUpperCase()}-${orderId.slice(4, 10).toUpperCase()}`;

    let providerOrder;
    try {
      providerOrder = await adapter.createOrder(env, {
        amountPaise: authoritativeAmountPaise,
        currency: ANNUAL_ACCESS_CURRENCY,
        receipt: internalReceipt,
        notes: {
          orderId,
          purpose,
          role: authoritativeRole,
          authUid: uid,
          ...(registrationIntentId ? { registrationIntentId } : {}),
        },
      });
    } catch (err: any) {
      if (err instanceof PaymentProviderError) {
        return c.json({ error: err.message, code: err.code }, err.httpStatus as any);
      }
      throw err;
    }

    if (providerOrder.amountPaise !== authoritativeAmountPaise || providerOrder.currency.toUpperCase() !== ANNUAL_ACCESS_CURRENCY) {
      return c.json({ error: 'Provider returned invalid order amount or currency.', code: 'PROVIDER_AMOUNT_MISMATCH' }, 502);
    }

    const batch: any[] = [
      db
        .prepare(
          `INSERT INTO payment_orders (
            id, internal_receipt, user_id, auth_uid, registration_intent_id,
            purpose, role, provider, provider_order_id, amount_paise, currency, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          orderId,
          internalReceipt,
          d1UserId,
          uid,
          registrationIntentId,
          purpose,
          authoritativeRole,
          provider,
          providerOrder.providerOrderId,
          authoritativeAmountPaise,
          ANNUAL_ACCESS_CURRENCY,
          providerOrder.status
        ),
      db
        .prepare(
          `INSERT INTO payment_audit_log (
            id, actor_user_id, actor_role, action, target_user_id, payment_id, metadata
          ) VALUES (?, ?, ?, 'PAYMENT_ORDER_CREATED', ?, ?, ?)`
        )
        .bind(
          `pa-${crypto.randomUUID()}`,
          uid,
          authoritativeRole,
          uid,
          orderId,
          JSON.stringify({
            purpose,
            role: authoritativeRole,
            provider,
            providerOrderId: providerOrder.providerOrderId,
            amountPaise: authoritativeAmountPaise,
            amountInr: authoritativeAmountInr,
          })
        ),
    ];

    if (registrationIntentId) {
      batch.push(
        db
          .prepare(
            `UPDATE registration_intents
             SET payment_order_id = ?, payment_status = 'ORDER_CREATED', updated_at = CURRENT_TIMESTAMP
             WHERE id = ?`
          )
          .bind(orderId, registrationIntentId)
      );
    }

    await executeDbBatch(db, batch);

    const tokenPayload = (c.get('tokenPayload') as any) || {};
    return c.json({
      success: true,
      order: {
        orderId,
        internalReceipt,
        provider,
        providerOrderId: providerOrder.providerOrderId,
        amountPaise: authoritativeAmountPaise,
        amountInr: authoritativeAmountInr,
        currency: ANNUAL_ACCESS_CURRENCY,
        durationDays: ANNUAL_ACCESS_DAYS,
        purpose,
        role: authoritativeRole,
        registrationIntentId,
        status: providerOrder.status,
      },
      checkout: {
        keyId: adapter.getPublicClientKey(env),
        orderId: providerOrder.providerOrderId,
        amountPaise: authoritativeAmountPaise,
        amountInr: authoritativeAmountInr,
        currency: ANNUAL_ACCESS_CURRENCY,
        name: 'ARCHI DRAFT — Draughtsman Studio',
        description: `Annual ${authoritativeRole === 'STUDENT' ? 'Student' : 'Draughtsman'} Access — ₹${authoritativeAmountInr.toLocaleString('en-IN')} (365 Days)`,
        prefill: {
          email: tokenPayload.email || undefined,
        },
      },
    });
  });

  // 5. Server-side Payment Verification Endpoint (never trusts browser callback alone)
  app.post('/api/payments/verify', async (c) => {
    const uid = c.get('uid');
    if (!uid) return c.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);

    const rlLimited = enforcePaymentRateLimit(c, uid, 'verify', 30);
    if (rlLimited) return rlLimited;

    const db = c.env.DB as D1Database;
    const env = c.env as PaymentBindings;
    const body = await c.req.json().catch(() => ({}));

    const orderRef = String(body.orderId || body.internalOrderId || '').trim();
    const providerOrderIdParam = String(body.providerOrderId || body.razorpay_order_id || '').trim();
    const providerPaymentId = String(body.providerPaymentId || body.razorpay_payment_id || '').trim();
    const providerSignature = String(body.providerSignature || body.razorpay_signature || '').trim();

    if (!providerPaymentId || !providerSignature || (!orderRef && !providerOrderIdParam)) {
      return c.json(
        {
          error: 'Missing required payment verification fields (orderId, providerPaymentId, providerSignature).',
          code: 'INVALID_VERIFICATION_PAYLOAD',
        },
        400
      );
    }

    const order = await db
      .prepare('SELECT * FROM payment_orders WHERE id = ? OR provider_order_id = ?')
      .bind(orderRef || providerOrderIdParam, providerOrderIdParam || orderRef)
      .first<PaymentOrderRecord>();

    if (!order) {
      return c.json({ error: 'Payment order not found.', code: 'ORDER_NOT_FOUND' }, 404);
    }

    if (order.auth_uid !== uid) {
      return c.json({ error: 'Forbidden: Order belongs to another user.', code: 'FORBIDDEN' }, 403);
    }

    // Reject if client attempts to substitute a different provider_order_id
    if (providerOrderIdParam && order.provider_order_id && providerOrderIdParam !== order.provider_order_id) {
      return c.json(
        {
          error: 'Signature order ID does not match authoritative D1 order.',
          code: 'ORDER_ID_MISMATCH',
        },
        400
      );
    }

    const adapter = getPaymentProviderAdapter(order.provider, getRazorpayTransport(env));

    // A. Cryptographic signature verification using stored D1 provider_order_id
    const sigValid = await adapter.verifyCheckoutSignature(env, {
      providerOrderId: order.provider_order_id || '',
      providerPaymentId,
      signature: providerSignature,
    });

    if (!sigValid) {
      await recordPaymentAudit(db, {
        actorUserId: uid,
        actorRole: order.role,
        action: 'PAYMENT_SIGNATURE_FAILED',
        targetUserId: uid,
        paymentId: order.id,
        metadata: { providerPaymentId, providerOrderId: order.provider_order_id },
      });
      return c.json({ error: 'Payment signature verification failed.', code: 'INVALID_SIGNATURE' }, 400);
    }

    // B. Authoritative server-to-server payment status query at Razorpay
    const details = await adapter.fetchPaymentStatus(env, providerPaymentId);

    if (details.providerOrderId !== order.provider_order_id) {
      return c.json(
        { error: 'Payment belongs to a different Razorpay order.', code: 'PROVIDER_ORDER_MISMATCH' },
        400
      );
    }

    const expectedVerifyPaise = Number(order.amount_paise || ANNUAL_ACCESS_PRICE_PAISE);
    if (expectedVerifyPaise < 100 || details.amountPaise !== expectedVerifyPaise) {
      return c.json(
        {
          error: `Captured amount mismatch (${details.amountPaise} paise vs required ${expectedVerifyPaise} paise).`,
          code: 'AMOUNT_MISMATCH',
        },
        400
      );
    }

    if (details.currency !== ANNUAL_ACCESS_CURRENCY) {
      return c.json(
        { error: `Unsupported payment currency (${details.currency}).`, code: 'CURRENCY_MISMATCH' },
        400
      );
    }

    // Never treat AUTHORIZED (uncaptured) or FAILED as CAPTURED
    if (!details.captured || details.status !== 'CAPTURED') {
      await db
        .prepare(`UPDATE payment_orders SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status != 'CAPTURED'`)
        .bind(details.status, order.id)
        .run();

      return c.json(
        {
          error: `Payment is in state '${details.status}' and not captured. Access cannot be activated until captured.`,
          code: details.status === 'AUTHORIZED' ? 'PAYMENT_NOT_CAPTURED' : 'PAYMENT_NOT_VERIFIED',
          paymentStatus: details.status,
        },
        402
      );
    }

    // C. Persist captured payment & fulfill atomically
    try {
      const fulfilled = await recordCapturedPaymentAndFulfill(db, {
        order,
        providerPaymentId: details.providerPaymentId,
        capturedAtIso: details.capturedAtIso || new Date().toISOString(),
        signatureVerified: true,
        providerVerified: true,
        source: 'VERIFY_ENDPOINT',
      });

      const postUser = order.user_id ? { id: order.user_id } : await getD1User(db, uid);
      const entitlement = fulfilled.entitlement
        ? fulfilled.entitlement
        : postUser?.id
          ? (await checkSubscriptionEntitlement(db, postUser.id, order.role)).entitlement || null
          : null;

      return c.json({
        success: true,
        verified: true,
        alreadyProcessed: fulfilled.alreadyProcessed,
        orderId: order.id,
        transactionId: fulfilled.transaction.id,
        providerPaymentId: fulfilled.transaction.provider_payment_id,
        paymentStatus: 'CAPTURED',
        purpose: order.purpose,
        role: order.role,
        registrationIntentId: order.registration_intent_id,
        registrationCompleted: order.purpose === 'RENEWAL' || Boolean(postUser?.id),
        entitlement,
      });
    } catch (err: any) {
      if (err instanceof PaymentProviderError) {
        return c.json({ error: err.message, code: err.code }, err.httpStatus as any);
      }
      throw err;
    }
  });

  // 6. Query individual order status (safe polling/recovery when app closed during Checkout)
  app.get('/api/payments/orders/:orderId/status', async (c) => {
    const uid = c.get('uid');
    if (!uid) return c.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);

    const db = c.env.DB as D1Database;
    const env = c.env as PaymentBindings;
    const orderId = c.req.param('orderId');

    let order = await db
      .prepare('SELECT * FROM payment_orders WHERE id = ? OR provider_order_id = ?')
      .bind(orderId, orderId)
      .first<PaymentOrderRecord>();

    if (!order) return c.json({ error: 'Order not found', code: 'ORDER_NOT_FOUND' }, 404);
    if (order.auth_uid !== uid) return c.json({ error: 'Forbidden', code: 'FORBIDDEN' }, 403);

    if (
      order.status !== 'CAPTURED' &&
      ['CREATED', 'ATTEMPTED', 'AUTHORIZED'].includes(order.status) &&
      order.provider === 'RAZORPAY' &&
      order.provider_order_id
    ) {
      const adapter = getPaymentProviderAdapter('RAZORPAY', getRazorpayTransport(env));
      const liveCaptured = await adapter.fetchCapturedOrderPayment?.(env, order.provider_order_id);
      const expectedPaise = Number(order.amount_paise || ANNUAL_ACCESS_PRICE_PAISE);
      if (
        liveCaptured &&
        liveCaptured.captured &&
        liveCaptured.status === 'CAPTURED' &&
        liveCaptured.amountPaise === expectedPaise &&
        liveCaptured.currency === ANNUAL_ACCESS_CURRENCY
      ) {
        await recordCapturedPaymentAndFulfill(db, {
          order,
          providerPaymentId: liveCaptured.providerPaymentId,
          capturedAtIso: liveCaptured.capturedAtIso || new Date().toISOString(),
          signatureVerified: false,
          providerVerified: true,
          source: 'VERIFY_ENDPOINT',
        });
        const refreshed = await db
          .prepare('SELECT * FROM payment_orders WHERE id = ?')
          .bind(order.id)
          .first<PaymentOrderRecord>();
        if (refreshed) order = refreshed;
      }
    }

    const tx = await db
      .prepare('SELECT * FROM payment_transactions WHERE payment_order_id = ? ORDER BY created_at DESC LIMIT 1')
      .bind(order.id)
      .first<PaymentTransactionRecord>();

    const intent = order.registration_intent_id
      ? await db
        .prepare('SELECT id, role, status, payment_status, expires_at FROM registration_intents WHERE id = ?')
        .bind(order.registration_intent_id)
        .first<any>()
      : null;

    return c.json({
      order: {
        id: order.id,
        providerOrderId: order.provider_order_id,
        status: order.status,
        purpose: order.purpose,
        role: order.role,
        amountPaise: order.amount_paise,
        currency: order.currency,
        createdAt: order.created_at,
      },
      transaction: tx
        ? {
          id: tx.id,
          providerPaymentId: tx.provider_payment_id,
          status: tx.payment_status,
          capturedAt: tx.captured_at,
        }
        : null,
      registrationIntent: intent,
    });
  });

  // 7. Authenticated User Subscription Status, Expiry, Payment History & Recovery Intents
  app.get('/api/payments/subscription-status', async (c) => {
    const uid = c.get('uid');
    if (!uid) return c.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);

    const db = c.env.DB as D1Database;
    await expireStaleRegistrationIntents(db);

    const user = await getD1User(db, uid);
    const nowIso = new Date().toISOString();

    const activeIntent = await db
      .prepare(
        `SELECT id, role, status, payment_status, payment_order_id, expires_at
         FROM registration_intents
         WHERE auth_uid = ? AND status IN ('PAID', 'AWAITING_PAYMENT') AND expires_at > ?
         ORDER BY CASE WHEN status = 'PAID' THEN 0 ELSE 1 END, created_at DESC LIMIT 1`
      )
      .bind(uid, nowIso)
      .first<any>();

    const { results: paymentHistory } = await db
      .prepare(
        `SELECT id, payment_order_id, role, provider, provider_order_id, provider_payment_id,
                amount_paise, currency, payment_status, captured_at, refunded_at, failure_reason, created_at
         FROM payment_transactions
         WHERE user_id = ? OR auth_uid = ?
         ORDER BY created_at DESC LIMIT 25`
      )
      .bind(uid, uid)
      .all<any>();

    const portalSettings = await getPortalPaymentSettings(db);

    if (!user) {
      const pendingRole = activeIntent?.role || null;
      const pendingPaymentRequired = pendingRole
        ? isRolePaymentEnabledInSettings(portalSettings, pendingRole)
        : portalSettings.studentPaymentEnabled || portalSettings.draughtsmanPaymentEnabled;
      const pendingAmountInr = pendingRole
        ? (pendingPaymentRequired ? getRoleAmountInrFromSettings(portalSettings, pendingRole) : 0)
        : portalSettings.studentAmountInr;
      return c.json({
        registered: false,
        role: pendingRole,
        paymentRequired: pendingPaymentRequired,
        amountInr: pendingAmountInr,
        amountPaise: pendingAmountInr * 100,
        portalPaymentSettings: portalSettings,
        entitled: !pendingPaymentRequired,
        reasonCode:
          activeIntent?.status === 'PAID'
            ? 'PAID_REGISTRATION_INCOMPLETE'
            : pendingPaymentRequired
              ? 'SUBSCRIPTION_REQUIRED'
              : 'PORTAL_PAYMENT_DISABLED',
        activeRegistrationIntent: activeIntent || null,
        entitlement: null,
        entitlementHistory: [],
        paymentHistory: paymentHistory || [],
      });
    }

    const paymentRequired = isRolePaymentEnabledInSettings(portalSettings, user.role);
    const configuredAmountInr = getRoleAmountInrFromSettings(portalSettings, user.role);
    const amountInr = paymentRequired ? configuredAmountInr : 0;
    const check = await checkSubscriptionEntitlement(db, uid, user.role);
    const { results: entitlementHistory } = await db
      .prepare(
        `SELECT * FROM subscription_entitlements WHERE user_id = ? ORDER BY created_at DESC LIMIT 20`
      )
      .bind(uid)
      .all<SubscriptionEntitlementRecord>();

    return c.json({
      registered: true,
      userId: uid,
      role: user.role,
      verificationStatus: user.verification_status || 'APPROVED',
      paymentRequired,
      amountInr,
      amountPaise: amountInr * 100,
      configuredAmountInr,
      configuredAmountPaise: configuredAmountInr * 100,
      portalPaymentSettings: portalSettings,
      entitled: check.entitled,
      reasonCode: check.reasonCode,
      message: check.message,
      hasExpiredPastEntitlement: check.hasExpiredPastEntitlement,
      startsAt: check.startsAt,
      expiresAt: check.expiresAt,
      daysRemaining: check.daysRemaining,
      entitlement: check.entitlement || null,
      activeRegistrationIntent: activeIntent || null,
      entitlementHistory: entitlementHistory || [],
      paymentHistory: paymentHistory || [],
    });
  });

  // 8. Razorpay Webhook Endpoint (POST only, raw body signature verification, idempotent)
  app.post('/api/webhooks/razorpay', async (c) => {
    const db = c.env.DB as D1Database;
    const env = c.env as PaymentBindings;

    const rawBody = await c.req.text();
    const signatureHeader = c.req.header('X-Razorpay-Signature') || c.req.header('x-razorpay-signature') || '';
    if (!signatureHeader) {
      return c.json({ error: 'Missing X-Razorpay-Signature header.', code: 'MISSING_SIGNATURE' }, 401);
    }

    const adapter = getPaymentProviderAdapter('RAZORPAY', getRazorpayTransport(env));
    const isValidSig = await adapter.verifyWebhookSignature(env, rawBody, signatureHeader);
    if (!isValidSig) {
      await recordPaymentAudit(db, {
        action: 'WEBHOOK_SIGNATURE_REJECTED',
        metadata: { hasBody: rawBody.length > 0 },
      }).catch(() => { });
      return c.json({ error: 'Invalid webhook signature.', code: 'INVALID_WEBHOOK_SIGNATURE' }, 401);
    }

    const headerEventId = c.req.header('X-Razorpay-Event-Id') || c.req.header('x-razorpay-event-id');
    const providerEventId = headerEventId
      ? headerEventId.trim()
      : `evt_hash_${await sha256Hex(rawBody)}`;

    try {
      const result = await processRazorpayWebhookPayload(db, env, rawBody, providerEventId);
      return c.json({
        success: true,
        providerEventId,
        ...result,
      });
    } catch (err: any) {
      if (err instanceof PaymentProviderError) {
        return c.json({ error: err.message, code: err.code }, err.httpStatus as any);
      }
      return c.json({ error: 'Webhook processing error', code: 'WEBHOOK_PROCESSING_ERROR' }, 500);
    }
  });

  // ============================================================================
  // ADMIN PAYMENT & SUBSCRIPTION GOVERNANCE ROUTES
  // ============================================================================

  // 9. Admin Payment & Subscription Overview KPIs
  app.get('/api/admin/payments/overview', async (c) => {
    const auth = await requireAdmin(c);
    if (!auth.ok) return auth.res;
    const db = c.env.DB as D1Database;
    await ensureStagedRegistrationIntentColumns(db);

    const nowIso = new Date().toISOString();
    const soonIso = addDaysUtcIso(nowIso, 30);

    const [
      txAgg,
      activeStudentRow,
      activeDraughtsmanRow,
      expiredCountRow,
      expiringSoonRow,
      recentTx,
    ] = await Promise.all([
      db
        .prepare(
          `SELECT
             COALESCE(SUM(CASE WHEN payment_status = 'CAPTURED' THEN amount_paise ELSE 0 END), 0) AS totalCollectedPaise,
             COALESCE(SUM(CASE WHEN payment_status IN ('REFUNDED', 'PARTIALLY_REFUNDED') THEN COALESCE(refund_amount_paise, amount_paise) ELSE 0 END), 0) AS totalRefundedPaise,
             SUM(CASE WHEN payment_status = 'CAPTURED' THEN 1 ELSE 0 END) AS successfulPayments,
             SUM(CASE WHEN payment_status = 'FAILED' THEN 1 ELSE 0 END) AS failedPayments,
             SUM(CASE WHEN payment_status IN ('CREATED', 'ATTEMPTED', 'AUTHORIZED') THEN 1 ELSE 0 END) AS pendingPayments
           FROM payment_transactions`
        )
        .first<any>(),
      db
        .prepare(
          `SELECT COUNT(DISTINCT user_id) AS cnt FROM subscription_entitlements
           WHERE role = 'STUDENT' AND status = 'ACTIVE' AND expires_at > ?`
        )
        .bind(nowIso)
        .first<any>(),
      db
        .prepare(
          `SELECT COUNT(DISTINCT user_id) AS cnt FROM subscription_entitlements
           WHERE role = 'DRAUGHTSMAN' AND status = 'ACTIVE' AND expires_at > ?`
        )
        .bind(nowIso)
        .first<any>(),
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM users u
           WHERE u.role IN ('STUDENT', 'DRAUGHTSMAN')
             AND NOT EXISTS (
               SELECT 1 FROM subscription_entitlements se
               WHERE se.user_id = u.id AND se.role = u.role AND se.status = 'ACTIVE' AND se.expires_at > ?
             )
             AND EXISTS (
               SELECT 1 FROM subscription_entitlements se2
               WHERE se2.user_id = u.id AND se2.role = u.role
             )`
        )
        .bind(nowIso)
        .first<any>(),
      db
        .prepare(
          `SELECT COUNT(DISTINCT user_id) AS cnt FROM subscription_entitlements
           WHERE status = 'ACTIVE' AND expires_at > ? AND expires_at <= ?`
        )
        .bind(nowIso, soonIso)
        .first<any>(),
      db
        .prepare(
          `SELECT
                  po.id AS order_id,
                  po.internal_receipt,
                  po.auth_uid,
                  po.purpose,
                  po.role,
                  po.provider,
                  po.provider_order_id,
                  po.amount_paise,
                  po.currency,
                  po.status AS order_status,
                  po.created_at AS order_created_at,
                  COALESCE(pt.payment_status, po.status) AS payment_status,
                  pt.id AS transaction_id,
                  pt.provider_payment_id,
                  pt.captured_at,
                  pt.refunded_at,
                  pt.refund_id,
                  pt.failure_reason,
                  pt.signature_verified,
                  pt.provider_verified,
                  COALESCE(pt.user_id, po.user_id, po.auth_uid) AS user_id,
                  COALESCE(u.name, ri.staged_name) AS user_name,
                  COALESCE(u.email, ri.staged_email) AS user_email,
                  u.identification_number,
                  se.id AS entitlement_id,
                  se.status AS entitlement_status,
                  se.starts_at AS subscription_start,
                  se.expires_at AS subscription_expiry
           FROM payment_orders po
           LEFT JOIN payment_transactions pt ON pt.payment_order_id = po.id
           LEFT JOIN users u ON COALESCE(pt.user_id, po.user_id, po.auth_uid) = u.id
           LEFT JOIN registration_intents ri ON po.registration_intent_id = ri.id
           LEFT JOIN subscription_entitlements se ON se.provider_transaction_id = pt.id
           ORDER BY COALESCE(pt.captured_at, po.created_at) DESC LIMIT 15`
        )
        .all<any>(),
    ]);

    const [pendingOrdersRow, reconciliation, portalSettings] = await Promise.all([
      db
        .prepare(`SELECT COUNT(*) AS cnt FROM payment_orders WHERE status IN ('CREATED', 'ATTEMPTED', 'AUTHORIZED')`)
        .first<any>(),
      runPaymentReconciliation(db),
      getPortalPaymentSettings(db),
    ]);

    const totalCollectedPaise = Number(txAgg?.totalCollectedPaise || 0);
    const totalCollectedInr = Math.round(totalCollectedPaise / 100);
    const totalRefundedPaise = Number(txAgg?.totalRefundedPaise || 0);
    const totalRefundedInr = Math.round(totalRefundedPaise / 100);
    const successfulPayments = Number(txAgg?.successfulPayments || 0);
    const failedPayments = Number(txAgg?.failedPayments || 0);
    const pendingPayments = Number(txAgg?.pendingPayments || 0) + Number(pendingOrdersRow?.cnt || 0);
    const activeStudentSubscriptions = Number(activeStudentRow?.cnt || 0);
    const activeDraughtsmanSubscriptions = Number(activeDraughtsmanRow?.cnt || 0);
    const expiredSubscriptions = Number(expiredCountRow?.cnt || 0);
    const expiringSoonCount = Number(expiringSoonRow?.cnt || 0);
    const refundedCountRow = await db
      .prepare(`SELECT COUNT(*) AS cnt FROM payment_transactions WHERE payment_status IN ('REFUNDED', 'PARTIALLY_REFUNDED')`)
      .first<any>();
    const refundedCount = Number(refundedCountRow?.cnt || 0);

    return c.json({
      success: true,
      currency: ANNUAL_ACCESS_CURRENCY,
      annualFeeInr: ANNUAL_ACCESS_PRICE_INR,
      annualFeePaise: ANNUAL_ACCESS_PRICE_PAISE,
      annualDurationDays: ANNUAL_ACCESS_DAYS,
      portalSettings,
      metrics: {
        grossRevenuePaise: totalCollectedPaise,
        grossRevenueInr: totalCollectedInr,
        capturedCount: successfulPayments,
        failedCount: failedPayments,
        pendingCount: pendingPayments,
        refundedCount,
        refundedPaise: totalRefundedPaise,
        refundedInr: totalRefundedInr,
        activeStudents: activeStudentSubscriptions,
        activeDraughtsmen: activeDraughtsmanSubscriptions,
        totalActivePaidUsers: activeStudentSubscriptions + activeDraughtsmanSubscriptions,
        expiredSubscriptions,
        expiringSoon30d: expiringSoonCount,
        pendingReconciliationAnomalies: reconciliation.totalAnomalies,
      },
      overview: {
        totalCollectedPaise,
        totalCollectedInr,
        totalRefundedPaise,
        totalRefundedInr,
        successfulPayments,
        failedPayments,
        pendingPayments,
        activeStudentSubscriptions,
        activeDraughtsmanSubscriptions,
        expiredSubscriptions,
        expiringSoonCount,
      },
      recentTransactions: (recentTx.results || []).map((r: any) => ({
        ...r,
        contact_masked: maskEmailOrContact(r.user_email),
      })),
    });
  });

  // 10. Admin Payment Transactions Registry (searchable & filterable)
  app.get('/api/admin/payments/transactions', async (c) => {
    const auth = await requireAdmin(c);
    if (!auth.ok) return auth.res;
    const db = c.env.DB as D1Database;
    await ensureStagedRegistrationIntentColumns(db);

    const role = c.req.query('role')?.toUpperCase();
    const provider = c.req.query('provider')?.toUpperCase();
    const status = c.req.query('status')?.toUpperCase();
    const search = c.req.query('search')?.trim().toLowerCase();
    const from = c.req.query('from')?.trim();
    const to = c.req.query('to')?.trim();

    let query = `
      SELECT
        po.id AS order_id,
        po.internal_receipt,
        po.auth_uid,
        po.purpose,
        po.role,
        po.provider,
        po.provider_order_id,
        po.amount_paise,
        po.currency,
        po.status AS order_status,
        po.created_at AS order_created_at,
        COALESCE(pt.payment_status, po.status) AS payment_status,
        pt.id AS transaction_id,
        pt.provider_payment_id,
        pt.captured_at,
        pt.refunded_at,
        pt.refund_id,
        pt.refund_amount_paise,
        pt.failure_reason,
        pt.signature_verified,
        pt.provider_verified,
        po.created_at,
        COALESCE(pt.user_id, po.user_id, po.auth_uid) AS user_id,
        COALESCE(u.name, ri.staged_name) AS user_name,
        COALESCE(u.email, ri.staged_email) AS user_email,
        u.identification_number,
        se.id AS entitlement_id,
        se.status AS entitlement_status,
        se.starts_at AS starts_at,
        se.expires_at AS expires_at,
        se.starts_at AS subscription_start,
        se.expires_at AS subscription_expiry
      FROM payment_orders po
      LEFT JOIN payment_transactions pt ON pt.payment_order_id = po.id
      LEFT JOIN users u ON COALESCE(pt.user_id, po.user_id, po.auth_uid) = u.id
      LEFT JOIN registration_intents ri ON po.registration_intent_id = ri.id
      LEFT JOIN subscription_entitlements se ON se.provider_transaction_id = pt.id
      WHERE 1=1
    `;
    const binds: any[] = [];

    if (role && role !== 'ALL') {
      query += ` AND po.role = ?`;
      binds.push(role);
    }
    if (provider && provider !== 'ALL') {
      query += ` AND po.provider = ?`;
      binds.push(provider);
    }
    if (status && status !== 'ALL') {
      if (status === 'EXPIRED') {
        query += ` AND se.expires_at IS NOT NULL AND se.expires_at <= ?`;
        binds.push(new Date().toISOString());
      } else if (status === 'PENDING') {
        query += ` AND COALESCE(pt.payment_status, po.status) IN ('CREATED', 'ATTEMPTED', 'AUTHORIZED')`;
      } else {
        query += ` AND COALESCE(pt.payment_status, po.status) = ?`;
        binds.push(status);
      }
    }
    if (from) {
      query += ` AND po.created_at >= ?`;
      binds.push(from);
    }
    if (to) {
      query += ` AND po.created_at <= ?`;
      binds.push(to);
    }
    if (search) {
      query += ` AND (
        LOWER(po.internal_receipt) LIKE ?
        OR LOWER(COALESCE(po.provider_order_id, '')) LIKE ?
        OR LOWER(COALESCE(pt.provider_payment_id, '')) LIKE ?
        OR LOWER(COALESCE(u.name, ri.staged_name, '')) LIKE ?
        OR LOWER(COALESCE(u.email, ri.staged_email, '')) LIKE ?
        OR LOWER(COALESCE(u.identification_number, '')) LIKE ?
      )`;
      const pat = `%${search}%`;
      binds.push(pat, pat, pat, pat, pat, pat);
    }

    query += ` ORDER BY po.created_at DESC LIMIT 200`;
    const { results } = await db.prepare(query).bind(...binds).all<any>();

    return c.json({
      success: true,
      transactions: (results || []).map((r: any) => ({
        ...r,
        contact_masked: maskEmailOrContact(r.user_email),
      })),
    });
  });

  // 11. Admin Subscription Registry
  app.get('/api/admin/payments/subscriptions', async (c) => {
    const auth = await requireAdmin(c);
    if (!auth.ok) return auth.res;
    const db = c.env.DB as D1Database;

    const role = c.req.query('role')?.toUpperCase();
    const statusFilter = c.req.query('status')?.toUpperCase();
    const search = c.req.query('search')?.trim().toLowerCase();

    let query = `
      SELECT
        u.id AS user_id,
        u.name AS user_name,
        u.email AS user_email,
        u.role,
        u.identification_number,
        u.verification_status,
        se.id AS entitlement_id,
        se.provider,
        se.provider_transaction_id,
        se.status AS entitlement_status,
        se.starts_at,
        se.expires_at,
        se.is_complimentary,
        se.granted_by,
        se.grant_reason,
        se.revoked_by,
        se.revocation_reason,
        se.created_at AS entitlement_created_at,
        pt.provider_payment_id,
        pt.amount_paise,
        pt.currency,
        pt.captured_at
      FROM subscription_entitlements se
      JOIN users u ON se.user_id = u.id
      LEFT JOIN payment_transactions pt ON se.provider_transaction_id = pt.id
      WHERE 1=1
    `;
    const binds: any[] = [];

    if (role && role !== 'ALL') {
      query += ` AND se.role = ?`;
      binds.push(role);
    }
    const nowIso = new Date().toISOString();
    if (statusFilter === 'ACTIVE') {
      query += ` AND se.status = 'ACTIVE' AND se.expires_at > ?`;
      binds.push(nowIso);
    } else if (statusFilter === 'EXPIRED') {
      query += ` AND (se.status = 'EXPIRED' OR (se.status = 'ACTIVE' AND se.expires_at <= ?))`;
      binds.push(nowIso);
    } else if (statusFilter === 'REVOKED' || statusFilter === 'REFUNDED') {
      query += ` AND se.status = ?`;
      binds.push(statusFilter);
    }

    if (search) {
      query += ` AND (
        LOWER(COALESCE(u.name, '')) LIKE ?
        OR LOWER(COALESCE(u.email, '')) LIKE ?
        OR LOWER(COALESCE(u.identification_number, '')) LIKE ?
        OR LOWER(COALESCE(pt.provider_payment_id, '')) LIKE ?
      )`;
      const pat = `%${search}%`;
      binds.push(pat, pat, pat, pat);
    }

    query += ` ORDER BY se.created_at DESC LIMIT 200`;
    const { results } = await db.prepare(query).bind(...binds).all<any>();

    return c.json({
      success: true,
      subscriptions: (results || []).map((r: any) => {
        const isExpired = r.entitlement_status === 'ACTIVE' && new Date(r.expires_at).getTime() <= Date.now();
        return {
          ...r,
          effective_status: isExpired ? 'EXPIRED' : r.entitlement_status,
          contact_masked: maskEmailOrContact(r.user_email),
        };
      }),
    });
  });

  // 12. Admin Single User Subscription & Payment History Detail
  app.get('/api/admin/payments/subscriptions/:userId', async (c) => {
    const auth = await requireAdmin(c);
    if (!auth.ok) return auth.res;
    const db = c.env.DB as D1Database;

    const targetUserId = c.req.param('userId');
    const targetUser = await getD1User(db, targetUserId);
    if (!targetUser) return c.json({ error: 'User not found', code: 'NOT_FOUND' }, 404);

    const check = await checkSubscriptionEntitlement(db, targetUserId, targetUser.role);
    const [entitlements, transactions, auditLogs] = await Promise.all([
      db
        .prepare('SELECT * FROM subscription_entitlements WHERE user_id = ? ORDER BY created_at DESC')
        .bind(targetUserId)
        .all<any>(),
      db
        .prepare('SELECT * FROM payment_transactions WHERE user_id = ? OR auth_uid = ? ORDER BY created_at DESC')
        .bind(targetUserId, targetUserId)
        .all<any>(),
      db
        .prepare('SELECT * FROM payment_audit_log WHERE target_user_id = ? ORDER BY created_at DESC LIMIT 50')
        .bind(targetUserId)
        .all<any>(),
    ]);

    return c.json({
      success: true,
      user: {
        id: targetUser.id,
        name: targetUser.name,
        email: targetUser.email,
        role: targetUser.role,
        identification_number: targetUser.identification_number,
        verification_status: targetUser.verification_status,
      },
      entitlementCheck: check,
      entitlements: entitlements.results || [],
      transactions: transactions.results || [],
      auditLogs: auditLogs.results || [],
    });
  });

  // 13. Admin Action: Grant Complimentary Access (NO fake payment transaction created!)
  app.post('/api/admin/payments/entitlements/grant', async (c) => {
    const auth = await requireAdmin(c);
    if (!auth.ok) return auth.res;
    const db = c.env.DB as D1Database;

    const body = await c.req.json().catch(() => ({}));
    const targetUserId = String(body.userId || '').trim();
    const reason = String(body.reason || '').trim();
    const durationDays = Number(body.durationDays ?? ANNUAL_ACCESS_DAYS);

    if (!targetUserId || reason.length < 5) {
      return c.json(
        { error: 'Valid userId and descriptive reason (min 5 chars) are required.', code: 'REASON_REQUIRED' },
        400
      );
    }
    if (!Number.isFinite(durationDays) || durationDays < 1 || durationDays > 730) {
      return c.json({ error: 'durationDays must be between 1 and 730.', code: 'INVALID_DURATION' }, 400);
    }

    const targetUser = await getD1User(db, targetUserId);
    if (!targetUser) return c.json({ error: 'Target user not found.', code: 'NOT_FOUND' }, 404);

    const roleUpper = String(targetUser.role || '').toUpperCase();
    if (!isPaidRole(roleUpper)) {
      return c.json({ error: `Role ${roleUpper} does not use subscription entitlements.`, code: 'INVALID_ROLE' }, 400);
    }

    const currentCheck = await checkSubscriptionEntitlement(db, targetUserId, roleUpper, undefined, {
      ignorePortalToggle: true,
    });
    const nowIso = new Date().toISOString();
    const startsAt =
      currentCheck.entitled && currentCheck.expiresAt && new Date(currentCheck.expiresAt).getTime() > Date.now()
        ? currentCheck.expiresAt
        : nowIso;
    const expiresAt = addDaysUtcIso(startsAt, durationDays);
    const entId = `ent-comp-${crypto.randomUUID()}`;

    await executeDbBatch(db, [
      db
        .prepare(
          `INSERT INTO subscription_entitlements (
            id, user_id, role, provider, provider_transaction_id, payment_order_id,
            status, starts_at, expires_at, is_complimentary, granted_by, grant_reason
          ) VALUES (?, ?, ?, 'ADMIN_COMP', NULL, NULL, 'ACTIVE', ?, ?, 1, ?, ?)`
        )
        .bind(entId, targetUserId, roleUpper, startsAt, expiresAt, auth.uid, reason),
      db
        .prepare(
          `INSERT INTO payment_audit_log (
            id, actor_user_id, actor_role, action, target_user_id, entitlement_id, metadata
          ) VALUES (?, ?, ?, 'ADMIN_GRANT_COMPLIMENTARY', ?, ?, ?)`
        )
        .bind(
          `pa-${crypto.randomUUID()}`,
          auth.uid,
          auth.user.role,
          targetUserId,
          entId,
          JSON.stringify({
            reason,
            durationDays,
            oldExpiry: currentCheck.expiresAt,
            newExpiry: expiresAt,
            isComplimentary: true,
          })
        ),
    ]);

    await db
      .prepare('INSERT INTO notifications (id, user_id, type, title, message) VALUES (?, ?, ?, ?, ?)')
      .bind(
        crypto.randomUUID(),
        targetUserId,
        'SUBSCRIPTION_GRANTED',
        'Annual Access Activated',
        `Studio Administration granted ${durationDays} days of complimentary ${roleUpper} access.`
      )
      .run()
      .catch(() => {});

    return c.json({
      success: true,
      entitlementId: entId,
      userId: targetUserId,
      role: roleUpper,
      startsAt,
      expiresAt,
      isComplimentary: true,
    });
  });

  // 14. Admin Action: Revoke Entitlement
  app.post('/api/admin/payments/entitlements/:id/revoke', async (c) => {
    const auth = await requireAdmin(c);
    if (!auth.ok) return auth.res;
    const db = c.env.DB as D1Database;

    const entId = c.req.param('id');
    const body = await c.req.json().catch(() => ({}));
    const reason = String(body.reason || '').trim();
    if (reason.length < 5) {
      return c.json({ error: 'A revocation reason (min 5 chars) is required.', code: 'REASON_REQUIRED' }, 400);
    }

    const ent = await db
      .prepare('SELECT * FROM subscription_entitlements WHERE id = ?')
      .bind(entId)
      .first<SubscriptionEntitlementRecord>();
    if (!ent) return c.json({ error: 'Entitlement not found.', code: 'NOT_FOUND' }, 404);

    await executeDbBatch(db, [
      db
        .prepare(
          `UPDATE subscription_entitlements
           SET status = 'REVOKED', revoked_by = ?, revoked_at = CURRENT_TIMESTAMP, revocation_reason = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        )
        .bind(auth.uid, reason, entId),
      db
        .prepare(
          `INSERT INTO payment_audit_log (
            id, actor_user_id, actor_role, action, target_user_id, entitlement_id, metadata
          ) VALUES (?, ?, ?, 'ADMIN_REVOKE_ENTITLEMENT', ?, ?, ?)`
        )
        .bind(
          `pa-${crypto.randomUUID()}`,
          auth.uid,
          auth.user.role,
          ent.user_id,
          entId,
          JSON.stringify({ reason, previousStatus: ent.status, expiresAt: ent.expires_at })
        ),
    ]);

    await db
      .prepare('INSERT INTO notifications (id, user_id, type, title, message) VALUES (?, ?, ?, ?, ?)')
      .bind(
        crypto.randomUUID(),
        ent.user_id,
        'SUBSCRIPTION_REVOKED',
        'Membership Access Updated',
        `Your membership entitlement was revoked by administration: ${reason}`
      )
      .run()
      .catch(() => {});

    return c.json({ success: true, entitlementId: entId, status: 'REVOKED' });
  });

  // 15. Admin Action: Reinstate Entitlement
  app.post('/api/admin/payments/entitlements/:id/reinstate', async (c) => {
    const auth = await requireAdmin(c);
    if (!auth.ok) return auth.res;
    const db = c.env.DB as D1Database;

    const entId = c.req.param('id');
    const body = await c.req.json().catch(() => ({}));
    const reason = String(body.reason || '').trim();
    if (reason.length < 5) {
      return c.json({ error: 'A reinstatement reason (min 5 chars) is required.', code: 'REASON_REQUIRED' }, 400);
    }

    const ent = await db
      .prepare('SELECT * FROM subscription_entitlements WHERE id = ?')
      .bind(entId)
      .first<SubscriptionEntitlementRecord>();
    if (!ent) return c.json({ error: 'Entitlement not found.', code: 'NOT_FOUND' }, 404);

    if (ent.status === 'REFUNDED') {
      return c.json(
        {
          error: 'Cannot reinstate a refunded entitlement. Grant complimentary access explicitly or require new payment.',
          code: 'REFUNDED_CANNOT_REINSTATE',
        },
        409
      );
    }

    if (ent.provider_transaction_id) {
      const tx = await db
        .prepare('SELECT payment_status FROM payment_transactions WHERE id = ?')
        .bind(ent.provider_transaction_id)
        .first<{ payment_status: string }>();
      if (!tx || tx.payment_status !== 'CAPTURED') {
        return c.json(
          {
            error: `Linked transaction is '${tx?.payment_status || 'MISSING'}'; cannot reinstate without captured payment.`,
            code: 'PAYMENT_NOT_CAPTURED',
          },
          409
        );
      }
    }

    await executeDbBatch(db, [
      db
        .prepare(
          `UPDATE subscription_entitlements
           SET status = 'ACTIVE', revoked_by = NULL, revoked_at = NULL, revocation_reason = NULL, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        )
        .bind(entId),
      db
        .prepare(
          `INSERT INTO payment_audit_log (
            id, actor_user_id, actor_role, action, target_user_id, entitlement_id, metadata
          ) VALUES (?, ?, ?, 'ADMIN_REINSTATE_ENTITLEMENT', ?, ?, ?)`
        )
        .bind(
          `pa-${crypto.randomUUID()}`,
          auth.uid,
          auth.user.role,
          ent.user_id,
          entId,
          JSON.stringify({ reason, previousStatus: ent.status, expiresAt: ent.expires_at })
        ),
    ]);

    await db
      .prepare('INSERT INTO notifications (id, user_id, type, title, message) VALUES (?, ?, ?, ?, ?)')
      .bind(
        crypto.randomUUID(),
        ent.user_id,
        'SUBSCRIPTION_REINSTATED',
        'Membership Access Reinstated',
        'Your annual membership entitlement has been reinstated and is active.'
      )
      .run()
      .catch(() => {});

    return c.json({ success: true, entitlementId: entId, status: 'ACTIVE' });
  });

  // 16. Admin Action: Extend Entitlement Expiry
  app.post('/api/admin/payments/entitlements/:id/extend', async (c) => {
    const auth = await requireAdmin(c);
    if (!auth.ok) return auth.res;
    const db = c.env.DB as D1Database;

    const entId = c.req.param('id');
    const body = await c.req.json().catch(() => ({}));
    const reason = String(body.reason || '').trim();
    const extendDays = Number(body.days || 0);

    if (reason.length < 5) {
      return c.json({ error: 'An extension reason (min 5 chars) is required.', code: 'REASON_REQUIRED' }, 400);
    }
    if (!Number.isFinite(extendDays) || extendDays < 1 || extendDays > 365) {
      return c.json({ error: 'days must be between 1 and 365.', code: 'INVALID_DURATION' }, 400);
    }

    const ent = await db
      .prepare('SELECT * FROM subscription_entitlements WHERE id = ?')
      .bind(entId)
      .first<SubscriptionEntitlementRecord>();
    if (!ent) return c.json({ error: 'Entitlement not found.', code: 'NOT_FOUND' }, 404);
    if (ent.status === 'REVOKED' || ent.status === 'REFUNDED') {
      return c.json({ error: `Cannot extend a ${ent.status} entitlement.`, code: 'INVALID_STATE' }, 409);
    }

    const baseDate =
      new Date(ent.expires_at).getTime() > Date.now() ? ent.expires_at : new Date().toISOString();
    const newExpiry = addDaysUtcIso(baseDate, extendDays);

    await executeDbBatch(db, [
      db
        .prepare(
          `UPDATE subscription_entitlements
           SET status = 'ACTIVE', expires_at = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        )
        .bind(newExpiry, entId),
      db
        .prepare(
          `INSERT INTO payment_audit_log (
            id, actor_user_id, actor_role, action, target_user_id, entitlement_id, metadata
          ) VALUES (?, ?, ?, 'ADMIN_EXTEND_ENTITLEMENT', ?, ?, ?)`
        )
        .bind(
          `pa-${crypto.randomUUID()}`,
          auth.uid,
          auth.user.role,
          ent.user_id,
          entId,
          JSON.stringify({ reason, extendDays, oldExpiry: ent.expires_at, newExpiry })
        ),
    ]);

    await db
      .prepare('INSERT INTO notifications (id, user_id, type, title, message) VALUES (?, ?, ?, ?, ?)')
      .bind(
        crypto.randomUUID(),
        ent.user_id,
        'SUBSCRIPTION_EXTENDED',
        'Membership Extended',
        `Your annual membership access has been extended by +${extendDays} days.`
      )
      .run()
      .catch(() => {});

    return c.json({ success: true, entitlementId: entId, oldExpiry: ent.expires_at, newExpiry });
  });

  // 17. Admin Action: Initiate / Verify Refund via Provider Refund API
  app.post('/api/admin/payments/transactions/:paymentId/refund', async (c) => {
    const auth = await requireAdmin(c);
    if (!auth.ok) return auth.res;
    const db = c.env.DB as D1Database;
    const env = c.env as PaymentBindings;

    const paymentId = c.req.param('paymentId');
    const body = await c.req.json().catch(() => ({}));
    const reason = String(body.reason || '').trim();
    if (reason.length < 5) {
      return c.json({ error: 'Refund reason (min 5 chars) is required.', code: 'REASON_REQUIRED' }, 400);
    }

    const tx = await db
      .prepare('SELECT * FROM payment_transactions WHERE id = ? OR provider_payment_id = ?')
      .bind(paymentId, paymentId)
      .first<PaymentTransactionRecord>();

    if (!tx) return c.json({ error: 'Payment transaction not found.', code: 'NOT_FOUND' }, 404);
    if (tx.payment_status === 'REFUNDED') {
      return c.json({ error: 'Transaction has already been refunded.', code: 'ALREADY_REFUNDED' }, 409);
    }
    if (tx.payment_status !== 'CAPTURED' || !tx.provider_payment_id) {
      return c.json({ error: 'Only verified captured provider payments can be refunded.', code: 'INVALID_STATE' }, 400);
    }

    const amountPaise = Number(body.amountPaise ?? tx.amount_paise);
    if (!Number.isFinite(amountPaise) || amountPaise <= 0 || amountPaise > tx.amount_paise) {
      return c.json({ error: 'Invalid refund amount.', code: 'INVALID_AMOUNT' }, 400);
    }

    const adapter = getPaymentProviderAdapter(tx.provider, getRazorpayTransport(env));
    if (!adapter.isConfigured(env)) {
      return c.json(
        { error: 'Payment provider credentials not configured for refund.', code: 'PAYMENT_PROVIDER_NOT_CONFIGURED' },
        503
      );
    }

    const refundRes = await adapter.createRefund(env, {
      providerPaymentId: tx.provider_payment_id,
      amountPaise,
      notes: { reason, initiatedBy: auth.uid },
    });

    // Server-side verification of refund status (never mark refunded just from admin click)
    const verifiedRefund = await adapter.fetchRefundStatus(env, refundRes.refundId);
    if (verifiedRefund.status === 'failed') {
      await recordPaymentAudit(db, {
        actorUserId: auth.uid,
        actorRole: auth.user.role,
        action: 'ADMIN_REFUND_FAILED',
        targetUserId: tx.user_id || tx.auth_uid,
        paymentId: tx.id,
        metadata: { reason, refundId: verifiedRefund.refundId, rawStatus: verifiedRefund.rawStatus },
      });
      return c.json({ error: 'Provider refund failed.', code: 'PROVIDER_REFUND_FAILED' }, 502);
    }

    const isProcessed = verifiedRefund.status === 'processed';
    const isFull = verifiedRefund.amountPaise >= tx.amount_paise;
    const nextTxStatus = isProcessed ? (isFull ? 'REFUNDED' : 'PARTIALLY_REFUNDED') : tx.payment_status;

    const batch: any[] = [
      db
        .prepare(
          `UPDATE payment_transactions
           SET payment_status = ?, refund_id = ?, refund_amount_paise = ?,
               refunded_at = CASE WHEN ? = 1 THEN CURRENT_TIMESTAMP ELSE refunded_at END,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        )
        .bind(nextTxStatus, verifiedRefund.refundId, verifiedRefund.amountPaise, isProcessed ? 1 : 0, tx.id),
      db
        .prepare(
          `INSERT INTO payment_audit_log (
            id, actor_user_id, actor_role, action, target_user_id, payment_id, metadata
          ) VALUES (?, ?, ?, 'ADMIN_REFUND_VERIFIED', ?, ?, ?)`
        )
        .bind(
          `pa-${crypto.randomUUID()}`,
          auth.uid,
          auth.user.role,
          tx.user_id || tx.auth_uid,
          tx.id,
          JSON.stringify({
            reason,
            refundId: verifiedRefund.refundId,
            refundStatus: verifiedRefund.status,
            amountPaise: verifiedRefund.amountPaise,
          })
        ),
    ];

    if (isProcessed) {
      batch.push(
        db
          .prepare(`UPDATE payment_orders SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
          .bind(nextTxStatus, tx.payment_order_id)
      );
      if (isFull) {
        batch.push(
          db
            .prepare(
              `UPDATE subscription_entitlements
               SET status = 'REFUNDED', revoked_by = ?, revoked_at = CURRENT_TIMESTAMP,
                   revocation_reason = ?, updated_at = CURRENT_TIMESTAMP
               WHERE provider_transaction_id = ?`
            )
            .bind(auth.uid, `Refunded: ${reason}`, tx.id)
        );
      }
    }

    await executeDbBatch(db, batch);

    const notifyRefundUid = tx.user_id || tx.auth_uid;
    if (notifyRefundUid) {
      await db
        .prepare('INSERT INTO notifications (id, user_id, type, title, message) VALUES (?, ?, ?, ?, ?)')
        .bind(
          crypto.randomUUID(),
          notifyRefundUid,
          'PAYMENT_REFUNDED',
          'Payment Refund Initiated',
          `A refund of INR ${Math.round(verifiedRefund.amountPaise / 100)} (${verifiedRefund.status}) has been processed for your account.`
        )
        .run()
        .catch(() => {});
    }

    return c.json({
      success: true,
      refundId: verifiedRefund.refundId,
      refundStatus: verifiedRefund.status,
      entitlementRevoked: isProcessed && isFull,
    });
  });

  // 18. Admin Payment Reconciliation Report
  app.get('/api/admin/payments/reconciliation', async (c) => {
    const auth = await requireAdmin(c);
    if (!auth.ok) return auth.res;
    const db = c.env.DB as D1Database;

    const report = await runPaymentReconciliation(db);
    return c.json({ success: true, report });
  });

  // 19. Admin Payment Audit Logs
  app.get('/api/admin/payments/audit-logs', async (c) => {
    const auth = await requireAdmin(c);
    if (!auth.ok) return auth.res;
    const db = c.env.DB as D1Database;

    const { results } = await db
      .prepare(
        `SELECT pal.*, u.name AS actor_name, tu.name AS target_user_name
         FROM payment_audit_log pal
         LEFT JOIN users u ON pal.actor_user_id = u.id
         LEFT JOIN users tu ON pal.target_user_id = tu.id
         ORDER BY pal.created_at DESC LIMIT 200`
      )
      .all<any>();

    return c.json({ success: true, logs: results || [] });
  });

  // 20. Admin Export Sanitized Payment Records (JSON/CSV, zero secrets/card PII)
  app.get('/api/admin/payments/export', async (c) => {
    const auth = await requireAdmin(c);
    if (!auth.ok) return auth.res;
    const db = c.env.DB as D1Database;
    const format = String(c.req.query('format') || 'json').toLowerCase();

    const { results } = await db
      .prepare(
        `SELECT
           po.internal_receipt,
           po.role,
           po.purpose,
           po.provider,
           po.provider_order_id,
           pt.provider_payment_id,
           po.amount_paise,
           po.currency,
           COALESCE(pt.payment_status, po.status) AS status,
           pt.captured_at,
           se.starts_at AS subscription_start,
           se.expires_at AS subscription_expiry,
           u.identification_number,
           u.email AS user_email
         FROM payment_orders po
         LEFT JOIN payment_transactions pt ON pt.payment_order_id = po.id
         LEFT JOIN users u ON COALESCE(pt.user_id, po.user_id) = u.id
         LEFT JOIN subscription_entitlements se ON se.provider_transaction_id = pt.id
         ORDER BY po.created_at DESC LIMIT 1000`
      )
      .all<any>();

    const sanitizedRows = (results || []).map((r: any) => ({
      receipt: r.internal_receipt,
      role: r.role,
      purpose: r.purpose,
      provider: r.provider,
      provider_order_id: r.provider_order_id || '',
      provider_payment_id: r.provider_payment_id || '',
      amount_inr: Math.round(Number(r.amount_paise || 0) / 100),
      currency: r.currency,
      status: r.status,
      captured_at: r.captured_at || '',
      subscription_start: r.subscription_start || '',
      subscription_expiry: r.subscription_expiry || '',
      user_ident: r.identification_number || '',
      contact_masked: maskEmailOrContact(r.user_email),
    }));

    await recordPaymentAudit(db, {
      actorUserId: auth.uid,
      actorRole: auth.user.role,
      action: 'ADMIN_EXPORT_PAYMENTS',
      metadata: { format, rowCount: sanitizedRows.length },
    });

    if (format === 'csv') {
      const headers = [
        'receipt',
        'role',
        'purpose',
        'provider',
        'provider_order_id',
        'provider_payment_id',
        'amount_inr',
        'currency',
        'status',
        'captured_at',
        'subscription_start',
        'subscription_expiry',
        'user_ident',
        'contact_masked',
      ];
      const csvEscape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const lines = [
        headers.join(','),
        ...sanitizedRows.map((row: any) => headers.map((h) => csvEscape(row[h])).join(',')),
      ];
      return new Response(lines.join('\n'), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="archi-draft-payments-export.csv"',
        },
      });
    }

    return c.json({ success: true, count: sanitizedRows.length, records: sanitizedRows });
  });

  // 21. Admin Get Portal Payment ON/OFF Settings (Student & Draughtsman Portals)
  app.get('/api/admin/payments/portal-settings', async (c) => {
    const auth = await requireAdmin(c);
    if (!auth.ok) return auth.res;
    const db = c.env.DB as D1Database;
    const settings = await getPortalPaymentSettings(db);
    return c.json({ success: true, settings });
  });

  // 22. Admin Update Portal Payment ON/OFF Settings & Amounts (Student & Draughtsman Portals)
  app.put('/api/admin/payments/portal-settings', async (c) => {
    const auth = await requireAdmin(c);
    if (!auth.ok) return auth.res;
    const db = c.env.DB as D1Database;

    const body = await c.req.json().catch(() => ({}));
    const hasStudent = typeof body.studentPaymentEnabled === 'boolean';
    const hasDraughtsman = typeof body.draughtsmanPaymentEnabled === 'boolean';
    const hasStudentAmount = body.studentAmountInr !== undefined && body.studentAmountInr !== null;
    const hasDraughtsmanAmount = body.draughtsmanAmountInr !== undefined && body.draughtsmanAmountInr !== null;

    if (!hasStudent && !hasDraughtsman && !hasStudentAmount && !hasDraughtsmanAmount) {
      return c.json(
        {
          error:
            'At least one portal setting (studentPaymentEnabled, draughtsmanPaymentEnabled, studentAmountInr, or draughtsmanAmountInr) is required.',
          code: 'INVALID_SETTINGS_PAYLOAD',
        },
        400
      );
    }

    const validatePortalAmount = (raw: unknown, label: string): { ok: true; value: number } | { ok: false; error: string } => {
      const n = Number(raw);
      if (!Number.isFinite(n) || !Number.isInteger(n) || n < MIN_PORTAL_AMOUNT_INR || n > MAX_PORTAL_AMOUNT_INR) {
        return {
          ok: false,
          error: `${label} amount must be a whole number between ₹${MIN_PORTAL_AMOUNT_INR} and ₹${MAX_PORTAL_AMOUNT_INR.toLocaleString('en-IN')}.`,
        };
      }
      return { ok: true, value: n };
    };

    const parsedStudentAmt = hasStudentAmount
      ? validatePortalAmount(body.studentAmountInr, 'Student Portal')
      : null;
    if (parsedStudentAmt && !parsedStudentAmt.ok) {
      return c.json({ error: parsedStudentAmt.error, code: 'INVALID_PORTAL_AMOUNT' }, 400);
    }

    const parsedDraughtsmanAmt = hasDraughtsmanAmount
      ? validatePortalAmount(body.draughtsmanAmountInr, 'Draughtsman Portal')
      : null;
    if (parsedDraughtsmanAmt && !parsedDraughtsmanAmt.ok) {
      return c.json({ error: parsedDraughtsmanAmt.error, code: 'INVALID_PORTAL_AMOUNT' }, 400);
    }

    const before = await getPortalPaymentSettings(db);
    const statements: D1PreparedStatement[] = [];

    const upsertSetting = (key: string, val: string) => {
      statements.push(
        db
          .prepare(
            `INSERT INTO studio_settings (key, value, updated_at, updated_by)
             VALUES (?, ?, CURRENT_TIMESTAMP, ?)
             ON CONFLICT(key) DO UPDATE SET
               value = excluded.value,
               updated_at = excluded.updated_at,
               updated_by = excluded.updated_by`
          )
          .bind(key, val, auth.uid)
      );
    };

    if (hasStudent) {
      upsertSetting('studentPaymentEnabled', body.studentPaymentEnabled ? 'true' : 'false');
    }
    if (hasDraughtsman) {
      upsertSetting('draughtsmanPaymentEnabled', body.draughtsmanPaymentEnabled ? 'true' : 'false');
    }
    if (parsedStudentAmt?.ok) {
      upsertSetting('studentAmountInr', String(parsedStudentAmt.value));
    }
    if (parsedDraughtsmanAmt?.ok) {
      upsertSetting('draughtsmanAmountInr', String(parsedDraughtsmanAmt.value));
    }

    await executeDbBatch(db, statements);
    const after = await getPortalPaymentSettings(db);

    await recordPaymentAudit(db, {
      actorUserId: auth.uid,
      actorRole: auth.user.role,
      action: 'ADMIN_PORTAL_PAYMENT_TOGGLED',
      metadata: {
        before: {
          studentPaymentEnabled: before.studentPaymentEnabled,
          draughtsmanPaymentEnabled: before.draughtsmanPaymentEnabled,
          studentAmountInr: before.studentAmountInr,
          draughtsmanAmountInr: before.draughtsmanAmountInr,
        },
        after: {
          studentPaymentEnabled: after.studentPaymentEnabled,
          draughtsmanPaymentEnabled: after.draughtsmanPaymentEnabled,
          studentAmountInr: after.studentAmountInr,
          draughtsmanAmountInr: after.draughtsmanAmountInr,
        },
        reason: typeof body.reason === 'string' ? body.reason.trim() : null,
      },
    });

    return c.json({
      success: true,
      settings: after,
    });
  });
}
