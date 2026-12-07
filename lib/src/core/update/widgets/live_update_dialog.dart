import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../theme/app_colors.dart';
import '../../theme/app_spacing.dart';
import '../../theme/app_typography.dart';
import '../app_update_service.dart';

class LiveUpdateDialog extends ConsumerStatefulWidget {
  final AppReleaseInfo release;

  const LiveUpdateDialog({super.key, required this.release});

  static Future<void> show(BuildContext context, AppReleaseInfo release) {
    return showDialog<void>(
      context: context,
      barrierDismissible: true,
      builder: (ctx) => LiveUpdateDialog(release: release),
    );
  }

  @override
  ConsumerState<LiveUpdateDialog> createState() => _LiveUpdateDialogState();
}

class _LiveUpdateDialogState extends ConsumerState<LiveUpdateDialog> {
  bool _isDownloading = false;
  bool _downloadComplete = false;
  int _receivedBytes = 0;
  int _totalBytes = 0;
  String? _statusNote;

  Future<void> _startInAppUpdate() async {
    if (_isDownloading) return;
    if (widget.release.isAndroidApp || widget.release.isAndroidPackage) {
      setState(() {
        _isDownloading = true;
        _downloadComplete = false;
        _statusNote = null;
      });
      final launched = await _openDirectInstallerLink();
      if (!mounted) return;
      setState(() {
        _isDownloading = false;
        _downloadComplete = launched;
        _statusNote = launched
            ? 'Download started (${widget.release.downloadFilename}). Open the .apk from your Android Downloads or notifications to install.'
            : 'Unable to start automatic download. Please click "Direct Browser Link" below.';
      });
      return;
    }

    setState(() {
      _isDownloading = true;
      _downloadComplete = false;
      _receivedBytes = 0;
      _totalBytes = widget.release.sizeBytes;
      _statusNote = null;
    });

    final service = ref.read(appUpdateServiceProvider);
    final savedInApp = await service.downloadInstallerInApp(
      release: widget.release,
      onProgress: (received, total) {
        if (!mounted) return;
        setState(() {
          _receivedBytes = received;
          _totalBytes = total > 0 ? total : widget.release.sizeBytes;
        });
      },
    );

    if (!mounted) return;

    if (savedInApp) {
      setState(() {
        _isDownloading = false;
        _downloadComplete = true;
        _statusNote =
            '${widget.release.downloadFilename} saved! Run the downloaded installer (press Ctrl+J in the desktop app to open Downloads) to complete the update.';
      });
      return;
    }

    // Automatic fallback to external browser / OS download handler
    final launched = await _openDirectInstallerLink();
    if (!mounted) return;
    setState(() {
      _isDownloading = false;
      _downloadComplete = launched;
      _statusNote = launched
          ? 'Download started in your system browser (${widget.release.downloadFilename}). Once finished, open the .exe to update in place.'
          : 'Unable to start automatic download. Please click "Open Direct Download Link" below.';
    });
  }

