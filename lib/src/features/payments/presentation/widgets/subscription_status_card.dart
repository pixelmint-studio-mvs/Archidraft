import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../../core/theme/app_typography.dart';
import '../../../auth/domain/user_profile.dart';
import '../../domain/subscription_models.dart';
import '../../providers/payment_providers.dart';

class SubscriptionStatusCard extends ConsumerWidget {
  final UserProfile profile;
  const SubscriptionStatusCard({super.key, required this.profile});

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
    final roleUpper = profile.role.toUpperCase();
    final isPaidRole = isPaidAccessRole(roleUpper);
    final summary = profile.subscription;
    final statusAsync = isPaidRole ? ref.watch(subscriptionStatusProvider) : null;
    final catalog = isPaidRole ? ref.watch(planCatalogProvider).value : null;
    final detail = statusAsync?.value;

    final bool isPortalPaymentOff = isPaidRole &&
        ((detail != null && !detail.paymentRequired) ||
            detail?.reasonCode == 'PORTAL_PAYMENT_DISABLED' ||
            (catalog != null && !catalog.isPaymentRequiredForRole(roleUpper)) ||
            (detail == null &&
                summary != null &&
                !summary.paymentRequired));
    final bool entitled = !isPaidRole ||
        isPortalPaymentOff ||
        (detail?.entitled ?? summary?.entitled ?? true);
    final int configuredAmtInr = catalog != null
        ? catalog.configuredAmountInrForRole(roleUpper)
        : (detail?.amountInr ??
            summary?.amountInr ??
            kAnnualAccessPriceInr);
    final String feeLabel = formatInrAmount(
      configuredAmtInr > 0 ? configuredAmtInr : kAnnualAccessPriceInr,
    );
    final String status = !isPaidRole
        ? 'FREE'
        : isPortalPaymentOff
            ? 'WAIVED'
            : (detail != null
                ? (detail.entitled ? 'ACTIVE' : detail.reasonCode)
                : (summary?.status ?? 'ACTIVE'));
    final DateTime? startsAt = detail?.startsAt ?? summary?.startsAt;
    final DateTime? expiresAt = detail?.expiresAt ?? summary?.expiresAt;
    final int? daysRemaining = detail?.daysRemaining ?? summary?.daysRemaining;

    final Color badgeColor;
    final String badgeText;
    if (!isPaidRole) {
      badgeColor = Colors.green;
      badgeText = 'FREE LIFETIME ACCESS';
    } else if (isPortalPaymentOff) {
      badgeColor = Colors.green;
      badgeText = 'PAYMENT OFF • FREE ACCESS';
    } else if (entitled && (daysRemaining ?? 365) <= 30) {
      badgeColor = Colors.orange;
      badgeText = 'EXPIRING SOON ($daysRemaining DAYS LEFT)';
    } else if (entitled) {
      badgeColor = Colors.green;
      badgeText = 'ACTIVE ANNUAL ACCESS';
    } else if (status == 'SUBSCRIPTION_REVOKED' || status == 'REVOKED') {
      badgeColor = AppColors.error;
      badgeText = 'ACCESS REVOKED';
    } else if (status == 'SUBSCRIPTION_REFUNDED' || status == 'REFUNDED') {
      badgeColor = AppColors.error;
      badgeText = 'REFUNDED / INACTIVE';
    } else {
      badgeColor = AppColors.error;
      badgeText = 'RENEWAL REQUIRED';
    }

    return Card(
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(color: AppColors.outlineVariant.withValues(alpha: 0.6)),
      ),
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.lg),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: AppColors.primary.withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: const Icon(
                    Icons.workspace_premium_outlined,
                    color: AppColors.primary,
                    size: 22,
                  ),
                ),
                const SizedBox(width: AppSpacing.md),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Wrap(
                        spacing: 8,
                        runSpacing: 6,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Text(
                            'ANNUAL MEMBERSHIP & ACCESS',
                            style: AppTypography.labelMono.copyWith(
                              fontWeight: FontWeight.bold,
                              color: AppColors.primary,
                              letterSpacing: 0.5,
                            ),
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 4,
                            ),
                            decoration: BoxDecoration(
                              color: badgeColor.withValues(alpha: 0.12),
                              borderRadius: BorderRadius.circular(20),
                              border: Border.all(
                                color: badgeColor.withValues(alpha: 0.4),
                              ),
                            ),
                            child: Text(
                              badgeText,
                              style: AppTypography.labelMono.copyWith(
                                fontSize: 10,
                                fontWeight: FontWeight.bold,
                                color: badgeColor,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 4),
                      Text(
                        !isPaidRole
                            ? 'Engineer / Studio role includes permanent complimentary platform access.'
                            : isPortalPaymentOff
                                ? '${roleUpper == 'STUDENT' ? 'Student' : 'Draughtsman'} portal payment is currently switched OFF by admin — free access enabled.'
                                : '${roleUpper == 'STUDENT' ? 'Student' : 'Draughtsman'} Annual Access — $feeLabel / $kAnnualAccessDurationDays days (manual renewal)',
                        style: AppTypography.bodySm.copyWith(
                          color: AppColors.onSurfaceVariant,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            if (isPaidRole && !isPortalPaymentOff) ...[
              const Divider(height: 24),
              Wrap(
                spacing: 24,
                runSpacing: 12,
                children: [
                  _MetricItem(label: 'STARTED', value: _formatDate(startsAt)),
                  _MetricItem(label: 'EXPIRES (UTC)', value: _formatDate(expiresAt)),
                  _MetricItem(
                    label: 'DAYS REMAINING',
                    value: daysRemaining != null ? '$daysRemaining days' : '—',
                  ),
                  _MetricItem(label: 'BILLING MODE', value: 'Manual Annual ($feeLabel)'),
                ],
              ),
              const SizedBox(height: 16),
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  onPressed: () => context.push('/subscription'),
                  style: FilledButton.styleFrom(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 14,
                    ),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      const Icon(Icons.payment, size: 18),
                      const SizedBox(width: 8),
                      Flexible(
                        child: Text(
                          entitled
                              ? 'Manage / Renew Early ($feeLabel)'
                              : 'Activate Annual Access ($feeLabel)',
                          textAlign: TextAlign.center,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _MetricItem extends StatelessWidget {
  final String label;
  final String value;
  const _MetricItem({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: AppTypography.labelMono.copyWith(
            fontSize: 10,
            color: AppColors.outline,
          ),
        ),
        const SizedBox(height: 2),
        Text(
          value,
          style: AppTypography.bodyMd.copyWith(fontWeight: FontWeight.w600),
        ),
      ],
    );
  }
}
