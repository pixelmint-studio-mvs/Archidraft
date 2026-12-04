import 'dart:convert';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'package:archi_draft/src/features/api/data/api_client.dart';
import 'package:archi_draft/src/features/auth/domain/user_profile.dart';
import 'package:archi_draft/src/features/auth/presentation/landing_screen.dart';
import 'package:archi_draft/src/features/auth/presentation/register_screen.dart';
import 'package:archi_draft/src/features/auth/presentation/role_selection_screen.dart';
import 'package:archi_draft/src/features/auth/providers/auth_providers.dart';
import 'package:archi_draft/src/features/payments/data/payment_repository.dart';
import 'package:archi_draft/src/features/payments/domain/subscription_models.dart';
import 'package:archi_draft/src/features/payments/presentation/annual_membership_screen.dart';
import 'package:archi_draft/src/features/payments/providers/payment_providers.dart';

class _UnauthenticatedFirebaseAuth extends Fake implements FirebaseAuth {
  @override
  User? get currentUser => null;
}

void main() {
  group('Portal Payment ON/OFF Toggle & Dynamic Amount Integration', () {
    test('fetchPlanCatalog succeeds when user is logged out (pre-login Landing/Role screens)', () async {
      final mockHttp = MockClient((request) async {
        expect(request.url.path, '/api/payments/plans');
        expect(request.headers.containsKey('Authorization'), isFalse);
        return http.Response(
          jsonEncode({
            'currency': 'INR',
            'durationDays': 365,
            'portalPaymentSettings': {
              'studentPaymentEnabled': true,
              'draughtsmanPaymentEnabled': false,
              'studentAmountInr': 347,
              'draughtsmanAmountInr': 1249,
            },
          }),
          200,
        );
      });

      final client = ApiClient(
        _UnauthenticatedFirebaseAuth(),
        baseUrl: 'http://localhost:8787',
        httpClient: mockHttp,
      );
      final repo = PaymentRepository(client);
      final catalog = await repo.fetchPlanCatalog();

      expect(catalog.isPaymentRequiredForRole('STUDENT'), isTrue);
      expect(catalog.configuredAmountInrForRole('STUDENT'), 347);
      expect(catalog.isPaymentRequiredForRole('DRAUGHTSMAN'), isFalse);
      expect(catalog.configuredAmountInrForRole('DRAUGHTSMAN'), 1249);
    });

    test('formatInrAmount and PlanCatalogInfo parse List plans & per-portal amounts cleanly', () {
      expect(formatInrAmount(1), '₹1');
      expect(formatInrAmount(347), '₹347');
      expect(formatInrAmount(500), '₹500');
      expect(formatInrAmount(1000), '₹1,000');
      expect(formatInrAmount(1249), '₹1,249');
      expect(formatInrAmount(1500), '₹1,500');
      expect(formatInrAmount(99999), '₹99,999');
      expect(formatInrAmount(100000), '₹1,00,000');

      final catalog = PlanCatalogInfo.fromMap({
        'currency': 'INR',
        'durationDays': 365,
        'portalPaymentSettings': {
          'studentPaymentEnabled': false,
          'draughtsmanPaymentEnabled': true,
          'studentAmountInr': 750,
          'draughtsmanAmountInr': 1500,
        },
        'plans': [
          {
            'role': 'STUDENT',
            'paymentRequired': false,
            'amountInr': 0,
            'configuredAmountInr': 750,
          },
          {
            'role': 'DRAUGHTSMAN',
            'paymentRequired': true,
            'amountInr': 1500,
            'configuredAmountInr': 1500,
          },
          {
            'role': 'ENGINEER',
            'paymentRequired': false,
            'amountInr': 0,
            'configuredAmountInr': 0,
          },
        ],
        'providers': {
          'razorpay': {'configured': true, 'enabled': true},
        },
      });

      expect(catalog.isPaymentRequiredForRole('ENGINEER'), isFalse);
      expect(catalog.isPaymentRequiredForRole('ADMIN'), isFalse);
      expect(catalog.isPaymentRequiredForRole('STUDENT'), isFalse);
      expect(catalog.isPaymentRequiredForRole('DRAUGHTSMAN'), isTrue);
      expect(catalog.configuredAmountInrForRole('STUDENT'), 750);
      expect(catalog.amountInrForRole('STUDENT'), 0);
      expect(catalog.amountInrForRole('DRAUGHTSMAN'), 1500);
      expect(catalog.amountPaiseForRole('DRAUGHTSMAN'), 150000);
    });

    testWidgets('LandingScreen omits membership and pricing section while rendering stats and CTA', (tester) async {
      tester.view.physicalSize = const Size(1280, 1200);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() => tester.view.resetPhysicalSize());

      final catalog = PlanCatalogInfo.fromMap({
        'portalPaymentSettings': {
          'studentPaymentEnabled': false,
          'draughtsmanPaymentEnabled': true,
          'studentAmountInr': 750,
          'draughtsmanAmountInr': 1500,
        },
      });

      await tester.pumpWidget(
        ProviderScope(
          key: const ValueKey('landing-dyn'),
          overrides: [
            planCatalogProvider.overrideWith((ref) async => catalog),
          ],
          child: const MaterialApp(home: LandingScreen()),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Start Submission'), findsOneWidget);
      expect(find.text('PROJECTS ACTIVE'), findsOneWidget);
      expect(find.text('PORTAL ACCESS & MEMBERSHIP'), findsNothing);
      expect(find.text('FREE ACCESS'), findsNothing);
      expect(find.text('FREE • PAYMENT OFF'), findsNothing);
      expect(find.text('₹1,500 / YEAR'), findsNothing);
    });

    testWidgets('RoleSelectionScreen omits pricing/access badges while preserving cards, icons, selection, and mobile responsiveness', (tester) async {
      addTearDown(() => tester.view.resetPhysicalSize());
      final catalog = PlanCatalogInfo.fromMap({
        'portalPaymentSettings': {
          'studentPaymentEnabled': true,
          'draughtsmanPaymentEnabled': false,
          'studentAmountInr': 10,
          'draughtsmanAmountInr': 1000,
        },
      });

      for (final size in const [Size(1280, 1400), Size(390, 844)]) {
        tester.view.physicalSize = size;
        tester.view.devicePixelRatio = 1.0;

        await tester.pumpWidget(
          ProviderScope(
            key: ValueKey('role-sel-clean-${size.width.toInt()}'),
            overrides: [
              planCatalogProvider.overrideWith((ref) async => catalog),
            ],
            child: const MaterialApp(home: RoleSelectionScreen()),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('Engineer/Architect'), findsOneWidget);
        expect(find.text('Draughtsman'), findsOneWidget);
        expect(find.text('Student'), findsOneWidget);
        expect(find.byIcon(Icons.engineering_outlined), findsOneWidget);
        expect(find.byIcon(Icons.architecture_outlined), findsOneWidget);
        expect(find.byIcon(Icons.school_outlined), findsOneWidget);
        expect(find.text('Continue'), findsOneWidget);

        expect(find.textContaining('FREE ACCESS'), findsNothing);
        expect(find.textContaining('NO SUBSCRIPTION REQUIRED'), findsNothing);
        expect(find.textContaining('MANUAL RENEWAL'), findsNothing);
        expect(find.textContaining('365 DAYS'), findsNothing);
        expect(find.textContaining('₹'), findsNothing);

        await tester.ensureVisible(find.text('Student'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Student'));
        await tester.pumpAndSettle();
        expect(find.byIcon(Icons.check), findsOneWidget);
      }
    });

    testWidgets('RegisterScreen hides paywall for Student when Student portal payment is OFF', (tester) async {
      final studentOffCatalog = PlanCatalogInfo.fromMap({
        'portalPaymentSettings': {
          'studentPaymentEnabled': false,
          'draughtsmanPaymentEnabled': true,
          'studentAmountInr': 1000,
          'draughtsmanAmountInr': 1500,
        },
      });

      await tester.pumpWidget(
        ProviderScope(
          key: const ValueKey('reg-stu-off'),
          overrides: [
            planCatalogProvider.overrideWith((ref) async => studentOffCatalog),
          ],
          child: const MaterialApp(
            home: RegisterScreen(role: 'STUDENT'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('STUDENT PORTAL PAYMENT OFF'), findsOneWidget);
      expect(find.text('CREATE ACCOUNT'), findsOneWidget);
      expect(find.textContaining('CREATE ACCOUNT'), findsOneWidget);
    });

    testWidgets('RegisterScreen displays updated ₹1,500 CTA for Draughtsman when price is increased', (tester) async {
      final updatedPriceCatalog = PlanCatalogInfo.fromMap({
        'portalPaymentSettings': {
          'studentPaymentEnabled': false,
          'draughtsmanPaymentEnabled': true,
          'studentAmountInr': 1000,
          'draughtsmanAmountInr': 1500,
        },
      });

      await tester.pumpWidget(
        ProviderScope(
          key: const ValueKey('reg-drg-1500'),
          overrides: [
            planCatalogProvider.overrideWith((ref) async => updatedPriceCatalog),
          ],
          child: const MaterialApp(
            home: RegisterScreen(role: 'DRAUGHTSMAN'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('DRAUGHTSMAN ANNUAL ACCESS — ₹1,500'), findsOneWidget);
      expect(find.text('PAY ₹1,500 & CREATE ACCOUNT'), findsOneWidget);
    });

    testWidgets('AnnualMembershipScreen updates dynamically for decreased ₹500 fee and OFF state', (tester) async {
      final stuProfile = const UserProfile(
        id: 'stu-dyn-card',
        name: 'Dynamic Fee Student',
        email: 'stu@arch.edu',
        mobile: '9876543210',
        role: 'STUDENT',
        verificationStatus: 'APPROVED',
      );
      final stu500Detail = const SubscriptionStatusDetail(
        registered: true,
        role: 'STUDENT',
        paymentRequired: true,
        entitled: false,
        reasonCode: 'SUBSCRIPTION_REQUIRED',
        message: 'Active ₹500 Annual Student Membership required.',
        hasExpiredPastEntitlement: false,
        daysRemaining: 0,
        paymentHistory: [],
        amountInr: 500,
        amountPaise: 50000,
      );
      final catalog500 = PlanCatalogInfo.fromMap({
        'portalPaymentSettings': {
          'studentPaymentEnabled': true,
          'draughtsmanPaymentEnabled': true,
          'studentAmountInr': 500,
          'draughtsmanAmountInr': 1000,
        },
      });

      await tester.pumpWidget(
        ProviderScope(
          key: const ValueKey('mem-500'),
          overrides: [
            userProfileProvider.overrideWithValue(AsyncValue.data(stuProfile)),
            subscriptionStatusProvider.overrideWithValue(AsyncValue.data(stu500Detail)),
            planCatalogProvider.overrideWith((ref) async => catalog500),
          ],
          child: const MaterialApp(home: AnnualMembershipScreen()),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('₹500 (INR)'), findsOneWidget);
      expect(find.text('PAY ₹500 & ACTIVATE 365-DAY ACCESS'), findsOneWidget);

      final catalogOff = PlanCatalogInfo.fromMap({
        'portalPaymentSettings': {
          'studentPaymentEnabled': false,
          'draughtsmanPaymentEnabled': true,
          'studentAmountInr': 500,
          'draughtsmanAmountInr': 1000,
        },
      });
      await tester.pumpWidget(
        ProviderScope(
          key: const ValueKey('mem-off'),
          overrides: [
            userProfileProvider.overrideWithValue(AsyncValue.data(stuProfile)),
            subscriptionStatusProvider.overrideWithValue(AsyncValue.data(stu500Detail)),
            planCatalogProvider.overrideWith((ref) async => catalogOff),
          ],
          child: const MaterialApp(home: AnnualMembershipScreen()),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Portal Payment Currently OFF — Free Access'), findsOneWidget);
    });
  });
}
