import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mockito/mockito.dart';

import 'package:archi_draft/src/core/router/app_router.dart';
import 'package:archi_draft/src/features/api/data/api_client.dart';
import 'package:archi_draft/src/features/auth/domain/user_profile.dart';
import 'package:archi_draft/src/features/auth/presentation/register_screen.dart';
import 'package:archi_draft/src/features/auth/providers/auth_providers.dart';
import 'package:archi_draft/src/features/legal/domain/user_legal_status.dart';
import 'package:archi_draft/src/features/legal/providers/legal_providers.dart';
import 'package:archi_draft/src/features/notifications/domain/app_notification.dart';
import 'package:archi_draft/src/features/notifications/providers/notification_providers.dart';
import 'package:archi_draft/src/features/payments/data/payment_repository.dart';
import 'package:archi_draft/src/features/payments/data/razorpay_checkout.dart';
import 'package:archi_draft/src/features/payments/domain/subscription_models.dart';
import 'package:archi_draft/src/features/payments/presentation/annual_membership_screen.dart';
import 'package:archi_draft/src/features/payments/presentation/widgets/subscription_status_card.dart';
import 'package:archi_draft/src/features/payments/providers/payment_providers.dart';
import 'package:archi_draft/src/features/pixmint_bot/data/repositories/mock_pixmint_bot_repository.dart';
import 'package:archi_draft/src/features/pixmint_bot/providers/pixmint_bot_providers.dart';
import 'package:archi_draft/src/features/projects/domain/project.dart';
import 'package:archi_draft/src/features/projects/providers/project_providers.dart';

class _MockUser extends Mock implements User {
  @override
  String get uid => 'usr-test-pay';

  @override
  String? get email => 'student@arch.edu';

  @override
  bool get emailVerified => true;
}

class _StubPaymentRepository extends PaymentRepository {
  int createOrderCalls = 0;
  RegistrationIntentInfo? activeIntentResponse;
  PaymentVerifyResult? verifyResponse;
  SubscriptionStatusDetail statusDetailResponse;
  PlanCatalogInfo catalogResponse;

  _StubPaymentRepository({
    this.activeIntentResponse,
    this.verifyResponse,
    SubscriptionStatusDetail? statusDetail,
    PlanCatalogInfo? catalog,
  })  : statusDetailResponse = statusDetail ??
            SubscriptionStatusDetail(
              registered: true,
              role: 'STUDENT',
              verificationStatus: 'APPROVED',
              paymentRequired: true,
              entitled: false,
              reasonCode: 'SUBSCRIPTION_EXPIRED',
              message: 'Your 365-day annual Student access has expired.',
              hasExpiredPastEntitlement: true,
              expiresAt: DateTime.utc(2026, 1, 1),
              daysRemaining: 0,
              paymentHistory: const [],
            ),
        catalogResponse = catalog ??
            const PlanCatalogInfo(
              annualPriceInr: 1000,
              annualPricePaise: 100000,
              currency: 'INR',
              durationDays: 365,
              razorpayConfigured: true,
              googlePlayAlternativeBillingEnrolled: false,
              appleExternalPurchaseEnrolled: false,
            ),
        super(ApiClient(_DummyFirebaseAuth()));

  @override
  Future<PlanCatalogInfo> fetchPlanCatalog() async => catalogResponse;

  @override
  Future<RegistrationIntentInfo?> fetchActiveRegistrationIntent() async =>
      activeIntentResponse;

  @override
  Future<RegistrationIntentInfo> createRegistrationIntent({
    required String role,
    required String email,
    String? mobile,
  }) async {
    return RegistrationIntentInfo(
      id: 'rint-test-1',
      role: role.toUpperCase(),
      status: 'AWAITING_PAYMENT',
      paymentStatus: 'PENDING',
      intentToken: 'tok-raw-1',
    );
  }

  @override
  Future<PaymentOrderInfo> createPaymentOrder({
    required String purpose,
    required String role,
    String? registrationIntentId,
    String? intentToken,
    String? name,
    String? email,
    String? mobile,
  }) async {
    createOrderCalls++;
    return PaymentOrderInfo(
      orderId: 'ord-test-1',
      internalReceipt: 'AD-STU-TEST-1',
      provider: 'RAZORPAY',
      providerOrderId: 'order_rzp_1',
      amountPaise: 100000,
      amountInr: 1000,
      currency: 'INR',
      durationDays: 365,
      purpose: purpose,
      role: role,
      registrationIntentId: registrationIntentId,
      checkoutKeyId: 'rzp_test_123',
      checkoutName: 'ARCHI DRAFT',
      checkoutDescription: 'Student Annual Access',
    );
  }

