import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/theme/app_typography.dart';
import '../../../shared/widgets/glass_card.dart';
import '../../../shared/widgets/hexagonal_monogram_3d_viewer.dart';
import '../../auth/providers/auth_providers.dart';
import '../domain/subscription_models.dart';
import '../providers/payment_providers.dart';

class AnnualMembershipScreen extends ConsumerWidget {
  const AnnualMembershipScreen({super.key});

  String _formatDate(DateTime? dt) {
    if (dt == null) return '—';
    final local = dt.toLocal();
    const months = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
    ];
    return '${local.day.toString().padLeft(2, '0')} ${months[local.month - 1]} ${local.year}';
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final profile = ref.watch(userProfileProvider).value;
    final subAsync = ref.watch(subscriptionStatusProvider);
    final catalog = ref.watch(planCatalogProvider).value;
    final flowState = ref.watch(paymentFlowControllerProvider);
    final theme = Theme.of(context);

    final roleUpper = (profile?.role ?? subAsync.value?.role ?? 'STUDENT').toUpperCase();
    final bool isFree = !isPaidAccessRole(roleUpper);
    final detail = subAsync.value;
    final bool portalPaymentOff = !isFree &&
        ((detail != null && !detail.paymentRequired) ||
            detail?.reasonCode == 'PORTAL_PAYMENT_DISABLED' ||
            (catalog != null && !catalog.isPaymentRequiredForRole(roleUpper)) ||
            (detail == null &&
                profile?.subscription != null &&
                profile!.subscription!.paymentRequired == false));
    final bool entitled = isFree ||
        portalPaymentOff ||
        (detail?.entitled ?? profile?.subscription?.entitled ?? false);
    final int configuredAmtInr = catalog != null
        ? catalog.configuredAmountInrForRole(roleUpper)
        : (detail?.amountInr ??
            profile?.subscription?.amountInr ??
            kAnnualAccessPriceInr);
    final String feeLabel = formatInrAmount(
      configuredAmtInr > 0 ? configuredAmtInr : kAnnualAccessPriceInr,
    );

