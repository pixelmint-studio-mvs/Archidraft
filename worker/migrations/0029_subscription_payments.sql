-- ============================================================================
-- ARCHI DRAFT — DATABASE MIGRATION 0029: PAYMENT & ANNUAL SUBSCRIPTION SYSTEM
-- TARGET: Cloudflare D1 Database (archi-draft-db)
-- PRODUCTS:
--   - STUDENT Annual Access:     100000 paise (INR 1,000) / 365 days
--   - DRAUGHTSMAN Annual Access: 100000 paise (INR 1,000) / 365 days
--   - ENGINEER & STUDIO_ADMIN:   Free (no subscription requirement)
-- PRESERVES: All existing migrations 0001 through 0028 without modification
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. registration_intents
-- Pre-registration cryptographic intent binding role, identity, and order state
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS registration_intents (
  id TEXT PRIMARY KEY,
  auth_uid TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('STUDENT', 'DRAUGHTSMAN')),
  contact_identifier_hash TEXT NOT NULL,
  contact_masked TEXT,
  token_hash TEXT NOT NULL,
  payment_order_id TEXT,
  payment_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (
    payment_status IN ('PENDING', 'ORDER_CREATED', 'CAPTURED', 'FAILED', 'REFUNDED', 'EXPIRED')
  ),
  status TEXT NOT NULL DEFAULT 'AWAITING_PAYMENT' CHECK (
    status IN ('AWAITING_PAYMENT', 'PAID', 'COMPLETED', 'EXPIRED', 'CANCELLED')
  ),
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME
);

CREATE INDEX IF NOT EXISTS idx_reg_intents_auth_status ON registration_intents(auth_uid, status);
CREATE INDEX IF NOT EXISTS idx_reg_intents_contact_hash ON registration_intents(contact_identifier_hash);
CREATE INDEX IF NOT EXISTS idx_reg_intents_expires_at ON registration_intents(expires_at);

-- ----------------------------------------------------------------------------
-- 2. payment_orders
-- Authoritative server-generated payment orders with fixed INR 1,000 amount
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payment_orders (
  id TEXT PRIMARY KEY,
  internal_receipt TEXT NOT NULL UNIQUE,
  user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  auth_uid TEXT NOT NULL,
  registration_intent_id TEXT REFERENCES registration_intents(id) ON DELETE RESTRICT,
  purpose TEXT NOT NULL CHECK (purpose IN ('REGISTRATION', 'RENEWAL')),
  role TEXT NOT NULL CHECK (role IN ('STUDENT', 'DRAUGHTSMAN')),
  provider TEXT NOT NULL CHECK (provider IN ('RAZORPAY', 'GOOGLE_PLAY', 'APPLE_IAP')),
  provider_order_id TEXT UNIQUE,
  amount_paise INTEGER NOT NULL CHECK (amount_paise = 100000),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  status TEXT NOT NULL DEFAULT 'CREATED' CHECK (
    status IN ('CREATED', 'ATTEMPTED', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'REFUNDED', 'PARTIALLY_REFUNDED', 'DISPUTED', 'CANCELLED')
  ),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_payment_orders_user ON payment_orders(user_id);
CREATE INDEX IF NOT EXISTS idx_payment_orders_auth_uid ON payment_orders(auth_uid);
CREATE INDEX IF NOT EXISTS idx_payment_orders_intent ON payment_orders(registration_intent_id);
CREATE INDEX IF NOT EXISTS idx_payment_orders_status ON payment_orders(status);

-- ----------------------------------------------------------------------------
-- 3. payment_transactions
-- Provider-verified payment and refund records with unique provider payment IDs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payment_transactions (
  id TEXT PRIMARY KEY,
  payment_order_id TEXT NOT NULL REFERENCES payment_orders(id) ON DELETE RESTRICT,
  user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  auth_uid TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('STUDENT', 'DRAUGHTSMAN')),
  provider TEXT NOT NULL CHECK (provider IN ('RAZORPAY', 'GOOGLE_PLAY', 'APPLE_IAP')),
  provider_order_id TEXT,
  provider_payment_id TEXT UNIQUE,
  provider_event_id TEXT,
  amount_paise INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  payment_status TEXT NOT NULL CHECK (
    payment_status IN ('CREATED', 'ATTEMPTED', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'REFUNDED', 'PARTIALLY_REFUNDED', 'DISPUTED', 'CANCELLED')
  ),
  captured_at DATETIME,
  refunded_at DATETIME,
  refund_id TEXT UNIQUE,
  refund_amount_paise INTEGER,
  failure_reason TEXT,
  signature_verified INTEGER NOT NULL DEFAULT 0,
  provider_verified INTEGER NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_payment_tx_order ON payment_transactions(payment_order_id);
CREATE INDEX IF NOT EXISTS idx_payment_tx_user ON payment_transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_payment_tx_status ON payment_transactions(payment_status);

-- ----------------------------------------------------------------------------
-- 4. subscription_entitlements
-- Server-authoritative 365-day annual access entitlements (zero duplicate tx activation)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS subscription_entitlements (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role TEXT NOT NULL CHECK (role IN ('STUDENT', 'DRAUGHTSMAN')),
  provider TEXT NOT NULL CHECK (provider IN ('RAZORPAY', 'GOOGLE_PLAY', 'APPLE_IAP', 'ADMIN_COMP')),
  provider_transaction_id TEXT UNIQUE,
  payment_order_id TEXT REFERENCES payment_orders(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'EXPIRED', 'REVOKED', 'REFUNDED')),
  starts_at DATETIME NOT NULL,
  expires_at DATETIME NOT NULL,
  is_complimentary INTEGER NOT NULL DEFAULT 0,
  granted_by TEXT,
  grant_reason TEXT,
  revoked_by TEXT,
  revoked_at DATETIME,
  revocation_reason TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_sub_entitlements_user_role ON subscription_entitlements(user_id, role, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_sub_entitlements_expires ON subscription_entitlements(status, expires_at);

-- ----------------------------------------------------------------------------
-- 5. payment_webhook_events
-- Strict provider event ID deduplication and processing ledger
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payment_webhook_events (
  provider_event_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'RAZORPAY',
  event_type TEXT NOT NULL,
  provider_order_id TEXT,
  provider_payment_id TEXT,
  processing_status TEXT NOT NULL DEFAULT 'RECEIVED' CHECK (
    processing_status IN ('RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED')
  ),
  payload_summary TEXT,
  received_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  processed_at DATETIME,
  failure_reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_webhook_events_type_status ON payment_webhook_events(event_type, processing_status);

-- ----------------------------------------------------------------------------
-- 6. payment_audit_log
-- Immutable forensic audit log of payment, entitlement, refund & admin events
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payment_audit_log (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT,
  actor_role TEXT,
  action TEXT NOT NULL,
  target_user_id TEXT,
  payment_id TEXT,
  entitlement_id TEXT,
  metadata TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_payment_audit_target ON payment_audit_log(target_user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_payment_audit_action ON payment_audit_log(action, created_at);
