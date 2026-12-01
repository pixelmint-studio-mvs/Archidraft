# ARCHI DRAFT — Razorpay Payment & Subscription Setup Guide

**Product:** ARCHI DRAFT  
**Studio:** Draughtsman Studio (Proprietor: Mohammed Mosin S)  
**Commercial Model:** Manually Renewable Annual Access (₹1,000 INR / 365 Days for `STUDENT` and `DRAUGHTSMAN`; Free for `ENGINEER` and `STUDIO_ADMIN`)  
**Merchant Profile Reference (Not Automated Checkout):** `https://razorpay.me/@archidraft5416`  
**Webhook Endpoint:** `POST https://<your-worker-domain>/api/webhooks/razorpay`

> **Checkout Security Note:** Do **not** route subscription registration or annual access unlocking through the static `razorpay.me` handle. Static `razorpay.me` links allow payer-modified amounts and do not cryptographically bind a `registration_intents` ID or `order_id`. All verified access unlocks must go through **Server-Side Orders (`POST /api/payments/orders`) + Razorpay Standard Checkout + `POST /api/payments/verify` + Webhooks**.

---

## 1. Razorpay Account Creation & Merchant KYC Checklist
Human operator action required in the Razorpay Dashboard:
1. Register or sign in to a Razorpay merchant account for **Draughtsman Studio**.
2. Complete Business KYC details matching legal business profile:
   - Business Entity Type: Individual / Sole Proprietorship
   - Legal Proprietor Name: Proprietor of Draughtsman Studio
   - Operating / Trade Brand Name: `Draughtsman Studio` (`ARCHI DRAFT`)
   - Category: Education / Engineering Software & SaaS Services
3. Upload mandatory Indian KYC documents requested by Razorpay (PAN, Aadhaar / ID proof, Proof of Business, GSTIN if registered).
4. Wait for Razorpay Compliance team KYC approval before switching to Live Mode.

## 2. Settlement Bank Account Linkage & Penny-Drop Verification
1. In **Razorpay Dashboard -> Settings -> Bank Account**, link the official Draughtsman Studio current/settlement bank account (Account Number, IFSC, Beneficiary Name).
2. Complete Razorpay penny-drop verification and verify T+2 / standard settlement schedule.

## 3. Website, Mobile App & Mandatory Policy Pages for Razorpay Review
Razorpay compliance reviewers require accessible public URLs before enabling live Checkout and webhooks:
1. Ensure the deployed ARCHI DRAFT application exposes:
   - Pricing disclosure (`₹1,000 INR per year / 365 days` for Student and Draughtsman access; Free for Engineer)
   - Terms & Conditions (`https://archidraft.draughtsmanstudio.com` / in-app `/terms-and-conditions`)
   - Privacy Policy & DPDPA Notice
   - Cancellation & Refund Policy
   - Contact Us / Grievance & Support email details (`support@draughtsmanstudio.com` / `grievance@draughtsmanstudio.com` configured in legal profile)
2. Keep test Checkout credentials active in staging until website compliance review completes.

## 4. Test Mode Keys (`rzp_test_*`) vs Live Mode Keys (`rzp_live_*`)
- Always verify full payment, webhook, refund, registration recovery, and expiration flows using **Test Mode** first.
- Backend `RazorpayProviderAdapter` enforces an environment guard:
  - When `ENVIRONMENT === 'production'` OR `RAZORPAY_MODE === 'live'`, any non-`rzp_live_` Key ID is rejected (`503 INVALID_LIVE_CREDENTIALS`).
  - When running in non-live / test / staging mode, `rzp_live_` keys are rejected (`503 LIVE_KEY_IN_TEST_ENV`) so real charges can never occur accidentally on staging.

## 5. Key Classification: Public vs Strictly Secret
| Key / Variable | Classification | Allowed Locations | NEVER Store In |
|---|---|---|---|
| `RAZORPAY_KEY_ID` | **Public Client Key** | Worker `vars`, returned dynamically at Checkout time by `POST /api/payments/orders` | N/A |
| `RAZORPAY_KEY_SECRET` | **HIGHLY SECRET** | Worker runtime secrets (`wrangler secret put`) only | Git, `.env*` committed files, Flutter app, Android APK, iOS IPA, Admin Web client bundle |
| `RAZORPAY_WEBHOOK_SECRET` | **HIGHLY SECRET** | Worker runtime secrets (`wrangler secret put`) only | Git, Flutter, Admin Web, client logs |

## 6. Configuring Worker Secrets (Staging & Production)
Run from the `worker/` directory (never paste real secrets into source files or chat logs):

```powershell
# Staging environment
npx wrangler secret put RAZORPAY_KEY_ID --env staging
npx wrangler secret put RAZORPAY_KEY_SECRET --env staging
npx wrangler secret put RAZORPAY_WEBHOOK_SECRET --env staging

# Production environment (ONLY when explicitly authorized)
npx wrangler secret put RAZORPAY_KEY_ID --env production
npx wrangler secret put RAZORPAY_KEY_SECRET --env production
npx wrangler secret put RAZORPAY_WEBHOOK_SECRET --env production
```

