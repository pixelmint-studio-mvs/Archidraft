import 'dart:async';
import 'dart:convert';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:razorpay_flutter/razorpay_flutter.dart';

import 'package:archi_draft/src/features/api/data/api_client.dart';
import 'package:archi_draft/src/features/payments/data/payment_repository.dart';
import 'package:archi_draft/src/features/payments/data/razorpay_checkout.dart';
import 'package:archi_draft/src/features/payments/data/razorpay_checkout_mobile.dart';
import 'package:archi_draft/src/features/payments/domain/subscription_models.dart';
import 'package:archi_draft/src/features/payments/providers/payment_providers.dart';

class _FakeUser extends Fake implements User {
  @override
  String get uid => 'stu-mobile-01';

  @override
  String? get email => 'mobile.student@college.edu';

  @override
  Future<String?> getIdToken([bool forceRefresh = false]) async =>
      'fake-firebase-id-token';
}

class _AuthenticatedFakeFirebaseAuth extends Fake implements FirebaseAuth {
  final User _user = _FakeUser();

  @override
  User? get currentUser => _user;
}

class _FakeRazorpayNativeClient implements RazorpayNativeClient {
  final Map<String, Function> handlers = <String, Function>{};
  final void Function(_FakeRazorpayNativeClient client, Map<String, dynamic> options)
      onOpenCallback;

  Map<String, dynamic>? openedOptions;
  int clearCalls = 0;

  _FakeRazorpayNativeClient(this.onOpenCallback);

  @override
  void on(String event, Function handler) {
    handlers[event] = handler;
  }

  @override
  void open(Map<String, dynamic> options) {
    openedOptions = options;
    onOpenCallback(this, options);
  }

  @override
  void clear() {
    clearCalls += 1;
    handlers.clear();
  }

  void emitSuccess(PaymentSuccessResponse response) {
    final fn = handlers[Razorpay.EVENT_PAYMENT_SUCCESS];
    if (fn != null) fn(response);
  }

  void emitError(PaymentFailureResponse response) {
    final fn = handlers[Razorpay.EVENT_PAYMENT_ERROR];
    if (fn != null) fn(response);
  }

