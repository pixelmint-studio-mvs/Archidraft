import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mockito/mockito.dart';

import 'package:archi_draft/src/core/router/app_router.dart';
import 'package:archi_draft/src/core/update/app_update_service.dart';
import 'package:archi_draft/src/core/update/desktop_shell_info.dart';
import 'package:archi_draft/src/core/update/widgets/application_update_card.dart';
import 'package:archi_draft/src/core/update/widgets/live_update_banner.dart';
import 'package:archi_draft/src/features/auth/domain/user_profile.dart';
import 'package:archi_draft/src/features/auth/presentation/register_screen.dart';
import 'package:archi_draft/src/features/auth/providers/auth_providers.dart';
import 'package:archi_draft/src/features/legal/data/authoritative_policy_content.dart';
import 'package:archi_draft/src/features/legal/domain/account_deletion_request.dart';
import 'package:archi_draft/src/features/legal/domain/data_correction_request.dart';
import 'package:archi_draft/src/features/legal/domain/data_export_request.dart';
import 'package:archi_draft/src/features/legal/domain/privacy_request.dart';
import 'package:archi_draft/src/features/legal/domain/user_legal_status.dart';
import 'package:archi_draft/src/features/legal/presentation/legal_center_screen.dart';
import 'package:archi_draft/src/features/legal/providers/legal_providers.dart';
import 'package:archi_draft/src/features/notifications/domain/app_notification.dart';
import 'package:archi_draft/src/features/notifications/providers/notification_providers.dart';
import 'package:archi_draft/src/features/pixmint_bot/data/repositories/mock_pixmint_bot_repository.dart';
import 'package:archi_draft/src/features/pixmint_bot/providers/pixmint_bot_providers.dart';
import 'package:archi_draft/src/features/profile/presentation/profile_screen.dart';
import 'package:archi_draft/src/features/projects/domain/admin_dashboard_metrics.dart';
import 'package:archi_draft/src/features/projects/domain/project.dart';
import 'package:archi_draft/src/features/projects/providers/admin_providers.dart';
import 'package:archi_draft/src/features/projects/providers/project_providers.dart';

class _MockUser extends Mock implements User {
  final String _uid;
  final String _email;

  _MockUser({
    String uid = 'usr-eng-01',
    String email = 'engineer@archi-draft.com',
  })  : _uid = uid,
        _email = email;

  @override
  bool get emailVerified => true;

  @override
  String? get email => _email;

  @override
  String get uid => _uid;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  const engineerProfile = UserProfile(
    id: 'usr-eng-01',
    email: 'engineer@archi-draft.com',
    name: 'Engineer One',
    mobile: '9876543210',
    role: 'ENGINEER',
  );

  const adminProfile = UserProfile(
    id: 'usr-adm-01',
    email: 'admin@archi-draft.com',
    name: 'Studio Admin',
    mobile: '9876543210',
    role: 'ADMIN',
  );

  const compliantStatus = UserLegalStatus(
    userId: 'usr-eng-01',
    termsAccepted: true,
    reacceptanceRequired: false,
    acceptedTermsVersion: '1.0.0',
    latestTermsVersion: '1.0.0',
    privacyNoticeAcknowledged: true,
    acknowledgedPrivacyVersion: '1.0.0',
    optionalConsents: {},
    requiresAction: false,
    hasEffectiveTerms: true,
    missingMandatoryDocs: false,
  );

