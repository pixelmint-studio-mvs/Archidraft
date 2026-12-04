import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';

/// Launches an external verification or LinkedIn URL cleanly across Web, Desktop, and Mobile.
Future<void> launchExternalCertificateLink(
  BuildContext context, {
  required String url,
  String? copiedNotice,
}) async {
  await Clipboard.setData(ClipboardData(text: url));
  final uri = Uri.tryParse(url);
  var launched = false;
  if (uri != null) {
    try {
      launched = await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {
      launched = false;
    }
  }
  if (!context.mounted) return;
  ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(
      content: Text(
        launched
            ? (copiedNotice ?? 'Opened link and copied URL to clipboard')
            : 'Link copied to clipboard: $url',
      ),
    ),
  );
}

/// Reusable LinkedIn + Verify on Website action buttons for student & public certificates.
class CertificateExternalActions extends StatelessWidget {
  final String verifyUrl;
  final String linkedInUrl;
  final VoidCallback? onVerifyInApp;

  const CertificateExternalActions({
    super.key,
    required this.verifyUrl,
    required this.linkedInUrl,
    this.onVerifyInApp,
  });

  @override
  Widget build(BuildContext context) {
    return Wrap(
      spacing: AppSpacing.sm,
      runSpacing: AppSpacing.sm,
      children: [
        if (onVerifyInApp != null)
          OutlinedButton.icon(
            onPressed: onVerifyInApp,
            style: OutlinedButton.styleFrom(
              foregroundColor: AppColors.primary,
              side: BorderSide(color: AppColors.primary.withValues(alpha: 0.45)),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(AppSpacing.radiusMd),
              ),
            ),
            icon: const Icon(Icons.qr_code, size: 16),
            label: const Text('Verify in App'),
          ),
        OutlinedButton.icon(
          onPressed: () => launchExternalCertificateLink(
            context,
            url: verifyUrl,
            copiedNotice: 'Opened draughtsmanstudio.com/verify and copied link',
          ),
          style: OutlinedButton.styleFrom(
            foregroundColor: AppColors.primary,
            side: BorderSide(color: AppColors.primary.withValues(alpha: 0.55)),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(AppSpacing.radiusMd),
            ),
          ),
          icon: const Icon(Icons.open_in_new, size: 16),
          label: const Text('Verify on Website'),
        ),
        ElevatedButton.icon(
          onPressed: () => launchExternalCertificateLink(
            context,
            url: linkedInUrl,
            copiedNotice: 'Opened LinkedIn certification form and copied verify link',
          ),
          style: ElevatedButton.styleFrom(
            backgroundColor: const Color(0xFF0A66C2),
            foregroundColor: Colors.white,
            elevation: 0,
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(AppSpacing.radiusMd),
            ),
          ),
          icon: const Icon(Icons.work_outline_rounded, size: 16),
          label: const Text('Add to LinkedIn'),
        ),
      ],
    );
  }
}