Non-secret environment variables in `worker/wrangler.toml`:
- `RAZORPAY_MODE`: `"test"` for staging, `"live"` for production.
- `GOOGLE_PLAY_ALTERNATIVE_BILLING_ENROLLED`: `"false"` unless officially enrolled in Google Play Alternative Billing.
- `APPLE_EXTERNAL_PURCHASE_ENROLLED`: `"false"` unless officially granted Apple external purchase entitlement.

## 7. Admin Web & Flutter Client Configuration
- **Admin Web (`apps/admin-web`):** Uses `NEXT_PUBLIC_WORKER_API_URL` and Firebase Admin auth session (`NEXT_PUBLIC_FIREBASE_*`). Zero Razorpay keys are configured on Admin Web; all refunds, grants, revocations, portal toggles/amounts, reconciliations, and exports execute server-side in the Cloudflare Worker.
- **Flutter App:**
  - **Web (`dart.library.js_interop`):** Loads `https://checkout.razorpay.com/v1/checkout.js` dynamically via `razorpay_checkout_web.dart` using the `keyId` returned by `POST /api/payments/orders`.
  - **Android Direct Distribution (`dart.library.io`, `--dart-define=DISTRIBUTION_CHANNEL=direct`):** Uses native `razorpay_flutter` (`1.4.7`) via `razorpay_checkout_mobile.dart`, ProGuard keep rules in `android/app/proguard-rules.pro`, and `upi://pay` `<queries>` intent visibility in `android/app/src/main/AndroidManifest.xml`.
  - **Client Key Guards:** `validateRazorpayClientKeyId` enforces `rzp_live_` and optional `--dart-define=RAZORPAY_KEY_ID` parity in non-staging release builds while rejecting `rzp_live_` keys when `--dart-define=STAGING=true`.
  - **Store Compliance Flag:** `--dart-define=DISTRIBUTION_CHANNEL=play_store|app_store|direct` controls billing compliance checks (Android defaults to `play_store` unless `direct` is explicitly specified).

## 8. Webhook Endpoint Registration in Razorpay Dashboard
1. Open **Razorpay Dashboard -> Settings -> Webhooks -> + Add New Webhook**.
2. Set Webhook URL:
   - Staging: `https://archi-draft-worker-staging.imserratex.workers.dev/api/webhooks/razorpay`
   - Production: `https://archi-draft-worker.imserratex.workers.dev/api/webhooks/razorpay`
3. Generate a strong high-entropy Webhook Secret in Razorpay Dashboard and upload that exact string to Worker secret `RAZORPAY_WEBHOOK_SECRET`.

## 9. Required Webhook Events to Enable
Enable these Razorpay events in the Dashboard:
- `payment.captured` (authoritative fallback capture & activation when checkout completes before `/api/payments/verify` finishes)
- `order.paid` (supported fallback/confirming event alongside `payment.captured`)
- `payment.failed` (records failure without overwriting `CAPTURED`, `REFUNDED`, `PARTIALLY_REFUNDED`, or `DISPUTED` states)
- `refund.processed` (revokes linked paid entitlement on full refund & marks transaction `REFUNDED`)
- `payment.dispute.created` (flags disputed transaction for admin review & audit trail)

## 10. Database Migrations (`0029` & `0030`) Verification
Before testing or serving live traffic, verify both `worker/migrations/0029_subscription_payments.sql` and `worker/migrations/0030_configurable_portal_amounts.sql` are applied cleanly to D1:
```powershell
# Staging D1
cd worker
npx wrangler d1 migrations apply archi-draft-db-staging --env staging --remote

# Production D1 (ONLY after backup & migration history verification)
npx wrangler d1 migrations apply archi-draft-db --env production --remote
```
> If an earlier migration (such as `0028_certificate_revocation_status.sql`) was previously applied directly outside `d1_migrations`, reconcile `d1_migrations` safely after verifying the existing schema rather than rerunning duplicate `ALTER TABLE` statements.

Verify tables exist: `registration_intents`, `payment_orders` (`amount_paise >= 100 AND amount_paise <= 10000000`), `payment_transactions`, `subscription_entitlements`, `payment_webhook_events`, `payment_audit_log`.

## 11. End-to-End Test Mode Verification Checklist
Before switching to Live Mode, verify in staging:
- [ ] `GET /api/payments/plans` reflects current portal fees (`1`–`100000` INR, default `₹1,000` / 365 days) and ON/OFF switches for `STUDENT` and `DRAUGHTSMAN`, with `paymentRequired: false` for `ENGINEER`.
- [ ] Tampering with order amount/currency in API payload returns `400 TAMPERED_PRICE` / `UNSUPPORTED_CURRENCY`.
- [ ] Completing Razorpay test checkout activates 365-day access only after `/api/payments/verify` confirms `CAPTURED` status via server-to-server Razorpay API call.
- [ ] Interrupted registration resumes cleanly via `GET /api/registration/intents/active` without double charging.
- [ ] Switching role (`STUDENT` -> `DRAUGHTSMAN`) after payment fails with `403 ROLE_MISMATCH`.
- [ ] `ENGINEER` account registers and accesses workspaces without any payment prompt.
- [ ] Replay webhook delivery returns `DUPLICATE` without extending expiry twice, and delayed `payment.failed` never overwrites `CAPTURED`/`REFUNDED`/`PARTIALLY_REFUNDED`/`DISPUTED`.
- [ ] Full refund webhook revokes access immediately (`403 SUBSCRIPTION_REFUNDED`).
- [ ] Admin Console `/subscriptions` shows overview, payments, subscriptions, reconciliation health, audit logs, and CSV export.

