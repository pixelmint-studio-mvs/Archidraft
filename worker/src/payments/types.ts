/**
 * Authoritative domain types and fixed commercial constants for
 * ARCHI DRAFT Payment, Registration & Annual Subscription System.
 */

export const ANNUAL_ACCESS_PRICE_PAISE = 100000; // ₹1,000 in paise
export const ANNUAL_ACCESS_PRICE_INR = 1000;
export const ANNUAL_ACCESS_CURRENCY = 'INR' as const;
export const ANNUAL_ACCESS_DAYS = 365;
export const INTENT_TTL_HOURS = 24;

export const PAID_ROLES = ['STUDENT', 'DRAUGHTSMAN'] as const;
export type PaidRole = (typeof PAID_ROLES)[number];

export const FREE_ROLES = ['ENGINEER', 'CLIENT', 'ADMIN', 'STUDIO_ADMIN'] as const;

export type PaymentProviderName = 'RAZORPAY' | 'GOOGLE_PLAY' | 'APPLE_IAP';
export type EntitlementProviderName = PaymentProviderName | 'ADMIN_COMP';

export type OrderPurpose = 'REGISTRATION' | 'RENEWAL';

export type PaymentState =
  | 'CREATED'
  | 'ATTEMPTED'
  | 'AUTHORIZED'
  | 'CAPTURED'
  | 'FAILED'
  | 'REFUNDED'
  | 'PARTIALLY_REFUNDED'
  | 'DISPUTED'
  | 'CANCELLED';

export type RegistrationIntentStatus =
  | 'AWAITING_PAYMENT'
  | 'PAID'
  | 'COMPLETED'
  | 'EXPIRED'
  | 'CANCELLED';

export type RegistrationIntentPaymentStatus =
  | 'PENDING'
  | 'ORDER_CREATED'
  | 'CAPTURED'
  | 'FAILED'
  | 'REFUNDED'
  | 'EXPIRED';

export type EntitlementStatus = 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'REFUNDED';

export interface PaymentBindings {
  DB: D1Database;
  STORAGE?: R2Bucket;
  ENVIRONMENT?: string;
  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  RAZORPAY_WEBHOOK_SECRET?: string;
  RAZORPAY_MODE?: string;
  GOOGLE_PLAY_ALTERNATIVE_BILLING_ENROLLED?: string;
  APPLE_EXTERNAL_PURCHASE_ENROLLED?: string;
  [key: string]: unknown;
}

export interface ProviderCreateOrderInput {
  amountPaise: number;
  currency: 'INR';
  receipt: string;
  notes: Record<string, string>;
}

export interface ProviderCreateOrderResult {
  providerOrderId: string;
  amountPaise: number;
  currency: string;
  status: PaymentState;
  rawStatus: string;
}

export interface ProviderPaymentDetails {
  providerPaymentId: string;
  providerOrderId: string;
  amountPaise: number;
  currency: string;
  status: PaymentState;
  rawStatus: string;
  captured: boolean;
  capturedAtIso: string | null;
  failureReason: string | null;
  refundStatus: string | null;
  amountRefundedPaise: number;
}

export interface ProviderRefundResult {
  refundId: string;
  providerPaymentId: string;
  amountPaise: number;
  currency: string;
  status: 'pending' | 'processed' | 'failed';
  rawStatus: string;
}

export interface PaymentProviderAdapter {
  readonly providerName: PaymentProviderName;
  isConfigured(env: PaymentBindings): boolean;
  getPublicClientKey(env: PaymentBindings): string | null;
  createOrder(env: PaymentBindings, input: ProviderCreateOrderInput): Promise<ProviderCreateOrderResult>;
  verifyCheckoutSignature(
    env: PaymentBindings,
    params: {
      providerOrderId: string;
      providerPaymentId: string;
      signature: string;
    }
  ): Promise<boolean>;
  fetchPaymentStatus(env: PaymentBindings, providerPaymentId: string): Promise<ProviderPaymentDetails>;
  verifyWebhookSignature(env: PaymentBindings, rawBody: string, signatureHeader: string): Promise<boolean>;
  createRefund(
    env: PaymentBindings,
    params: { providerPaymentId: string; amountPaise: number; notes?: Record<string, string> }
  ): Promise<ProviderRefundResult>;
  fetchRefundStatus(env: PaymentBindings, refundId: string): Promise<ProviderRefundResult>;
  fetchCapturedOrderPayment?(env: PaymentBindings, providerOrderId: string): Promise<ProviderPaymentDetails | null>;
}