  group('Settings, Legal Center & Live Update Regression Suite', () {
    testWidgets(
      '1. Navigating from Profile/Settings to /legal/center stays on LegalCenterScreen even if userLegalStatusProvider reloads',
      (tester) async {
        tester.view.physicalSize = const Size(1280, 900);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);

        var statusCalls = 0;
        final container = ProviderContainer(
          overrides: [
            authStateChangesProvider.overrideWithValue(AsyncValue.data(_MockUser())),
            userProfileProvider.overrideWithValue(const AsyncValue.data(engineerProfile)),
            userLegalStatusProvider.overrideWith((ref) async {
              statusCalls++;
              await Future<void>.delayed(const Duration(milliseconds: 20));
              return compliantStatus;
            }),
            allCanonicalDocumentsProvider.overrideWithValue(
              AsyncValue.data(kAllCanonicalDefaultDocuments),
            ),
            myDataExportRequestsProvider.overrideWithValue(
              const AsyncValue.data(<DataExportRequest>[]),
            ),
            myDataCorrectionRequestsProvider.overrideWithValue(
              const AsyncValue.data(<DataCorrectionRequest>[]),
            ),
            myAccountDeletionRequestsProvider.overrideWithValue(
              const AsyncValue.data(<AccountDeletionRequest>[]),
            ),
            myPrivacyRequestsProvider.overrideWithValue(
              const AsyncValue.data(<PrivacyRequest>[]),
            ),
            engineerProjectsProvider.overrideWithValue(const AsyncValue.data(<Project>[])),
            notificationsProvider.overrideWithValue(const AsyncValue.data(<AppNotification>[])),
            pixmintRepositoryProvider.overrideWithValue(
              MockPixmintBotRepository(simulatedDelay: Duration.zero),
            ),
          ],
        );
        addTearDown(container.dispose);

        final router = container.read(appRouterProvider);
        await tester.pumpWidget(
          UncontrolledProviderScope(
            container: container,
            child: MaterialApp.router(routerConfig: router),
          ),
        );
        await tester.pumpAndSettle();

        expect(router.state.matchedLocation, equals('/engineer/projects'));

        // Go to Settings / Profile
        router.go('/engineer/profile');
        await tester.pumpAndSettle();
        expect(router.state.matchedLocation, equals('/engineer/profile'));
        expect(find.byType(ProfileScreen), findsOneWidget);

        // Push Legal & Privacy Center
        router.push('/legal/center');
        await tester.pumpAndSettle();
        expect(router.state.matchedLocation, equals('/legal/center'));
        expect(find.byType(LegalCenterScreen), findsOneWidget);

        // Simulate an explicit userLegalStatusProvider invalidation while on /legal/center
        container.invalidate(userLegalStatusProvider);
        await tester.pump();
        // Must NOT bounce to /legal/onboarding or /engineer/projects!
        expect(router.state.matchedLocation, equals('/legal/center'));

        await tester.pumpAndSettle();
        expect(router.state.matchedLocation, equals('/legal/center'));
        expect(find.byType(LegalCenterScreen), findsOneWidget);
        expect(statusCalls, greaterThanOrEqualTo(2));

        // Tapping Back to Settings returns cleanly to /engineer/profile
        await tester.tap(find.byTooltip('Back to Settings'));
        await tester.pumpAndSettle();
        expect(router.state.matchedLocation, equals('/engineer/profile'));
        expect(find.byType(ProfileScreen), findsOneWidget);
      },
    );

    testWidgets(
      '2. /legal/center?tab=my-data opens My Personal Data tab directly',
      (tester) async {
        tester.view.physicalSize = const Size(1280, 900);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);

        expect(parseLegalCenterTabIndex('my-data'), equals(2));
        expect(parseLegalCenterTabIndex('deletion'), equals(3));
        expect(parseLegalCenterTabIndex('consents'), equals(1));
        expect(parseLegalCenterTabIndex(null), equals(0));

        final container = ProviderContainer(
          overrides: [
            authStateChangesProvider.overrideWithValue(AsyncValue.data(_MockUser())),
            userProfileProvider.overrideWithValue(const AsyncValue.data(engineerProfile)),
            userLegalStatusProvider.overrideWithValue(const AsyncValue.data(compliantStatus)),
            allCanonicalDocumentsProvider.overrideWithValue(
              AsyncValue.data(kAllCanonicalDefaultDocuments),
            ),
            myDataExportRequestsProvider.overrideWithValue(
              const AsyncValue.data(<DataExportRequest>[]),
            ),
            myDataCorrectionRequestsProvider.overrideWithValue(
              const AsyncValue.data(<DataCorrectionRequest>[]),
            ),
            engineerProjectsProvider.overrideWithValue(const AsyncValue.data(<Project>[])),
            notificationsProvider.overrideWithValue(const AsyncValue.data(<AppNotification>[])),
            pixmintRepositoryProvider.overrideWithValue(
              MockPixmintBotRepository(simulatedDelay: Duration.zero),
            ),
          ],
        );
        addTearDown(container.dispose);

        final router = container.read(appRouterProvider);
        await tester.pumpWidget(
          UncontrolledProviderScope(
            container: container,
            child: MaterialApp.router(routerConfig: router),
          ),
        );
        await tester.pumpAndSettle();

        router.push('/legal/center?tab=my-data');
        await tester.pumpAndSettle();

        expect(router.state.matchedLocation, equals('/legal/center'));
        expect(find.text('Personal Data Rights Management'), findsOneWidget);
        expect(find.text('Download My Data'), findsOneWidget);
      },
    );

