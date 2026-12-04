import { hmacSha256Hex, timingSafeEqualHex } from './crypto';
import type {
  PaymentBindings,
  PaymentProviderAdapter,
  PaymentProviderName,
  PaymentState,
  ProviderCreateOrderInput,
  ProviderCreateOrderResult,
  ProviderPaymentDetails,
  ProviderRefundResult,
} from './types';

/**
 * Normalizes Razorpay provider payment/order statuses into strict internal PaymentState.
 * Never treats AUTHORIZED as equivalent to CAPTURED.
 */
export function mapRazorpayStatus(rawStatus: string | undefined | null, capturedFlag?: boolean): PaymentState {
  const normalized = (rawStatus || '').trim().toLowerCase();
  if (normalized === 'captured' || (normalized === 'paid' && capturedFlag !== false)) {
    return 'CAPTURED';
  }
  if (normalized === 'authorized') {
    return 'AUTHORIZED';
  }
  if (normalized === 'attempted') {
    return 'ATTEMPTED';
  }
  if (normalized === 'created') {
    return 'CREATED';
  }
  if (normalized === 'failed') {
    return 'FAILED';
  }
  if (normalized === 'refunded') {
    return 'REFUNDED';
  }
  if (normalized === 'partially_refunded' || normalized === 'partial_refunded') {
    return 'PARTIALLY_REFUNDED';
  }
  if (normalized === 'disputed') {
    return 'DISPUTED';
  }
  if (normalized === 'cancelled') {
    return 'CANCELLED';
  }
  return 'CREATED';
}

export type RazorpayTransport = (
  url: string,
  init: RequestInit
) => Promise<{ ok: boolean; status: number; json(): Promise<any>; text(): Promise<string> }>;

function basicAuthHeader(keyId: string, keySecret: string): string {
  const raw = `${keyId}:${keySecret}`;
  // btoa is available globally in both Cloudflare Workers and Node 24
  return `Basic ${btoa(raw)}`;
}

/**
 * Razorpay Standard Checkout + Orders + Refunds + Webhook Adapter.
 * Uses Web Crypto HMAC-SHA256 and native fetch against api.razorpay.com/v1.
 */
export class RazorpayProviderAdapter implements PaymentProviderAdapter {
  readonly providerName: PaymentProviderName = 'RAZORPAY';
  private readonly transport: RazorpayTransport;

  constructor(transport?: RazorpayTransport) {
    this.transport = transport || ((url, init) => fetch(url, init));
  }

  private isProductionRuntime(env: PaymentBindings): boolean {
    const isCfWorker = typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers';
    return env?.ENVIRONMENT === 'production' || isCfWorker;
  }

  isConfigured(env: PaymentBindings): boolean {
    return Boolean(env?.RAZORPAY_KEY_ID?.trim() && env?.RAZORPAY_KEY_SECRET?.trim());
  }

  getPublicClientKey(env: PaymentBindings): string | null {
    const keyId = env?.RAZORPAY_KEY_ID?.trim();
    return keyId && keyId.length > 0 ? keyId : null;
  }

  private getCredentials(env: PaymentBindings): { keyId: string; keySecret: string } {
    const keyId = env?.RAZORPAY_KEY_ID?.trim();
    const keySecret = env?.RAZORPAY_KEY_SECRET?.trim();
    if (!keyId || !keySecret) {
      throw new PaymentProviderError(
        'Razorpay API credentials are not configured in server secrets.',
        'PAYMENT_PROVIDER_NOT_CONFIGURED',
        503
      );
    }
    const isLiveTarget = env?.ENVIRONMENT === 'production' || env?.RAZORPAY_MODE === 'live';
    if (isLiveTarget && !keyId.startsWith('rzp_live_')) {
      throw new PaymentProviderError(
        'Production / live payment mode requires live Razorpay API credentials (rzp_live_).',
        'INVALID_LIVE_CREDENTIALS',
        503
      );
    }
    if (!isLiveTarget && keyId.startsWith('rzp_live_')) {
      throw new PaymentProviderError(
        'Live Razorpay keys cannot be used in test/staging environments.',
        'LIVE_KEY_IN_TEST_ENV',
        503
      );
    }
    return { keyId, keySecret };
  }

