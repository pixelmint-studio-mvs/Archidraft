import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:razorpay_flutter/razorpay_flutter.dart';

import 'razorpay_checkout.dart';

/// Thin abstraction over [Razorpay] so mobile checkout flows can be verified in VM tests.
abstract class RazorpayNativeClient {
  void on(String event, Function handler);
  void open(Map<String, dynamic> options);
  void clear();
}

class _FlutterRazorpayNativeClient implements RazorpayNativeClient {
  final Razorpay _razorpay = Razorpay();

  @override
  void on(String event, Function handler) => _razorpay.on(event, handler);

  @override
  void open(Map<String, dynamic> options) => _razorpay.open(options);

  @override
  void clear() => _razorpay.clear();
}

typedef RazorpayNativeClientFactory = RazorpayNativeClient Function();

RazorpayNativeClient _defaultClientFactory() => _FlutterRazorpayNativeClient();

String _mapNativeErrorCode(int? code) {
  switch (code) {
    case Razorpay.NETWORK_ERROR:
      return 'NETWORK_ERROR';
    case Razorpay.INVALID_OPTIONS:
      return 'INVALID_OPTIONS';
    case Razorpay.PAYMENT_CANCELLED:
      return 'PAYMENT_CANCELLED';
    case Razorpay.TLS_ERROR:
      return 'TLS_ERROR';
    case Razorpay.INCOMPATIBLE_PLUGIN:
      return 'INCOMPATIBLE_PLUGIN';
    default:
      return code != null ? 'RAZORPAY_ERROR_$code' : 'PAYMENT_FAILED';
  }
}

String _resolveFailureMessage(PaymentFailureResponse response) {
  final rawErr = response.error;
  final desc = rawErr?['description']?.toString().trim();
  if (desc != null && desc.isNotEmpty) return desc;

  final msg = response.message?.trim();
  if (msg != null && msg.isNotEmpty) return msg;

  if (response.code == Razorpay.NETWORK_ERROR) {
    return 'Network error during Razorpay Checkout. Check your internet connection and retry.';
  }
  if (response.code == Razorpay.TLS_ERROR) {
    return 'Secure TLS connection failed while opening Razorpay Checkout.';
  }
  return 'Payment was declined or failed to complete.';
}