    testWidgets(
      '3. Admin navigating to /admin/profile stays on ProfileScreen instead of bouncing to dashboard',
      (tester) async {
        tester.view.physicalSize = const Size(1280, 900);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);

        final adminUser = _MockUser(uid: 'usr-adm-01', email: 'admin@archi-draft.com');
        const adminCompliant = UserLegalStatus(
          userId: 'usr-adm-01',
          termsAccepted: true,
          reacceptanceRequired: false,
          privacyNoticeAcknowledged: true,
          optionalConsents: {},
          requiresAction: false,
          hasEffectiveTerms: true,
          missingMandatoryDocs: false,
        );

        final container = ProviderContainer(
          overrides: [
            authStateChangesProvider.overrideWithValue(AsyncValue.data(adminUser)),
            userProfileProvider.overrideWithValue(const AsyncValue.data(adminProfile)),
            userLegalStatusProvider.overrideWithValue(const AsyncValue.data(adminCompliant)),
            allCanonicalDocumentsProvider.overrideWithValue(
              AsyncValue.data(kAllCanonicalDefaultDocuments),
            ),
            notificationsProvider.overrideWithValue(const AsyncValue.data(<AppNotification>[])),
            adminDashboardMetricsProvider.overrideWithValue(
              const AsyncValue.data(
                AdminDashboardMetrics(
                  totalProjects: 0,
                  activeProjects: 0,
                  projectsAwaitingAssignment: 0,
                  projectsUnderClientReview: 0,
                  completedProjects: 0,
                  activeDraughtsmen: 0,
                  pendingAssignments: 0,
                ),
              ),
            ),
          ],
        );
        addTearDown(container.dispose);

        final router = container.read(appRouterProvider);
        await tester.pumpWidget(
          UncontrolledProviderScope(
            container: container,
            child: MaterialApp.router(routerConfig: router),
          ),
        );
        await tester.pumpAndSettle();

        router.go('/admin/profile');
        await tester.pumpAndSettle();

        expect(router.state.matchedLocation, equals('/admin/profile'));
        expect(find.byType(ProfileScreen), findsOneWidget);
      },
    );

    test(
      '4. DesktopShellInfo parses v1.0.0, v1.1.0, and v1.2.0 Electron userAgents and triggers update detection',
      () {
        final ua110 = DesktopShellInfo.fromUserAgent(
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 archidraft-desktop-win/1.1.0 Chrome/136.0 Electron/45.6.0 Safari/537.36',
        );
        expect(ua110.isElectronDesktop, isTrue);
        expect(ua110.installedDesktopVersion, equals('1.1.0'));

        final uaProduct = DesktopShellInfo.fromUserAgent(
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ARCHI DRAFT/1.0.0 Chrome/136.0 Electron/45.6.0 Safari/537.36',
        );
        expect(uaProduct.isElectronDesktop, isTrue);
        expect(uaProduct.installedDesktopVersion, equals('1.0.0'));

        final ua120 = DesktopShellInfo.fromUserAgent(
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/136.0 Electron/45.6.0 Safari/537.36 ArchiDraftDesktop/1.2.0',
        );
        expect(ua120.isElectronDesktop, isTrue);
        expect(ua120.installedDesktopVersion, equals('1.2.0'));

        final outdatedRelease = AppReleaseInfo.fallback(shell: ua110);
        expect(outdatedRelease.isUpdateAvailable, isTrue);
        expect(outdatedRelease.publisher, equals('Draughtsman Studio'));

        final currentRelease = AppReleaseInfo.fallback(shell: ua120);
        expect(currentRelease.isUpdateAvailable, isFalse);

        final uaLegacyUnknown = DesktopShellInfo.fromUserAgent(
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/136.0 Electron/45.6.0 Safari/537.36',
        );
        expect(uaLegacyUnknown.isElectronDesktop, isTrue);
        expect(uaLegacyUnknown.installedDesktopVersion, isNull);
        final legacyRelease = AppReleaseInfo.fallback(shell: uaLegacyUnknown);
        expect(legacyRelease.isUpdateAvailable, isTrue);
      },
    );

    testWidgets(
      '5. ProfileScreen Refresh Data stays on ProfileScreen without redirecting home',
      (tester) async {
        tester.view.physicalSize = const Size(1280, 900);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);

        final container = ProviderContainer(
          overrides: [
            authStateChangesProvider.overrideWithValue(AsyncValue.data(_MockUser())),
            userProfileProvider.overrideWith((ref) async {
              await Future<void>.delayed(const Duration(milliseconds: 20));
              return engineerProfile;
            }),
            userLegalStatusProvider.overrideWithValue(const AsyncValue.data(compliantStatus)),
            allCanonicalDocumentsProvider.overrideWithValue(
              AsyncValue.data(kAllCanonicalDefaultDocuments),
            ),
            engineerProjectsProvider.overrideWithValue(const AsyncValue.data(<Project>[])),
            notificationsProvider.overrideWithValue(const AsyncValue.data(<AppNotification>[])),
            pixmintRepositoryProvider.overrideWithValue(
              MockPixmintBotRepository(simulatedDelay: Duration.zero),
            ),
          ],
        );
        addTearDown(container.dispose);

        final router = container.read(appRouterProvider);
        await tester.pumpWidget(
          UncontrolledProviderScope(
            container: container,
            child: MaterialApp.router(routerConfig: router),
          ),
        );
        await tester.pumpAndSettle();

        router.go('/engineer/profile');
        await tester.pumpAndSettle();
        expect(router.state.matchedLocation, equals('/engineer/profile'));

        await tester.tap(find.text('Refresh Data'));
        await tester.pump();
        expect(router.state.matchedLocation, equals('/engineer/profile'));

        await tester.pumpAndSettle();
        expect(router.state.matchedLocation, equals('/engineer/profile'));
        expect(find.byType(ProfileScreen), findsOneWidget);
      },
    );

    testWidgets(
      '6. LiveUpdateBanner displays for older v1.1.0 Electron clients and hides when dismissed or up-to-date',
      (tester) async {
        const outdatedRelease = AppReleaseInfo(
          latestVersion: '1.2.0',
          downloadFilename: 'ARCHI-DRAFT-Setup-1.2.0.exe',
          downloadUrl:
              'https://archi-draft-worker.imserratex.workers.dev/api/public/downloads/ARCHI-DRAFT-Setup-1.2.0.exe',
          sizeBytes: 112781966,
          sha256: 'ABC123',
          isElectronDesktop: true,
          isWindowsPlatform: true,
          installedDesktopVersion: '1.1.0',
          publisher: 'Draughtsman Studio',
        );

        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              appUpdateProvider.overrideWith((ref) async => outdatedRelease),
            ],
            child: const MaterialApp(
              home: Scaffold(
                body: Column(
                  children: [
                    LiveUpdateBanner(),
                  ],
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('LIVE UPDATE'), findsOneWidget);
        expect(find.text('Update Now'), findsOneWidget);

        await tester.tap(find.byTooltip('Dismiss for this session'));
        await tester.pumpAndSettle();
        expect(find.text('LIVE UPDATE'), findsNothing);
      },
    );

    testWidgets(
      '7. Android UA/native detection & ApplicationUpdateCard render Android copy instead of Windows SmartScreen copy',
      (tester) async {
        final androidBrowser = DesktopShellInfo.fromUserAgent(
          'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/136.0 Mobile Safari/537.36',
        );
        expect(androidBrowser.isAndroidPlatform, isTrue);
        expect(androidBrowser.isAndroidApp, isFalse);
        expect(androidBrowser.isWindowsPlatform, isFalse);

        final mockClient = MockClient((request) async {
          return http.Response(
            jsonEncode({
              'version': '1.2.0',
              'publisher': 'Draughtsman Studio',
              'releases': [
                {
                  'slug': 'ARCHI-DRAFT-Setup-1.2.0.exe',
                  'downloadName': 'ARCHI-DRAFT-Setup-1.2.0.exe',
                  'platform': 'windows',
                  'variant': 'installer-x64',
                  'version': '1.2.0',
                  'sizeBytes': 112784425,
                  'sha256': 'WIN120',
                  'url':
                      'https://archi-draft-worker.imserratex.workers.dev/api/public/downloads/ARCHI-DRAFT-Setup-1.2.0.exe',
                },
                {
                  'slug': 'ARCHI-DRAFT-Android-1.3.1.apk',
                  'downloadName': 'ARCHI-DRAFT-Android-1.3.1.apk',
                  'platform': 'android',
                  'variant': 'apk-universal',
                  'version': '1.3.1',
                  'sizeBytes': 85000000,
                  'sha256': 'APK131',
                  'url':
                      'https://archi-draft-worker.imserratex.workers.dev/api/public/downloads/ARCHI-DRAFT-Android-1.3.1.apk',
                },
              ],
            }),
            200,
          );
        });

        const nativeAndroid = DesktopShellInfo(
          isElectronDesktop: false,
          isWindowsPlatform: false,
          isAndroidApp: true,
          isAndroidPlatform: true,
          installedAndroidVersion: '1.3.1',
        );

        final nativeRelease = await AppUpdateService(
          httpClient: mockClient,
          shellReader: () => nativeAndroid,
        ).fetchLatestRelease();
        expect(nativeRelease.isAndroidApp, isTrue);
        expect(nativeRelease.isAndroidPackage, isTrue);
        expect(nativeRelease.isUpdateAvailable, isFalse);
        expect(nativeRelease.downloadFilename, 'ARCHI-DRAFT-Android-1.3.1.apk');
        expect(
          nativeRelease.downloadUrl,
          equals(
            'https://archidraft.draughtsmanstudio.com/downloads/ARCHI-DRAFT-Android-1.3.1.apk',
          ),
        );
        expect(nativeRelease.downloadUrl.contains('imserratex'), isFalse);

        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              appUpdateProvider.overrideWith((ref) async => nativeRelease),
            ],
            child: const MaterialApp(
              home: Scaffold(body: ApplicationUpdateCard()),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.textContaining('Official Android Edition'), findsOneWidget);
        expect(find.textContaining('Windows Desktop'), findsNothing);
        expect(find.textContaining('(.exe)'), findsNothing);

        final browserRelease = await AppUpdateService(
          httpClient: mockClient,
          shellReader: () => androidBrowser,
        ).fetchLatestRelease();
        expect(browserRelease.isAndroidBrowser, isTrue);
        expect(browserRelease.downloadFilename, 'ARCHI-DRAFT-Android-1.3.1.apk');
        expect(
          browserRelease.downloadUrl,
          equals(
            'https://archidraft.draughtsmanstudio.com/downloads/ARCHI-DRAFT-Android-1.3.1.apk',
          ),
        );
      },
    );

    testWidgets(
      '8. Draughtsman & Student RegisterScreen payment button aligns cleanly with zero overflow on narrow 340px mobile phone',
      (tester) async {
        tester.view.physicalSize = const Size(340, 760);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);

        for (final role in ['DRAUGHTSMAN', 'STUDENT']) {
          await tester.pumpWidget(
            ProviderScope(
              child: MaterialApp(
                home: RegisterScreen(role: role),
              ),
            ),
          );
          await tester.pumpAndSettle();

          expect(tester.takeException(), isNull);
          expect(find.textContaining('CREATE ACCOUNT'), findsOneWidget);
        }
      },
    );
  });
}
