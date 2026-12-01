import 'dart:convert';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../api/providers/api_providers.dart';
import '../../auth/providers/auth_providers.dart';
import '../../legal/providers/legal_providers.dart';
import '../data/payment_repository.dart';
import '../domain/subscription_models.dart';

final distributionChannelProvider = Provider<DistributionChannel>((ref) {
  return resolveDistributionChannel();
});

final paymentRepositoryProvider = Provider<PaymentRepository>((ref) {
  return PaymentRepository(ref.watch(apiClientProvider));
});

final planCatalogProvider = FutureProvider.autoDispose<PlanCatalogInfo>(
  (ref) async {
    if (Firebase.apps.isEmpty) {
      return const PlanCatalogInfo.defaultCatalog();
    }
    return ref.watch(paymentRepositoryProvider).fetchPlanCatalog();
  },
  retry: (retryCount, error) => null,
);

final subscriptionStatusProvider = FutureProvider<SubscriptionStatusDetail?>(
  (ref) async {
    final authState = ref.watch(authStateChangesProvider);
    if (authState.value == null) return null;
    return ref.watch(paymentRepositoryProvider).fetchSubscriptionStatus();
  },
  retry: (retryCount, error) => null,
);

final activeRegistrationIntentProvider = FutureProvider<RegistrationIntentInfo?>(
  (ref) async {
    final authState = ref.watch(authStateChangesProvider);
    if (authState.value == null) return null;
    return ref.watch(paymentRepositoryProvider).fetchActiveRegistrationIntent();
  },
  retry: (retryCount, error) => null,
);

class PaymentFlowState {
  final bool isBusy;
  final String? stageMessage;
  final String? errorMessage;
  final String? pendingOrderId;
  final RegistrationIntentInfo? paidIntent;
  final PaymentVerifyResult? lastVerification;

  const PaymentFlowState({
    this.isBusy = false,
    this.stageMessage,
    this.errorMessage,
    this.pendingOrderId,
    this.paidIntent,
    this.lastVerification,
  });

  PaymentFlowState copyWith({
    bool? isBusy,
    String? stageMessage,
    String? errorMessage,
    String? pendingOrderId,
    RegistrationIntentInfo? paidIntent,
    PaymentVerifyResult? lastVerification,
    bool clearError = false,
    bool clearStage = false,
  }) {
    return PaymentFlowState(
      isBusy: isBusy ?? this.isBusy,
      stageMessage: clearStage ? null : (stageMessage ?? this.stageMessage),
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      pendingOrderId: pendingOrderId ?? this.pendingOrderId,
      paidIntent: paidIntent ?? this.paidIntent,
      lastVerification: lastVerification ?? this.lastVerification,
    );
  }
}

final paymentFlowControllerProvider =
    NotifierProvider<PaymentFlowController, PaymentFlowState>(
  PaymentFlowController.new,
);

class PaymentFlowController extends Notifier<PaymentFlowState> {
  @override
  PaymentFlowState build() => const PaymentFlowState();

  void reset() {
    state = const PaymentFlowState();
  }

  String _formatError(Object error) {
    final raw = error.toString().replaceAll('Exception: ', '').trim();
    final jsonStart = raw.indexOf('{');
    if (jsonStart >= 0) {
      try {
        final decoded = jsonDecode(raw.substring(jsonStart));
        if (decoded is Map<String, dynamic> && decoded['error'] != null) {
          final msg = decoded['error'].toString().trim();
          if (msg.isNotEmpty) return msg;
        }
      } catch (_) {
        // Fallback to trimmed exception string
      }
    }
    return raw;
  }

  /// Ensures external billing complies with platform store policy before opening Razorpay.
  Future<String?> validateStoreBillingEligibility(PaymentRepository repo) async {
    final channel = ref.read(distributionChannelProvider);
    if (channel == DistributionChannel.web || channel == DistributionChannel.direct) {
      return null;
    }
    final catalog = await repo.fetchPlanCatalog();
    if (channel == DistributionChannel.playStore &&
        !catalog.googlePlayAlternativeBillingEnrolled) {
      return 'Android Google Play Store subscriptions must use Google Play Billing unless Google Play Alternative Billing enrollment is active for this app.';
    }
    if (channel == DistributionChannel.appStore &&
        !catalog.appleExternalPurchaseEnrolled) {
      return 'iOS App Store subscriptions must use Apple In-App Purchase unless an authorized external purchase entitlement is active.';
    }
    return null;
  }

