import 'dart:async';
import 'package:flutter/material.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'firebase_options.dart';
import 'src/core/notifications/mobile_notification_service.dart';
import 'src/core/router/app_router.dart';
import 'src/core/theme/app_theme.dart';
import 'src/features/api/data/api_client.dart';
import 'src/features/auth/providers/auth_providers.dart';
import 'src/features/notifications/providers/notification_providers.dart';
import 'src/features/payments/providers/payment_providers.dart';
import 'src/shared/widgets/3d/monogram_viewer_stub.dart'
    if (dart.library.ui_web) 'src/shared/widgets/3d/monogram_viewer_web.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  initPlatform3DViewer();
  
  // Validate API URL configuration early at startup (fails fast in release builds if unconfigured or insecure)
  ApiClient.resolveBaseUrl();

  await Firebase.initializeApp(
    options: DefaultFirebaseOptions.currentPlatform,
  );
  
  runApp(const ProviderScope(child: ArchiDraftApp()));
}

class ArchiDraftApp extends ConsumerStatefulWidget {
  const ArchiDraftApp({super.key});

  @override
  ConsumerState<ArchiDraftApp> createState() => _ArchiDraftAppState();
}

class _ArchiDraftAppState extends ConsumerState<ArchiDraftApp>
    with WidgetsBindingObserver {
  Timer? _portalSyncTimer;
  String? _lastPortalSignature;

  bool get _isRunningInTest {
    return WidgetsBinding.instance.runtimeType.toString().contains('Test');
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    if (!_isRunningInTest) {
      _portalSyncTimer = Timer.periodic(
        const Duration(seconds: 4),
        (_) => _syncLivePortalConfig(),
      );
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _syncLivePortalConfig();
      });
    }
  }

  @override
  void dispose() {
    _portalSyncTimer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && !_isRunningInTest) {
      _syncLivePortalConfig();
      if (Firebase.apps.isNotEmpty &&
          ref.read(authStateChangesProvider).value != null) {
        ref.invalidate(notificationsProvider);
      }
    }
  }

  Future<void> _syncLivePortalConfig({bool forceInvalidate = false}) async {
    if (!mounted || Firebase.apps.isEmpty) return;
    try {
      final catalog =
          await ref.read(paymentRepositoryProvider).fetchPlanCatalog();
      if (!mounted) return;
      final nextSig =
          '${catalog.isPaymentRequiredForRole('STUDENT')}:${catalog.configuredAmountInrForRole('STUDENT')}|'
          '${catalog.isPaymentRequiredForRole('DRAUGHTSMAN')}:${catalog.configuredAmountInrForRole('DRAUGHTSMAN')}';

      final changed =
          _lastPortalSignature != null && _lastPortalSignature != nextSig;
      _lastPortalSignature = nextSig;

      if (forceInvalidate || changed) {
        ref.invalidate(planCatalogProvider);
        if (ref.read(authStateChangesProvider).value != null) {
          ref.invalidate(subscriptionStatusProvider);
          ref.invalidate(userProfileProvider);
        }
      }
    } catch (_) {
      // Transient network hiccup; next cycle retries cleanly
    }
  }

  @override
  Widget build(BuildContext context) {
    final router = ref.watch(appRouterProvider);
    if (!_isRunningInTest) {
      MobileNotificationService.instance.attachRouterCallback((route) {
        router.go(route);
      });
      final currentUser = Firebase.apps.isNotEmpty
          ? ref.watch(authStateChangesProvider).value
          : null;
      if (currentUser != null) {
        final notifSnapshot = ref.watch(notificationsProvider).value;
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (!mounted) return;
          MobileNotificationService.instance.ensureAuthenticatedDeviceSync(
            uid: currentUser.uid,
            repository: ref.read(notificationRepositoryProvider),
            existingNotifications: notifSnapshot ?? const [],
          );
          if (notifSnapshot != null) {
            MobileNotificationService.instance.handleLiveNotificationsSnapshot(
              uid: currentUser.uid,
              notifications: notifSnapshot,
              onRegistrationDecisionReceived: () {
                ref.invalidate(userProfileProvider);
                ref.invalidate(registrationStatusProvider);
              },
            );
          }
        });
      }
    }
    return MaterialApp.router(
      title: 'Archi Draft',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.lightTheme,
      darkTheme: AppTheme.darkTheme,
      themeMode: ThemeMode.light,
      routerConfig: router,
    );
  }
}


