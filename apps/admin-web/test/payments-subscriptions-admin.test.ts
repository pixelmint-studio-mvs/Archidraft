import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert';

describe('Admin Web Subscriptions & Payments Governance Contracts', () => {
  const root = fs.existsSync(path.resolve(process.cwd(), 'src/app/subscriptions/page.tsx'))
    ? process.cwd()
    : path.resolve(process.cwd(), 'apps/admin-web');

  it('Sidebar registers Subscriptions & Payments link without disturbing Overview order', () => {
    const sidebar = fs.readFileSync(path.join(root, 'src/components/layout/Sidebar.tsx'), 'utf-8');
    assert.ok(sidebar.includes("href: '/subscriptions'"));
    assert.ok(sidebar.includes("name: 'Subscriptions & Payments'"));
  });

  it('adminApi exposes overview, ledger, subscriptions, grant/revoke/reinstate/extend/refund, reconciliation, audit, and export', () => {
    const apiSource = fs.readFileSync(path.join(root, 'src/lib/api.ts'), 'utf-8');
    const requiredMethods = [
      'getPaymentOverview',
      'getPaymentTransactions',
      'getSubscriptions',
      'getUserSubscriptionDetail',
      'grantComplimentaryAccess',
      'revokeEntitlement',
      'reinstateEntitlement',
      'extendEntitlement',
      'refundPaymentTransaction',
      'getPaymentReconciliation',
      'getPaymentAuditLogs',
      'exportPaymentsCsvBlob',
      'getPortalPaymentSettings',
      'updatePortalPaymentSettings',
    ];
    for (const m of requiredMethods) {
      assert.ok(apiSource.includes(m), `Expected adminApi method ${m} in api.ts`);
    }
    assert.strictEqual(apiSource.includes('RAZORPAY_KEY_SECRET'), false);
    assert.strictEqual(apiSource.includes('RAZORPAY_WEBHOOK_SECRET'), false);
  });

  it('Registrations page shows fee/payment verification badges for paid Student & Draughtsman roles', () => {
    const regPage = fs.readFileSync(path.join(root, 'src/app/registrations/page.tsx'), 'utf-8');
    assert.ok(regPage.includes('Membership Fee'));
    assert.ok(regPage.includes('Paid ₹1,000'));
    assert.ok(regPage.includes('Approval Blocked'));
  });

  it('Subscriptions page implements overview KPIs, grant, revoke, reinstate, extend, refund, reconciliation, audit log, and CSV export', () => {
    const subPage = fs.readFileSync(path.join(root, 'src/app/subscriptions/page.tsx'), 'utf-8');
    assert.ok(subPage.includes('Subscriptions & Payments Governance'));
    assert.ok(subPage.includes('Grant Complimentary Access'));
    assert.ok(subPage.includes('Revoke Access'));
    assert.ok(subPage.includes('Reinstate Access'));
    assert.ok(subPage.includes('Issue Server-Verified Refund'));
    assert.ok(subPage.includes('Reconciliation'));
    assert.ok(subPage.includes('Export CSV'));
    assert.ok(subPage.includes('Portal Payment Switches'));
    assert.ok(subPage.includes('Student Portal Payment'));
    assert.ok(subPage.includes('Draughtsman Portal Payment'));
    assert.ok(subPage.includes('Payment ON'));
    assert.ok(subPage.includes('Payment OFF'));
    assert.ok(subPage.includes('Membership Fee (INR / year)'));
    assert.ok(subPage.includes('Update to ₹'));
    assert.ok(subPage.includes('Enter ₹1'));
    assert.ok(subPage.includes('step={1}'));
    assert.strictEqual(subPage.includes('− ₹100'), false);
    assert.strictEqual(subPage.includes('+ ₹100'), false);
    assert.strictEqual(subPage.includes('Financials'), false);
  });
});