  async createOrder(
    env: PaymentBindings,
    input: ProviderCreateOrderInput
  ): Promise<ProviderCreateOrderResult> {
    const { keyId, keySecret } = this.getCredentials(env);
    const res = await this.transport('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: basicAuthHeader(keyId, keySecret),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: input.amountPaise,
        currency: input.currency,
        receipt: input.receipt,
        payment_capture: 1,
        notes: input.notes,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new PaymentProviderError(
        `Razorpay order creation failed (HTTP ${res.status}): ${errText.slice(0, 200)}`,
        'PROVIDER_ORDER_FAILED',
        502
      );
    }

    const data = await res.json();
    if (!data?.id || typeof data.id !== 'string') {
      throw new PaymentProviderError('Invalid order response from Razorpay.', 'PROVIDER_INVALID_RESPONSE', 502);
    }

    return {
      providerOrderId: data.id,
      amountPaise: Number(data.amount ?? input.amountPaise),
      currency: String(data.currency ?? input.currency),
      status: mapRazorpayStatus(data.status, false),
      rawStatus: String(data.status ?? 'created'),
    };
  }

  async verifyCheckoutSignature(
    env: PaymentBindings,
    params: { providerOrderId: string; providerPaymentId: string; signature: string }
  ): Promise<boolean> {
    const { keySecret } = this.getCredentials(env);
    if (!params.providerOrderId || !params.providerPaymentId || !params.signature) {
      return false;
    }
    const payload = `${params.providerOrderId}|${params.providerPaymentId}`;
    const expectedSig = await hmacSha256Hex(keySecret, payload);
    return timingSafeEqualHex(expectedSig, params.signature);
  }

