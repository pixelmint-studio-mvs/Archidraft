# ARCHI DRAFT — Payment, Registration & Annual Subscription Implementation Report

**Current Status:** `IMPLEMENTED — PRODUCTION WORKER LIVE (RAZORPAY LIVE MODE) & STAGING TEST MODE ISOLATED (PRE-LAUNCH BLOCKERS REMAIN)`  
**Repository:** `https://github.com/pixelmint-studio-mvs/Archidraft`  
**Branch:** `COMPLETED-INTERGRATION`  
**Scope:** Cloudflare Worker + D1 (`0026`–`0030`), Flutter App (`web` & native Android `direct` checkout via `razorpay_flutter`, live/staging Key ID guards, billing policy guards, role-selection badge removal), Next.js Admin Web (`/subscriptions`), Setup Guide & Automated Verification Suites.

> **Pre-Launch Readiness Notice:** While the production Worker (`https://archi-draft-worker.imserratex.workers.dev`) and production D1 (`archi-draft-db`, migrations `0026`–`0030`) are deployed with Razorpay Live Mode secrets and webhook verification active, public launch remains gated on: (1) replacing Android debug release signing with a production keystore, (2) provisioning a production `STUDIO_ADMIN` account in Firebase (`archi-draft`) + `archi-draft-db`, (3) publishing legal-reviewed `TERMS_AND_CONDITIONS` (`is_mandatory = 1`) and `PRIVACY_POLICY` documents in production `legal_documents`, (4) executing a controlled live ₹1/₹1,000 capture + webhook + refund verification, and (5) implementing native Google Play Billing / Alternative Billing enrollment before any Play Store submission. Staging (`archi-draft-worker-staging` / `archi-draft-db-staging` / `https://archidraftconsole.vercel.app` / `https://archidraft-app.pages.dev`) remains completely isolated on Razorpay Test Mode.

---

## 1. Commercial Rules Enforced Authoritatively Server-Side
- **Student & Draughtsman Annual Access:** Defaults to ₹1,000 (`100000` paise, `INR`), 365 days UTC duration, manually renewable, with dynamic Studio Admin toggles (`studentPaymentEnabled`, `draughtsmanPaymentEnabled`) and configurable portal amounts (`1` to `1,00,000` INR / `100` to `10000000` paise per migration `0030`) stored in `studio_settings`.
- **Engineer / Architect:** Zero subscription fee, zero payment requirement during registration or portal access (`FREE_ROLE`).
- **Studio Admin / Admin:** Zero subscription fee; privileged payment governance restricted exclusively to authoritative D1 `STUDIO_ADMIN` / `ADMIN` roles.
- **No Auto-Debit / Recurring Subscriptions:** Every access extension requires an explicit manual payment (early renewals extend sequentially from `existing_expiry + 365 days`; expired renewals start from `captured_at + 365 days`).

---

## 2. Database Schema & Backend Implementation

### 2.1 Additive D1 Migrations (`0029_subscription_payments.sql` & `0030_configurable_portal_amounts.sql`)
Preserves migrations `0001`–`0028` untouched and adds:
1. `registration_intents`: Pre-registration cryptographic intent locking `auth_uid`, `role` (`STUDENT`/`DRAUGHTSMAN`), contact hash/masked preview, SHA-256 token hash, `payment_order_id`, `payment_status`, `status`, and `expires_at`.
2. `payment_orders`: Rebuilt in `0030_configurable_portal_amounts.sql` with `CHECK (amount_paise >= 100 AND amount_paise <= 10000000)` and `CHECK (currency = 'INR')`, unique `internal_receipt` and `provider_order_id`, bound to `auth_uid`, `user_id`, `role`, `purpose` (`REGISTRATION`/`RENEWAL`), and `registration_intent_id`.
3. `payment_transactions`: Verified provider capture/refund/failure ledger with `UNIQUE(provider_payment_id)` and `UNIQUE(refund_id)` preventing replay activation.
4. `subscription_entitlements`: Server-authoritative 365-day annual access entitlements with `UNIQUE(provider_transaction_id)` preventing double activation on concurrent verify + webhook delivery, plus explicit `is_complimentary`, grant, and revocation audit columns.
5. `payment_webhook_events`: `provider_event_id` primary key ensuring strict idempotent webhook handling.
6. `payment_audit_log`: Immutable forensic log of orders, signatures, captures, fails, grants, revocations, reinstatements, extensions, refunds, webhooks, and CSV exports.

