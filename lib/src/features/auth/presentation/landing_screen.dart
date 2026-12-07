import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/theme/app_typography.dart';
import '../../../core/update/app_update_service.dart';
import '../../../core/update/widgets/live_update_banner.dart';
import '../../../core/update/widgets/live_update_dialog.dart';
import '../../../shared/widgets/blueprint_background.dart';
import '../../../shared/widgets/draughtsman_brand_signature.dart';
import '../../../shared/widgets/hexagonal_monogram_3d_viewer.dart';

/// Landing / Welcome screen.
///
/// Faithfully reproduces:
/// - REFERENCE DESIGN/stitch_draughtsman_studio_os/stitch_draughtsman_studio_os/landing_experience/code.html
/// - REFERENCE DESIGN/stitch_draughtsman_studio_os/stitch_draughtsman_studio_os/landing_experience_linked/code.html
class LandingScreen extends StatefulWidget {
  const LandingScreen({super.key});

  @override
  State<LandingScreen> createState() => _LandingScreenState();
}

class _LandingScreenState extends State<LandingScreen>
    with TickerProviderStateMixin {
  late final AnimationController _fadeController;
  late final Animation<double> _fadeAnimation;
  late final Animation<Offset> _slideAnimation;

  @override
  void initState() {
    super.initState();
    _fadeController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 700),
    );
    _fadeAnimation = CurvedAnimation(
      parent: _fadeController,
      curve: Curves.easeOut,
    );
    _slideAnimation = Tween<Offset>(
      begin: const Offset(0, 0.04),
      end: Offset.zero,
    ).animate(CurvedAnimation(parent: _fadeController, curve: Curves.easeOut));

    _fadeController.forward();
  }

  @override
  void dispose() {
    _fadeController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final isDesktop = MediaQuery.of(context).size.width >= 768;

    return Scaffold(
      backgroundColor: AppColors.background,
      body: BlueprintBackground(
        child: SafeArea(
          child: Column(
            children: [
              const LiveUpdateBanner(),
              Expanded(
                child: Stack(
                  children: [
              // ── Atmospheric Architectural Construction Lines ──
              Positioned.fill(
                child: CustomPaint(
                  painter: _ConstructionLinesPainter(),
                ),
              ),

              // ── Scrollable main content (max-w-lg / 512px) ──
              SingleChildScrollView(
                padding: EdgeInsets.symmetric(
                  horizontal: isDesktop
                      ? AppSpacing.marginDesktop
                      : AppSpacing.marginMobile,
                  vertical: 32,
                ),
                child: Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 512),
                    child: FadeTransition(
                      opacity: _fadeAnimation,
                      child: SlideTransition(
                        position: _slideAnimation,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            const SizedBox(height: 16),

                            // ── Hero: Logo Glass Panel (max-w-[280px]) ──
                            const _LogoPanel(),

                            const SizedBox(height: 32),

                            // ── Headline: Precision. Design. Delivery. ──
                            Text(
                              'Precision.\nDesign.\nDelivery.',
                              style: AppTypography.headlineDisplay.copyWith(
                                color: AppColors.primary,
                                fontSize: isDesktop ? 44.0 : 32.0,
                                height: 1.15,
                                fontWeight: FontWeight.w700,
                                letterSpacing: isDesktop ? -0.88 : -0.64,
                              ),
                              textAlign: TextAlign.center,
                            ),

                            const SizedBox(height: 16),

                            // ── Subtitle ──
                            Center(
                              child: ConstrainedBox(
                                constraints: const BoxConstraints(maxWidth: 380),
                                child: Text(
                                  'Rigorous engineering software for architects and structural designers.',
                                  style: AppTypography.bodyMd.copyWith(
                                    color: AppColors.onSurfaceVariant,
                                    fontSize: 16,
                                    height: 1.5,
                                    fontWeight: FontWeight.w400,
                                  ),
                                  textAlign: TextAlign.center,
                                ),
                              ),
                            ),

                            const SizedBox(height: 36),

                            // ── CTA: Start Submission ──
                            _CtaButton(
                              label: 'Start Submission',
                              onPressed: () => context.push('/role-selection'),
                            ),

                            const SizedBox(height: 48),

                            // ── Live Stats Bento Grid ──
                            const _StatsBentoGrid(),

                            const SizedBox(height: 28),

                            // ── Official Windows Desktop Download / Update Card ──
                            const _DesktopAppDownloadSection(),

                            const SizedBox(height: 36),

                            // ── Footer Credit ──
                            const _FooterCredit(),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ),

              // ── Fixed top-right: circular glass person icon button ──
              Positioned(
                top: 16,
                right: isDesktop
                    ? AppSpacing.marginDesktop
                    : AppSpacing.marginMobile,
                child: const _LoginCircularIconButton(),
              ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Logo glass panel matching code.html:
/// Main brand hero: 3D Monogram with architectural Draughtsman Studio brand signature
class _LogoPanel extends StatelessWidget {
  const _LogoPanel();

  @override
  Widget build(BuildContext context) {
    final screenW = MediaQuery.sizeOf(context).width;
    final logoSize = screenW < 420 ? 176.0 : 220.0;
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          SizedBox(
            width: logoSize,
            height: logoSize,
            child: HexagonalMonogram3DViewer(
              width: logoSize,
              height: logoSize,
              autoRotate: true,
              rotationSpeed: '36deg',
            ),
          ),
          const SizedBox(height: 16),
          const FittedBox(
            fit: BoxFit.scaleDown,
            child: DraughtsmanBrandSignature(),
          ),
        ],
      ),
    );
  }
}

/// Start Submission CTA Button matching code.html:
/// bg-primary-container text-on-primary py-4 px-6 rounded-lg font-button-text
class _CtaButton extends StatelessWidget {
  final String label;
  final VoidCallback onPressed;

  const _CtaButton({required this.label, required this.onPressed});

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: double.infinity,
      height: 52,
      child: ElevatedButton(
        onPressed: onPressed,
        style: ElevatedButton.styleFrom(
          backgroundColor: AppColors.primaryContainer,
          foregroundColor: Colors.white,
          padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 14),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(AppSpacing.radiusDefault),
          ),
          elevation: 0,
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Flexible(
              child: Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: AppTypography.buttonText.copyWith(
                  color: Colors.white,
                  fontWeight: FontWeight.w600,
                  fontSize: 14,
                  letterSpacing: 0.2,
                ),
              ),
            ),
            const SizedBox(width: 8),
            const Icon(
              Icons.arrow_forward_rounded,
              size: 18,
              color: Colors.white,
            ),
          ],
        ),
      ),
    );
  }
}

/// Live Stats Bento Grid matching code.html:
/// Projects Active: 1,204 (+12% this week)
/// Drawings Verified: 8.4k
/// Engineers Joined: 450+
class _StatsBentoGrid extends StatelessWidget {
  const _StatsBentoGrid();

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final stackSmallCards = constraints.maxWidth < 360;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // Full-width card: Projects Active 1,204
            const _StatCard(
              label: 'PROJECTS ACTIVE',
              value: '1,204',
              trendText: '+12% this week',
              trailing: Icon(
                Icons.architecture_outlined,
                size: 40,
                color: AppColors.primary,
              ),
            ),
            const SizedBox(height: 16),
            if (stackSmallCards) ...[
              const _StatCard(
                label: 'DRAWINGS VERIFIED',
                value: '8.4k',
              ),
              const SizedBox(height: 12),
              const _StatCard(
                label: 'ENGINEERS JOINED',
                value: '450+',
              ),
            ] else
              const IntrinsicHeight(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Expanded(
                      child: _StatCard(
                        label: 'DRAWINGS VERIFIED',
                        value: '8.4k',
                      ),
                    ),
                    SizedBox(width: 16),
                    Expanded(
                      child: _StatCard(
                        label: 'ENGINEERS JOINED',
                        value: '450+',
                      ),
                    ),
                  ],
                ),
              ),
          ],
        );
      },
    );
  }
}

