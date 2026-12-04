import 'dart:async';
import 'dart:js_interop';
import 'dart:js_interop_unsafe';

import 'package:web/web.dart' as web;

import 'razorpay_checkout.dart';

@JS('Razorpay')
external JSFunction? get _razorpayConstructor;

@JS('Razorpay')
@staticInterop
class _RazorpayJs {
  external factory _RazorpayJs(JSObject options);
}

extension _RazorpayJsExt on _RazorpayJs {
  external void open();
  external void on(String event, JSFunction callback);
}

String _readJsString(JSObject obj, String key) {
  final raw = obj.getProperty(key.toJS);
  if (raw == null || raw.isUndefinedOrNull) return '';
  if (raw.isA<JSString>()) return (raw as JSString).toDart;
  return raw.dartify()?.toString() ?? '';
}

String? _sanitizeContact(String? rawContact) {
  if (rawContact == null) return null;
  final trimmed = rawContact.trim();
  if (trimmed.isEmpty) return null;
  final hasPlus = trimmed.startsWith('+');
  final digits = trimmed.replaceAll(RegExp(r'[^\d]'), '');
  if (digits.isEmpty) return null;
  return hasPlus ? '+$digits' : digits;
}

Future<void> _ensureCheckoutScriptLoaded() async {
  if (_razorpayConstructor != null) return;

  final doc = web.window.document;
  final existing = doc.querySelector('script[data-rzp-checkout="true"]');
  if (existing != null) {
    for (var i = 0; i < 40; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 100));
      if (_razorpayConstructor != null) return;
    }
    throw const RazorpayCheckoutFailedException(
      'Unable to initialize Razorpay checkout script.',
    );
  }

  final completer = Completer<void>();
  final script = doc.createElement('script') as web.HTMLScriptElement
    ..src = 'https://checkout.razorpay.com/v1/checkout.js'
    ..async = true;
  script.setAttribute('data-rzp-checkout', 'true');

  script.onLoad.first.then((_) {
    if (!completer.isCompleted) completer.complete();
  });
  script.onError.first.then((_) {
    if (!completer.isCompleted) {
      completer.completeError(
        const RazorpayCheckoutFailedException(
          'Failed to load Razorpay Checkout. Check network connection or blockers.',
        ),
      );
    }
  });

  doc.head?.appendChild(script);
  await completer.future.timeout(
    const Duration(seconds: 15),
    onTimeout: () => throw const RazorpayCheckoutFailedException(
      'Timed out loading Razorpay Checkout.',
    ),
  );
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
}) async {
  await _ensureCheckoutScriptLoaded();

  final completer = Completer<RazorpayCheckoutResult>();

  final cleanContact = _sanitizeContact(prefillContact);
  final prefillMap = <String, Object?>{
    if (prefillName != null && prefillName.trim().isNotEmpty) 'name': prefillName.trim(),
    if (prefillEmail != null && prefillEmail.trim().isNotEmpty) 'email': prefillEmail.trim(),
    'contact': ?cleanContact,
  };

  final options = <String, Object?>{
    'key': keyId,
    'amount': amountPaise,
    'currency': currency,
    'name': name,
    'description': description,
    'order_id': orderId,
    if (prefillMap.isNotEmpty) 'prefill': prefillMap,
    'theme': <String, Object?>{'color': '#18508D'},
    'retry': <String, Object?>{'enabled': true, 'max_count': 2},
  }.jsify() as JSObject;

  options.setProperty(
    'handler'.toJS,
    ((JSObject response) {
      if (completer.isCompleted) return;
      final paymentId = _readJsString(response, 'razorpay_payment_id');
      final rzpOrderId = _readJsString(response, 'razorpay_order_id');
      final signature = _readJsString(response, 'razorpay_signature');

      if (paymentId.isEmpty || signature.isEmpty) {
        completer.completeError(
          const RazorpayCheckoutFailedException(
            'Incomplete Razorpay response received.',
          ),
        );
        return;
      }

      completer.complete(
        RazorpayCheckoutResult(
          razorpayPaymentId: paymentId,
          razorpayOrderId: rzpOrderId.isNotEmpty ? rzpOrderId : orderId,
          razorpaySignature: signature,
        ),
      );
    }).toJS,
  );

  final modalObj = <String, Object?>{}.jsify() as JSObject;
  modalObj.setProperty(
    'ondismiss'.toJS,
    (() {
      if (!completer.isCompleted) {
        completer.completeError(const RazorpayCheckoutCancelledException());
      }
    }).toJS,
  );
  options.setProperty('modal'.toJS, modalObj);

  final rzp = _RazorpayJs(options);
  rzp.on(
    'payment.failed',
    ((JSObject failEvt) {
      if (completer.isCompleted) return;
      final errObj = failEvt.getProperty('error'.toJS);
      String desc = 'Payment was declined by payment provider.';
      String? code;
      String? reason;
      if (errObj != null && errObj.isA<JSObject>()) {
        final eo = errObj as JSObject;
        final d = _readJsString(eo, 'description');
        if (d.isNotEmpty) desc = d;
        final c = _readJsString(eo, 'code');
        code = c.isNotEmpty ? c : null;
        final r = _readJsString(eo, 'reason');
        reason = r.isNotEmpty ? r : null;
      }
      completer.completeError(
        RazorpayCheckoutFailedException(desc, code: code, reason: reason),
      );
    }).toJS,
  );

  rzp.open();
  return completer.future;
}