  Future<bool> _openDirectInstallerLink() async {
    try {
      final uri = Uri.parse(widget.release.downloadUrl);
      return await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {
      return false;
    }
  }

  String _formatMb(int bytes) {
    return (bytes / (1024 * 1024)).toStringAsFixed(1);
  }

  @override
  Widget build(BuildContext context) {
    final release = widget.release;
    final isUpgrade = (release.isElectronDesktop || release.isAndroidApp) &&
        release.isUpdateAvailable;
    final isAndroid = release.isAndroidPackage || release.isAndroidApp;
    final installedVersion = release.isAndroidApp
        ? release.installedAndroidVersion
        : release.installedDesktopVersion;
    final progress = _totalBytes > 0
        ? (_receivedBytes / _totalBytes).clamp(0.0, 1.0)
        : null;

    return Dialog(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 540),
        child: Padding(
          padding: const EdgeInsets.all(AppSpacing.xl),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: AppColors.secondary.withValues(alpha: 0.12),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: const Icon(
                        Icons.system_update_alt_rounded,
                        color: AppColors.secondary,
                        size: 24,
                      ),
                    ),
                    const SizedBox(width: AppSpacing.md),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            isUpgrade
                                ? 'Live App Update — ARCHI DRAFT v${release.latestVersion}'
                                : (isAndroid
                                    ? 'Download ARCHI DRAFT v${release.latestVersion} for Android'
                                    : 'Download ARCHI DRAFT v${release.latestVersion} for Windows'),
                            style: AppTypography.headlineSmMobile.copyWith(
                              fontWeight: FontWeight.w700,
                              color: AppColors.primary,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            'Official Publisher: ${release.publisher} • ${isAndroid ? 'Android (APK)' : 'Windows 10/11 (x64)'}',
                            style: AppTypography.labelMonoSm.copyWith(
                              color: AppColors.secondary,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.close),
                      onPressed: _isDownloading
                          ? null
                          : () => Navigator.of(context).pop(),
                    ),
                  ],
                ),
                const SizedBox(height: AppSpacing.lg),
                Container(
                  padding: const EdgeInsets.all(AppSpacing.md),
                  decoration: BoxDecoration(
                    color: AppColors.surfaceContainerLowest,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(
                      color: AppColors.outlineVariant.withValues(alpha: 0.6),
                    ),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Wrap(
                        spacing: 16,
                        runSpacing: 8,
                        children: [
                          if (installedVersion != null)
                            _InfoPill(
                              label: 'INSTALLED',
                              value: 'v$installedVersion',
                            ),
                          _InfoPill(
                            label: 'LATEST RELEASE',
                            value: 'v${release.latestVersion}',
                            highlight: true,
                          ),
                          _InfoPill(
                            label: 'PACKAGE SIZE',
                            value: release.formattedSizeMb,
                          ),
                          _InfoPill(
                            label: 'PUBLISHER',
                            value: release.publisher,
                          ),
                        ],
                      ),
                      const Divider(height: 20),
                      Text(
                        'What is included in v${release.latestVersion}:',
                        style: AppTypography.buttonText.copyWith(
                          fontWeight: FontWeight.w700,
                          color: AppColors.primary,
                        ),
                      ),
                      const SizedBox(height: 6),
                      const _BulletLine(
                        'Fixed Settings, Profile, and Legal & Privacy Center navigation so pages open reliably without returning to Home.',
                      ),
                      const _BulletLine(
                        'Built-in Live App Update checker and direct in-app installer downloader.',
                      ),
                      const _BulletLine(
                        'Standardized official publisher attribution to Draughtsman Studio across all desktop & legal surfaces.',
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.md),
                Container(
                  padding: const EdgeInsets.all(AppSpacing.md),
                  decoration: BoxDecoration(
                    color: const Color(0xFFF0F7FF),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: const Color(0xFFBFDBFE)),
                  ),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Icon(
                        Icons.verified_user_outlined,
                        size: 18,
                        color: AppColors.secondary,
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          isAndroid
                              ? 'Android Install Tip: Tap the downloaded .apk in your notifications or Files app. If prompted by Android, allow "Install unknown apps" for your browser or file manager.'
                              : 'Windows First-Run Tip: Per-user setup installs cleanly without Administrator rights. If Windows SmartScreen shows "Windows protected your PC", click "More info" -> "Run anyway".',
                          style: AppTypography.bodySm.copyWith(
                            color: AppColors.primary,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                if (_isDownloading) ...[
                  const SizedBox(height: AppSpacing.lg),
                  LinearProgressIndicator(
                    value: progress,
                    minHeight: 8,
                    borderRadius: BorderRadius.circular(4),
                    color: AppColors.secondary,
                    backgroundColor:
                        AppColors.secondary.withValues(alpha: 0.15),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    progress != null
                        ? 'Downloading ${release.downloadFilename}... ${(progress * 100).toStringAsFixed(0)}% (${_formatMb(_receivedBytes)} MB / ${_formatMb(_totalBytes)} MB)'
                        : 'Downloading ${release.downloadFilename}...',
                    style: AppTypography.labelMonoSm.copyWith(
                      color: AppColors.secondary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
                if (_statusNote != null) ...[
                  const SizedBox(height: AppSpacing.md),
                  Container(
                    padding: const EdgeInsets.all(AppSpacing.md),
                    decoration: BoxDecoration(
                      color: _downloadComplete
                          ? const Color(0xFFE8F5E9)
                          : AppColors.error.withValues(alpha: 0.08),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(
                        color: _downloadComplete
                            ? const Color(0xFFA5D6A7)
                            : AppColors.error.withValues(alpha: 0.3),
                      ),
                    ),
                    child: Text(
                      _statusNote!,
                      style: AppTypography.bodySm.copyWith(
                        color: _downloadComplete
                            ? const Color(0xFF1B5E20)
                            : AppColors.error,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ],
                const SizedBox(height: AppSpacing.xl),
                Wrap(
                  alignment: WrapAlignment.end,
                  spacing: AppSpacing.sm,
                  runSpacing: AppSpacing.sm,
                  children: [
                    TextButton.icon(
                      onPressed: _openDirectInstallerLink,
                      icon: const Icon(Icons.open_in_new_rounded, size: 16),
                      label: const Text('Direct Browser Link'),
                    ),
                    FilledButton.icon(
                      style: FilledButton.styleFrom(
                        backgroundColor: AppColors.secondary,
                        foregroundColor: Colors.white,
                      ),
                      onPressed: _isDownloading ? null : _startInAppUpdate,
                      icon: Icon(
                        _downloadComplete
                            ? Icons.check_circle_outline_rounded
                            : Icons.download_rounded,
                        size: 18,
                      ),
                      label: Text(
                        _isDownloading
                            ? 'Downloading Update...'
                            : (_downloadComplete
                                ? 'Download Again'
                                : (isUpgrade
                                    ? 'Update Now (v${release.latestVersion})'
                                    : (isAndroid
                                        ? 'Download Android APK (.apk)'
                                        : 'Download Installer (.exe)'))),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _InfoPill extends StatelessWidget {
  final String label;
  final String value;
  final bool highlight;

  const _InfoPill({
    required this.label,
    required this.value,
    this.highlight = false,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          label,
          style: AppTypography.labelMonoSm.copyWith(
            fontSize: 9,
            color: AppColors.outline,
          ),
        ),
        const SizedBox(height: 2),
        Text(
          value,
          style: AppTypography.bodySm.copyWith(
            fontWeight: FontWeight.w700,
            color: highlight ? AppColors.secondary : AppColors.primary,
          ),
        ),
      ],
    );
  }
}

class _BulletLine extends StatelessWidget {
  final String text;
  const _BulletLine(this.text);

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Padding(
            padding: EdgeInsets.only(top: 4, right: 6),
            child: Icon(
              Icons.check_circle_rounded,
              size: 13,
              color: Color(0xFF2E7D32),
            ),
          ),
          Expanded(
            child: Text(
              text,
              style: AppTypography.bodySm.copyWith(
                color: AppColors.onSurfaceVariant,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
