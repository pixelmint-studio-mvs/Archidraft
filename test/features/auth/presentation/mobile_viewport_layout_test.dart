import 'package:archi_draft/src/features/auth/presentation/landing_screen.dart';
import 'package:archi_draft/src/features/auth/presentation/login_screen.dart';
import 'package:archi_draft/src/features/auth/presentation/register_screen.dart';
import 'package:archi_draft/src/features/auth/presentation/role_selection_screen.dart';
import 'package:archi_draft/src/features/notifications/domain/app_notification.dart';
import 'package:archi_draft/src/features/notifications/providers/notification_providers.dart';
import 'package:archi_draft/src/features/payments/domain/subscription_models.dart';
import 'package:archi_draft/src/features/payments/providers/payment_providers.dart';
import 'package:archi_draft/src/features/shell/presentation/widgets/app_bottom_nav.dart';
import 'package:archi_draft/src/features/shell/presentation/widgets/app_top_bar.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  final catalog = PlanCatalogInfo.fromMap({
    'currency': 'INR',
    'durationDays': 365,
    'portalPaymentSettings': {
      'studentPaymentEnabled': true,
      'draughtsmanPaymentEnabled': true,
      'studentAmountInr': 1000,
      'draughtsmanAmountInr': 1000,
    },
    'providers': {
      'razorpay': {'enabled': true, 'configured': true, 'keyId': 'rzp_live_U6gMPTuxcQ94n1'},
    },
  });

  Future<void> pumpMobileWidget(
    WidgetTester tester,
    Widget child,
  ) async {
    tester.view.physicalSize = const Size(360, 780);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    final errors = <FlutterErrorDetails>[];
    final previousOnError = FlutterError.onError;
    FlutterError.onError = (details) {
      errors.add(details);
    };
    addTearDown(() {
      FlutterError.onError = previousOnError;
    });

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          planCatalogProvider.overrideWith((ref) async => catalog),
          notificationsProvider.overrideWith((ref) async => const <AppNotification>[]),
        ],
        child: MaterialApp(
          builder: (context, inner) => MediaQuery(
            data: MediaQuery.of(context).copyWith(
              textScaler: const TextScaler.linear(1.25),
            ),
            child: inner!,
          ),
          home: child,
        ),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 1600));

    expect(
      errors.map((e) => e.exceptionAsString()).toList(),
      isEmpty,
      reason: 'Expected zero RenderFlex/layout exceptions on 360x780 @ 1.25x text scale',
    );
  }

  group('Mobile 360x780 @ 1.25x Text Scale Zero-Overflow Tests', () {
    testWidgets('LoginScreen fits cleanly inside grid without overflow', (tester) async {
      await pumpMobileWidget(tester, const LoginScreen(initialRole: 'DRAUGHTSMAN'));
      expect(find.text('Secure Login'), findsOneWidget);
      expect(find.text('AUTHENTICATE'), findsOneWidget);
    });

    testWidgets('LandingScreen fits Bento Grid without overflow', (tester) async {
      await pumpMobileWidget(tester, const LandingScreen());
      expect(find.text('Start Submission'), findsOneWidget);
      expect(find.text('PROJECTS ACTIVE'), findsOneWidget);
      expect(find.text('PORTAL ACCESS & MEMBERSHIP'), findsNothing);
    });

    testWidgets('RoleSelectionScreen fits all role cards without overflow', (tester) async {
      await pumpMobileWidget(tester, const RoleSelectionScreen());
      expect(find.text('Choose Your Role'), findsOneWidget);
      expect(find.text('Draughtsman'), findsOneWidget);
    });

    testWidgets('RegisterScreen fits form & payment card cleanly without overflow', (tester) async {
      await pumpMobileWidget(tester, const RegisterScreen(role: 'DRAUGHTSMAN'));
      expect(find.text('Draughtsman Registration'), findsOneWidget);
    });

    testWidgets('AppTopBar and AppBottomNav fit 4 destinations on 360px mobile without overflow', (tester) async {
      await pumpMobileWidget(
        tester,
        Scaffold(
          appBar: const AppTopBar(profile: null),
          body: const SizedBox.expand(),
          bottomNavigationBar: AppBottomNav(
            selectedIndex: 0,
            onDestinationSelected: (_) {},
            destinations: const [
              NavDestination(label: 'Studio', icon: Icons.dashboard_outlined, route: '/a'),
              NavDestination(label: 'Assignments', icon: Icons.assignment_outlined, route: '/b'),
              NavDestination(label: 'Resources', icon: Icons.menu_book_outlined, route: '/c'),
              NavDestination(label: 'Notifications', icon: Icons.notifications_outlined, route: '/d'),
            ],
          ),
        ),
      );
      expect(find.text('Assignments'), findsOneWidget);
      expect(find.text('Notifications'), findsOneWidget);
    });
  });
}
