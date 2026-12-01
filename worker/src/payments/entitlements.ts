import {
  ANNUAL_ACCESS_CURRENCY,
  ANNUAL_ACCESS_DAYS,
  ANNUAL_ACCESS_PRICE_INR,
  ANNUAL_ACCESS_PRICE_PAISE,
  type EntitlementCheckResult,
  type EntitlementProviderName,
  type PaidRole,
  type SubscriptionEntitlementRecord,
  isFreeRole,
  isPaidRole,
} from './types';

export function addDaysUtcIso(baseIso: string, days: number): string {
  const date = new Date(baseIso);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid timestamp for entitlement calculation: ${baseIso}`);
  }
  const ms = date.getTime() + days * 24 * 60 * 60 * 1000;
  return new Date(ms).toISOString();
}

export async function executeDbBatch(db: D1Database, statements: D1PreparedStatement[]): Promise<void> {
  if (typeof (db as any)?.batch === 'function') {
    await db.batch(statements);
    return;
  }
  for (const stmt of statements) {
    await stmt.run();
  }
}

export function daysRemainingFromNow(expiresAtIso: string, now = new Date()): number {
  const exp = new Date(expiresAtIso).getTime();
  if (Number.isNaN(exp)) return 0;
  const diffMs = exp - now.getTime();
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / (24 * 60 * 60 * 1000));
}

export async function recordPaymentAudit(
  db: D1Database,
  params: {
    actorUserId?: string | null;
    actorRole?: string | null;
    action: string;
    targetUserId?: string | null;
    paymentId?: string | null;
    entitlementId?: string | null;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO payment_audit_log (id, actor_user_id, actor_role, action, target_user_id, payment_id, entitlement_id, metadata)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      `pa-${crypto.randomUUID()}`,
      params.actorUserId ?? null,
      params.actorRole ?? null,
      params.action,
      params.targetUserId ?? null,
      params.paymentId ?? null,
      params.entitlementId ?? null,
      params.metadata ? JSON.stringify(params.metadata) : null
    )
    .run();
}

export const MIN_PORTAL_AMOUNT_INR = 1;
export const MAX_PORTAL_AMOUNT_INR = 100000;

export interface PortalPaymentSettings {
  studentPaymentEnabled: boolean;
  draughtsmanPaymentEnabled: boolean;
  studentAmountInr: number;
  studentAmountPaise: number;
  draughtsmanAmountInr: number;
  draughtsmanAmountPaise: number;
  updatedAt: string | null;
  updatedBy: string | null;
}

const DEFAULT_PORTAL_PAYMENT_SETTINGS: PortalPaymentSettings = {
  studentPaymentEnabled: true,
  draughtsmanPaymentEnabled: true,
  studentAmountInr: ANNUAL_ACCESS_PRICE_INR,
  studentAmountPaise: ANNUAL_ACCESS_PRICE_PAISE,
  draughtsmanAmountInr: ANNUAL_ACCESS_PRICE_INR,
  draughtsmanAmountPaise: ANNUAL_ACCESS_PRICE_PAISE,
  updatedAt: null,
  updatedBy: null,
};

function parseBoolSetting(val: unknown, fallback: boolean): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const lower = val.trim().toLowerCase();
    if (lower === 'false' || lower === '0' || lower === 'off') return false;
    if (lower === 'true' || lower === '1' || lower === 'on') return true;
  }
  return fallback;
}

export function parseAmountInrSetting(val: unknown, fallback: number): number {
  const num = typeof val === 'number' ? val : Number(String(val ?? '').trim());
  if (!Number.isFinite(num)) return fallback;
  const rounded = Math.round(num);
  if (rounded < MIN_PORTAL_AMOUNT_INR || rounded > MAX_PORTAL_AMOUNT_INR) return fallback;
  return rounded;
}

/**
 * Loads runtime ON/OFF payment enforcement settings and configurable annual amounts
 * for Student & Draughtsman portals from D1 studio_settings. Fails closed (ON = true, ₹1,000).
 */
export async function getPortalPaymentSettings(db: D1Database): Promise<PortalPaymentSettings> {
  try {
    const { results } = await db
      .prepare(
        `SELECT key, value, updated_at, updated_by
         FROM studio_settings
         WHERE key IN (
           'studentPaymentEnabled',
           'draughtsmanPaymentEnabled',
           'studentAmountInr',
           'draughtsmanAmountInr'
         )`
      )
      .all<{ key: string; value: string; updated_at?: string | null; updated_by?: string | null }>();

    const settings: PortalPaymentSettings = { ...DEFAULT_PORTAL_PAYMENT_SETTINGS };
    let latestUpdatedAt: string | null = null;
    let latestUpdatedBy: string | null = null;

    for (const row of results || []) {
      if (row.key === 'studentPaymentEnabled') {
        settings.studentPaymentEnabled = parseBoolSetting(row.value, true);
      } else if (row.key === 'draughtsmanPaymentEnabled') {
        settings.draughtsmanPaymentEnabled = parseBoolSetting(row.value, true);
      } else if (row.key === 'studentAmountInr') {
        settings.studentAmountInr = parseAmountInrSetting(row.value, ANNUAL_ACCESS_PRICE_INR);
        settings.studentAmountPaise = settings.studentAmountInr * 100;
      } else if (row.key === 'draughtsmanAmountInr') {
        settings.draughtsmanAmountInr = parseAmountInrSetting(row.value, ANNUAL_ACCESS_PRICE_INR);
        settings.draughtsmanAmountPaise = settings.draughtsmanAmountInr * 100;
      }
      if (row.updated_at && (!latestUpdatedAt || row.updated_at > latestUpdatedAt)) {
        latestUpdatedAt = row.updated_at;
        latestUpdatedBy = row.updated_by || null;
      }
    }

    settings.updatedAt = latestUpdatedAt;
    settings.updatedBy = latestUpdatedBy;
    return settings;
  } catch {
    return { ...DEFAULT_PORTAL_PAYMENT_SETTINGS };
  }
}

export function isRolePaymentEnabledInSettings(
  settings: PortalPaymentSettings,
  role?: string | null
): boolean {
  if (!role) return false;
  const upper = role.trim().toUpperCase();
  if (upper === 'STUDENT') return settings.studentPaymentEnabled;
  if (upper === 'DRAUGHTSMAN') return settings.draughtsmanPaymentEnabled;
  return false;
}

export function getRoleAmountInrFromSettings(
  settings: PortalPaymentSettings,
  role?: string | null
): number {
  if (!role) return ANNUAL_ACCESS_PRICE_INR;
  const upper = role.trim().toUpperCase();
  if (upper === 'STUDENT') return settings.studentAmountInr;
  if (upper === 'DRAUGHTSMAN') return settings.draughtsmanAmountInr;
  return 0;
}

export function getRoleAmountPaiseFromSettings(
  settings: PortalPaymentSettings,
  role?: string | null
): number {
  return getRoleAmountInrFromSettings(settings, role) * 100;
}

export async function isPaymentRequiredForRole(
  db: D1Database,
  role?: string | null
): Promise<boolean> {
  if (!isPaidRole(role)) return false;
  const settings = await getPortalPaymentSettings(db);
  return isRolePaymentEnabledInSettings(settings, role);
}

/**
 * Authoritative server-side entitlement verifier.
 * - ENGINEER, CLIENT, ADMIN, and STUDIO_ADMIN are always free roles.
 * - When a paid portal's Studio payment toggle is OFF, access is permitted freely.
 * - Otherwise STUDENT and DRAUGHTSMAN require an active, non-expired, non-revoked, non-refunded
 *   entitlement matching their exact D1 role, backed by a verified captured payment
 *   (unless explicitly granted complimentary access by an authorized Studio Admin).
 */
export async function checkSubscriptionEntitlement(
  db: D1Database,
  userId: string,
  userRole?: string | null,
  nowOverride?: Date,
  options?: { ignorePortalToggle?: boolean }
): Promise<EntitlementCheckResult> {
  if (!userRole) {
    return {
      entitled: false,
      reasonCode: 'INVALID_ROLE',
      message: 'Valid platform role is required.',
      entitlement: null,
      hasExpiredPastEntitlement: false,
      expiresAt: null,
      startsAt: null,
      daysRemaining: 0,
    };
  }

  const normalizedRole = userRole.trim().toUpperCase();

  if (isFreeRole(normalizedRole)) {
    return {
      entitled: true,
      reasonCode: 'FREE_ROLE',
      message: `${normalizedRole} access does not require a paid subscription.`,
      entitlement: null,
      hasExpiredPastEntitlement: false,
      expiresAt: null,
      startsAt: null,
      daysRemaining: 0,
    };
  }

  if (!isPaidRole(normalizedRole)) {
    return {
      entitled: false,
      reasonCode: 'INVALID_ROLE',
      message: `Unsupported role (${normalizedRole}). Access denied.`,
      entitlement: null,
      hasExpiredPastEntitlement: false,
      expiresAt: null,
      startsAt: null,
      daysRemaining: 0,
    };
  }

  const settings = await getPortalPaymentSettings(db);
  if (!options?.ignorePortalToggle) {
    const portalRequired = isRolePaymentEnabledInSettings(settings, normalizedRole);
    if (!portalRequired) {
      return {
        entitled: true,
        reasonCode: 'PORTAL_PAYMENT_DISABLED',
        message: `${normalizedRole} portal payment requirement is currently turned OFF by Studio Admin.`,
        entitlement: null,
        hasExpiredPastEntitlement: false,
        expiresAt: null,
        startsAt: null,
        daysRemaining: 0,
      };
    }
  }
  const activeRoleAmountInr = getRoleAmountInrFromSettings(settings, normalizedRole);

  const now = nowOverride || new Date();
  const nowMs = now.getTime();

  const { results } = await db
    .prepare(
      `SELECT
         se.*,
         pt.payment_status AS tx_status,
         pt.amount_paise AS tx_amount_paise,
         pt.currency AS tx_currency,
         pt.provider_verified AS tx_provider_verified,
         po.amount_paise AS order_amount_paise
       FROM subscription_entitlements se
       LEFT JOIN payment_transactions pt ON se.provider_transaction_id = pt.id
       LEFT JOIN payment_orders po ON pt.payment_order_id = po.id
       WHERE se.user_id = ? AND se.role = ?
       ORDER BY se.expires_at DESC`
    )
    .bind(userId, normalizedRole)
    .all<
      SubscriptionEntitlementRecord & {
        tx_status?: string | null;
        tx_amount_paise?: number | null;
        tx_currency?: string | null;
        tx_provider_verified?: number | null;
        order_amount_paise?: number | null;
      }
    >();

  const rows = results || [];
  if (rows.length === 0) {
    return {
      entitled: false,
      reasonCode: 'SUBSCRIPTION_REQUIRED',
      message: `An active ₹${activeRoleAmountInr.toLocaleString('en-IN')} Annual ${normalizedRole === 'STUDENT' ? 'Student' : 'Draughtsman'} Membership is required to access this resource.`,
      entitlement: null,
      hasExpiredPastEntitlement: false,
      expiresAt: null,
      startsAt: null,
      daysRemaining: 0,
    };
  }

  // Evaluate active candidate periods (latest expiry first)
  let hasExpired = false;
  let latestRevoked: SubscriptionEntitlementRecord | null = null;
  let latestRefunded: SubscriptionEntitlementRecord | null = null;
  let latestExpired: SubscriptionEntitlementRecord | null = null;

  for (const row of rows) {
    const expMs = new Date(row.expires_at).getTime();
    if (row.status === 'REVOKED') {
      if (!latestRevoked) latestRevoked = row;
      continue;
    }
    if (row.status === 'REFUNDED' || row.tx_status === 'REFUNDED') {
      if (!latestRefunded) latestRefunded = row;
      continue;
    }
    if (row.status === 'EXPIRED' || Number.isNaN(expMs) || expMs <= nowMs) {
      hasExpired = true;
      if (!latestExpired) latestExpired = row;
      continue;
    }

    if (row.status === 'ACTIVE' && expMs > nowMs) {
      if (row.is_complimentary === 1) {
        return {
          entitled: true,
          reasonCode: 'ADMIN_COMP',
          message: 'Complimentary annual membership is active.',
          entitlement: row,
          hasExpiredPastEntitlement: false,
          expiresAt: row.expires_at,
          startsAt: row.starts_at,
          daysRemaining: daysRemainingFromNow(row.expires_at, now),
        };
      }

      const expectedTxPaise = Number(row.order_amount_paise || row.tx_amount_paise || ANNUAL_ACCESS_PRICE_PAISE);
      const validTx =
        row.tx_status === 'CAPTURED' &&
        Number(row.tx_amount_paise) >= 100 &&
        Number(row.tx_amount_paise) === expectedTxPaise &&
        (row.tx_currency || '').toUpperCase() === ANNUAL_ACCESS_CURRENCY &&
        Number(row.tx_provider_verified) === 1;

      if (!validTx) {
        return {
          entitled: false,
          reasonCode: 'PAYMENT_UNVERIFIED',
          message: `Subscription payment could not be verified as captured for ₹${Math.round(expectedTxPaise / 100).toLocaleString('en-IN')} INR.`,
          entitlement: row,
          hasExpiredPastEntitlement: false,
          expiresAt: row.expires_at,
          startsAt: row.starts_at,
          daysRemaining: 0,
        };
      }

      return {
        entitled: true,
        reasonCode: 'ACTIVE_ENTITLEMENT',
        message: 'Annual subscription is active.',
        entitlement: row,
        hasExpiredPastEntitlement: false,
        expiresAt: row.expires_at,
        startsAt: row.starts_at,
        daysRemaining: daysRemainingFromNow(row.expires_at, now),
      };
    }
  }

  // If latest entitlement was revoked or refunded (and no active period supersedes it)
  const latestRow = rows[0];
  if (latestRow.status === 'REVOKED' || (latestRevoked && !hasExpired)) {
    return {
      entitled: false,
      reasonCode: 'SUBSCRIPTION_REVOKED',
      message: latestRevoked?.revocation_reason
        ? `Membership access revoked: ${latestRevoked.revocation_reason}`
        : 'Membership access has been revoked by administration.',
      entitlement: latestRevoked || latestRow,
      hasExpiredPastEntitlement: hasExpired,
      expiresAt: (latestRevoked || latestRow).expires_at,
      startsAt: (latestRevoked || latestRow).starts_at,
      daysRemaining: 0,
    };
  }

  if (latestRow.status === 'REFUNDED' || latestRow.tx_status === 'REFUNDED' || (latestRefunded && !hasExpired)) {
    return {
      entitled: false,
      reasonCode: 'SUBSCRIPTION_REFUNDED',
      message: 'Annual membership payment was refunded. A new payment is required to reactivate access.',
      entitlement: latestRefunded || latestRow,
      hasExpiredPastEntitlement: hasExpired,
      expiresAt: (latestRefunded || latestRow).expires_at,
      startsAt: (latestRefunded || latestRow).starts_at,
      daysRemaining: 0,
    };
  }

  const refRow = latestExpired || latestRow;
  return {
    entitled: false,
    reasonCode: 'SUBSCRIPTION_EXPIRED',
    message: `Your 365-day annual ${normalizedRole === 'STUDENT' ? 'Student' : 'Draughtsman'} access expired on ${refRow.expires_at}. Please renew to continue.`,
    entitlement: refRow,
    hasExpiredPastEntitlement: true,
    expiresAt: refRow.expires_at,
    startsAt: refRow.starts_at,
    daysRemaining: 0,
  };
}

/**
 * Atomically activates or extends a 365-day paid subscription entitlement for a captured transaction.
 * Strict idempotency via UNIQUE(provider_transaction_id) guarantees that even concurrent
 * checkout verification + webhook deliveries can never activate or extend twice.
 */
export async function activatePaidEntitlementAtomic(
  db: D1Database,
  params: {
    userId: string;
    role: PaidRole;
    provider: EntitlementProviderName;
    transactionId: string;
    paymentOrderId: string;
    capturedAtIso: string;
    actorUserId?: string | null;
    actorRole?: string | null;
    source: 'VERIFY_ENDPOINT' | 'WEBHOOK' | 'REGISTRATION_COMPLETION' | 'ADMIN_RECONCILE';
  }
): Promise<{ created: boolean; entitlement: SubscriptionEntitlementRecord }> {
  // 1. Check idempotency: already activated for this exact transaction?
  const existingForTx = await db
    .prepare('SELECT * FROM subscription_entitlements WHERE provider_transaction_id = ?')
    .bind(params.transactionId)
    .first<SubscriptionEntitlementRecord>();

  if (existingForTx) {
    return { created: false, entitlement: existingForTx };
  }

  // 2. Determine starts_at and expires_at according to renewal invariant:
  //    - Active unexpired entitlement => extend sequentially (existing_expiry -> existing_expiry + 365d)
  //    - New or expired => starts_at = captured_at -> captured_at + 365d
  const capturedMs = new Date(params.capturedAtIso).getTime();
  const safeCapturedIso = Number.isNaN(capturedMs) ? new Date().toISOString() : new Date(capturedMs).toISOString();

  const latestActive = await db
    .prepare(
      `SELECT * FROM subscription_entitlements
       WHERE user_id = ? AND role = ? AND status = 'ACTIVE'
       ORDER BY expires_at DESC LIMIT 1`
    )
    .bind(params.userId, params.role)
    .first<SubscriptionEntitlementRecord>();

  let startsAt = safeCapturedIso;
  if (latestActive) {
    const existingExpMs = new Date(latestActive.expires_at).getTime();
    if (!Number.isNaN(existingExpMs) && existingExpMs > Date.now()) {
      startsAt = new Date(existingExpMs).toISOString();
    }
  }
  const expiresAt = addDaysUtcIso(startsAt, ANNUAL_ACCESS_DAYS);
  const entitlementId = `ent-${crypto.randomUUID()}`;

  try {
    await executeDbBatch(db, [
      db
        .prepare(
          `INSERT INTO subscription_entitlements (
            id, user_id, role, provider, provider_transaction_id, payment_order_id,
            status, starts_at, expires_at, is_complimentary
          ) VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, 0)`
        )
        .bind(
          entitlementId,
          params.userId,
          params.role,
          params.provider,
          params.transactionId,
          params.paymentOrderId,
          startsAt,
          expiresAt
        ),
      db
        .prepare(
          `INSERT INTO payment_audit_log (
            id, actor_user_id, actor_role, action, target_user_id, payment_id, entitlement_id, metadata
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          `pa-${crypto.randomUUID()}`,
          params.actorUserId ?? params.userId,
          params.actorRole ?? params.role,
          latestActive ? 'SUBSCRIPTION_RENEWED' : 'SUBSCRIPTION_ACTIVATED',
          params.userId,
          params.transactionId,
          entitlementId,
          JSON.stringify({
            source: params.source,
            provider: params.provider,
            role: params.role,
            startsAt,
            expiresAt,
            previousExpiry: latestActive?.expires_at || null,
          })
        ),
    ]);
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.includes('UNIQUE constraint failed') || msg.includes('SQLITE_CONSTRAINT')) {
      const winner = await db
        .prepare('SELECT * FROM subscription_entitlements WHERE provider_transaction_id = ?')
        .bind(params.transactionId)
        .first<SubscriptionEntitlementRecord>();
      if (winner) {
        return { created: false, entitlement: winner };
      }
    }
    throw err;
  }

  const created = await db
    .prepare('SELECT * FROM subscription_entitlements WHERE id = ?')
    .bind(entitlementId)
    .first<SubscriptionEntitlementRecord>();

  return {
    created: true,
    entitlement: created!,
  };
}

/**
 * Marks stale AWAITING_PAYMENT registration intents past expires_at as EXPIRED.
 */
export async function expireStaleRegistrationIntents(db: D1Database): Promise<void> {
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `UPDATE registration_intents
       SET status = 'EXPIRED', payment_status = 'EXPIRED', updated_at = CURRENT_TIMESTAMP
       WHERE status = 'AWAITING_PAYMENT' AND expires_at <= ?`
    )
    .bind(nowIso)
    .run();
}
