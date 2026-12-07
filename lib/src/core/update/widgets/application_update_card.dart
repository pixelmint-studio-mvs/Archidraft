import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../theme/app_colors.dart';
import '../../theme/app_spacing.dart';
import '../../theme/app_typography.dart';
import '../app_update_service.dart';
import 'live_update_dialog.dart';

class ApplicationUpdateCard extends ConsumerStatefulWidget {
  const ApplicationUpdateCard({super.key});

  @override
  ConsumerState<ApplicationUpdateCard> createState() =>
      _ApplicationUpdateCardState();
}

class _ApplicationUpdateCardState extends ConsumerState<ApplicationUpdateCard> {
  bool _isChecking = false;

  Future<void> _checkForUpdates() async {
    if (_isChecking) return;
    setState(() => _isChecking = true);
    try {
      final latest =
          await ref.read(appUpdateServiceProvider).fetchLatestRelease();
      ref.invalidate(appUpdateProvider);
      if (!mounted) return;
      if (latest.isUpdateAvailable) {
        await LiveUpdateDialog.show(context, latest);
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              latest.isElectronDesktop
                  ? 'You are running the latest ARCHI DRAFT Desktop v${latest.latestVersion} (${latest.publisher}).'
                  : (latest.isAndroidApp
                      ? 'You are running the latest ARCHI DRAFT Android v${latest.installedAndroidVersion ?? latest.latestVersion} (${latest.publisher}).'
                      : (latest.isAndroidPackage
                          ? 'Workspace is live & up to date • Latest Android App is v${latest.latestVersion} (${latest.publisher}).'
                          : 'Workspace is live & up to date • Latest Windows Desktop Setup is v${latest.latestVersion} (${latest.publisher}).')),
            ),
            backgroundColor: AppColors.secondary,
          ),
        );
      }
    } finally {
      if (mounted) {
        setState(() => _isChecking = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final release =
        ref.watch(appUpdateProvider).value ?? AppReleaseInfo.fallback();
    final hasUpdate = release.isUpdateAvailable;

    final statusColor =
        hasUpdate ? Colors.orange.shade800 : const Color(0xFF2E7D32);
    final statusBg =
        hasUpdate ? const Color(0xFFFFF3E0) : const Color(0xFFE8F5E9);
    final statusBorder =
        hasUpdate ? const Color(0xFFFFCC80) : const Color(0xFFA5D6A7);
    final statusLabel = hasUpdate
        ? 'UPDATE AVAILABLE • v${release.latestVersion}'
        : 'LIVE & UP TO DATE • v${release.latestVersion}';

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
            Wrap(
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: AppSpacing.md,
              runSpacing: AppSpacing.sm,
              children: [
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: AppColors.secondary.withValues(alpha: 0.1),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Icon(
                        (release.isAndroidApp || release.isAndroidPackage)
                            ? Icons.android_rounded
                            : Icons.desktop_windows_rounded,
                        color: AppColors.secondary,
                        size: 22,
                      ),
                    ),
                    const SizedBox(width: AppSpacing.md),
                    Flexible(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'APPLICATION & LIVE UPDATES — DRAUGHTSMAN STUDIO',
                            style: AppTypography.labelMono.copyWith(
                              fontWeight: FontWeight.bold,
                              color: AppColors.secondary,
                              letterSpacing: 0.5,
                            ),
                          ),
                          Text(
                            release.isElectronDesktop
                                ? 'Official Windows Desktop Edition (Installed: ${release.installedDesktopVersion != null ? 'v${release.installedDesktopVersion}' : 'Older version'}) • Publisher: ${release.publisher}'
                                : (release.isAndroidApp
                                    ? 'Official Android Edition (Installed: v${release.installedAndroidVersion ?? kBundledReleaseVersion}) • Publisher: ${release.publisher}'
                                    : (release.isAndroidPackage
                                        ? 'Live Web Workspace • Official Android App v${release.latestVersion} (${release.formattedSizeMb}) by ${release.publisher}'
                                        : 'Live Web Workspace • Official Windows Desktop v${release.latestVersion} (${release.formattedSizeMb}) by ${release.publisher}')),
                            style: AppTypography.bodySm.copyWith(
                              color: AppColors.onSurfaceVariant,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 5,
                  ),
                  decoration: BoxDecoration(
                    color: statusBg,
                    borderRadius: BorderRadius.circular(AppSpacing.radiusSm),
                    border: Border.all(color: statusBorder),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(
                        hasUpdate
                            ? Icons.system_update_alt_rounded
                            : Icons.verified_rounded,
                        size: 14,
                        color: statusColor,
                      ),
                      const SizedBox(width: 6),
                      Text(
                        statusLabel,
                        style: AppTypography.labelMono.copyWith(
                          fontSize: 10,
                          fontWeight: FontWeight.w700,
                          color: statusColor,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: AppSpacing.md),
            Wrap(
              spacing: AppSpacing.sm,
              runSpacing: AppSpacing.sm,
              children: [
                OutlinedButton.icon(
                  onPressed: _isChecking ? null : _checkForUpdates,
                  icon: _isChecking
                      ? const SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.sync_rounded, size: 16),
                  label: Text(
                    _isChecking ? 'Checking...' : 'Check for Live Updates',
                  ),
                ),
                if (hasUpdate)
                  FilledButton.icon(
                    style: FilledButton.styleFrom(
                      backgroundColor: AppColors.secondary,
                      foregroundColor: Colors.white,
                    ),
                    onPressed: () => LiveUpdateDialog.show(context, release),
                    icon: const Icon(Icons.system_update_alt_rounded, size: 16),
                    label: Text('Update App to v${release.latestVersion}'),
                  )
                else if (!release.isElectronDesktop && !release.isAndroidApp)
                  FilledButton.tonalIcon(
                    onPressed: () => LiveUpdateDialog.show(context, release),
                    icon: const Icon(Icons.download_rounded, size: 16),
                    label: Text(
                      release.isAndroidPackage
                          ? 'Download Android App v${release.latestVersion} (.apk)'
                          : 'Download Windows App v${release.latestVersion} (.exe)',
                    ),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
