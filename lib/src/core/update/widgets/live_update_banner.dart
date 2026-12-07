import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../theme/app_spacing.dart';
import '../../theme/app_typography.dart';
import '../app_update_service.dart';
import 'live_update_dialog.dart';

/// Live in-app banner displayed automatically inside older Windows desktop `.exe`
/// shells whenever a newer release is available on the server.
class LiveUpdateBanner extends ConsumerWidget {
  const LiveUpdateBanner({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final dismissed = ref.watch(appUpdateBannerDismissedProvider);
    if (dismissed) return const SizedBox.shrink();

    final updateAsync = ref.watch(appUpdateProvider);
    final release = updateAsync.value;
    if (release == null || !release.isUpdateAvailable) {
      return const SizedBox.shrink();
    }

    return Material(
      color: const Color(0xFF0D1C32),
      child: SafeArea(
        bottom: false,
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.lg,
            vertical: 10,
          ),
          decoration: const BoxDecoration(
            border: Border(
              bottom: BorderSide(color: Color(0xFF1E3A5F), width: 1),
            ),
          ),
          child: Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 12,
            runSpacing: 8,
            children: [
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 3,
                    ),
                    decoration: BoxDecoration(
                      color: const Color(0xFF0284C7),
                      borderRadius: BorderRadius.circular(4),
                    ),
                    child: Text(
                      'LIVE UPDATE',
                      style: AppTypography.labelMonoSm.copyWith(
                        color: Colors.white,
                        fontSize: 10,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Flexible(
                    child: Text(
                      'ARCHI DRAFT v${release.latestVersion} is available '
                      '(installed: v${release.isAndroidApp ? (release.installedAndroidVersion ?? kBundledReleaseVersion) : (release.installedDesktopVersion ?? "1.0.0")}) — '
                      '${release.isAndroidApp ? "Download the latest official APK to update." : "Update directly inside the app for the latest fixes."}',
                      style: AppTypography.bodySm.copyWith(
                        color: Colors.white,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
                ],
              ),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  FilledButton.icon(
                    style: FilledButton.styleFrom(
                      backgroundColor: const Color(0xFF38BDF8),
                      foregroundColor: const Color(0xFF07111E),
                      visualDensity: VisualDensity.compact,
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 8,
                      ),
                    ),
                    onPressed: () => LiveUpdateDialog.show(context, release),
                    icon: const Icon(Icons.system_update_alt_rounded, size: 16),
                    label: Text(
                      'Update Now',
                      style: AppTypography.labelMonoSm.copyWith(
                        color: const Color(0xFF07111E),
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  const SizedBox(width: 4),
                  IconButton(
                    visualDensity: VisualDensity.compact,
                    icon: const Icon(
                      Icons.close_rounded,
                      size: 18,
                      color: Color(0xFF94A3B8),
                    ),
                    tooltip: 'Dismiss for this session',
                    onPressed: () => ref
                        .read(appUpdateBannerDismissedProvider.notifier)
                        .dismiss(),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