Future<RazorpayCheckoutResult> runRazorpayMobileCheckout({
  required String keyId,
  required String orderId,
  required int amountPaise,
  required String currency,
  required String name,
  required String description,
  String? prefillEmail,
  String? prefillName,
  String? prefillContact,
  RazorpayNativeClientFactory? clientFactory,
  TargetPlatform? targetPlatform,
  Duration? timeout,
}) async {
  final platform = targetPlatform ?? defaultTargetPlatform;
  if (kIsWeb ||
      (platform != TargetPlatform.android && platform != TargetPlatform.iOS)) {
    throw UnsupportedError(
      'Razorpay native checkout is supported only on Android and iOS builds.',
    );
  }

  final validatedKeyId = validateRazorpayClientKeyId(keyId);
  final trimmedOrderId = orderId.trim();
  if (trimmedOrderId.isEmpty) {
    throw const RazorpayCheckoutFailedException(
      'Missing backend Razorpay order ID.',
      code: 'MISSING_ORDER_ID',
    );
  }
  if (amountPaise <= 0) {
    throw const RazorpayCheckoutFailedException(
      'Invalid backend payment amount.',
      code: 'INVALID_AMOUNT',
    );
  }

  final client = (clientFactory ?? _defaultClientFactory)();
  final completer = Completer<RazorpayCheckoutResult>();

  void safeClear() {
    try {
      client.clear();
    } catch (_) {
      // Best-effort listener cleanup.
    }
  }

  void completeSuccess(RazorpayCheckoutResult result) {
    if (completer.isCompleted) return;
    safeClear();
    completer.complete(result);
  }

  void completeError(Object error) {
    if (completer.isCompleted) return;
    safeClear();
    completer.completeError(error);
  }

  client.on(Razorpay.EVENT_PAYMENT_SUCCESS, (dynamic rawResponse) {
    if (rawResponse is! PaymentSuccessResponse) {
      completeError(
        const RazorpayCheckoutFailedException(
          'Unexpected Razorpay success payload received.',
          code: 'INVALID_RESPONSE',
        ),
      );
      return;
    }

    final paymentId = (rawResponse.paymentId ?? '').trim();
    final signature = (rawResponse.signature ?? '').trim();
    final returnedOrderId = (rawResponse.orderId ?? '').trim();
    if (paymentId.isEmpty || signature.isEmpty) {
      completeError(
        const RazorpayCheckoutFailedException(
          'Incomplete Razorpay response received.',
          code: 'INCOMPLETE_RESPONSE',
        ),
      );
      return;
    }

    completeSuccess(
      RazorpayCheckoutResult(
        razorpayPaymentId: paymentId,
        razorpayOrderId:
            returnedOrderId.isNotEmpty ? returnedOrderId : trimmedOrderId,
        razorpaySignature: signature,
      ),
    );
  });

  client.on(Razorpay.EVENT_PAYMENT_ERROR, (dynamic rawResponse) {
    if (rawResponse is! PaymentFailureResponse) {
      completeError(
        const RazorpayCheckoutFailedException(
          'Payment failed in native Razorpay Checkout.',
          code: 'PAYMENT_FAILED',
        ),
      );
      return;
    }

    if (rawResponse.code == Razorpay.PAYMENT_CANCELLED) {
      final cancelMsg = (rawResponse.message ?? '').trim();
      completeError(
        RazorpayCheckoutCancelledException(
          cancelMsg.isNotEmpty
              ? cancelMsg
              : 'Payment window was closed before completion.',
        ),
      );
      return;
    }

    final reason = rawResponse.error?['reason']?.toString().trim();
    completeError(
      RazorpayCheckoutFailedException(
        _resolveFailureMessage(rawResponse),
        code: _mapNativeErrorCode(rawResponse.code),
        reason: (reason != null && reason.isNotEmpty) ? reason : null,
      ),
    );
  });

  client.on(Razorpay.EVENT_EXTERNAL_WALLET, (dynamic rawResponse) {
    final walletName = rawResponse is ExternalWalletResponse
        ? (rawResponse.walletName ?? '').trim()
        : '';
    final label = walletName.isNotEmpty ? ' ($walletName)' : '';
    completeError(
      RazorpayCheckoutFailedException(
        'External wallet checkout$label exited before in-app confirmation. Use "Check Status" or retry if amount was not debited.',
        code: 'EXTERNAL_WALLET',
        reason: walletName.isNotEmpty ? walletName : null,
      ),
    );
  });

  final prefillMap = <String, dynamic>{
    if (prefillName != null && prefillName.trim().isNotEmpty)
      'name': prefillName.trim(),
    if (prefillEmail != null && prefillEmail.trim().isNotEmpty)
      'email': prefillEmail.trim(),
    if (prefillContact != null && prefillContact.trim().isNotEmpty)
      'contact': prefillContact.trim(),
  };

  final options = <String, dynamic>{
    'key': validatedKeyId,
    'amount': amountPaise,
    'currency': currency.trim().toUpperCase(),
    'name': name,
    'description': description,
    'order_id': trimmedOrderId,
    if (prefillMap.isNotEmpty) 'prefill': prefillMap,
    'theme': const <String, dynamic>{'color': '#18508D'},
    'retry': const <String, dynamic>{'enabled': true, 'max_count': 2},
  };

  runZonedGuarded(() {
    client.open(options);
  }, (error, _) {
    completeError(
      RazorpayCheckoutFailedException(
        'Unable to launch native Razorpay Checkout: $error',
        code: 'CHECKOUT_LAUNCH_FAILED',
      ),
    );
  });

  if (timeout != null) {
    return completer.future.timeout(
      timeout,
      onTimeout: () {
        safeClear();
        throw const RazorpayCheckoutFailedException(
          'Timed out waiting for Razorpay Checkout completion.',
          code: 'CHECKOUT_TIMEOUT',
        );
      },
    );
  }

  return completer.future;
}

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
}) {
  return runRazorpayMobileCheckout(
    keyId: keyId,
    orderId: orderId,
    amountPaise: amountPaise,
    currency: currency,
    name: name,
    description: description,
    prefillEmail: prefillEmail,
    prefillName: prefillName,
    prefillContact: prefillContact,
  );
}