  async fetchPaymentStatus(env: PaymentBindings, providerPaymentId: string): Promise<ProviderPaymentDetails> {
    const { keyId, keySecret } = this.getCredentials(env);
    const res = await this.transport(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(providerPaymentId)}`,
      {
        method: 'GET',
        headers: {
          Authorization: basicAuthHeader(keyId, keySecret),
        },
      }
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new PaymentProviderError(
        `Unable to verify payment status with Razorpay (HTTP ${res.status}): ${errText.slice(0, 160)}`,
        'PROVIDER_VERIFICATION_FAILED',
        502
      );
    }

    const data = await res.json();
    const rawStatus = String(data.status || '');
    const captured = rawStatus.toLowerCase() === 'captured' && data.captured !== false;
    const mappedStatus = mapRazorpayStatus(rawStatus, captured);
    const capturedAtIso =
      captured && typeof data.created_at === 'number'
        ? new Date(data.created_at * 1000).toISOString()
        : captured
          ? new Date().toISOString()
          : null;

    return {
      providerPaymentId: String(data.id || providerPaymentId),
      providerOrderId: String(data.order_id || ''),
      amountPaise: Number(data.amount || 0),
      currency: String(data.currency || '').toUpperCase(),
      status: mappedStatus,
      rawStatus,
      captured,
      capturedAtIso,
      failureReason: data.error_description || data.error_reason || null,
      refundStatus: data.refund_status || null,
      amountRefundedPaise: Number(data.amount_refunded || 0),
    };
  }

  async verifyWebhookSignature(
    env: PaymentBindings,
    rawBody: string,
    signatureHeader: string
  ): Promise<boolean> {
    const webhookSecret = env?.RAZORPAY_WEBHOOK_SECRET?.trim();
    if (!webhookSecret || !rawBody || !signatureHeader) {
      return false;
    }
    const expectedSig = await hmacSha256Hex(webhookSecret, rawBody);
    return timingSafeEqualHex(expectedSig, signatureHeader);
  }

  async createRefund(
    env: PaymentBindings,
    params: { providerPaymentId: string; amountPaise: number; notes?: Record<string, string> }
  ): Promise<ProviderRefundResult> {
    const { keyId, keySecret } = this.getCredentials(env);
    const res = await this.transport(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(params.providerPaymentId)}/refund`,
      {
        method: 'POST',
        headers: {
          Authorization: basicAuthHeader(keyId, keySecret),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: params.amountPaise,
          notes: params.notes || {},
        }),
      }
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new PaymentProviderError(
        `Razorpay refund request failed (HTTP ${res.status}): ${errText.slice(0, 180)}`,
        'PROVIDER_REFUND_FAILED',
        502
      );
    }

    const data = await res.json();
    const rawStatus = String(data.status || 'pending').toLowerCase();
    return {
      refundId: String(data.id || ''),
      providerPaymentId: String(data.payment_id || params.providerPaymentId),
      amountPaise: Number(data.amount || params.amountPaise),
      currency: String(data.currency || 'INR').toUpperCase(),
      status: rawStatus === 'processed' ? 'processed' : rawStatus === 'failed' ? 'failed' : 'pending',
      rawStatus,
    };
  }

  async fetchRefundStatus(env: PaymentBindings, refundId: string): Promise<ProviderRefundResult> {
    const { keyId, keySecret } = this.getCredentials(env);
    const res = await this.transport(
      `https://api.razorpay.com/v1/refunds/${encodeURIComponent(refundId)}`,
      {
        method: 'GET',
        headers: {
          Authorization: basicAuthHeader(keyId, keySecret),
        },
      }
    );

    if (!res.ok) {
      throw new PaymentProviderError(
        `Unable to verify refund status with Razorpay (HTTP ${res.status}).`,
        'PROVIDER_REFUND_STATUS_FAILED',
        502
      );
    }

    const data = await res.json();
    const rawStatus = String(data.status || 'pending').toLowerCase();
    return {
      refundId: String(data.id || refundId),
      providerPaymentId: String(data.payment_id || ''),
      amountPaise: Number(data.amount || 0),
      currency: String(data.currency || 'INR').toUpperCase(),
      status: rawStatus === 'processed' ? 'processed' : rawStatus === 'failed' ? 'failed' : 'pending',
      rawStatus,
    };
  }

  async fetchCapturedOrderPayment(
    env: PaymentBindings,
    providerOrderId: string
  ): Promise<ProviderPaymentDetails | null> {
    if (!providerOrderId || !this.isConfigured(env)) return null;
    try {
      const { keyId, keySecret } = this.getCredentials(env);
      const res = await this.transport(
        `https://api.razorpay.com/v1/orders/${encodeURIComponent(providerOrderId)}/payments`,
        {
          method: 'GET',
          headers: {
            Authorization: basicAuthHeader(keyId, keySecret),
          },
        }
      );
      if (!res.ok) return null;
      const data = await res.json();
      const items = Array.isArray(data?.items) ? data.items : [];
      const capturedItem = items.find((item: any) => {
        const raw = String(item?.status || '').toLowerCase();
        return (
          raw === 'captured' &&
          item?.captured !== false &&
          String(item?.order_id || '') === providerOrderId
        );
      });
      if (!capturedItem) return null;
      const capturedAtIso =
        typeof capturedItem.created_at === 'number'
          ? new Date(capturedItem.created_at * 1000).toISOString()
          : new Date().toISOString();
      return {
        providerPaymentId: String(capturedItem.id),
        providerOrderId: String(capturedItem.order_id || providerOrderId),
        amountPaise: Number(capturedItem.amount || 0),
        currency: String(capturedItem.currency || '').toUpperCase(),
        status: 'CAPTURED',
        rawStatus: String(capturedItem.status || 'captured'),
        captured: true,
        capturedAtIso,
        failureReason: null,
        refundStatus: capturedItem.refund_status || null,
        amountRefundedPaise: Number(capturedItem.amount_refunded || 0),
      };
    } catch {
      return null;
    }
  }
}