  void emitExternalWallet(ExternalWalletResponse response) {
    final fn = handlers[Razorpay.EVENT_EXTERNAL_WALLET];
    if (fn != null) fn(response);
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('Razorpay Key ID Environment Isolation & Direct APK Mobile Checkout', () {
    test('1. validateRazorpayClientKeyId enforces rzp_live_ in production release and blocks live keys in staging', () {
      // Production release with matching rzp_live_ key passes
      expect(
        validateRazorpayClientKeyId(
          'rzp_live_U6gMPTuxcQ94n1',
          configuredKeyId: 'rzp_live_U6gMPTuxcQ94n1',
          isStaging: false,
          isReleaseMode: true,
        ),
        'rzp_live_U6gMPTuxcQ94n1',
      );

      // Production release rejects rzp_test_ server key
      expect(
        () => validateRazorpayClientKeyId(
          'rzp_test_archidraft123',
          configuredKeyId: '',
          isStaging: false,
          isReleaseMode: true,
        ),
        throwsA(
          isA<RazorpayCheckoutFailedException>()
              .having((e) => e.code, 'code', 'INVALID_LIVE_CREDENTIALS'),
        ),
      );

      // Production release rejects rzp_test_ build-time configuredKeyId
      expect(
        () => validateRazorpayClientKeyId(
          'rzp_test_archidraft123',
          configuredKeyId: 'rzp_test_archidraft123',
          isStaging: false,
          isReleaseMode: true,
        ),
        throwsA(
          isA<RazorpayCheckoutFailedException>()
              .having((e) => e.code, 'code', 'INVALID_LIVE_CREDENTIALS'),
        ),
      );

      // Production release rejects server/client key mismatch
      expect(
        () => validateRazorpayClientKeyId(
          'rzp_live_otherKey999',
          configuredKeyId: 'rzp_live_U6gMPTuxcQ94n1',
          isStaging: false,
          isReleaseMode: true,
        ),
        throwsA(
          isA<RazorpayCheckoutFailedException>()
              .having((e) => e.code, 'code', 'RAZORPAY_KEY_MISMATCH'),
        ),
      );

      // Staging rejects any rzp_live_ key from server or build define
      expect(
        () => validateRazorpayClientKeyId(
          'rzp_live_U6gMPTuxcQ94n1',
          configuredKeyId: '',
          isStaging: true,
          isReleaseMode: true,
        ),
        throwsA(
          isA<RazorpayCheckoutFailedException>()
              .having((e) => e.code, 'code', 'LIVE_KEY_IN_TEST_ENV'),
        ),
      );
      expect(
        () => validateRazorpayClientKeyId(
          'rzp_test_staging123',
          configuredKeyId: 'rzp_live_U6gMPTuxcQ94n1',
          isStaging: true,
          isReleaseMode: false,
        ),
        throwsA(
          isA<RazorpayCheckoutFailedException>()
              .having((e) => e.code, 'code', 'LIVE_KEY_IN_TEST_ENV'),
        ),
      );
      expect(
        validateRazorpayClientKeyId(
          'rzp_test_staging123',
          configuredKeyId: 'rzp_test_staging123',
          isStaging: true,
          isReleaseMode: true,
        ),
        'rzp_test_staging123',
      );

      // Empty key rejected cleanly
      expect(
        () => validateRazorpayClientKeyId('  '),
        throwsA(
          isA<RazorpayCheckoutFailedException>()
              .having((e) => e.code, 'code', 'MISSING_KEY_ID'),
        ),
      );
    });

    test('2. runRazorpayMobileCheckout handles Android success callback and clears native listeners', () async {
      late _FakeRazorpayNativeClient fakeClient;
      final result = await runRazorpayMobileCheckout(
        keyId: 'rzp_live_U6gMPTuxcQ94n1',
        orderId: 'order_live_987',
        amountPaise: 100000,
        currency: 'INR',
        name: 'ARCHI DRAFT',
        description: 'Student Annual Access (365 Days)',
        prefillEmail: 'student@college.edu',
        prefillName: 'Ananya',
        prefillContact: '+919876543210',
        targetPlatform: TargetPlatform.android,
        clientFactory: () {
          fakeClient = _FakeRazorpayNativeClient((client, _) {
            scheduleMicrotask(() {
              client.emitSuccess(
                PaymentSuccessResponse(
                  'pay_live_111',
                  null, // Test fallback to backend orderId
                  'sig_hmac_abc',
                  <dynamic, dynamic>{},
                ),
              );
            });
          });
          return fakeClient;
        },
      );

      expect(result.razorpayPaymentId, 'pay_live_111');
      expect(result.razorpayOrderId, 'order_live_987');
      expect(result.razorpaySignature, 'sig_hmac_abc');
      expect(fakeClient.clearCalls, 1);
      expect(fakeClient.openedOptions?['key'], 'rzp_live_U6gMPTuxcQ94n1');
      expect(fakeClient.openedOptions?['amount'], 100000);
      expect(fakeClient.openedOptions?['order_id'], 'order_live_987');
      expect(fakeClient.openedOptions?['currency'], 'INR');
      expect((fakeClient.openedOptions?['prefill'] as Map)['contact'], '+919876543210');
    });

    test('3. runRazorpayMobileCheckout handles cancellation, failure, network error, external wallet, and platform guards', () async {
      // User dismissed checkout modal
      late _FakeRazorpayNativeClient cancelClient;
      await expectLater(
        runRazorpayMobileCheckout(
          keyId: 'rzp_live_U6gMPTuxcQ94n1',
          orderId: 'order_cancel_1',
          amountPaise: 100000,
          currency: 'INR',
          name: 'ARCHI DRAFT',
          description: 'Annual Access',
          targetPlatform: TargetPlatform.android,
          clientFactory: () {
            cancelClient = _FakeRazorpayNativeClient((client, _) {
              scheduleMicrotask(() {
                client.emitError(
                  PaymentFailureResponse(
                    Razorpay.PAYMENT_CANCELLED,
                    'Payment processing cancelled by user',
                    null,
                  ),
                );
              });
            });
            return cancelClient;
          },
        ),
        throwsA(isA<RazorpayCheckoutCancelledException>()),
      );
      expect(cancelClient.clearCalls, 1);

      // Network error
      late _FakeRazorpayNativeClient netClient;
      await expectLater(
        runRazorpayMobileCheckout(
          keyId: 'rzp_live_U6gMPTuxcQ94n1',
          orderId: 'order_net_1',
          amountPaise: 100000,
          currency: 'INR',
          name: 'ARCHI DRAFT',
          description: 'Annual Access',
          targetPlatform: TargetPlatform.android,
          clientFactory: () {
            netClient = _FakeRazorpayNativeClient((client, _) {
              scheduleMicrotask(() {
                client.emitError(
                  PaymentFailureResponse(Razorpay.NETWORK_ERROR, '', null),
                );
              });
            });
            return netClient;
          },
        ),
        throwsA(
          isA<RazorpayCheckoutFailedException>()
              .having((e) => e.code, 'code', 'NETWORK_ERROR'),
        ),
      );
      expect(netClient.clearCalls, 1);

      // External wallet flow exit fails cleanly instead of hanging spinner
      late _FakeRazorpayNativeClient walletClient;
      await expectLater(
        runRazorpayMobileCheckout(
          keyId: 'rzp_live_U6gMPTuxcQ94n1',
          orderId: 'order_wallet_1',
          amountPaise: 100000,
          currency: 'INR',
          name: 'ARCHI DRAFT',
          description: 'Annual Access',
          targetPlatform: TargetPlatform.android,
          clientFactory: () {
            walletClient = _FakeRazorpayNativeClient((client, _) {
              scheduleMicrotask(() {
                client.emitExternalWallet(ExternalWalletResponse('paytm'));
              });
            });
            return walletClient;
          },
        ),
        throwsA(
          isA<RazorpayCheckoutFailedException>()
              .having((e) => e.code, 'code', 'EXTERNAL_WALLET'),
        ),
      );
      expect(walletClient.clearCalls, 1);

      // Async platform channel failure inside open() is caught and cleaned up
      late _FakeRazorpayNativeClient throwClient;
      await expectLater(
        runRazorpayMobileCheckout(
          keyId: 'rzp_live_U6gMPTuxcQ94n1',
          orderId: 'order_err_open',
          amountPaise: 100000,
          currency: 'INR',
          name: 'ARCHI DRAFT',
          description: 'Annual Access',
          targetPlatform: TargetPlatform.android,
          clientFactory: () {
            throwClient = _FakeRazorpayNativeClient((_, _) {
              Future<void>.error(StateError('Activity unavailable'));
            });
            return throwClient;
          },
        ),
        throwsA(
          isA<RazorpayCheckoutFailedException>()
              .having((e) => e.code, 'code', 'CHECKOUT_LAUNCH_FAILED'),
        ),
      );
      expect(throwClient.clearCalls, 1);

      // Unsupported desktop platform guard
      await expectLater(
        runRazorpayMobileCheckout(
          keyId: 'rzp_live_U6gMPTuxcQ94n1',
          orderId: 'order_win',
          amountPaise: 100000,
          currency: 'INR',
          name: 'ARCHI DRAFT',
          description: 'Annual Access',
          targetPlatform: TargetPlatform.windows,
        ),
        throwsA(isA<UnsupportedError>()),
      );
    });

    test('4. DistributionChannel.direct allows Android Razorpay checkout and verifies backend payment state', () async {
      final verifiedBodies = <Map<String, dynamic>>[];
      var activeIntentCalls = 0;

      final mockHttp = MockClient((request) async {
        if (request.url.path == '/api/payments/plans') {
          return http.Response(
            jsonEncode({
              'currency': 'INR',
              'durationDays': 365,
              'providers': {
                'razorpay': {'enabled': true, 'configured': true, 'keyId': 'rzp_live_U6gMPTuxcQ94n1'},
                'googlePlay': {'alternativeBillingEnrolled': false},
                'appleIap': {'externalPurchaseEnrolled': false},
              },
              'portalPaymentSettings': {
                'studentPaymentEnabled': true,
                'draughtsmanPaymentEnabled': true,
                'studentAmountInr': 1000,
                'draughtsmanAmountInr': 1000,
              },
            }),
            200,
          );
        }
        if (request.url.path == '/api/registration/intents/active') {
          activeIntentCalls += 1;
          if (activeIntentCalls >= 2) {
            return http.Response(
              jsonEncode({
                'activeIntent': {
                  'id': 'rint-dir-1',
                  'role': 'STUDENT',
                  'status': 'PAID',
                  'payment_status': 'CAPTURED',
                  'payment_order_id': 'ord-dir-1',
                },
                'intentToken': 'tok-dir-1',
              }),
              200,
            );
          }
          return http.Response(jsonEncode({'activeIntent': null}), 200);
        }
        if (request.url.path == '/api/registration/intents') {
          return http.Response(
            jsonEncode({
              'intent': {
                'id': 'rint-dir-1',
                'role': 'STUDENT',
                'status': 'AWAITING_PAYMENT',
                'payment_status': 'PENDING',
              },
              'intentToken': 'tok-dir-1',
            }),
            200,
          );
        }
        if (request.url.path == '/api/payments/orders') {
          return http.Response(
            jsonEncode({
              'order': {
                'orderId': 'ord-dir-1',
                'internalReceipt': 'AD-STU-DIR-1',
                'provider': 'RAZORPAY',
                'providerOrderId': 'order_live_dir_1',
                'amountPaise': 100000,
                'amountInr': 1000,
                'currency': 'INR',
                'durationDays': 365,
                'purpose': 'REGISTRATION',
                'role': 'STUDENT',
                'registrationIntentId': 'rint-dir-1',
              },
              'checkout': {
                'keyId': 'rzp_live_U6gMPTuxcQ94n1',
                'orderId': 'order_live_dir_1',
                'name': 'ARCHI DRAFT',
                'description': 'Student Annual Access (365 Days)',
              },
            }),
            200,
          );
        }
        if (request.url.path == '/api/payments/verify') {
          verifiedBodies.add(jsonDecode(request.body) as Map<String, dynamic>);
          return http.Response(
            jsonEncode({
              'verified': true,
              'alreadyProcessed': false,
              'orderId': 'ord-dir-1',
              'transactionId': 'ptx-dir-1',
              'providerPaymentId': 'pay_live_dir_1',
              'paymentStatus': 'CAPTURED',
              'purpose': 'REGISTRATION',
              'role': 'STUDENT',
              'registrationIntentId': 'rint-dir-1',
              'registrationCompleted': false,
            }),
            200,
          );
        }
        return http.Response('{"error":"Unhandled"}', 404);
      });

      final apiClient = ApiClient(
        _AuthenticatedFakeFirebaseAuth(),
        baseUrl: 'https://archi-draft-worker.imserratex.workers.dev',
        httpClient: mockHttp,
      );

      final repo = PaymentRepository(
        apiClient,
        checkoutLauncher: (order) => runRazorpayMobileCheckout(
          keyId: order.checkoutKeyId,
          orderId: order.providerOrderId,
          amountPaise: order.amountPaise,
          currency: order.currency,
          name: order.checkoutName,
          description: order.checkoutDescription,
          prefillEmail: order.prefillEmail,
          prefillName: order.prefillName,
          prefillContact: order.prefillContact,
          targetPlatform: TargetPlatform.android,
          clientFactory: () => _FakeRazorpayNativeClient((client, _) {
            scheduleMicrotask(() {
              client.emitSuccess(
                PaymentSuccessResponse(
                  'pay_live_dir_1',
                  order.providerOrderId,
                  'sig_live_dir_hmac',
                  <dynamic, dynamic>{},
                ),
              );
            });
          }),
        ),
      );

      final container = ProviderContainer(
        overrides: [
          distributionChannelProvider.overrideWithValue(DistributionChannel.direct),
          paymentRepositoryProvider.overrideWithValue(repo),
        ],
      );
      addTearDown(container.dispose);

      final paidIntent = await container
          .read(paymentFlowControllerProvider.notifier)
          .ensurePaidRegistrationIntent(
            role: 'STUDENT',
            email: 'mobile.student@college.edu',
            name: 'Mobile Student',
            mobile: '9876543210',
          );

      expect(
        paidIntent,
        isNotNull,
        reason: container.read(paymentFlowControllerProvider).errorMessage ??
            'no error message recorded',
      );
      expect(paidIntent!.isPaid, isTrue);
      expect(verifiedBodies.length, 1);
      expect(verifiedBodies.single['orderId'], 'ord-dir-1');
      expect(verifiedBodies.single['providerOrderId'], 'order_live_dir_1');
      expect(verifiedBodies.single['providerPaymentId'], 'pay_live_dir_1');
      expect(verifiedBodies.single['providerSignature'], 'sig_live_dir_hmac');

      final catalog = await repo.fetchPlanCatalog();
      expect(catalog.razorpayKeyId, 'rzp_live_U6gMPTuxcQ94n1');

      // Direct cancellation / network failure leaves errorMessage set and returns null
      final cancelRepo = PaymentRepository(
        apiClient,
        checkoutLauncher: (_) => Future<RazorpayCheckoutResult>.error(
          const RazorpayCheckoutCancelledException(),
        ),
      );
      activeIntentCalls = 0; // Reset so no paid intent exists on retry check
      final failMockHttp = MockClient((request) async {
        if (request.url.path == '/api/payments/plans') {
          return http.Response(
            jsonEncode({
              'currency': 'INR',
              'durationDays': 365,
              'providers': {
                'razorpay': {'enabled': true, 'configured': true, 'keyId': 'rzp_live_U6gMPTuxcQ94n1'},
                'googlePlay': {'alternativeBillingEnrolled': false},
                'appleIap': {'externalPurchaseEnrolled': false},
              },
            }),
            200,
          );
        }
        if (request.url.path == '/api/registration/intents/active') {
          return http.Response(jsonEncode({'activeIntent': null}), 200);
        }
        if (request.url.path == '/api/registration/intents') {
          return http.Response(
            jsonEncode({
              'intent': {
                'id': 'rint-dir-2',
                'role': 'STUDENT',
                'status': 'AWAITING_PAYMENT',
                'payment_status': 'PENDING',
              },
              'intentToken': 'tok-dir-2',
            }),
            200,
          );
        }
        if (request.url.path == '/api/payments/orders') {
          return http.Response(
            jsonEncode({
              'order': {
                'orderId': 'ord-dir-2',
                'internalReceipt': 'AD-STU-DIR-2',
                'provider': 'RAZORPAY',
                'providerOrderId': 'order_live_dir_2',
                'amountPaise': 100000,
                'amountInr': 1000,
                'currency': 'INR',
                'durationDays': 365,
                'purpose': 'REGISTRATION',
                'role': 'STUDENT',
                'registrationIntentId': 'rint-dir-2',
              },
              'checkout': {
                'keyId': 'rzp_live_U6gMPTuxcQ94n1',
                'orderId': 'order_live_dir_2',
              },
            }),
            200,
          );
        }
        return http.Response('{"error":"Unhandled"}', 404);
      });
      final failApiClient = ApiClient(
        _AuthenticatedFakeFirebaseAuth(),
        baseUrl: 'https://archi-draft-worker.imserratex.workers.dev',
        httpClient: failMockHttp,
      );
      final failRepo = PaymentRepository(
        failApiClient,
        checkoutLauncher: (_) => Future<RazorpayCheckoutResult>.error(
          const RazorpayCheckoutCancelledException(),
        ),
      );
      final cancelContainer = ProviderContainer(
        overrides: [
          distributionChannelProvider.overrideWithValue(DistributionChannel.direct),
          paymentRepositoryProvider.overrideWithValue(failRepo),
        ],
      );
      addTearDown(cancelContainer.dispose);
      final cancelled = await cancelContainer
          .read(paymentFlowControllerProvider.notifier)
          .ensurePaidRegistrationIntent(
            role: 'STUDENT',
            email: 'cancel@college.edu',
            name: 'Cancel Student',
            mobile: '9876543210',
          );
      expect(cancelled, isNull);
      expect(
        cancelContainer.read(paymentFlowControllerProvider).errorMessage,
        contains('closed before completion'),
      );
      // Clean unused cancelRepo reference check
      expect(cancelRepo, isNotNull);
    });
  });
}