class _StatCard extends StatelessWidget {
  final String label;
  final String value;
  final String? trendText;
  final Widget? trailing;

  const _StatCard({
    required this.label,
    required this.value,
    this.trendText,
    this.trailing,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.surfaceContainerLowest,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: AppColors.surfaceVariant,
          width: 1.0,
        ),
        boxShadow: [
          const BoxShadow(
            color: Colors.white,
            offset: Offset(0, 1),
            blurRadius: 0,
          ),
          BoxShadow(
            color: const Color(0xFF0D1C32).withValues(alpha: 0.05),
            offset: const Offset(0, 1),
            blurRadius: 2,
          ),
          BoxShadow(
            color: const Color(0xFF0D1C32).withValues(alpha: 0.03),
            offset: const Offset(0, 8),
            blurRadius: 24,
          ),
        ],
      ),
      child: Stack(
        children: [
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Text(
                label,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: AppTypography.labelMono.copyWith(
                  color: AppColors.outline,
                  letterSpacing: 0.4,
                  fontSize: 10.5,
                  fontWeight: FontWeight.w500,
                ),
              ),
              const SizedBox(height: 4),
              FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: Text(
                  value,
                  style: AppTypography.headlineLg.copyWith(
                    color: AppColors.primary,
                    fontWeight: FontWeight.w600,
                    fontSize: 28,
                    letterSpacing: -0.5,
                  ),
                ),
              ),
              if (trendText != null) ...[
                const SizedBox(height: 6),
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(
                      Icons.trending_up_rounded,
                      size: 14,
                      color: Color(0xFF069669),
                    ),
                    const SizedBox(width: 4),
                    Flexible(
                      child: Text(
                        trendText!,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: AppTypography.labelMonoSm.copyWith(
                          color: const Color(0xFF069669),
                          fontWeight: FontWeight.w500,
                          fontSize: 12,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ],
          ),
          if (trailing != null)
            Positioned(
              top: 0,
              right: 0,
              child: Opacity(
                opacity: 0.10,
                child: trailing!,
              ),
            ),
        ],
      ),
    );
  }
}