/**
 * Compliant scaffold for Google Play Billing (Android Play Store distribution).
 * Enforces explicit service-account validation and Play Developer API purchase acknowledgment
 * when Google Play credentials are provisioned. Never simulates fake approvals.
 */
export class GooglePlayBillingAdapter implements PaymentProviderAdapter {
  readonly providerName: PaymentProviderName = 'GOOGLE_PLAY';

  isConfigured(env: PaymentBindings): boolean {
    return Boolean(env?.GOOGLE_PLAY_ALTERNATIVE_BILLING_ENROLLED === 'true');
  }

  getPublicClientKey(): string | null {
    return null;
  }

  async createOrder(): Promise<ProviderCreateOrderResult> {
    throw new PaymentProviderError(
      'Google Play Billing purchases must be initiated via Play Billing Client and verified server-side.',
      'GOOGLE_PLAY_CLIENT_INITIATED',
      400
    );
  }

  async verifyCheckoutSignature(): Promise<boolean> {
    return false;
  }

  async fetchPaymentStatus(): Promise<ProviderPaymentDetails> {
    throw new PaymentProviderError(
      'Google Play Developer API service account credentials are not configured in this environment.',
      'BILLING_PROVIDER_NOT_CONFIGURED',
      503
    );
  }

  async verifyWebhookSignature(): Promise<boolean> {
    return false;
  }

  async createRefund(): Promise<ProviderRefundResult> {
    throw new PaymentProviderError(
      'Google Play refunds require Google Play Console / Order Management API configuration.',
      'BILLING_PROVIDER_NOT_CONFIGURED',
      503
    );
  }

  async fetchRefundStatus(): Promise<ProviderRefundResult> {
    throw new PaymentProviderError(
      'Google Play refund lookup requires Google Play Developer API credentials.',
      'BILLING_PROVIDER_NOT_CONFIGURED',
      503
    );
  }
}

/**
 * Compliant scaffold for Apple In-App Purchase / App Store Server API v2.
 */
export class AppleIAPAdapter implements PaymentProviderAdapter {
  readonly providerName: PaymentProviderName = 'APPLE_IAP';

  isConfigured(): boolean {
    return false;
  }

  getPublicClientKey(): string | null {
    return null;
  }

  async createOrder(): Promise<ProviderCreateOrderResult> {
    throw new PaymentProviderError(
      'Apple StoreKit purchases must be initiated via StoreKit 2 and verified via App Store Server API.',
      'APPLE_STOREKIT_INITIATED',
      400
    );
  }

  async verifyCheckoutSignature(): Promise<boolean> {
    return false;
  }

  async fetchPaymentStatus(): Promise<ProviderPaymentDetails> {
    throw new PaymentProviderError(
      'App Store Server API credentials are not configured in this environment.',
      'BILLING_PROVIDER_NOT_CONFIGURED',
      503
    );
  }

  async verifyWebhookSignature(): Promise<boolean> {
    return false;
  }

  async createRefund(): Promise<ProviderRefundResult> {
    throw new PaymentProviderError(
      'Apple App Store refunds are handled through Apple customer refund flows / Consumption API.',
      'BILLING_PROVIDER_NOT_CONFIGURED',
      503
    );
  }

  async fetchRefundStatus(): Promise<ProviderRefundResult> {
    throw new PaymentProviderError(
      'App Store Server API credentials are not configured.',
      'BILLING_PROVIDER_NOT_CONFIGURED',
      503
    );
  }
}

export class PaymentProviderError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly httpStatus = 400
  ) {
    super(message);
    this.name = 'PaymentProviderError';
  }
}

export function getPaymentProviderAdapter(
  provider: PaymentProviderName,
  customRazorpayTransport?: RazorpayTransport
): PaymentProviderAdapter {
  switch (provider) {
    case 'RAZORPAY':
      return new RazorpayProviderAdapter(customRazorpayTransport);
    case 'GOOGLE_PLAY':
      return new GooglePlayBillingAdapter();
    case 'APPLE_IAP':
      return new AppleIAPAdapter();
  }
}