    return Scaffold(
      backgroundColor: AppColors.surface,
      appBar: AppBar(
        backgroundColor: Colors.transparent,
        elevation: 0,
        leading: (profile != null &&
                entitled &&
                (GoRouter.maybeOf(context)?.canPop() ??
                    Navigator.of(context).canPop()))
            ? IconButton(
                icon: const Icon(Icons.arrow_back),
                onPressed: () {
                  final router = GoRouter.maybeOf(context);
                  if (router != null && router.canPop()) {
                    router.pop();
                  } else {
                    Navigator.of(context).maybePop();
                  }
                },
              )
            : null,
        title: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            const HexagonalMonogram3DViewer(
              width: 26,
              height: 26,
              autoRotate: true,
              rotationSpeed: '36deg',
            ),
            const SizedBox(width: 8),
            Flexible(
              child: Text(
                'Annual Membership',
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.titleMedium?.copyWith(
                  fontWeight: FontWeight.bold,
                ),
              ),
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Refresh status',
            icon: const Icon(Icons.refresh),
            onPressed: () {
              ref.invalidate(userProfileProvider);
              ref.invalidate(subscriptionStatusProvider);
            },
          ),
          TextButton.icon(
            onPressed: () async {
              await ref.read(authControllerProvider.notifier).signOut();
              if (context.mounted) context.go('/landing');
            },
            icon: const Icon(Icons.logout, size: 18),
            label: const Text('Sign Out'),
          ),
        ],
      ),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: EdgeInsets.all(
              MediaQuery.sizeOf(context).width < 480 ? 16.0 : AppSpacing.xl,
            ),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 680),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  GlassCard(
                    child: Padding(
                      padding: EdgeInsets.all(
                        MediaQuery.sizeOf(context).width < 480
                            ? 18.0
                            : AppSpacing.xl,
                      ),
                      child: subAsync.when(
                        loading: () => const Padding(
                          padding: EdgeInsets.all(32),
                          child: Center(child: CircularProgressIndicator()),
                        ),
                        error: (err, _) => Column(
                          children: [
                            const Icon(Icons.error_outline, color: AppColors.error, size: 42),
                            const SizedBox(height: 12),
                            Text('Unable to load membership details: $err'),
                            const SizedBox(height: 12),
                            FilledButton(
                              onPressed: () => ref.invalidate(subscriptionStatusProvider),
                              child: const Text('Retry'),
                            ),
                          ],
                        ),
                        data: (statusDetail) {
                          final bool effectivePortalOff = !isFree &&
                              ((statusDetail != null && !statusDetail.paymentRequired) ||
                                  statusDetail?.reasonCode == 'PORTAL_PAYMENT_DISABLED' ||
                                  (catalog != null && !catalog.isPaymentRequiredForRole(roleUpper)) ||
                                  (statusDetail == null &&
                                      profile?.subscription != null &&
                                      profile!.subscription!.paymentRequired == false));
                          if (isFree || effectivePortalOff) {
                            return Column(
                              children: [
                                const Icon(Icons.verified_outlined, color: Colors.green, size: 52),
                                const SizedBox(height: 12),
                                Text(
                                  effectivePortalOff
                                      ? 'Portal Payment Currently OFF — Free Access'
                                      : 'Complimentary Lifetime Access',
                                  textAlign: TextAlign.center,
                                  style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.bold),
                                ),
                                const SizedBox(height: 8),
                                Text(
                                  effectivePortalOff
                                      ? 'The administrator has turned off the $feeLabel annual membership requirement for the $roleUpper portal. Full portal access is currently free.'
                                      : 'Your $roleUpper account does not require an annual subscription.',
                                  textAlign: TextAlign.center,
                                ),
                                if (effectivePortalOff && profile != null) ...[
                                  const SizedBox(height: 20),
                                  SizedBox(
                                    width: double.infinity,
                                    child: OutlinedButton(
                                      onPressed: () {
                                        if (roleUpper == 'STUDENT') {
                                          context.go('/student/dashboard');
                                        } else {
                                          context.go('/draughtsman/studio');
                                        }
                                      },
                                      child: const Text('Return to Portal'),
                                    ),
                                  ),
                                ],
                              ],
                            );
                          }

                          final reason = statusDetail?.reasonCode ?? 'SUBSCRIPTION_REQUIRED';
                          final expires = statusDetail?.expiresAt ?? profile?.subscription?.expiresAt;
                          final starts = statusDetail?.startsAt ?? profile?.subscription?.startsAt;
                          final daysLeft = statusDetail?.daysRemaining ?? profile?.subscription?.daysRemaining ?? 0;

                          return Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Icon(
                                    entitled ? Icons.verified_user : Icons.lock_clock_outlined,
                                    color: entitled ? Colors.green : AppColors.error,
                                    size: 36,
                                  ),
                                  const SizedBox(width: 14),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          '${roleUpper == 'STUDENT' ? 'Student' : 'Draughtsman'} Annual Access',
                                          style: theme.textTheme.titleLarge?.copyWith(
                                            fontWeight: FontWeight.bold,
                                          ),
                                        ),
                                        const SizedBox(height: 4),
                                        Text(
                                          entitled
                                              ? 'Active membership — $daysLeft days remaining'
                                              : (statusDetail?.message.isNotEmpty == true
                                                  ? statusDetail!.message
                                                  : 'Active $feeLabel Annual Membership required to access portal resources.'),
                                          style: theme.textTheme.bodyMedium?.copyWith(
                                            color: entitled ? Colors.green.shade700 : AppColors.error,
                                            fontWeight: FontWeight.w500,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 20),
                              Container(
                                padding: const EdgeInsets.all(16),
                                decoration: BoxDecoration(
                                  color: AppColors.surfaceContainerLowest,
                                  borderRadius: BorderRadius.circular(12),
                                  border: Border.all(color: AppColors.outlineVariant),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'MEMBERSHIP TERMS & PRICING',
                                      style: AppTypography.labelMono.copyWith(
                                        fontWeight: FontWeight.bold,
                                        color: AppColors.primary,
                                      ),
                                    ),
                                    const SizedBox(height: 12),
                                    _DetailRow('Fee', '$feeLabel ($kAnnualAccessCurrency)'),
                                    _DetailRow('Access Duration', '$kAnnualAccessDurationDays days'),
                                    _DetailRow(
                                      'Renewal Model',
                                      'Manual annual renewal only (no automatic recurring charges)',
                                    ),
                                    _DetailRow('Current Status', reason),
                                    _DetailRow('Period Start', _formatDate(starts)),
                                    _DetailRow('Period Expiry (UTC)', _formatDate(expires)),
                                  ],
                                ),
                              ),
                              if (flowState.stageMessage != null) ...[
                                const SizedBox(height: 16),
                                LinearProgressIndicator(borderRadius: BorderRadius.circular(4)),
                                const SizedBox(height: 8),
                                Text(
                                  flowState.stageMessage!,
                                  style: theme.textTheme.bodySmall?.copyWith(
                                    color: AppColors.primary,
                                  ),
                                ),
                              ],
                              if (flowState.errorMessage != null) ...[
                                const SizedBox(height: 16),
                                Container(
                                  padding: const EdgeInsets.all(12),
                                  decoration: BoxDecoration(
                                    color: AppColors.error.withValues(alpha: 0.08),
                                    borderRadius: BorderRadius.circular(8),
                                    border: Border.all(color: AppColors.error.withValues(alpha: 0.4)),
                                  ),
                                  child: Row(
                                    children: [
                                      const Icon(Icons.error_outline, color: AppColors.error, size: 18),
                                      const SizedBox(width: 10),
                                      Expanded(
                                        child: Text(
                                          flowState.errorMessage!,
                                          style: theme.textTheme.bodySmall?.copyWith(color: AppColors.error),
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                              const SizedBox(height: 20),
                              SizedBox(
                                width: double.infinity,
                                child: FilledButton(
                                  onPressed: flowState.isBusy
                                      ? null
                                      : () async {
                                          final res = await ref
                                              .read(paymentFlowControllerProvider.notifier)
                                              .payAnnualRenewal(
                                                role: roleUpper,
                                                name: profile?.name,
                                                email: profile?.email,
                                                mobile: profile?.mobile,
                                              );
                                          if (res != null && res.verified && context.mounted) {
                                            ScaffoldMessenger.of(context).showSnackBar(
                                              const SnackBar(
                                                content: Text(
                                                  'Annual membership verified for +365 days!',
                                                ),
                                                backgroundColor: Colors.green,
                                              ),
                                            );
                                            if (roleUpper == 'STUDENT') {
                                              context.go('/student/dashboard');
                                            } else {
                                              context.go('/draughtsman/studio');
                                            }
                                          }
                                        },
                                  style: FilledButton.styleFrom(
                                    minimumSize: const Size(double.infinity, 52),
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 16,
                                      vertical: 16,
                                    ),
                                  ),
                                  child: Row(
                                    mainAxisAlignment: MainAxisAlignment.center,
                                    children: [
                                      const Icon(
                                        Icons.lock_open_rounded,
                                        size: 18,
                                      ),
                                      const SizedBox(width: 8),
                                      Flexible(
                                        child: Text(
                                          entitled
                                              ? 'RENEW EARLY FOR +365 DAYS ($feeLabel)'
                                              : 'PAY $feeLabel & ACTIVATE 365-DAY ACCESS',
                                          textAlign: TextAlign.center,
                                          maxLines: 2,
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                              if (entitled) ...[
                                const SizedBox(height: 12),
                                SizedBox(
                                  width: double.infinity,
                                  child: OutlinedButton(
                                    onPressed: () {
                                      if (roleUpper == 'STUDENT') {
                                        context.go('/student/dashboard');
                                      } else {
                                        context.go('/draughtsman/studio');
                                      }
                                    },
                                    child: const Text('Return to Portal'),
                                  ),
                                ),
                              ],
                              if ((statusDetail?.paymentHistory ?? const []).isNotEmpty) ...[
                                const SizedBox(height: 24),
                                Text(
                                  'RECENT PAYMENTS',
                                  style: AppTypography.labelMono.copyWith(
                                    fontWeight: FontWeight.bold,
                                    color: AppColors.outline,
                                  ),
                                ),
                                const SizedBox(height: 8),
                                ...statusDetail!.paymentHistory.take(5).map(
                                      (tx) => ListTile(
                                        contentPadding: EdgeInsets.zero,
                                        leading: Icon(
                                          tx.paymentStatus == 'CAPTURED'
                                              ? Icons.check_circle_outline
                                              : Icons.receipt_long_outlined,
                                          color: tx.paymentStatus == 'CAPTURED'
                                              ? Colors.green
                                              : AppColors.outline,
                                        ),
                                        title: Text(
                                          '₹${(tx.amountPaise / 100).round()} ${tx.currency} — ${tx.paymentStatus}',
                                          style: const TextStyle(fontWeight: FontWeight.w600),
                                        ),
                                        subtitle: Text(
                                          '${tx.providerPaymentId ?? tx.providerOrderId ?? tx.id} • ${_formatDate(tx.capturedAt ?? tx.createdAt)}',
                                          style: theme.textTheme.bodySmall,
                                        ),
                                      ),
                                    ),
                              ],
                            ],
                          );
                        },
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _DetailRow extends StatelessWidget {
  final String label;
  final String value;
  const _DetailRow(this.label, this.value);

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 140,
            child: Text(
              label,
              style: AppTypography.bodySm.copyWith(color: AppColors.outline),
            ),
          ),
          Expanded(
            child: Text(
              value,
              style: AppTypography.bodySm.copyWith(fontWeight: FontWeight.w600),
            ),
          ),
        ],
      ),
    );
  }
}