/// Official Desktop / Mobile Download & Live Update Card at the bottom of LandingScreen.
class _DesktopAppDownloadSection extends ConsumerWidget {
  const _DesktopAppDownloadSection();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final release =
        ref.watch(appUpdateProvider).value ?? AppReleaseInfo.fallback();
    final isDesktopShell = release.isElectronDesktop;
    final isAndroidApp = release.isAndroidApp;
    final isAndroidPackage = release.isAndroidPackage || isAndroidApp;
    final isInstalledNative = isDesktopShell || isAndroidApp;
    final hasUpdate = release.isUpdateAvailable;
    final installedVersion = isAndroidApp
        ? release.installedAndroidVersion
        : release.installedDesktopVersion;

    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: AppColors.surfaceContainerLowest,
        borderRadius: BorderRadius.circular(AppSpacing.radiusMd),
        border: Border.all(
          color: AppColors.outlineVariant.withValues(alpha: 0.55),
          width: 1.0,
        ),
        boxShadow: [
          BoxShadow(
            color: const Color(0xFF0D1C32).withValues(alpha: 0.04),
            offset: const Offset(0, 4),
            blurRadius: 16,
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: AppColors.secondary.withValues(alpha: 0.10),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Icon(
                  hasUpdate
                      ? Icons.system_update_alt_rounded
                      : (isAndroidPackage
                          ? Icons.android_rounded
                          : Icons.desktop_windows_rounded),
                  size: 22,
                  color: AppColors.secondary,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      hasUpdate
                          ? (isAndroidApp
                              ? 'LIVE ANDROID UPDATE AVAILABLE'
                              : 'LIVE DESKTOP UPDATE AVAILABLE')
                          : (isAndroidApp
                              ? 'OFFICIAL ANDROID APP ACTIVE'
                              : (isDesktopShell
                                  ? 'OFFICIAL WINDOWS DESKTOP ACTIVE'
                                  : (isAndroidPackage
                                      ? 'ANDROID MOBILE APPLICATION'
                                      : 'WINDOWS DESKTOP APPLICATION'))),
                      style: AppTypography.labelMonoSm.copyWith(
                        color: AppColors.secondary,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 0.6,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      hasUpdate
                          ? 'Upgrade ARCHI DRAFT to v${release.latestVersion}'
                          : 'ARCHI DRAFT v${isAndroidApp ? (installedVersion ?? release.latestVersion) : release.latestVersion} • ${release.publisher}',
                      style: AppTypography.bodyMd.copyWith(
                        color: AppColors.primary,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      hasUpdate
                          ? 'Installed: ${installedVersion != null ? 'v$installedVersion' : 'Older version'} • ${isAndroidApp ? 'Download & install the latest official APK.' : 'Download & update directly inside the app.'}'
                          : (isAndroidApp
                              ? 'Official Android Studio Edition published by ${release.publisher}.'
                              : (isDesktopShell
                                  ? 'Official 64-bit Windows Studio Edition published by ${release.publisher}.'
                                  : (isAndroidPackage
                                      ? 'Android 7.0+ (APK • ${release.formattedSizeMb}) • Official Android build published by ${release.publisher}.'
                                      : 'Windows 10/11 (x64 • ${release.formattedSizeMb}) • Per-user installer by ${release.publisher} (no admin prompt required).'))),
                      style: AppTypography.bodySm.copyWith(
                        color: AppColors.onSurfaceVariant,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          if (!isInstalledNative || hasUpdate) ...[
            const SizedBox(height: 14),
            SizedBox(
              width: double.infinity,
              child: OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  foregroundColor:
                      hasUpdate ? Colors.white : AppColors.secondary,
                  backgroundColor:
                      hasUpdate ? AppColors.secondary : Colors.transparent,
                  side: const BorderSide(color: AppColors.secondary),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 12,
                  ),
                  shape: RoundedRectangleBorder(
                    borderRadius:
                        BorderRadius.circular(AppSpacing.radiusDefault),
                  ),
                ),
                onPressed: () => LiveUpdateDialog.show(context, release),
                icon: Icon(
                  hasUpdate
                      ? Icons.system_update_alt_rounded
                      : Icons.download_rounded,
                  size: 18,
                ),
                label: Text(
                  hasUpdate
                      ? (isAndroidApp
                          ? 'Update Android App to v${release.latestVersion} (.apk)'
                          : 'Update Installed App to v${release.latestVersion} (.exe)')
                      : (isAndroidPackage
                          ? 'Download Android APK v${release.latestVersion} (.apk)'
                          : 'Download Windows Setup v${release.latestVersion} (.exe)'),
                  style: AppTypography.buttonText.copyWith(
                    color: hasUpdate ? Colors.white : AppColors.secondary,
                    fontWeight: FontWeight.w600,
                    fontSize: 13,
                  ),
                ),
              ),
            ),
            const SizedBox(height: 8),
            Text(
              isAndroidPackage
                  ? 'Install tip: Tap the downloaded .apk in Downloads or notifications and allow "Install unknown apps" if prompted by Android.'
                  : 'First-run tip: If Windows SmartScreen displays "Windows protected your PC", click More info -> Run anyway.',
              style: AppTypography.bodySm.copyWith(
                fontSize: 11,
                color: AppColors.outline,
              ),
              textAlign: TextAlign.center,
            ),
          ],
        ],
      ),
    );
  }
}

