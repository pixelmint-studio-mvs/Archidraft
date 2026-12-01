import 'package:flutter/foundation.dart';

import 'razorpay_checkout_stub.dart'
    if (dart.library.js_interop) 'razorpay_checkout_web.dart'
    if (dart.library.io) 'razorpay_checkout_mobile.dart' as impl;

const bool kIsStagingRazorpayEnv =
    bool.fromEnvironment('STAGING', defaultValue: false);
const String kConfiguredRazorpayKeyId =
    String.fromEnvironment('RAZORPAY_KEY_ID', defaultValue: '');

/// Enforces strict Live vs Test Razorpay key isolation on the client.
/// Never reads or stores secret keys; validates only the public Key ID prefix and build parity.
String validateRazorpayClientKeyId(
  String keyId, {
  String? configuredKeyId,
  bool? isStaging,
  bool? isReleaseMode,
}) {
  final trimmed = keyId.trim();
  if (trimmed.isEmpty) {
    throw const RazorpayCheckoutFailedException(
      'Missing Razorpay Key ID from server.',
      code: 'MISSING_KEY_ID',
    );
  }

  final staging = isStaging ?? kIsStagingRazorpayEnv;
  final release = isReleaseMode ?? kReleaseMode;
  final configured = (configuredKeyId ?? kConfiguredRazorpayKeyId).trim();

  if (staging) {
    if (trimmed.startsWith('rzp_live_') || configured.startsWith('rzp_live_')) {
      throw const RazorpayCheckoutFailedException(
        'Live Razorpay keys cannot be used in staging builds.',
        code: 'LIVE_KEY_IN_TEST_ENV',
      );
    }
    return trimmed;
  }

  if (configured.isNotEmpty) {
    if (release && !configured.startsWith('rzp_live_')) {
      throw const RazorpayCheckoutFailedException(
        'Production release build RAZORPAY_KEY_ID must begin with rzp_live_.',
        code: 'INVALID_LIVE_CREDENTIALS',
      );
    }
    if (trimmed != configured) {
      throw const RazorpayCheckoutFailedException(
        'Server checkout Key ID does not match the configured build RAZORPAY_KEY_ID.',
        code: 'RAZORPAY_KEY_MISMATCH',
      );
    }
  }

  if (release && !trimmed.startsWith('rzp_live_')) {
    throw const RazorpayCheckoutFailedException(
      'Production release builds require a live Razorpay Key ID (rzp_live_).',
      code: 'INVALID_LIVE_CREDENTIALS',
    );
  }

  return trimmed;
}

class RazorpayCheckoutResult {
  final String razorpayPaymentId;
  final String razorpayOrderId;
  final String razorpaySignature;

  const RazorpayCheckoutResult({
    required this.razorpayPaymentId,
    required this.razorpayOrderId,
    required this.razorpaySignature,
  });
}

class RazorpayCheckoutCancelledException implements Exception {
  final String message;
  const RazorpayCheckoutCancelledException([
    this.message = 'Payment window was closed before completion.',
  ]);

  @override
  String toString() => message;
}

class RazorpayCheckoutFailedException implements Exception {
  final String message;
  final String? code;
  final String? reason;
  const RazorpayCheckoutFailedException(
    this.message, {
    this.code,
    this.reason,
  });

  @override
  String toString() => message;
}

Future<RazorpayCheckoutResult> openRazorpayCheckout({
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
  final validatedKeyId = validateRazorpayClientKeyId(keyId);
  return impl.openRazorpayCheckoutImpl(
    keyId: validatedKeyId,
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

Future<RazorpayCheckoutResult> openRazorpayWebCheckout({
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
  return openRazorpayCheckout(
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
