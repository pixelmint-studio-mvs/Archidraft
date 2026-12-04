'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AdminShell } from '@/components/layout/AdminShell';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { adminApi } from '@/lib/api';
import {
  AdminPaymentAuditLogItem,
  AdminPaymentOverview,
  AdminPaymentReconciliationReport,
  AdminPaymentTransaction,
  AdminPaymentUserDetail,
  AdminSubscriptionRecord,
  PortalPaymentSettings,
} from '@/lib/types';
import {
  AlertTriangle,
  Award,
  Ban,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  History,
  IndianRupee,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';

type TabKey = 'overview' | 'subscriptions' | 'transactions' | 'reconciliation' | 'audit';

function fmtDate(dt?: string | null): string {
  if (!dt) return '—';
  const d = new Date(dt);
  if (Number.isNaN(d.getTime())) return dt;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function fmtDateTime(dt?: string | null): string {
  if (!dt) return '—';
  const d = new Date(dt);
  if (Number.isNaN(d.getTime())) return dt;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function fmtInr(paise?: number | null): string {
  const rs = Math.round(Number(paise || 0) / 100);
  return `₹${rs.toLocaleString('en-IN')}`;
}

export default function SubscriptionsPaymentsPage() {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [overview, setOverview] = useState<AdminPaymentOverview | null>(null);
  const [subscriptions, setSubscriptions] = useState<AdminSubscriptionRecord[]>([]);
  const [transactions, setTransactions] = useState<AdminPaymentTransaction[]>([]);
  const [reconciliation, setReconciliation] = useState<AdminPaymentReconciliationReport | null>(null);
  const [auditLogs, setAuditLogs] = useState<AdminPaymentAuditLogItem[]>([]);
  const [portalSettings, setPortalSettings] = useState<PortalPaymentSettings>({
    studentPaymentEnabled: true,
    draughtsmanPaymentEnabled: true,
    studentAmountInr: 1000,
    studentAmountPaise: 100000,
    draughtsmanAmountInr: 1000,
    draughtsmanAmountPaise: 100000,
    updatedAt: null,
    updatedBy: null,
  });
  const [studentAmountInput, setStudentAmountInput] = useState('1000');
  const [draughtsmanAmountInput, setDraughtsmanAmountInput] = useState('1000');
  const [toggleBusyRole, setToggleBusyRole] = useState<'STUDENT' | 'DRAUGHTSMAN' | null>(null);

  // Filters
  const [subRoleFilter, setSubRoleFilter] = useState<string>('ALL');
  const [subStatusFilter, setSubStatusFilter] = useState<string>('ALL');
  const [subSearch, setSubSearch] = useState<string>('');

  const [txRoleFilter, setTxRoleFilter] = useState<string>('ALL');
  const [txStatusFilter, setTxStatusFilter] = useState<string>('ALL');
  const [txSearch, setTxSearch] = useState<string>('');

  // Action Modals
  const [grantModalOpen, setGrantModalOpen] = useState(false);
  const [grantUserId, setGrantUserId] = useState('');
  const [grantDays, setGrantDays] = useState('365');
  const [grantReason, setGrantReason] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const [manageTarget, setManageTarget] = useState<AdminSubscriptionRecord | null>(null);
  const [manageDetail, setManageDetail] = useState<AdminPaymentUserDetail | null>(null);
  const [manageMode, setManageMode] = useState<'EXTEND' | 'REVOKE' | 'REINSTATE' | null>(null);
  const [manageDays, setManageDays] = useState('30');
  const [manageReason, setManageReason] = useState('');

  const [refundTarget, setRefundTarget] = useState<AdminPaymentTransaction | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [refundAmountInr, setRefundAmountInr] = useState('1000');

  const notify = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 5000);
  };

  const loadInFlightRef = useRef(false);

  const loadAllData = useCallback(
    async (manual = false, silent = false) => {
      if (loadInFlightRef.current) return;
      loadInFlightRef.current = true;
      if (!silent) {
        if (manual) setRefreshing(true);
        else setLoading(true);
        setError(null);
      }

      try {
        const [ov, subs, txs, recon, logs] = await Promise.all([
          adminApi.getPaymentOverview(),
          adminApi.getSubscriptions({
            role: subRoleFilter,
            status: subStatusFilter,
            search: subSearch,
          }),
          adminApi.getPaymentTransactions({
            role: txRoleFilter,
            status: txStatusFilter,
            search: txSearch,
          }),
          adminApi.getPaymentReconciliation(),
          adminApi.getPaymentAuditLogs(),
        ]);
        setOverview(ov);
        if (ov?.portalSettings) {
          const s = {
            ...ov.portalSettings,
            studentAmountInr: ov.portalSettings.studentAmountInr ?? 1000,
            studentAmountPaise: ov.portalSettings.studentAmountPaise ?? 100000,
            draughtsmanAmountInr: ov.portalSettings.draughtsmanAmountInr ?? 1000,
            draughtsmanAmountPaise: ov.portalSettings.draughtsmanAmountPaise ?? 100000,
          };
          setPortalSettings(s);
          if (!silent) {
            setStudentAmountInput(String(s.studentAmountInr));
            setDraughtsmanAmountInput(String(s.draughtsmanAmountInr));
          }
        }
        setSubscriptions(subs.subscriptions || []);
        setTransactions(txs.transactions || []);
        setReconciliation(recon.report);
        setAuditLogs(logs.logs || []);
        setError(null);
      } catch (err: any) {
        if (!silent) {
          setError(err?.message || 'Failed to load payment & subscription governance console.');
        }
      } finally {
        loadInFlightRef.current = false;
        if (!silent) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [subRoleFilter, subStatusFilter, subSearch, txRoleFilter, txStatusFilter, txSearch]
  );

  useEffect(() => {
    loadAllData();
    const interval = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        loadAllData(false, true);
      }
    }, 12_000);
    const onFocusOrVisible = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        loadAllData(false, true);
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [loadAllData]);

  const openManageDrawer = async (sub: AdminSubscriptionRecord) => {
    setManageTarget(sub);
    setManageMode(null);
    setManageReason('');
    setManageDetail(null);
    try {
      const detail = await adminApi.getUserSubscriptionDetail(sub.user_id);
      setManageDetail(detail);
    } catch (err: any) {
      notify('err', err?.message || 'Could not load user payment history.');
    }
  };

  const handleGrantSubmit = async () => {
    if (!grantUserId.trim() || grantReason.trim().length < 5) {
      notify('err', 'Target user ID and descriptive reason (min 5 chars) are required.');
      return;
    }
    setActionBusy(true);
    try {
      await adminApi.grantComplimentaryAccess({
        userId: grantUserId.trim(),
        reason: grantReason.trim(),
        durationDays: Number(grantDays) || 365,
      });
      setGrantModalOpen(false);
      setGrantUserId('');
      setGrantReason('');
      notify('ok', 'Complimentary access granted without fabricating payment records.');
      await loadAllData(true);
    } catch (err: any) {
      notify('err', err?.message || 'Failed to grant complimentary access.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleManageSubmit = async () => {
    if (!manageTarget || !manageMode) return;
    if (manageReason.trim().length < 5) {
      notify('err', 'Please provide an audit reason of at least 5 characters.');
      return;
    }
    setActionBusy(true);
    try {
      if (manageMode === 'EXTEND') {
        await adminApi.extendEntitlement(
          manageTarget.entitlement_id,
          Number(manageDays) || 30,
          manageReason.trim()
        );
        notify('ok', 'Subscription expiry extended and logged.');
      } else if (manageMode === 'REVOKE') {
        await adminApi.revokeEntitlement(manageTarget.entitlement_id, manageReason.trim());
        notify('ok', 'Subscription access revoked immediately.');
      } else if (manageMode === 'REINSTATE') {
        await adminApi.reinstateEntitlement(manageTarget.entitlement_id, manageReason.trim());
        notify('ok', 'Subscription access reinstated.');
      }
      setManageTarget(null);
      setManageMode(null);
      setManageReason('');
      await loadAllData(true);
    } catch (err: any) {
      notify('err', err?.message || 'Operation rejected by server.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRefundSubmit = async () => {
    if (!refundTarget?.transaction_id) return;
    if (refundReason.trim().length < 5) {
      notify('err', 'Refund reason (min 5 chars) is mandatory.');
      return;
    }
    setActionBusy(true);
    try {
      const amountPaise = Math.round(Number(refundAmountInr) * 100);
      const res = await adminApi.refundPaymentTransaction(refundTarget.transaction_id, {
        reason: refundReason.trim(),
        amountPaise: Number.isFinite(amountPaise) && amountPaise > 0 ? amountPaise : undefined,
      });
      setRefundTarget(null);
      setRefundReason('');
      notify(
        'ok',
        `Refund ${res.refundId} verified (${res.refundStatus}). Entitlement revoked: ${res.entitlementRevoked ? 'Yes' : 'No'}.`
      );
      await loadAllData(true);
    } catch (err: any) {
      notify('err', err?.message || 'Refund verification failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      const blob = await adminApi.exportPaymentsCsvBlob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `archi-draft-payments-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      notify('ok', 'Sanitized payment export downloaded.');
    } catch (err: any) {
      notify('err', err?.message || 'CSV export failed.');
    }
  };

  const handleTogglePortalPayment = async (
    role: 'STUDENT' | 'DRAUGHTSMAN',
    enabled: boolean
  ) => {
    const current =
      role === 'STUDENT'
        ? portalSettings.studentPaymentEnabled
        : portalSettings.draughtsmanPaymentEnabled;
    if (current === enabled || toggleBusyRole) return;

    setToggleBusyRole(role);
    try {
      const payload =
        role === 'STUDENT'
          ? {
              studentPaymentEnabled: enabled,
              reason: `Admin switched Student Portal payment ${enabled ? 'ON' : 'OFF'}`,
            }
          : {
              draughtsmanPaymentEnabled: enabled,
              reason: `Admin switched Draughtsman Portal payment ${enabled ? 'ON' : 'OFF'}`,
            };
      const res = await adminApi.updatePortalPaymentSettings(payload);
      if (res?.settings) {
        setPortalSettings(res.settings);
        setStudentAmountInput(String(res.settings.studentAmountInr ?? 1000));
        setDraughtsmanAmountInput(String(res.settings.draughtsmanAmountInr ?? 1000));
      }
      const amtInr =
        role === 'STUDENT'
          ? (res?.settings?.studentAmountInr ?? portalSettings.studentAmountInr)
          : (res?.settings?.draughtsmanAmountInr ?? portalSettings.draughtsmanAmountInr);
      notify(
        'ok',
        `${role === 'STUDENT' ? 'Student Portal' : 'Draughtsman Portal'} ₹${amtInr.toLocaleString('en-IN')} payment switched ${
          enabled ? 'ON' : 'OFF'
        }.`
      );
      await loadAllData(true);
    } catch (err: any) {
      notify('err', err?.message || 'Failed to update portal payment switch.');
    } finally {
      setToggleBusyRole(null);
    }
  };

  const handleUpdatePortalAmount = async (
    role: 'STUDENT' | 'DRAUGHTSMAN',
    rawAmount: number
  ) => {
    if (toggleBusyRole) return;
    const rawNum = Number(rawAmount);
    if (!Number.isFinite(rawNum) || !Number.isInteger(rawNum) || rawNum < 1 || rawNum > 100000) {
      notify('err', 'Membership amount must be a whole number between ₹1 and ₹1,00,000.');
      return;
    }
    const rounded = rawNum;
    const current =
      role === 'STUDENT'
        ? portalSettings.studentAmountInr
        : portalSettings.draughtsmanAmountInr;
    if (rounded === current) return;

    setToggleBusyRole(role);
    try {
      const payload =
        role === 'STUDENT'
          ? {
              studentAmountInr: rounded,
              reason: `Admin updated Student Portal fee from ₹${current} to ₹${rounded}`,
            }
          : {
              draughtsmanAmountInr: rounded,
              reason: `Admin updated Draughtsman Portal fee from ₹${current} to ₹${rounded}`,
            };
      const res = await adminApi.updatePortalPaymentSettings(payload);
      if (res?.settings) {
        setPortalSettings(res.settings);
        setStudentAmountInput(String(res.settings.studentAmountInr ?? rounded));
        setDraughtsmanAmountInput(String(res.settings.draughtsmanAmountInr ?? rounded));
      }
      notify(
        'ok',
        `${role === 'STUDENT' ? 'Student Portal' : 'Draughtsman Portal'} annual amount updated to ₹${rounded.toLocaleString('en-IN')}.`
      );
      await loadAllData(true);
    } catch (err: any) {
      notify('err', err?.message || 'Failed to update portal payment amount.');
    } finally {
      setToggleBusyRole(null);
    }
  };

  const renderStatusPill = (status?: string | null) => {
    const s = String(status || '').toUpperCase();
    if (s === 'ACTIVE' || s === 'CAPTURED' || s === 'PROCESSED') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <CheckCircle2 className="w-3 h-3" />
          {s}
        </span>
      );
    }
    if (s === 'EXPIRED' || s === 'FAILED' || s === 'REVOKED' || s === 'REFUNDED' || s === 'DISPUTED') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
          <Ban className="w-3 h-3" />
          {s}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
        <Clock className="w-3 h-3" />
        {s || 'PENDING'}
      </span>
    );
  };

  const m = overview?.metrics;
  const recentRows = overview?.recentTransactions || [];
  const studentPriceText = `₹${(portalSettings.studentAmountInr ?? 1000).toLocaleString('en-IN')}`;
  const draughtsmanPriceText = `₹${(portalSettings.draughtsmanAmountInr ?? 1000).toLocaleString('en-IN')}`;

  return (
    <AdminShell
      title="Subscriptions & Payments"
      subtitle={`Student (${studentPriceText}) & Draughtsman (${draughtsmanPriceText}) Annual Membership via Razorpay • Engineer & Admin Free Access`}
      onRefresh={() => loadAllData(true)}
      isRefreshing={refreshing}
    >
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-[#0453cd]">
              <CreditCard className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                Subscriptions & Payments Governance
              </h1>
              <p className="text-sm text-slate-600 mt-0.5">
                Student ({studentPriceText} / 365 days) &amp; Draughtsman ({draughtsmanPriceText} / 365 days) • Engineer &amp; Admin Free Access
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button variant="secondary" size="sm" onClick={() => setGrantModalOpen(true)}>
              <Award className="w-4 h-4 mr-1.5" />
              Grant Complimentary Access
            </Button>
            <Button variant="primary" size="sm" onClick={handleExportCsv}>
              <Download className="w-4 h-4 mr-1.5" />
              Export CSV
            </Button>
            <button
              onClick={() => loadAllData(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg shadow-2xs transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Scope Separation Banner */}
        <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-start sm:items-center gap-2.5">
            <ShieldCheck className="h-4 w-4 text-[#0453cd] shrink-0 mt-0.5 sm:mt-0" />
            <span className="text-slate-700 leading-relaxed">
              <strong className="text-slate-900">Membership Access Ledger:</strong> Tracks Student ({studentPriceText}/yr) &amp; Draughtsman ({draughtsmanPriceText}/yr) Razorpay orders, captures, 365-day entitlements, refunds, and webhooks, with live ON/OFF switches and fee pricing controls below.
            </span>
          </div>
          <span className="text-[10px] font-mono font-semibold px-2.5 py-1 rounded-md bg-white border border-blue-200 text-[#0453cd] whitespace-nowrap self-start sm:self-auto">
            MANUAL ANNUAL • NO AUTO-DEBIT
          </span>
        </div>

        {/* Portal Payment ON / OFF Controls & Dynamic Fee Pricing */}
        <Card className="p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-200">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Portal Payment Switches &amp; Pricing (Student &amp; Draughtsman Portals)
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Turn each portal&apos;s annual payment ON or OFF and adjust the INR fee live. Changes apply immediately across registration, renewals, and app screens.
              </p>
            </div>
            {portalSettings.updatedAt && (
              <span className="text-[11px] font-mono text-slate-500 bg-slate-50 px-2.5 py-1 rounded-md border border-slate-200 self-start sm:self-auto">
                Last updated {fmtDateTime(portalSettings.updatedAt)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
            {(
              [
                {
                  role: 'STUDENT' as const,
                  title: 'Student Portal Payment',
                  enabled: portalSettings.studentPaymentEnabled,
                  amountInr: portalSettings.studentAmountInr ?? 1000,
                  inputVal: studentAmountInput,
                  setInputVal: setStudentAmountInput,
                  activeHint: `${studentPriceText} / 365 days required at registration & portal renewal.`,
                  offHint: `Payment OFF — Students get free access (configured rate when ON: ${studentPriceText}/yr).`,
                },
                {
                  role: 'DRAUGHTSMAN' as const,
                  title: 'Draughtsman Portal Payment',
                  enabled: portalSettings.draughtsmanPaymentEnabled,
                  amountInr: portalSettings.draughtsmanAmountInr ?? 1000,
                  inputVal: draughtsmanAmountInput,
                  setInputVal: setDraughtsmanAmountInput,
                  activeHint: `${draughtsmanPriceText} / 365 days required at registration & portal renewal.`,
                  offHint: `Payment OFF — Draughtsmen get free access (configured rate when ON: ${draughtsmanPriceText}/yr).`,
                },
              ]
            ).map((portal) => {
              const isBusy = toggleBusyRole === portal.role;
              const rawTrimmed = portal.inputVal.trim();
              const parsedRaw = rawTrimmed === '' ? NaN : Number(rawTrimmed);
              const inputValid =
                Number.isFinite(parsedRaw) &&
                Number.isInteger(parsedRaw) &&
                parsedRaw >= 1 &&
                parsedRaw <= 100000;
              const parsedInput = inputValid ? parsedRaw : 0;
              const hasUnsavedAmount = inputValid && parsedInput !== portal.amountInr;

              return (
                <div
                  key={portal.role}
                  className={`p-4 rounded-xl border transition-colors space-y-4 ${
                    portal.enabled
                      ? 'bg-emerald-50/40 border-emerald-200'
                      : 'bg-amber-50/50 border-amber-200'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">{portal.title}</span>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                            portal.enabled
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                              : 'bg-amber-100 text-amber-800 border-amber-300'
                          }`}
                        >
                          {portal.enabled
                            ? `ON • ₹${portal.amountInr.toLocaleString('en-IN')}/YR`
                            : 'OFF • FREE ACCESS'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">
                        {portal.enabled ? portal.activeHint : portal.offHint}
                      </p>
                    </div>

                    <div
                      role="group"
                      aria-label={`${portal.title} switch`}
                      className="inline-flex items-center rounded-lg bg-white border border-slate-200 p-1 shadow-2xs shrink-0 self-start sm:self-auto"
                    >
                      <button
                        type="button"
                        disabled={isBusy}
                        aria-pressed={portal.enabled}
                        onClick={() => handleTogglePortalPayment(portal.role, true)}
                        className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors cursor-pointer disabled:opacity-60 ${
                          portal.enabled
                            ? 'bg-emerald-600 text-white shadow-2xs'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        {isBusy && !portal.enabled ? 'Saving...' : 'Payment ON'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        aria-pressed={!portal.enabled}
                        onClick={() => handleTogglePortalPayment(portal.role, false)}
                        className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors cursor-pointer disabled:opacity-60 ${
                          !portal.enabled
                            ? 'bg-amber-600 text-white shadow-2xs'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        {isBusy && portal.enabled ? 'Saving...' : 'Payment OFF'}
                      </button>
                    </div>
                  </div>

                  {/* Custom Amount Price Control */}
                  <div className="pt-3 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2.5">
                    <span className="text-[11px] font-semibold text-slate-700">
                      Membership Fee (INR / year):
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative flex items-center">
                        <span className="absolute left-2.5 text-xs font-mono font-bold text-slate-500">
                          ₹
                        </span>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={100000}
                          step={1}
                          placeholder="Any ₹"
                          aria-label={`${portal.title} annual amount in INR`}
                          value={portal.inputVal}
                          disabled={isBusy}
                          onChange={(e) => portal.setInputVal(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && inputValid && hasUnsavedAmount) {
                              handleUpdatePortalAmount(portal.role, parsedInput);
                            }
                          }}
                          className="w-28 pl-6 pr-2 py-1.5 text-sm font-mono font-bold bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0453cd] focus:ring-1 focus:ring-[#0453cd]/30"
                        />
                      </div>

                      <button
                        type="button"
                        disabled={isBusy || !hasUnsavedAmount}
                        onClick={() => handleUpdatePortalAmount(portal.role, parsedInput)}
                        className={`px-4 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer disabled:opacity-45 ${
                          hasUnsavedAmount
                            ? 'bg-[#0453cd] text-white hover:bg-[#0342a6] shadow-2xs'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {isBusy ? 'Saving...' : `Update to ₹${inputValid ? parsedInput.toLocaleString('en-IN') : '—'}`}
                      </button>

                      {!inputValid && portal.inputVal !== '' && (
                        <span className="text-[10px] text-rose-600 font-medium">
                          Enter ₹1 – ₹1,00,000
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        {toast && (
          <div
            className={`p-3 rounded-xl border text-xs font-medium flex items-center gap-2 ${
              toast.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {toast.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            )}
            <span>{toast.text}</span>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1.5 rounded-xl border border-slate-200">
          {(
            [
              ['overview', 'Overview KPIs'],
              ['subscriptions', `Active & Expired (${subscriptions.length})`],
              ['transactions', `Payment Ledger (${transactions.length})`],
              ['reconciliation', `Reconciliation (${reconciliation?.totalAnomalies ?? 0})`],
              ['audit', 'Audit Trail'],
            ] as [TabKey, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                activeTab === key
                  ? 'bg-[#0d1c32] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/80'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="p-16 text-center bg-white rounded-xl border border-slate-200 shadow-sm">
            <RefreshCw className="w-8 h-8 text-[#0453cd] animate-spin mx-auto mb-3" />
            <p className="text-sm text-slate-600 font-medium">Loading payment ledger and entitlements...</p>
          </div>
        ) : error ? (
          <div className="p-8 text-center bg-rose-50 rounded-xl border border-rose-200">
            <AlertTriangle className="w-8 h-8 text-rose-600 mx-auto mb-2" />
            <p className="text-sm font-medium text-rose-800">{error}</p>
          </div>
        ) : (
          <>
            {/* TAB 1: OVERVIEW */}
            {activeTab === 'overview' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <Card className="p-5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Verified Revenue
                      </span>
                      <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700">
                        <IndianRupee className="w-4 h-4" />
                      </div>
                    </div>
                    <p className="text-2xl font-extrabold text-slate-900 font-mono mt-2">
                      ₹{(m?.grossRevenueInr ?? 0).toLocaleString('en-IN')}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      {m?.capturedCount ?? 0} captured • {m?.pendingCount ?? 0} pending • {m?.failedCount ?? 0} failed
                    </p>
                  </Card>

                  <Card className="p-5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Active Members
                      </span>
                      <div className="p-2 rounded-lg bg-blue-50 border border-blue-200 text-[#0453cd]">
                        <Users className="w-4 h-4" />
                      </div>
                    </div>
                    <p className="text-2xl font-extrabold text-slate-900 font-mono mt-2">
                      {m?.totalActivePaidUsers ?? 0}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      {m?.activeStudents ?? 0} Students • {m?.activeDraughtsmen ?? 0} Draughtsmen
                    </p>
                  </Card>

                  <Card className="p-5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Expiring ≤ 30d / Expired
                      </span>
                      <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-700">
                        <Clock className="w-4 h-4" />
                      </div>
                    </div>
                    <p className="text-2xl font-extrabold text-amber-700 font-mono mt-2">
                      {m?.expiringSoon30d ?? 0} / {m?.expiredSubscriptions ?? 0}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">Manual renewal only</p>
                  </Card>

                  <Card className="p-5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Reconciliation Health
                      </span>
                      <div
                        className={`p-2 rounded-lg border ${
                          (m?.pendingReconciliationAnomalies ?? 0) === 0
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : 'bg-rose-50 border-rose-200 text-rose-700'
                        }`}
                      >
                        <ShieldCheck className="w-4 h-4" />
                      </div>
                    </div>
                    <p
                      className={`text-2xl font-extrabold mt-2 ${
                        (m?.pendingReconciliationAnomalies ?? 0) === 0
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {(m?.pendingReconciliationAnomalies ?? 0) === 0
                        ? 'Healthy'
                        : `${m?.pendingReconciliationAnomalies} Alerts`}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Refunds: ₹{(m?.refundedInr ?? 0).toLocaleString('en-IN')} ({m?.refundedCount ?? 0})
                    </p>
                  </Card>
                </div>

                <Card className="p-0 overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">Recent Payment Events</h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Latest Razorpay orders, captures, failures, and refund events
                      </p>
                    </div>
                    <span className="text-xs font-mono text-slate-600 bg-white px-2.5 py-1 rounded-md border border-slate-200">
                      {recentRows.length} recent records
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs text-slate-700">
                      <thead className="bg-slate-50 text-slate-500 uppercase border-b border-slate-200 font-mono text-[10px] tracking-wider">
                        <tr>
                          <th className="px-5 py-3">Receipt / Order</th>
                          <th className="px-5 py-3">User / Masked Contact</th>
                          <th className="px-5 py-3">Role / Purpose</th>
                          <th className="px-5 py-3">Amount</th>
                          <th className="px-5 py-3">Status</th>
                          <th className="px-5 py-3">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 bg-white">
                        {recentRows.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-5 py-12 text-center text-slate-500">
                              No membership payment events recorded yet.
                            </td>
                          </tr>
                        ) : (
                          recentRows.map((tx, idx) => (
                            <tr key={tx.transaction_id || tx.order_id || idx} className="hover:bg-slate-50/80">
                              <td className="px-5 py-3.5 font-mono text-[#0453cd] font-semibold">
                                {tx.internal_receipt}
                                {(tx.provider_payment_id || tx.provider_order_id) && (
                                  <span className="block text-[11px] font-normal text-slate-500">
                                    {tx.provider_payment_id || tx.provider_order_id}
                                  </span>
                                )}
                              </td>
                              <td className="px-5 py-3.5">
                                <span className="text-slate-900 font-semibold block">
                                  {tx.user_name || 'Pending Registration'}
                                </span>
                                <span className="text-[11px] text-slate-500">
                                  {tx.contact_masked || tx.auth_uid || '—'}
                                </span>
                              </td>
                              <td className="px-5 py-3.5">
                                <span className="font-semibold text-slate-800">{tx.role}</span>
                                <span className="block text-[11px] text-slate-500">{tx.purpose}</span>
                              </td>
                              <td className="px-5 py-3.5 font-bold font-mono text-slate-900">
                                {fmtInr(tx.amount_paise)}
                              </td>
                              <td className="px-5 py-3.5">
                                {renderStatusPill(tx.payment_status || tx.order_status)}
                              </td>
                              <td className="px-5 py-3.5 text-slate-500 font-mono">
                                {fmtDateTime(tx.captured_at || tx.order_created_at)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </Card>
              </div>
            )}

            {/* TAB 2: SUBSCRIPTIONS */}
            {activeTab === 'subscriptions' && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                  <div className="relative flex-1 min-w-[220px]">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      value={subSearch}
                      onChange={(e) => setSubSearch(e.target.value)}
                      placeholder="Search user, ID number, email, or payment ID..."
                      className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0453cd] focus:bg-white"
                    />
                  </div>
                  <select
                    value={subRoleFilter}
                    onChange={(e) => setSubRoleFilter(e.target.value)}
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 font-medium focus:outline-none focus:border-[#0453cd]"
                  >
                    <option value="ALL">All Paid Roles</option>
                    <option value="STUDENT">Student</option>
                    <option value="DRAUGHTSMAN">Draughtsman</option>
                  </select>
                  <select
                    value={subStatusFilter}
                    onChange={(e) => setSubStatusFilter(e.target.value)}
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 font-medium focus:outline-none focus:border-[#0453cd]"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="ACTIVE">Active</option>
                    <option value="EXPIRED">Expired</option>
                    <option value="REVOKED">Revoked</option>
                    <option value="REFUNDED">Refunded</option>
                  </select>
                </div>

                <div className="overflow-x-auto bg-white rounded-xl border border-slate-200 shadow-sm">
                  <table className="w-full text-left text-xs text-slate-700">
                    <thead className="bg-slate-50 text-slate-500 uppercase border-b border-slate-200 font-mono text-[10px] tracking-wider">
                      <tr>
                        <th className="px-5 py-3.5">Member</th>
                        <th className="px-5 py-3.5">Role / ID</th>
                        <th className="px-5 py-3.5">Provider / Payment Ref</th>
                        <th className="px-5 py-3.5">Start → Expiry</th>
                        <th className="px-5 py-3.5">Status</th>
                        <th className="px-5 py-3.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {subscriptions.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-5 py-12 text-center text-slate-500">
                            No Student or Draughtsman entitlements recorded for this filter.
                          </td>
                        </tr>
                      ) : (
                        subscriptions.map((sub) => (
                          <tr key={sub.entitlement_id} className="hover:bg-slate-50/80">
                            <td className="px-5 py-3.5">
                              <span className="font-semibold text-slate-900 block">{sub.user_name}</span>
                              <span className="text-[11px] text-slate-500">{sub.contact_masked}</span>
                            </td>
                            <td className="px-5 py-3.5">
                              <span className="font-semibold text-[#0453cd] block">{sub.role}</span>
                              <span className="font-mono text-[11px] text-slate-500">
                                {sub.identification_number || sub.user_id}
                              </span>
                            </td>
                            <td className="px-5 py-3.5 font-mono">
                              <span className="text-slate-800 font-semibold block">{sub.provider}</span>
                              <span className="text-[11px] text-slate-500">
                                {sub.is_complimentary === 1
                                  ? `Complimentary: ${sub.grant_reason || 'Admin Grant'}`
                                  : sub.provider_payment_id || '—'}
                              </span>
                            </td>
                            <td className="px-5 py-3.5">
                              <span className="text-slate-600">{fmtDate(sub.starts_at)} → </span>
                              <span className="font-semibold text-slate-900">{fmtDate(sub.expires_at)}</span>
                            </td>
                            <td className="px-5 py-3.5">{renderStatusPill(sub.effective_status)}</td>
                            <td className="px-5 py-3.5 text-right">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openManageDrawer(sub)}
                              >
                                Manage
                              </Button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* TAB 3: TRANSACTIONS */}
            {activeTab === 'transactions' && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                  <div className="relative flex-1 min-w-[220px]">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      value={txSearch}
                      onChange={(e) => setTxSearch(e.target.value)}
                      placeholder="Search receipt, order ID, payment ID, user..."
                      className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0453cd] focus:bg-white"
                    />
                  </div>
                  <select
                    value={txRoleFilter}
                    onChange={(e) => setTxRoleFilter(e.target.value)}
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 font-medium focus:outline-none focus:border-[#0453cd]"
                  >
                    <option value="ALL">All Roles</option>
                    <option value="STUDENT">Student</option>
                    <option value="DRAUGHTSMAN">Draughtsman</option>
                  </select>
                  <select
                    value={txStatusFilter}
                    onChange={(e) => setTxStatusFilter(e.target.value)}
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 font-medium focus:outline-none focus:border-[#0453cd]"
                  >
                    <option value="ALL">All Payment States</option>
                    <option value="CAPTURED">Captured</option>
                    <option value="PENDING">Pending / Created</option>
                    <option value="AUTHORIZED">Authorized (Uncaptured)</option>
                    <option value="FAILED">Failed</option>
                    <option value="REFUNDED">Refunded</option>
                    <option value="DISPUTED">Disputed</option>
                  </select>
                </div>

                <div className="overflow-x-auto bg-white rounded-xl border border-slate-200 shadow-sm">
                  <table className="w-full text-left text-xs text-slate-700">
                    <thead className="bg-slate-50 text-slate-500 uppercase border-b border-slate-200 font-mono text-[10px] tracking-wider">
                      <tr>
                        <th className="px-5 py-3.5">Receipt / Order ID</th>
                        <th className="px-5 py-3.5">User / Purpose</th>
                        <th className="px-5 py-3.5">Provider Payment</th>
                        <th className="px-5 py-3.5">Fee</th>
                        <th className="px-5 py-3.5">Verified</th>
                        <th className="px-5 py-3.5">State</th>
                        <th className="px-5 py-3.5 text-right">Refund</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {transactions.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-5 py-12 text-center text-slate-500">
                            No payment orders or transactions match this filter.
                          </td>
                        </tr>
                      ) : (
                        transactions.map((tx) => (
                          <tr key={tx.transaction_id || tx.order_id} className="hover:bg-slate-50/80">
                            <td className="px-5 py-3.5 font-mono">
                              <span className="text-[#0453cd] font-semibold block">
                                {tx.internal_receipt}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                {tx.provider_order_id || tx.order_id}
                              </span>
                            </td>
                            <td className="px-5 py-3.5">
                              <span className="text-slate-900 font-semibold block">
                                {tx.user_name || tx.contact_masked || tx.auth_uid}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                {tx.role} • {tx.purpose}
                              </span>
                            </td>
                            <td className="px-5 py-3.5 font-mono text-[11px] text-slate-600">
                              {tx.provider_payment_id || '—'}
                            </td>
                            <td className="px-5 py-3.5 font-bold font-mono text-slate-900">
                              {fmtInr(tx.amount_paise)} {tx.currency}
                            </td>
                            <td className="px-5 py-3.5">
                              {tx.signature_verified === 1 && tx.provider_verified === 1 ? (
                                <span className="text-emerald-700 font-semibold">Sig + Server</span>
                              ) : (
                                <span className="text-slate-500">Pending</span>
                              )}
                            </td>
                            <td className="px-5 py-3.5">
                              {renderStatusPill(tx.payment_status || tx.order_status)}
                            </td>
                            <td className="px-5 py-3.5 text-right">
                              {tx.payment_status === 'CAPTURED' && tx.transaction_id ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setRefundTarget(tx);
                                    setRefundAmountInr(
                                      String(Math.round((tx.amount_paise || 100000) / 100))
                                    );
                                    setRefundReason('');
                                  }}
                                >
                                  <RotateCcw className="w-3.5 h-3.5 mr-1" />
                                  Refund
                                </Button>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* TAB 4: RECONCILIATION */}
            {activeTab === 'reconciliation' && (
              <div className="space-y-4">
                <Card className="p-5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      {reconciliation?.healthy ? (
                        <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700">
                          <ShieldCheck className="w-6 h-6" />
                        </div>
                      ) : (
                        <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700">
                          <ShieldAlert className="w-6 h-6" />
                        </div>
                      )}
                      <div>
                        <h2 className="text-base font-bold text-slate-900">
                          {reconciliation?.healthy
                            ? 'All Payment & Entitlement Ledgers Healthy'
                            : `${reconciliation?.totalAnomalies} Reconciliation Anomalies Detected`}
                        </h2>
                        <p className="text-xs text-slate-500">
                          Generated: {fmtDateTime(reconciliation?.generatedAt)}
                        </p>
                      </div>
                    </div>
                  </div>
                </Card>

                <div className="space-y-2.5">
                  {(reconciliation?.anomalies || []).map((anom, idx) => (
                    <Card
                      key={`${anom.category}-${anom.recordId}-${idx}`}
                      className="p-4 border border-amber-200 bg-amber-50/40"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-200">
                              {anom.severity}
                            </span>
                            <span className="text-xs font-mono font-semibold text-amber-800">
                              {anom.category}
                            </span>
                          </div>
                          <p className="text-xs text-slate-700 mt-1.5">{anom.details}</p>
                        </div>
                        <span className="text-[11px] font-mono text-slate-500 shrink-0">
                          {anom.recordId}
                        </span>
                      </div>
                    </Card>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 5: AUDIT TRAIL */}
            {activeTab === 'audit' && (
              <Card className="p-0 overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/70 flex items-center gap-2">
                  <History className="w-4 h-4 text-[#0453cd]" />
                  <h2 className="text-sm font-bold text-slate-900">
                    Immutable Payment & Entitlement Audit Stream
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-700">
                    <thead className="bg-slate-50 text-slate-500 uppercase border-b border-slate-200 font-mono text-[10px] tracking-wider">
                      <tr>
                        <th className="px-5 py-3">Timestamp</th>
                        <th className="px-5 py-3">Action</th>
                        <th className="px-5 py-3">Actor</th>
                        <th className="px-5 py-3">Target User</th>
                        <th className="px-5 py-3">Metadata</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 bg-white">
                      {auditLogs.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-5 py-12 text-center text-slate-500">
                            No payment audit entries logged yet.
                          </td>
                        </tr>
                      ) : (
                        auditLogs.map((log) => (
                          <tr key={log.id} className="hover:bg-slate-50/80">
                            <td className="px-5 py-3 text-slate-500 font-mono whitespace-nowrap">
                              {fmtDateTime(log.created_at)}
                            </td>
                            <td className="px-5 py-3 font-mono font-semibold text-[#0453cd]">
                              {log.action}
                            </td>
                            <td className="px-5 py-3 font-medium text-slate-800">
                              {log.actor_name || log.actor_user_id || 'SYSTEM'}
                            </td>
                            <td className="px-5 py-3 text-slate-700">
                              {log.target_user_name || log.target_user_id || '—'}
                            </td>
                            <td className="px-5 py-3 font-mono text-[11px] text-slate-500 max-w-md truncate">
                              {log.metadata || '—'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </>
        )}

        {/* MODAL: GRANT COMPLIMENTARY ACCESS */}
        <Modal
          isOpen={grantModalOpen}
          onClose={() => setGrantModalOpen(false)}
          title="Grant Complimentary Subscription Access"
        >
          <div className="space-y-4 text-xs text-slate-700">
            <p className="text-slate-600 leading-relaxed">
              Grants explicitly tagged complimentary membership (<code className="px-1 py-0.5 bg-slate-100 rounded text-[#0453cd]">is_complimentary = 1</code>)
              without creating fake payment or revenue rows.
            </p>
            <div>
              <label className="block mb-1 font-semibold text-slate-800">User ID (Firebase UID)</label>
              <input
                value={grantUserId}
                onChange={(e) => setGrantUserId(e.target.value)}
                placeholder="Paste Student or Draughtsman user_id"
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0453cd]"
              />
            </div>
            <div>
              <label className="block mb-1 font-semibold text-slate-800">Duration (Days)</label>
              <input
                type="number"
                value={grantDays}
                onChange={(e) => setGrantDays(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#0453cd]"
              />
            </div>
            <div>
              <label className="block mb-1 font-semibold text-slate-800">Audit Justification Reason</label>
              <textarea
                value={grantReason}
                onChange={(e) => setGrantReason(e.target.value)}
                placeholder="e.g., Scholarship batch approval..."
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0453cd]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setGrantModalOpen(false)}>
                Cancel
              </Button>
              <Button disabled={actionBusy} onClick={handleGrantSubmit}>
                Confirm Grant
              </Button>
            </div>
          </div>
        </Modal>

        {/* MODAL: MANAGE ENTITLEMENT */}
        <Modal
          isOpen={!!manageTarget}
          onClose={() => setManageTarget(null)}
          title={`Manage Membership — ${manageTarget?.user_name || ''}`}
          maxWidth="2xl"
        >
          {manageTarget && (
            <div className="space-y-4 text-xs text-slate-700">
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 flex items-center justify-between">
                <div>
                  <p className="font-bold text-slate-900">{manageTarget.user_name}</p>
                  <p className="text-slate-500">
                    {manageTarget.role} • {manageTarget.identification_number || manageTarget.user_id}
                  </p>
                </div>
                {renderStatusPill(manageTarget.effective_status)}
              </div>

              {manageDetail && (
                <div className="p-3 bg-blue-50/70 rounded-lg border border-blue-200">
                  <p className="font-semibold text-[#0453cd] mb-1">
                    Current Server Entitlement Check: {manageDetail.entitlementCheck.reasonCode}
                  </p>
                  <p className="text-slate-600">
                    {manageDetail.entitlementCheck.message} ({manageDetail.transactions.length} payment tx recorded)
                  </p>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => setManageMode('EXTEND')}>
                  Extend Duration
                </Button>
                <Button size="sm" variant="outline" onClick={() => setManageMode('REVOKE')}>
                  Revoke Access
                </Button>
                <Button size="sm" variant="outline" onClick={() => setManageMode('REINSTATE')}>
                  Reinstate Access
                </Button>
              </div>

              {manageMode && (
                <div className="p-4 bg-slate-50 rounded-lg border border-blue-200 space-y-3">
                  <p className="font-bold text-slate-900">Action: {manageMode}</p>
                  {manageMode === 'EXTEND' && (
                    <div>
                      <label className="block mb-1 font-semibold text-slate-800">Days to extend (1–365)</label>
                      <input
                        type="number"
                        value={manageDays}
                        onChange={(e) => setManageDays(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#0453cd]"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block mb-1 font-semibold text-slate-800">Mandatory Audit Reason</label>
                    <input
                      value={manageReason}
                      onChange={(e) => setManageReason(e.target.value)}
                      placeholder="Explain reason for audit log..."
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0453cd]"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" size="sm" onClick={() => setManageMode(null)}>
                      Cancel
                    </Button>
                    <Button size="sm" disabled={actionBusy} onClick={handleManageSubmit}>
                      Execute {manageMode}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </Modal>

        {/* MODAL: REFUND TRANSACTION */}
        <Modal
          isOpen={!!refundTarget}
          onClose={() => setRefundTarget(null)}
          title="Issue Server-Verified Refund"
        >
          {refundTarget && (
            <div className="space-y-4 text-xs text-slate-700">
              <p className="text-slate-600 leading-relaxed">
                Initiates a real refund against Razorpay payment{' '}
                <code className="px-1 py-0.5 bg-slate-100 rounded text-[#0453cd] font-mono">
                  {refundTarget.provider_payment_id}
                </code>
                . Full refunds automatically revoke the linked subscription entitlement.
              </p>
              <div>
                <label className="block mb-1 font-semibold text-slate-800">Refund Amount (INR)</label>
                <input
                  type="number"
                  value={refundAmountInr}
                  onChange={(e) => setRefundAmountInr(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#0453cd]"
                />
              </div>
              <div>
                <label className="block mb-1 font-semibold text-slate-800">Refund Audit Reason</label>
                <textarea
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="Policy reason for refund..."
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0453cd]"
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setRefundTarget(null)}>
                  Cancel
                </Button>
                <Button disabled={actionBusy} onClick={handleRefundSubmit}>
                  Confirm Refund via Provider
                </Button>
              </div>
            </div>
          )}
        </Modal>
      </div>
    </AdminShell>
  );
}