/// Footer Credit matching code.html:
/// pt-8 border-t border-outline-variant/30 text-center pb-8
class _FooterCredit extends StatelessWidget {
  const _FooterCredit();

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.only(top: 32, bottom: 32),
      decoration: BoxDecoration(
        border: Border(
          top: BorderSide(
            color: AppColors.outlineVariant.withValues(alpha: 0.30),
            width: 1.0,
          ),
        ),
      ),
      child: Text(
        'UI/UX Design & Product Experience crafted by PixelMint Studio MVS',
        style: AppTypography.bodyMd.copyWith(
          color: AppColors.outline,
          fontSize: 11,
          fontWeight: FontWeight.w400,
        ),
        textAlign: TextAlign.center,
      ),
    );
  }
}

/// Top-right circular glass person button (landing_experience_linked)
class _LoginCircularIconButton extends StatelessWidget {
  const _LoginCircularIconButton();

  @override
  Widget build(BuildContext context) {
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: () => context.push('/login'),
        borderRadius: BorderRadius.circular(9999),
        child: Container(
          width: 44,
          height: 44,
          decoration: BoxDecoration(
            color: AppColors.surfaceContainerLowest.withValues(alpha: 0.85),
            shape: BoxShape.circle,
            border: Border.all(
              color: Colors.white.withValues(alpha: 0.70),
              width: 1.0,
            ),
            boxShadow: [
              const BoxShadow(
                color: Colors.white,
                offset: Offset(0, 1),
                blurRadius: 0,
              ),
              BoxShadow(
                color: const Color(0xFF0D1C32).withValues(alpha: 0.05),
                offset: const Offset(0, 1),
                blurRadius: 2,
              ),
              BoxShadow(
                color: const Color(0xFF0D1C32).withValues(alpha: 0.03),
                offset: const Offset(0, 8),
                blurRadius: 24,
              ),
            ],
          ),
          child: const Center(
            child: Icon(
              Icons.person_rounded,
              size: 22,
              color: AppColors.primary,
            ),
          ),
        ),
      ),
    );
  }
}

/// Construction lines matching code.html:
/// line-h at 20% and 60%, line-v at 30% and 80%
class _ConstructionLinesPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = AppColors.outlineVariant.withValues(alpha: 0.25)
      ..strokeWidth = 1.0
      ..style = PaintingStyle.stroke;

    // Horizontal line 1 at 20%
    canvas.drawLine(
      Offset(0, size.height * 0.20),
      Offset(size.width, size.height * 0.20),
      paint,
    );

    // Horizontal line 2 at 60%
    canvas.drawLine(
      Offset(0, size.height * 0.60),
      Offset(size.width, size.height * 0.60),
      paint,
    );

    // Vertical line 1 at 30%
    canvas.drawLine(
      Offset(size.width * 0.30, 0),
      Offset(size.width * 0.30, size.height),
      paint,
    );

    // Vertical line 2 at 80%
    canvas.drawLine(
      Offset(size.width * 0.80, 0),
      Offset(size.width * 0.80, size.height),
      paint,
    );
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
