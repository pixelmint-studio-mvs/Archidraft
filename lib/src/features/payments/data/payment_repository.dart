import '../../api/data/api_client.dart';
import '../domain/subscription_models.dart';
import 'razorpay_checkout.dart';

typedef CheckoutLauncher = Future<RazorpayCheckoutResult> Function(
  PaymentOrderInfo order,
);

class PaymentRepository {
  final ApiClient _apiClient;
  final CheckoutLauncher _checkoutLauncher;

  PaymentRepository(
    this._apiClient, {
    CheckoutLauncher? checkoutLauncher,
  }) : _checkoutLauncher = checkoutLauncher ?? _defaultCheckoutLauncher;

  static Future<RazorpayCheckoutResult> _defaultCheckoutLauncher(
    PaymentOrderInfo order,
  ) {
    return openRazorpayCheckout(
      keyId: order.checkoutKeyId,
      orderId: order.providerOrderId,
      amountPaise: order.amountPaise,
      currency: order.currency,
      name: order.checkoutName,
      description: order.checkoutDescription,
      prefillEmail: order.prefillEmail,
      prefillName: order.prefillName,
      prefillContact: order.prefillContact,
    );
  }

  Future<PlanCatalogInfo> fetchPlanCatalog() async {
    final res = await _apiClient.getPublic('/api/payments/plans');
    return PlanCatalogInfo.fromMap(res as Map<String, dynamic>);
  }

  Future<RegistrationIntentInfo> createRegistrationIntent({
    required String role,
    required String email,
    String? mobile,
  }) async {
    final res = await _apiClient.post('/api/registration/intents', body: {
      'role': role.toUpperCase(),
      'email': email.trim(),
      if (mobile != null && mobile.trim().isNotEmpty) 'mobile': mobile.trim(),
    });
    final data = res as Map<String, dynamic>;
    final intentMap = (data['intent'] as Map<String, dynamic>?) ?? const {};
    return RegistrationIntentInfo.fromMap(
      intentMap,
      intentToken: data['intentToken'] as String?,
    );
  }

  Future<RegistrationIntentInfo> createStagedRegistrationIntent({
    required String role,
    required String email,
    String? name,
    String? mobile,
    Map<String, dynamic>? stagedProof,
  }) async {
    if (stagedProof == null || stagedProof.isEmpty) {
      return createRegistrationIntent(role: role, email: email, mobile: mobile);
    }
    final res = await _apiClient.post('/api/registration/intents', body: {
      'role': role.toUpperCase(),
      'email': email.trim(),
      if (name != null && name.trim().isNotEmpty) 'name': name.trim(),
      if (mobile != null && mobile.trim().isNotEmpty) 'mobile': mobile.trim(),
      ...stagedProof,
    });
    final data = res as Map<String, dynamic>;
    final intentMap = (data['intent'] as Map<String, dynamic>?) ?? const {};
    return RegistrationIntentInfo.fromMap(
      intentMap,
      intentToken: data['intentToken'] as String?,
    );
  }

  Future<RegistrationIntentInfo?> fetchActiveRegistrationIntent() async {
    final res = await _apiClient.get('/api/registration/intents/active');
    final data = res as Map<String, dynamic>;
    final activeMap = data['activeIntent'] as Map<String, dynamic>?;
    if (activeMap == null) return null;
    return RegistrationIntentInfo.fromMap(
      activeMap,
      intentToken: data['intentToken'] as String?,
    );
  }

  Future<PaymentOrderInfo> createPaymentOrder({
    required String purpose,
    required String role,
    String? registrationIntentId,
    String? intentToken,
    String? name,
    String? email,
    String? mobile,
  }) async {
    final res = await _apiClient.post('/api/payments/orders', body: {
      'purpose': purpose,
      'role': role.toUpperCase(),
      'registrationIntentId': ?registrationIntentId,
      'intentToken': ?intentToken,
    });
    final baseOrder = PaymentOrderInfo.fromResponse(res as Map<String, dynamic>);
    return PaymentOrderInfo(
      orderId: baseOrder.orderId,
      internalReceipt: baseOrder.internalReceipt,
      provider: baseOrder.provider,
      providerOrderId: baseOrder.providerOrderId,
      amountPaise: baseOrder.amountPaise,
      amountInr: baseOrder.amountInr,
      currency: baseOrder.currency,
      durationDays: baseOrder.durationDays,
      purpose: baseOrder.purpose,
      role: baseOrder.role,
      registrationIntentId: baseOrder.registrationIntentId,
      checkoutKeyId: baseOrder.checkoutKeyId,
      checkoutName: baseOrder.checkoutName,
      checkoutDescription: baseOrder.checkoutDescription,
      prefillEmail: (email != null && email.trim().isNotEmpty)
          ? email.trim()
          : baseOrder.prefillEmail,
      prefillName: (name != null && name.trim().isNotEmpty) ? name.trim() : null,
      prefillContact: (mobile != null && mobile.trim().isNotEmpty)
          ? mobile.trim()
          : null,
    );
  }

  Future<RazorpayCheckoutResult> launchCheckout(PaymentOrderInfo order) {
    validateRazorpayClientKeyId(order.checkoutKeyId);
    return _checkoutLauncher(order);
  }

  Future<PaymentVerifyResult> verifyPayment({
    required String orderId,
    required String providerOrderId,
    required String providerPaymentId,
    required String providerSignature,
  }) async {
    final res = await _apiClient.post('/api/payments/verify', body: {
      'orderId': orderId,
      'providerOrderId': providerOrderId,
      'providerPaymentId': providerPaymentId,
      'providerSignature': providerSignature,
    });
    return PaymentVerifyResult.fromMap(res as Map<String, dynamic>);
  }

  Future<Map<String, dynamic>> fetchOrderStatus(String orderId) async {
    final res = await _apiClient.get('/api/payments/orders/$orderId/status');
    return res as Map<String, dynamic>;
  }

  Future<SubscriptionStatusDetail> fetchSubscriptionStatus() async {
    final res = await _apiClient.get('/api/payments/subscription-status');
    return SubscriptionStatusDetail.fromMap(res as Map<String, dynamic>);
  }
}
