-- ============================================================================
-- ARCHI DRAFT — DATABASE MIGRATION 0030: CONFIGURABLE PORTAL PAYMENT AMOUNTS
-- TARGET: Cloudflare D1 Database (archi-draft-db / archi-draft-db-staging)
-- PURPOSE:
--   Relaxes payment_orders.amount_paise CHECK from fixed 100000 to >= 100
--   so Studio Admin can increase/decrease Student & Draughtsman portal
--   membership fees (₹1 to ₹1,00,000) while preserving existing orders,
--   transactions, entitlements, and indexes.
-- ============================================================================

PRAGMA defer_foreign_keys = ON;

CREATE TABLE IF NOT EXISTS payment_orders_new (
  id TEXT PRIMARY KEY,
  internal_receipt TEXT NOT NULL UNIQUE,
  user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  auth_uid TEXT NOT NULL,
  registration_intent_id TEXT REFERENCES registration_intents(id) ON DELETE RESTRICT,
  purpose TEXT NOT NULL CHECK (purpose IN ('REGISTRATION', 'RENEWAL')),
  role TEXT NOT NULL CHECK (role IN ('STUDENT', 'DRAUGHTSMAN')),
  provider TEXT NOT NULL CHECK (provider IN ('RAZORPAY', 'GOOGLE_PLAY', 'APPLE_IAP')),
  provider_order_id TEXT UNIQUE,
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 100 AND amount_paise <= 10000000),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  status TEXT NOT NULL DEFAULT 'CREATED' CHECK (
    status IN ('CREATED', 'ATTEMPTED', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'REFUNDED', 'PARTIALLY_REFUNDED', 'DISPUTED', 'CANCELLED')
  ),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO payment_orders_new (
  id, internal_receipt, user_id, auth_uid, registration_intent_id,
  purpose, role, provider, provider_order_id, amount_paise, currency, status,
  created_at, updated_at
)
SELECT
  id, internal_receipt, user_id, auth_uid, registration_intent_id,
  purpose, role, provider, provider_order_id, amount_paise, currency, status,
  created_at, updated_at
FROM payment_orders;

DROP TABLE payment_orders;

ALTER TABLE payment_orders_new RENAME TO payment_orders;

CREATE INDEX IF NOT EXISTS idx_payment_orders_user ON payment_orders(user_id);
CREATE INDEX IF NOT EXISTS idx_payment_orders_auth_uid ON payment_orders(auth_uid);
CREATE INDEX IF NOT EXISTS idx_payment_orders_intent ON payment_orders(registration_intent_id);
CREATE INDEX IF NOT EXISTS idx_payment_orders_status ON payment_orders(status);