## 12. Test Mode -> Live Mode Cutover Procedure
1. Complete Razorpay KYC & bank settlement verification.
2. Export a verified production D1 backup (`wrangler d1 export archi-draft-db --env production --remote`) and apply migrations through `0030` safely.
3. Configure production secrets (`RAZORPAY_KEY_ID` = `rzp_live_...`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`) using `wrangler secret put ... --env production`.
4. Set production Worker `RAZORPAY_MODE = "live"` and configure the live Razorpay Dashboard webhook URL + secret.
5. Deploy Worker (`npx wrangler deploy --env production`) and verify `GET /api/payments/plans` reports `configured: true` with `rzp_live_*` key ID and `/api/webhooks/razorpay` enforces `X-Razorpay-Signature`.
6. Resolve remaining public-launch prerequisites before release: production Android release keystore signing (`android/key.properties`), `STUDIO_ADMIN` provisioning in `archi-draft` Firebase + `archi-draft-db`, legal-reviewed `TERMS_AND_CONDITIONS` / `PRIVACY_POLICY` publication, and one controlled real-money capture + webhook + refund verification check.

## 13. Google Play & Apple App Store Billing Compliance
- **Flutter Web & Direct Distribution:** Uses Razorpay Orders + Standard Checkout cleanly (`DISTRIBUTION_CHANNEL=web` or `direct`).
- **Google Play Store (`DISTRIBUTION_CHANNEL=play_store`):**
  - By default (`GOOGLE_PLAY_ALTERNATIVE_BILLING_ENROLLED="false"`), external Razorpay checkout is blocked in mobile store builds to prevent Google Play Payments policy violations.
  - To monetize Android Play Store builds natively, integrate Google Play Billing (`in_app_purchase`) or formally enroll in an eligible Google Play Alternative Billing program (requires Play Console enrollment, user-choice UX screen if required, reporting transactions to Play Billing Library API within 24h, remitting Play service fees, and setting `GOOGLE_PLAY_ALTERNATIVE_BILLING_ENROLLED="true"`).
- **Apple App Store (`DISTRIBUTION_CHANNEL=app_store`):**
  - By default (`APPLE_EXTERNAL_PURCHASE_ENROLLED="false"`), external Razorpay checkout is blocked on iOS App Store builds.
  - To distribute paid iOS builds, integrate Apple StoreKit In-App Purchase or obtain an applicable Apple external purchase entitlement & update server flags accordingly.
  - ARCHI DRAFT server backend already provides `GooglePlayBillingAdapter` and `AppleIAPAdapter` interfaces (`worker/src/payments/providers.ts`) ready for store receipt/token verification wiring.

## 14. Refunds, Grants, Revocations & Reconciliation Runbook
- **Issue Refund:** Admin Console -> **Subscriptions & Payments -> Payment Ledger -> Refund**. Enter a descriptive reason (min 5 chars). The backend calls Razorpay Refunds API and verifies refund status before updating D1 and revoking full-refund entitlements.
- **Complimentary Access:** Admin Console -> **Grant Complimentary Access**. Creates `ADMIN_COMP` entitlement (`is_complimentary = 1`) without creating fake payment revenue records.
- **Reconciliation Check:** Admin Console -> **Reconciliation** checks 9 anomaly classes (`CAPTURED_PAYMENT_WITHOUT_ENTITLEMENT`, `ENTITLEMENT_WITHOUT_CAPTURED_PAYMENT`, duplicate provider payment IDs, amount/currency mismatches, failed webhooks, incomplete paid registrations, expired intents, refunded entitlements).

## 15. Incident Response & Failed/Delayed Webhook Recovery
1. If a user's Razorpay payment succeeded in UPI/bank app but browser closed before `/api/payments/verify`:
   - User logs back into ARCHI DRAFT; `/api/registration/intents/active` checks & restores their `PAID` intent so they complete registration without paying again.
   - If the `payment.captured` webhook also did not deliver, check Razorpay Dashboard Webhooks retry log (`Resend`), or inspect **Admin Console -> Reconciliation -> INCOMPLETE_PAID_REGISTRATION / CAPTURED_PAYMENT_WITHOUT_ENTITLEMENT** and check `GET /api/payments/orders/:orderId/status` (which performs a live lookup at Razorpay if `providerPaymentId` is queried).
2. Always audit `payment_audit_log` and Admin Reconciliation before issuing manual grants or refunds.
