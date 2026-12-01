# ARCHI DRAFT — Razorpay Live Migration, Mobile Direct Checkout & Pre-Launch Readiness Report

**Date:** 2026-12-01  
**Branch:** `COMPLETED-INTERGRATION`  
**Production Worker:** `archi-draft-worker` (`https://archi-draft-worker.imserratex.workers.dev`, Version `b30be2d0-4a7b-41e6-b4df-9f9b083b7037`)  
**Production D1 Database:** `archi-draft-db` (`af8d3312-5f6e-46ce-bcc1-dfa91e484cc0`)  
**Staging Isolation Preserved:** `archi-draft-worker-staging` (`https://archi-draft-worker-staging.imserratex.workers.dev`), `archi-draft-db-staging` (`065d76ba-eca5-4cc1-ba39-51281b79d6b4`), `https://archidraftconsole.vercel.app`, `https://archidraft-app.pages.dev` (Test Mode only).

---

## 1. Summary of Changes & Production Deployment

### Backend (`worker/`)
- Configured non-secret production vars in `worker/wrangler.toml` (`RAZORPAY_MODE = "live"`, `GOOGLE_PLAY_ALTERNATIVE_BILLING_ENROLLED = "false"`, `APPLE_EXTERNAL_PURCHASE_ENROLLED = "false"`).
- Hardened `payment.failed` webhook guard in `worker/src/payments/routes.ts` so failed-payment webhooks only transition pending/failed orders and cannot overwrite `CAPTURED`, `REFUNDED`, `PARTIALLY_REFUNDED`, or `DISPUTED` states on `payment_orders` or `registration_intents`.
- Expanded `worker/test/payment_subscription_system.test.mjs` with tests for `order.paid`, duplicate webhook delivery, protected-state `payment.failed` guards, and Live/Test environment key prefix enforcement.
- Configured encrypted Cloudflare Worker Secrets (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`) on `--env production`.
- Verified recoverable D1 backup (`backups/archi-draft-db-prod-pre-live-migration-20261201-121634.sql`, gitignored) and applied D1 migrations `0026_canonical_legal_system.sql`, `0027_immutable_consent_triggers.sql`, safe `0028_certificate_revocation_status.sql` history reconciliation, `0029_subscription_payments.sql`, and `0030_configurable_portal_amounts.sql`.

### Flutter & Android (`lib/`, `android/`, `pubspec.yaml`, `test/`)
- Added `razorpay_flutter: 1.4.7` and implemented native Android/iOS Razorpay checkout in `lib/src/features/payments/data/razorpay_checkout_mobile.dart`, wired via conditional import in `lib/src/features/payments/data/razorpay_checkout.dart`.
- Added client-side live/staging key isolation in `validateRazorpayClientKeyId` (`rzp_live_` required in non-staging release builds; `rzp_live_` blocked in `STAGING=true` builds; `--dart-define=RAZORPAY_KEY_ID` parity enforced).
- Added Razorpay ProGuard rules (`android/app/proguard-rules.pro`, referenced by `android/app/build.gradle.kts`) and UPI `<queries>` intent visibility (`android/app/src/main/AndroidManifest.xml`).
- Fixed `ApiClient` HTTP methods (`post`, `delete`, `patch`, `put` in `lib/src/features/api/data/api_client.dart`) to route consistently through injected `_httpClient`.
- Removed pricing/access badges from the three role-selection cards in `lib/src/features/auth/presentation/role_selection_screen.dart` while balancing card vertical alignment and spacing.

---

## 2. Live Post-Deployment Checks (Non-Financial)
- `GET https://archi-draft-worker.imserratex.workers.dev/api/health` -> `200 OK`
- `GET https://archi-draft-worker.imserratex.workers.dev/api/payments/plans` -> `200 OK`, `razorpay.configured = true`, `keyId = "rzp_live_U6gMPTuxcQ94n1"`, store alternative billing flags `false`.
- `POST https://archi-draft-worker.imserratex.workers.dev/api/webhooks/razorpay` -> rejects missing signature (`401 MISSING_SIGNATURE`) and forged signature (`401 INVALID_WEBHOOK_SIGNATURE`).
- Unauthenticated `POST /api/payments/orders`, `POST /api/payments/verify`, `GET /api/payments/subscription-status` -> `401 Unauthorized`.
- `GET https://api.razorpay.com/v1/orders?count=1` -> `200 OK` (`count: 0`, zero live orders/charges created).
- `GET https://archi-draft-worker-staging.imserratex.workers.dev/api/payments/plans` -> `200 OK` with `rzp_test_*` key (staging untouched).

### Automated Test & Build Verification
- **Worker (`worker/`):** `npm run typecheck`, `npm run preflight:prod`, `npm run preflight:staging`, `npm test` -> **`494 / 494` passing (`0` failed, `0` skipped)**.
- **Admin Web (`apps/admin-web/`):** `npx tsc --noEmit`, `npm test` -> **`399 / 399` passing across `106` suites (`0` failed, `0` skipped)**.
- **Flutter:** `flutter analyze --no-fatal-infos` (`0` errors/warnings), `flutter test` -> **`535 / 535` passing**.

---

## 3. Remaining Mandatory Pre-Launch Blockers
1. **Production `STUDIO_ADMIN` Provisioning:** Create admin identity in production Firebase (`archi-draft`) and insert matching `role = 'STUDIO_ADMIN'`, `status = 'ACTIVE'`, `verification_status = 'APPROVED'` row into `archi-draft-db` (`users` currently has 2 existing `STUDENT` accounts only).
2. **Mandatory Legal Policies:** Publish reviewed `TERMS_AND_CONDITIONS` (`is_mandatory = 1`) and `PRIVACY_POLICY` documents into production `legal_documents` (`0` rows currently) and update `legal_business_profile` physical address & Grievance Officer fields (`PENDING_VERIFICATION`).
3. **Android Release Keystore Signing:** Replace `signingConfigs.getByName("debug")` in `android/app/build.gradle.kts` with untracked `android/key.properties` + production `.jks` keystore and register SHA-1/SHA-256 in Firebase (`archi-draft`) before distributing APKs publicly.
4. **Controlled Live Payment QA:** Execute one low-value controlled live capture + webhook deduplication + full refund test after Blockers 1–3 complete.
5. **Google Play Store Compliance (Play Store Only):** Integrate `in_app_purchase` / Play Developer API verification (or complete Alternative Billing enrollment + 24h reporting) before distributing through Google Play. Direct distribution outside Play uses `--dart-define=DISTRIBUTION_CHANNEL=direct`.
