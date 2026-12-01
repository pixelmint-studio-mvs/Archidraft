import 'razorpay_checkout.dart';

Future<RazorpayCheckoutResult> openRazorpayCheckoutImpl({
  required String keyId,
  required String orderId,
  required int amountPaise,
  required String currency,
  required String name,
  required String description,
  String? prefillEmail,
  String? prefillName,
  String? prefillContact,
}) async {
  throw UnsupportedError(
    'Razorpay web checkout is available on Flutter Web. On mobile stores, use Play Billing / Apple IAP unless enrolled in authorized alternative billing.',
  );
}