> **Production Migration 0028 Reconciliation Note:** Production `archi-draft-db` previously had `d1_migrations` stopping at `0025_pixmint_bot.sql` while `student_credentials` already held the `0028_certificate_revocation_status.sql` schema columns and index. `0026_canonical_legal_system.sql` and `0027_immutable_consent_triggers.sql` were applied cleanly, `'0028_certificate_revocation_status.sql'` was safely reconciled in `d1_migrations` without rerunning duplicate `ALTER TABLE` statements, and `0029`–`0030` were applied via `wrangler d1 migrations apply --env production --remote` after taking a verified backup.

### 2.2 Provider-Independent Worker Modules (`worker/src/payments/`)
- `types.ts`: Pricing/duration constants, domain contracts, `isPaidRole`, `isFreeRole`, `maskEmailOrContact`.
- `crypto.ts`: Web Crypto `generateSecureToken`, `sha256Hex`, `hmacSha256Hex`, and constant-time `timingSafeEqualHex`.
- `providers.ts`: `RazorpayProviderAdapter` (server Orders API, constant-time checkout & raw webhook HMAC verification, live `/v1/payments/:id` capture confirmation, Refunds API + status verification, live/test key environment guards rejecting `rzp_test_` in live/production with `503 INVALID_LIVE_CREDENTIALS` and `rzp_live_` in non-live with `503 LIVE_KEY_IN_TEST_ENV`), alongside `GooglePlayBillingAdapter` & `AppleIAPAdapter` store-compliance interfaces.
- `entitlements.ts`: `checkSubscriptionEntitlement`, `activatePaidEntitlementAtomic`, `getPortalPaymentSettings`, `executeDbBatch`, `addDaysUtcIso`, `daysRemainingFromNow`, `recordPaymentAudit`, `expireStaleRegistrationIntents`.
- `reconciliation.ts`: `runPaymentReconciliation` checking 9 anomaly classes across payments, entitlements, intents, and webhook events.
- `routes.ts`: Payment endpoints under `/api/payments/*`, `/api/registration/intents*`, `/api/webhooks/razorpay` (including hardened `payment.failed` status guard preserving `CAPTURED`, `REFUNDED`, `PARTIALLY_REFUNDED`, and `DISPUTED`), and `/api/admin/payments/*`.
- `index.ts` Integration: Global `assertSubscriptionEntitled` middleware enforcing active entitlements on paid Student/Draughtsman endpoints while preserving public routes, `/api/payments/*` renewal endpoints, `/api/users/me*` DPDP privacy/legal routes, and `/api/admin/*` RBAC precedence.

---

## 3. Endpoint Authorization & Compliance Matrix

| Endpoint | Access Policy | Security Invariants |
|---|---|---|
| `GET /api/payments/plans` | Public | Exposes fee schedule, portal ON/OFF state, store compliance flags, and public `keyId` only |
| `POST /api/registration/intents` | Authenticated | Rejects `ENGINEER`/free roles; hashes token (`sha256Hex`); auto-returns active paid intent for recovery |
| `GET /api/registration/intents/active` | Authenticated | Recovers interrupted `PAID` intent with freshly rotated one-time token for same `auth_uid` |
| `POST /api/payments/orders` | Authenticated | Rejects client price/currency tampering (`400 TAMPERED_PRICE` / `UNSUPPORTED_CURRENCY`); locks authoritative D1 fee |
| `POST /api/payments/verify` | Authenticated | Constant-time HMAC verification against D1 `provider_order_id` + server-to-server capture check (`AUTHORIZED` rejected with `402`) |
| `GET /api/payments/orders/:id/status` | Order Owner | Live lookup / D1 verification status |
| `GET /api/payments/subscription-status` | Authenticated | Returns entitlement state, UTC dates, remaining days, and payment history |
| `POST /api/webhooks/razorpay` | Public + Raw HMAC | Rejects missing/invalid `X-Razorpay-Signature` (`401`); deduplicates `provider_event_id`; handles `payment.captured`, `order.paid`, `payment.failed`, `refund.processed`, `payment.dispute.created` safely |
| `/api/admin/payments/*` | `STUDIO_ADMIN` / `ADMIN` | Strict RBAC (`403 FORBIDDEN` otherwise); mandatory >=5 char audit reason for Grant/Revoke/Reinstate/Extend/Refund; portal payment toggle & fee management |