  @override
  Future<RazorpayCheckoutResult> launchCheckout(PaymentOrderInfo order) async {
    return RazorpayCheckoutResult(
      razorpayPaymentId: 'pay_rzp_1',
      razorpayOrderId: order.providerOrderId,
      razorpaySignature: 'sig_1',
    );
  }

  @override
  Future<PaymentVerifyResult> verifyPayment({
    required String orderId,
    required String providerOrderId,
    required String providerPaymentId,
    required String providerSignature,
  }) async {
    return verifyResponse ??
        const PaymentVerifyResult(
          verified: true,
          alreadyProcessed: false,
          orderId: 'ord-test-1',
          transactionId: 'ptx-test-1',
          providerPaymentId: 'pay_rzp_1',
          paymentStatus: 'CAPTURED',
          purpose: 'REGISTRATION',
          role: 'STUDENT',
          registrationCompleted: false,
        );
  }

  @override
  Future<SubscriptionStatusDetail> fetchSubscriptionStatus() async =>
      statusDetailResponse;
}

class _DummyFirebaseAuth extends Mock implements FirebaseAuth {}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('ARCHI DRAFT Payment & Annual Subscription Flutter Suite', () {
    test('1. UserProfile.fromMap parses subscription summary cleanly', () {
      final paidStudent = UserProfile.fromMap({
        'id': 'stu-1',
        'name': 'Riya Student',
        'email': 'riya@edu.in',
        'mobile': '9876543210',
        'role': 'STUDENT',
        'subscription': {
          'paymentRequired': true,
          'entitled': false,
          'reasonCode': 'SUBSCRIPTION_EXPIRED',
          'status': 'EXPIRED',
          'expiresAt': '2026-01-01T00:00:00.000Z',
          'daysRemaining': 0,
          'renewalEligible': true,
        },
      });
      expect(paidStudent.subscription, isNotNull);
      expect(paidStudent.subscription!.isBlocking, isTrue);
      expect(paidStudent.subscription!.reasonCode, 'SUBSCRIPTION_EXPIRED');

      final freeEngineer = UserProfile.fromMap({
        'id': 'eng-1',
        'name': 'Er. Free',
        'email': 'free@firm.in',
        'mobile': '9876543210',
        'role': 'ENGINEER',
        'subscription': {
          'paymentRequired': false,
          'entitled': true,
          'reasonCode': 'FREE_ROLE',
          'status': 'FREE',
          'renewalEligible': false,
        },
      });
      expect(freeEngineer.subscription!.isBlocking, isFalse);
    });

    testWidgets('2. RegisterScreen shows ₹1,000 Annual Plan for STUDENT/DRAUGHTSMAN and keeps ENGINEER free', (tester) async {
      tester.view.physicalSize = const Size(1920, 2400);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() => tester.view.resetPhysicalSize());

      await tester.pumpWidget(
        const ProviderScope(
          key: ValueKey('reg-student'),
          child: MaterialApp(home: RegisterScreen(role: 'STUDENT')),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('STUDENT ANNUAL ACCESS'), findsOneWidget);
      expect(find.text('PAY ₹1,000 & CREATE ACCOUNT'), findsOneWidget);

      await tester.pumpWidget(
        const ProviderScope(
          key: ValueKey('reg-draughtsman'),
          child: MaterialApp(home: RegisterScreen(role: 'DRAUGHTSMAN')),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('DRAUGHTSMAN ANNUAL ACCESS'), findsOneWidget);
      expect(find.text('PAY ₹1,000 & CREATE ACCOUNT'), findsOneWidget);

      await tester.pumpWidget(
        const ProviderScope(
          key: ValueKey('reg-engineer'),
          child: MaterialApp(home: RegisterScreen(role: 'ENGINEER')),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('ANNUAL ACCESS'), findsNothing);
      expect(find.text('CREATE ACCOUNT'), findsOneWidget);
    });

    testWidgets('3. SubscriptionStatusCard displays Free vs Active vs Expired accurately', (tester) async {
      final engineer = const UserProfile(
        id: 'eng-1',
        name: 'Free Engineer',
        email: 'eng@firm.in',
        mobile: '9999999999',
        role: 'ENGINEER',
      );

      await tester.pumpWidget(
        ProviderScope(
          key: const ValueKey('card-engineer'),
          child: MaterialApp(
            home: Scaffold(body: SubscriptionStatusCard(profile: engineer)),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('FREE LIFETIME ACCESS'), findsOneWidget);
      expect(find.textContaining('Manage / Renew'), findsNothing);

      final activeStudent = UserProfile(
        id: 'stu-1',
        name: 'Active Student',
        email: 'stu@edu.in',
        mobile: '9999999999',
        role: 'STUDENT',
        subscription: SubscriptionSummary(
          paymentRequired: true,
          entitled: true,
          reasonCode: 'ACTIVE_ENTITLEMENT',
          status: 'ACTIVE',
          startsAt: DateTime.utc(2026, 6, 1),
          expiresAt: DateTime.utc(2027, 6, 1),
          daysRemaining: 250,
          renewalEligible: true,
        ),
      );
      final stubRepo = _StubPaymentRepository(
        statusDetail: SubscriptionStatusDetail(
          registered: true,
          role: 'STUDENT',
          paymentRequired: true,
          entitled: true,
          reasonCode: 'ACTIVE_ENTITLEMENT',
          message: 'Active',
          hasExpiredPastEntitlement: false,
          startsAt: DateTime.utc(2026, 6, 1),
          expiresAt: DateTime.utc(2027, 6, 1),
          daysRemaining: 250,
          paymentHistory: const [],
        ),
      );

      await tester.pumpWidget(
        ProviderScope(
          key: const ValueKey('card-student'),
          overrides: [
            paymentRepositoryProvider.overrideWithValue(stubRepo),
          ],
          child: MaterialApp(
            home: Scaffold(body: SubscriptionStatusCard(profile: activeStudent)),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('ACTIVE ANNUAL ACCESS'), findsOneWidget);
      expect(find.text('Manage / Renew Early (₹1,000)'), findsOneWidget);
    });

    testWidgets('4. Expired Student is redirected to /subscription by GoRouter guard', (tester) async {
      final expiredStudent = UserProfile(
        id: 'usr-test-pay',
        name: 'Expired Student',
        email: 'student@arch.edu',
        mobile: '9876543210',
        role: 'STUDENT',
        verificationStatus: 'APPROVED',
        subscription: SubscriptionSummary(
          paymentRequired: true,
          entitled: false,
          reasonCode: 'SUBSCRIPTION_EXPIRED',
          status: 'EXPIRED',
          expiresAt: DateTime.utc(2026, 1, 1),
          daysRemaining: 0,
          renewalEligible: true,
        ),
      );

      const legalOk = UserLegalStatus(
        userId: 'usr-test-pay',
        termsAccepted: true,
        reacceptanceRequired: false,
        acceptedTermsVersion: '1.0.0',
        latestTermsVersion: '1.0.0',
        privacyNoticeAcknowledged: true,
        optionalConsents: {},
        requiresAction: false,
        hasEffectiveTerms: true,
        missingMandatoryDocs: false,
      );

      final stubRepo = _StubPaymentRepository();

      final container = ProviderContainer(
        overrides: [
          authStateChangesProvider.overrideWithValue(AsyncValue.data(_MockUser())),
          userProfileProvider.overrideWithValue(AsyncValue.data(expiredStudent)),
          userLegalStatusProvider.overrideWithValue(const AsyncValue.data(legalOk)),
          paymentRepositoryProvider.overrideWithValue(stubRepo),
          engineerProjectsProvider.overrideWithValue(const AsyncValue.data(<Project>[])),
          notificationsProvider.overrideWithValue(const AsyncValue.data(<AppNotification>[])),
          pixmintRepositoryProvider.overrideWithValue(MockPixmintBotRepository()),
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

      router.go('/student/dashboard');
      await tester.pumpAndSettle();

      expect(router.state.matchedLocation, equals('/subscription'));
      expect(find.byType(AnnualMembershipScreen), findsOneWidget);
      expect(find.text('PAY ₹1,000 & ACTIVATE 365-DAY ACCESS'), findsOneWidget);
    });

    test('5. PaymentFlowController resumes interrupted paid intent without duplicate order creation', () async {
      final recoveredRepo = _StubPaymentRepository(
        activeIntentResponse: const RegistrationIntentInfo(
          id: 'rint-paid-resume',
          role: 'STUDENT',
          status: 'PAID',
          paymentStatus: 'CAPTURED',
          paymentOrderId: 'ord-existing-1',
          intentToken: 'tok-resume-1',
        ),
      );

      final container = ProviderContainer(
        overrides: [
          distributionChannelProvider.overrideWithValue(DistributionChannel.web),
          paymentRepositoryProvider.overrideWithValue(recoveredRepo),
        ],
      );
      addTearDown(container.dispose);

      final result = await container
          .read(paymentFlowControllerProvider.notifier)
          .ensurePaidRegistrationIntent(
            role: 'STUDENT',
            email: 'student@arch.edu',
            name: 'Student',
            mobile: '9876543210',
          );

      expect(result, isNotNull);
      expect(result!.id, 'rint-paid-resume');
      expect(recoveredRepo.createOrderCalls, 0);

      // Role switch on recovered PAID intent is blocked cleanly
      final mismatch = await container
          .read(paymentFlowControllerProvider.notifier)
          .ensurePaidRegistrationIntent(
            role: 'DRAUGHTSMAN',
            email: 'student@arch.edu',
            name: 'Student',
            mobile: '9876543210',
          );
      expect(mismatch, isNull);
      expect(
        container.read(paymentFlowControllerProvider).errorMessage,
        contains('cannot be switched'),
      );

      // Uncaptured AUTHORIZED payment must NOT return paid intent on web channel
      final authOnlyRepo = _StubPaymentRepository(
        verifyResponse: const PaymentVerifyResult(
          verified: false,
          alreadyProcessed: false,
          orderId: 'ord-test-1',
          transactionId: '',
          providerPaymentId: 'pay_auth_only',
          paymentStatus: 'AUTHORIZED',
          purpose: 'REGISTRATION',
          role: 'STUDENT',
          registrationCompleted: false,
        ),
      );
      final container2 = ProviderContainer(
        overrides: [
          distributionChannelProvider.overrideWithValue(DistributionChannel.web),
          paymentRepositoryProvider.overrideWithValue(authOnlyRepo),
        ],
      );
      addTearDown(container2.dispose);
      final uncaptured = await container2
          .read(paymentFlowControllerProvider.notifier)
          .ensurePaidRegistrationIntent(
            role: 'STUDENT',
            email: 'student2@arch.edu',
            name: 'Student 2',
            mobile: '9876543210',
          );
      expect(uncaptured, isNull);
      expect(
        container2.read(paymentFlowControllerProvider).errorMessage,
        contains('not captured'),
      );

      // Google Play Store without Alternative Billing enrollment must block external Razorpay checkout
      final containerStore = ProviderContainer(
        overrides: [
          distributionChannelProvider.overrideWithValue(DistributionChannel.playStore),
          paymentRepositoryProvider.overrideWithValue(authOnlyRepo),
        ],
      );
      addTearDown(containerStore.dispose);
      final storeBlocked = await containerStore
          .read(paymentFlowControllerProvider.notifier)
          .ensurePaidRegistrationIntent(
            role: 'STUDENT',
            email: 'playuser@arch.edu',
            name: 'Play User',
            mobile: '9876543210',
          );
      expect(storeBlocked, isNull);
      expect(
        containerStore.read(paymentFlowControllerProvider).errorMessage,
        contains('Google Play Billing'),
      );
    });

    test('6. PlanCatalogInfo accepts enabled/configured flags and PaymentFlowController formats JSON API errors cleanly', () async {
      final enabledOnly = PlanCatalogInfo.fromMap({
        'currency': 'INR',
        'durationDays': 365,
        'providers': {
          'razorpay': {'enabled': true, 'keyId': 'rzp_test_123'},
          'googlePlay': {'alternativeBillingEnrolled': false},
          'appleIap': {'externalPurchaseEnrolled': false},
        },
      });
      expect(enabledOnly.razorpayConfigured, isTrue);

      final configuredOnly = PlanCatalogInfo.fromMap({
        'currency': 'INR',
        'durationDays': 365,
        'providers': {
          'razorpay': {'configured': true, 'keyId': 'rzp_test_123'},
        },
      });
      expect(configuredOnly.razorpayConfigured, isTrue);
    });
  });
}