export interface EntitlementCheckResult {
  entitled: boolean;
  reasonCode:
    | 'FREE_ROLE'
    | 'PORTAL_PAYMENT_DISABLED'
    | 'ACTIVE_ENTITLEMENT'
    | 'ADMIN_COMP'
    | 'SUBSCRIPTION_REQUIRED'
    | 'SUBSCRIPTION_EXPIRED'
    | 'SUBSCRIPTION_REVOKED'
    | 'SUBSCRIPTION_REFUNDED'
    | 'ROLE_MISMATCH'
    | 'PAYMENT_UNVERIFIED'
    | 'INVALID_ROLE';
  message: string;
  entitlement?: SubscriptionEntitlementRecord | null;
  hasExpiredPastEntitlement: boolean;
  expiresAt: string | null;
  startsAt: string | null;
  daysRemaining: number;
}

export interface SubscriptionEntitlementRecord {
  id: string;
  user_id: string;
  role: PaidRole;
  provider: EntitlementProviderName;
  provider_transaction_id: string | null;
  payment_order_id: string | null;
  status: EntitlementStatus;
  starts_at: string;
  expires_at: string;
  is_complimentary: number;
  granted_by: string | null;
  grant_reason: string | null;
  revoked_by: string | null;
  revoked_at: string | null;
  revocation_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface RegistrationIntentRecord {
  id: string;
  auth_uid: string;
  role: PaidRole;
  contact_identifier_hash: string;
  contact_masked: string | null;
  token_hash: string;
  payment_order_id: string | null;
  payment_status: RegistrationIntentPaymentStatus;
  status: RegistrationIntentStatus;
  expires_at: string;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  staged_name?: string | null;
  staged_email?: string | null;
  staged_mobile?: string | null;
  staged_proof_file_id?: string | null;
  staged_proof_file_name?: string | null;
  staged_proof_file_size?: number | null;
  staged_proof_content_type?: string | null;
  staged_proof_object_key?: string | null;
  staged_proof_document_type?: string | null;
  auto_registration_id?: string | null;
}

export type StagedRegistrationFulfillmentHandler = (
  db: D1Database,
  params: {
    order: PaymentOrderRecord;
    transaction: PaymentTransactionRecord;
    intent: RegistrationIntentRecord;
  }
) => Promise<{
  registrationId: string;
  entitlement: SubscriptionEntitlementRecord | null;
} | null>;

export interface PaymentOrderRecord {
  id: string;
  internal_receipt: string;
  user_id: string | null;
  auth_uid: string;
  registration_intent_id: string | null;
  purpose: OrderPurpose;
  role: PaidRole;
  provider: PaymentProviderName;
  provider_order_id: string | null;
  amount_paise: number;
  currency: string;
  status: PaymentState;
  created_at: string;
  updated_at: string;
}

export interface PaymentTransactionRecord {
  id: string;
  payment_order_id: string;
  user_id: string | null;
  auth_uid: string;
  role: PaidRole;
  provider: PaymentProviderName;
  provider_order_id: string | null;
  provider_payment_id: string | null;
  provider_event_id: string | null;
  amount_paise: number;
  currency: string;
  payment_status: PaymentState;
  captured_at: string | null;
  refunded_at: string | null;
  refund_id: string | null;
  refund_amount_paise: number | null;
  failure_reason: string | null;
  signature_verified: number;
  provider_verified: number;
  created_at: string;
  updated_at: string;
}

export function isPaidRole(role?: string | null): role is PaidRole {
  if (!role) return false;
  const upper = role.trim().toUpperCase();
  return upper === 'STUDENT' || upper === 'DRAUGHTSMAN';
}

export function isFreeRole(role?: string | null): boolean {
  if (!role) return false;
  const upper = role.trim().toUpperCase();
  return (FREE_ROLES as readonly string[]).includes(upper);
}

export function maskEmailOrContact(contact?: string | null): string {
  if (!contact) return '***';
  const trimmed = contact.trim();
  if (trimmed.includes('@')) {
    const [local, domain] = trimmed.split('@');
    const prefix = local.slice(0, Math.min(2, local.length));
    return `${prefix}***@${domain || '***'}`;
  }
  if (trimmed.length <= 4) return '****';
  return `${trimmed.slice(0, 2)}****${trimmed.slice(-2)}`;
}
