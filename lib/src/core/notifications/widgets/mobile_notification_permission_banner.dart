import 'package:flutter/material.dart';
import '../../theme/app_colors.dart';
import '../../theme/app_spacing.dart';
import '../../theme/app_typography.dart';
import '../mobile_notification_service.dart';

class MobileNotificationPermissionBanner extends StatefulWidget {
  final bool isPendingRegistration;

  const MobileNotificationPermissionBanner({
    super.key,
    this.isPendingRegistration = false,
  });

  @override
  State<MobileNotificationPermissionBanner> createState() =>
      _MobileNotificationPermissionBannerState();
}

class _MobileNotificationPermissionBannerState
    extends State<MobileNotificationPermissionBanner>
    with WidgetsBindingObserver {
  bool? _permissionGranted;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    if (MobileNotificationService.instance.isAndroidRuntime) {
      WidgetsBinding.instance.addObserver(this);
      _refreshStatus();
    }
  }

  @override
  void dispose() {
    if (MobileNotificationService.instance.isAndroidRuntime) {
      WidgetsBinding.instance.removeObserver(this);
    }
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _refreshStatus();
    }
  }

  Future<void> _refreshStatus() async {
    final granted =
        await MobileNotificationService.instance.isPermissionGranted();
    if (mounted) {
      setState(() => _permissionGranted = granted);
    }
  }

  Future<void> _handleEnable() async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final granted =
          await MobileNotificationService.instance.requestPermission();
      if (!granted) {
        await MobileNotificationService.instance.openNotificationSettings();
      }
      await _refreshStatus();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _handleTestAlert() async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final ok = await MobileNotificationService.instance.sendTestAlert();
      if (!mounted) return;
      await _refreshStatus();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            ok
                ? 'Test notification sent to your phone status bar.'
                : 'Please allow notifications in Android Settings first.',
          ),
        ),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!MobileNotificationService.instance.isAndroidRuntime ||
        _permissionGranted == null) {
      return const SizedBox.shrink();
    }

    if (_permissionGranted == false) {
      return Container(
        margin: const EdgeInsets.only(bottom: AppSpacing.md),
        padding: const EdgeInsets.all(AppSpacing.md),
        decoration: BoxDecoration(
          color: const Color(0xFFFFF8E1),
          borderRadius: BorderRadius.circular(AppSpacing.radiusMd),
          border: Border.all(color: Colors.amber.shade700),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Icon(
                  Icons.notifications_active_outlined,
                  color: Colors.amber.shade900,
                  size: 20,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Enable Phone Notifications',
                    style: AppTypography.bodyMd.copyWith(
                      fontWeight: FontWeight.w700,
                      color: Colors.amber.shade900,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              widget.isPendingRegistration
                  ? 'Allow phone notifications so Archi Draft alerts your device immediately when Studio Admin approves your registration — even if you close the app.'
                  : 'Allow phone notifications to receive instant alerts for drawing approvals, project assignments, and admin updates even when the app is closed.',
              style: AppTypography.bodySm.copyWith(
                color: AppColors.onSurface,
              ),
            ),
            const SizedBox(height: 10),
            FilledButton(
              onPressed: _busy ? null : _handleEnable,
              style: FilledButton.styleFrom(
                backgroundColor: AppColors.primaryContainer,
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 12,
                ),
              ),
              child: const Text(
                'ALLOW PHONE NOTIFICATIONS',
                textAlign: TextAlign.center,
              ),
            ),
          ],
        ),
      );
    }

    return Container(
      margin: const EdgeInsets.only(bottom: AppSpacing.md),
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.md,
        vertical: 10,
      ),
      decoration: BoxDecoration(
        color: Colors.green.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(AppSpacing.radiusMd),
        border: Border.all(color: Colors.green.withValues(alpha: 0.35)),
      ),
      child: Row(
        children: [
          Icon(
            Icons.notifications_active_rounded,
            size: 18,
            color: Colors.green.shade800,
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              widget.isPendingRegistration
                  ? 'Phone alerts active — we will notify your device as soon as Admin approves your registration, even if you close the app.'
                  : 'Phone alerts active • Background notifications enabled on this device.',
              style: AppTypography.bodySm.copyWith(
                color: Colors.green.shade900,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          if (!widget.isPendingRegistration) ...[
            const SizedBox(width: 8),
            TextButton(
              onPressed: _busy ? null : _handleTestAlert,
              style: TextButton.styleFrom(
                visualDensity: VisualDensity.compact,
                foregroundColor: AppColors.primary,
              ),
              child: const Text('Test Alert'),
            ),
          ],
        ],
      ),
    );
  }
}