---

## 4. Platform Billing & Client Implementations (Web, Android, iOS)
- **Web (`DistributionChannel.web`):** Razorpay Standard Checkout (`lib/src/features/payments/data/razorpay_checkout_web.dart` via `dart:js_interop` & `package:web`).
- **Android Direct Distribution (`DistributionChannel.direct`):** Native checkout integrated via `razorpay_flutter: 1.4.7` in `lib/src/features/payments/data/razorpay_checkout_mobile.dart`, conditional routing in `razorpay_checkout.dart`, ProGuard keep rules in `android/app/proguard-rules.pro`, UPI `<queries>` intent visibility in `android/app/src/main/AndroidManifest.xml`, and `validateRazorpayClientKeyId` enforcing `rzp_live_` + `--dart-define=RAZORPAY_KEY_ID` parity in production release builds while blocking `rzp_live_` in `STAGING=true` builds.
- **Android Google Play (`DistributionChannel.playStore`):** External Razorpay checkout remains explicitly **blocked** when `GOOGLE_PLAY_ALTERNATIVE_BILLING_ENROLLED !== 'true'`. Native Google Play Billing SDK (`in_app_purchase`) or formal Play Console Alternative Billing enrollment + 24-hour transaction reporting remains required prior to Play Store release.
- **iOS App Store (`DistributionChannel.appStore`):** External Razorpay checkout remains **blocked** when `APPLE_EXTERNAL_PURCHASE_ENROLLED !== 'true'`.
- **Flutter UI & Role Selection:**
  - `RoleSelectionScreen` displays role names, descriptions, icons, and selection controls cleanly without inline pricing/access badges.
  - `RegisterScreen` dynamically renders portal payment requirements, interrupted session recovery (`fetchActiveRegistrationIntent()`), and Razorpay checkout.
  - `SubscriptionStatusCard` (`ProfileScreen`) & `AnnualMembershipScreen` (`/subscription`) display entitlement status and manual renewal flow.
- **Admin Web (`apps/admin-web/src/app/subscriptions/page.tsx`):** Subscriptions & Payments governance console with Overview KPIs, Registry, Ledger, Refunds, Complimentary Grants, Portal Amount/Toggle controls, Reconciliation alerts, Audit Trail, and CSV export.

---

## 5. Verification Evidence Observed

- **Worker (`worker/`):** `npm run typecheck`, `npm run preflight:prod`, `npm run preflight:staging`, and `npm test` (`494 / 494` passing, including `payment_subscription_system.test.mjs` Live/Test guards, `order.paid`, `payment.failed` protected states, duplicate webhooks, and dynamic portal fees).
- **Admin Web (`apps/admin-web/`):** `npx tsc --noEmit` (`0` errors) and `npm test` (`399 / 399` passing across `106` suites).
- **Flutter:** `flutter analyze --no-fatal-infos` clean (`0` errors, `0` warnings, `0` issues in modified/added payment & auth files) and `flutter test` (`535 / 535` passing across all payment, auth, legal, profile, routing, project, and unit suites).
- **Production Edge Verification (Non-Financial):** `archi-draft-worker` live (`b30be2d0-4a7b-41e6-b4df-9f9b083b7037`), `GET /api/health` (`200`), `GET /api/payments/plans` (`200`, `configured: true`, `rzp_live_U6gMPTuxcQ94n1`), `POST /api/webhooks/razorpay` missing/invalid signature (`401 MISSING_SIGNATURE` / `401 INVALID_WEBHOOK_SIGNATURE`), staging Worker untouched (`rzp_test_*`).