  /// Executes pre-registration payment or recovers an existing paid intent.
  /// Returns a verified PAID [RegistrationIntentInfo] or null on error/cancellation.
  Future<RegistrationIntentInfo?> ensurePaidRegistrationIntent({
    required String role,
    required String email,
    required String name,
    required String mobile,
  }) async {
    final repo = ref.read(paymentRepositoryProvider);
    state = state.copyWith(
      isBusy: true,
      clearError: true,
      stageMessage: 'Checking existing paid registration session...',
    );

    try {
      final catalog = await repo.fetchPlanCatalog();
      final roleAmtInr = catalog.amountInrForRole(role);
      final feeLabel = formatInrAmount(
        roleAmtInr > 0 ? roleAmtInr : kAnnualAccessPriceInr,
      );

      final existing = await repo.fetchActiveRegistrationIntent();
      if (existing != null && existing.isPaid) {
        if (existing.role != role.toUpperCase()) {
          state = state.copyWith(
            isBusy: false,
            clearStage: true,
            errorMessage:
                'A verified membership payment already exists for your ${existing.role} registration. Role cannot be switched after payment.',
          );
          return null;
        }
        state = state.copyWith(
          isBusy: false,
          clearStage: true,
          paidIntent: existing,
        );
        return existing;
      }

      final billingBlock = await validateStoreBillingEligibility(repo);
      if (billingBlock != null) {
        state = state.copyWith(
          isBusy: false,
          clearStage: true,
          errorMessage: billingBlock,
        );
        return null;
      }

      state = state.copyWith(
        stageMessage: 'Creating $feeLabel Annual Membership intent...',
      );
      final intent = existing != null &&
              existing.role == role.toUpperCase() &&
              existing.status == 'AWAITING_PAYMENT'
          ? existing
          : await repo.createRegistrationIntent(
              role: role,
              email: email,
              mobile: mobile,
            );

      state = state.copyWith(
        stageMessage: 'Creating Razorpay order...',
      );
      final order = await repo.createPaymentOrder(
        purpose: 'REGISTRATION',
        role: role,
        registrationIntentId: intent.id,
        intentToken: intent.intentToken,
        name: name,
        email: email,
        mobile: mobile,
      );

      final orderFeeLabel = formatInrAmount(order.amountInr);
      state = state.copyWith(
        pendingOrderId: order.orderId,
        stageMessage: 'Waiting for Razorpay payment completion...',
      );
      final checkoutRes = await repo.launchCheckout(order);

      state = state.copyWith(
        stageMessage: 'Verifying captured $orderFeeLabel payment on server...',
      );
      final verifyRes = await repo.verifyPayment(
        orderId: order.orderId,
        providerOrderId: checkoutRes.razorpayOrderId,
        providerPaymentId: checkoutRes.razorpayPaymentId,
        providerSignature: checkoutRes.razorpaySignature,
      );

      if (!verifyRes.verified || verifyRes.paymentStatus != 'CAPTURED') {
        state = state.copyWith(
          isBusy: false,
          clearStage: true,
          errorMessage:
              'Payment is not captured yet (status: ${verifyRes.paymentStatus}). Access remains locked until Razorpay confirms capture.',
        );
        return null;
      }

      final recovered = await repo.fetchActiveRegistrationIntent() ??
          RegistrationIntentInfo(
            id: intent.id,
            role: intent.role,
            status: 'PAID',
            paymentStatus: 'CAPTURED',
            paymentOrderId: order.orderId,
            intentToken: intent.intentToken,
          );

      state = state.copyWith(
        isBusy: false,
        clearStage: true,
        paidIntent: recovered,
        lastVerification: verifyRes,
      );
      return recovered;
    } catch (e) {
      state = state.copyWith(
        isBusy: false,
        clearStage: true,
        errorMessage: _formatError(e),
      );
      return null;
    }
  }

  /// Executes manual 365-day renewal payment for existing STUDENT / DRAUGHTSMAN accounts.
  Future<PaymentVerifyResult?> payAnnualRenewal({
    required String role,
    String? email,
    String? name,
    String? mobile,
  }) async {
    final repo = ref.read(paymentRepositoryProvider);
    state = state.copyWith(
      isBusy: true,
      clearError: true,
      stageMessage: 'Checking billing compliance...',
    );

    try {
      final billingBlock = await validateStoreBillingEligibility(repo);
      if (billingBlock != null) {
        state = state.copyWith(
          isBusy: false,
          clearStage: true,
          errorMessage: billingBlock,
        );
        return null;
      }

      final catalog = await repo.fetchPlanCatalog();
      final roleAmtInr = catalog.amountInrForRole(role);
      final renewalFeeLabel = formatInrAmount(
        roleAmtInr > 0 ? roleAmtInr : kAnnualAccessPriceInr,
      );

      state = state.copyWith(
        stageMessage: 'Creating $renewalFeeLabel Annual Renewal order...',
      );
      final order = await repo.createPaymentOrder(
        purpose: 'RENEWAL',
        role: role,
        name: name,
        email: email,
        mobile: mobile,
      );

      state = state.copyWith(
        pendingOrderId: order.orderId,
        stageMessage: 'Waiting for Razorpay payment completion...',
      );
      final checkoutRes = await repo.launchCheckout(order);

      state = state.copyWith(
        stageMessage: 'Verifying captured renewal payment on server...',
      );
      final verifyRes = await repo.verifyPayment(
        orderId: order.orderId,
        providerOrderId: checkoutRes.razorpayOrderId,
        providerPaymentId: checkoutRes.razorpayPaymentId,
        providerSignature: checkoutRes.razorpaySignature,
      );

      if (!verifyRes.verified || verifyRes.paymentStatus != 'CAPTURED') {
        state = state.copyWith(
          isBusy: false,
          clearStage: true,
          errorMessage:
              'Renewal payment is not captured yet (status: ${verifyRes.paymentStatus}).',
        );
        return null;
      }

      ref.invalidate(userProfileProvider);
      ref.invalidate(subscriptionStatusProvider);
      ref.invalidate(userLegalStatusProvider);
      try {
        await ref.read(userProfileProvider.future);
      } catch (_) {}
      try {
        await ref.read(subscriptionStatusProvider.future);
      } catch (_) {}

      state = state.copyWith(
        isBusy: false,
        clearStage: true,
        lastVerification: verifyRes,
      );
      return verifyRes;
    } catch (e) {
      state = state.copyWith(
        isBusy: false,
        clearStage: true,
        errorMessage: _formatError(e),
      );
      return null;
    }
  }
}
