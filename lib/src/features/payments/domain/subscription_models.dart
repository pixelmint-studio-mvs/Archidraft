import 'package:flutter/foundation.dart';

const int kAnnualAccessPriceInr = 1000;
const int kAnnualAccessPricePaise = 100000;
const String kAnnualAccessCurrency = 'INR';
const int kAnnualAccessDurationDays = 365;

String formatInrAmount(int amountInr) {
  final negative = amountInr < 0;
  final digits = amountInr.abs().toString();
  if (digits.length <= 3) return '${negative ? '-' : ''}₹$digits';
  final lastThree = digits.substring(digits.length - 3);
  final rest = digits.substring(0, digits.length - 3);
  final formattedRest = rest.replaceAllMapped(
    RegExp(r'\B(?=(\d{2})+(?!\d))'),
    (_) => ',',
  );
  return '${negative ? '-' : ''}₹$formattedRest,$lastThree';
}

enum DistributionChannel { web, playStore, appStore, direct }

DistributionChannel resolveDistributionChannel() {
  if (kIsWeb) return DistributionChannel.web;
  const raw = String.fromEnvironment('DISTRIBUTION_CHANNEL');
  final normalized = raw.trim().toLowerCase();
  if (normalized == 'play_store' || normalized == 'google_play') {
    return DistributionChannel.playStore;
  }
  if (normalized == 'app_store' || normalized == 'apple_app_store') {
    return DistributionChannel.appStore;
  }
  if (normalized == 'direct' || normalized == 'sideload') {
    return DistributionChannel.direct;
  }
  if (defaultTargetPlatform == TargetPlatform.iOS) {
    return DistributionChannel.appStore;
  }
  // Direct APK & desktop builds default to direct Razorpay checkout unless explicitly built for Google Play Store
  return DistributionChannel.direct;
}

class SubscriptionSummary {
  final bool paymentRequired;
  final bool entitled;
  final String reasonCode;
  final String status;
  final DateTime? startsAt;
  final DateTime? expiresAt;
  final int? daysRemaining;
  final bool renewalEligible;
  final int? amountInr;
  final int? amountPaise;

  const SubscriptionSummary({
    required this.paymentRequired,
    required this.entitled,
    required this.reasonCode,
    required this.status,
    this.startsAt,
    this.expiresAt,
    this.daysRemaining,
    required this.renewalEligible,
    this.amountInr,
    this.amountPaise,
  });

  bool get isBlocking => paymentRequired && !entitled;

  bool get isExpiringSoon =>
      entitled &&
      paymentRequired &&
      daysRemaining != null &&
      daysRemaining! > 0 &&
      daysRemaining! <= 30;

  factory SubscriptionSummary.fromMap(Map<String, dynamic> map) {
    DateTime? parseDt(dynamic value) {
      if (value == null) return null;
      return DateTime.tryParse(value.toString());
    }

    return SubscriptionSummary(
      paymentRequired: map['paymentRequired'] == true,
      entitled: map['entitled'] != false,
      reasonCode: (map['reasonCode'] as String?) ?? 'FREE_ROLE',
      status: (map['status'] as String?) ?? 'NONE',
      startsAt: parseDt(map['startsAt']),
      expiresAt: parseDt(map['expiresAt']),
      daysRemaining: (map['daysRemaining'] as num?)?.toInt(),
      renewalEligible: map['renewalEligible'] == true,
      amountInr: (map['amountInr'] as num?)?.toInt() ??
          (map['configuredAmountInr'] as num?)?.toInt(),
      amountPaise: (map['amountPaise'] as num?)?.toInt() ??
          (map['configuredAmountPaise'] as num?)?.toInt(),
    );
  }
}

class RegistrationIntentInfo {
  final String id;
  final String role;
  final String status;
  final String paymentStatus;
  final String? paymentOrderId;
  final DateTime? expiresAt;
  final String? contactMasked;
  final String? intentToken;
  final int? amountInr;
  final int? amountPaise;

  const RegistrationIntentInfo({
    required this.id,
    required this.role,
    required this.status,
    required this.paymentStatus,
    this.paymentOrderId,
    this.expiresAt,
    this.contactMasked,
    this.intentToken,
    this.amountInr,
    this.amountPaise,
  });

  bool get isPaid => status == 'PAID' && paymentStatus == 'CAPTURED';

  factory RegistrationIntentInfo.fromMap(
    Map<String, dynamic> map, {
    String? intentToken,
  }) {
    return RegistrationIntentInfo(
      id: (map['id'] as String?) ?? '',
      role: ((map['role'] as String?) ?? '').toUpperCase(),
      status: ((map['status'] as String?) ?? 'AWAITING_PAYMENT').toUpperCase(),
      paymentStatus:
          ((map['paymentStatus'] ?? map['payment_status']) as String? ?? 'PENDING')
              .toUpperCase(),
      paymentOrderId:
          (map['paymentOrderId'] ?? map['payment_order_id']) as String?,
      expiresAt: DateTime.tryParse(
        ((map['expiresAt'] ?? map['expires_at']) ?? '').toString(),
      ),
      contactMasked:
          (map['contactMasked'] ?? map['contact_masked']) as String?,
      intentToken: intentToken,
      amountInr: (map['amountInr'] as num?)?.toInt(),
      amountPaise: (map['amountPaise'] as num?)?.toInt(),
    );
  }
}

class PaymentOrderInfo {
  final String orderId;
  final String internalReceipt;
  final String provider;
  final String providerOrderId;
  final int amountPaise;
  final int amountInr;
  final String currency;
  final int durationDays;
  final String purpose;
  final String role;
  final String? registrationIntentId;
  final String checkoutKeyId;
  final String checkoutName;
  final String checkoutDescription;
  final String? prefillEmail;
  final String? prefillName;
  final String? prefillContact;

  const PaymentOrderInfo({
    required this.orderId,
    required this.internalReceipt,
    required this.provider,
    required this.providerOrderId,
    required this.amountPaise,
    required this.amountInr,
    required this.currency,
    required this.durationDays,
    required this.purpose,
    required this.role,
    this.registrationIntentId,
    required this.checkoutKeyId,
    required this.checkoutName,
    required this.checkoutDescription,
    this.prefillEmail,
    this.prefillName,
    this.prefillContact,
  });

  factory PaymentOrderInfo.fromResponse(Map<String, dynamic> data) {
    final order = (data['order'] as Map<String, dynamic>?) ?? const {};
    final checkout = (data['checkout'] as Map<String, dynamic>?) ?? const {};
    final prefill = (checkout['prefill'] as Map<String, dynamic>?) ?? const {};

    return PaymentOrderInfo(
      orderId: (order['orderId'] as String?) ?? '',
      internalReceipt: (order['internalReceipt'] as String?) ?? '',
      provider: (order['provider'] as String?) ?? 'RAZORPAY',
      providerOrderId:
          (order['providerOrderId'] ?? checkout['orderId'] ?? '') as String,
      amountPaise: (order['amountPaise'] as num?)?.toInt() ?? kAnnualAccessPricePaise,
      amountInr: (order['amountInr'] as num?)?.toInt() ?? kAnnualAccessPriceInr,
      currency: (order['currency'] as String?) ?? kAnnualAccessCurrency,
      durationDays: (order['durationDays'] as num?)?.toInt() ?? kAnnualAccessDurationDays,
      purpose: (order['purpose'] as String?) ?? 'REGISTRATION',
      role: (order['role'] as String?) ?? 'STUDENT',
      registrationIntentId: order['registrationIntentId'] as String?,
      checkoutKeyId: (checkout['keyId'] as String?) ?? '',
      checkoutName: (checkout['name'] as String?) ?? 'ARCHI DRAFT',
      checkoutDescription:
          (checkout['description'] as String?) ?? 'Annual Membership Access (365 Days)',
      prefillEmail: prefill['email'] as String?,
      prefillName: prefill['name'] as String?,
      prefillContact: prefill['contact'] as String?,
    );
  }
}

class PaymentVerifyResult {
  final bool verified;
  final bool alreadyProcessed;
  final String orderId;
  final String transactionId;
  final String providerPaymentId;
  final String paymentStatus;
  final String purpose;
  final String role;
  final String? registrationIntentId;
  final bool registrationCompleted;
  final DateTime? entitlementStartsAt;
  final DateTime? entitlementExpiresAt;

  const PaymentVerifyResult({
    required this.verified,
    required this.alreadyProcessed,
    required this.orderId,
    required this.transactionId,
    required this.providerPaymentId,
    required this.paymentStatus,
    required this.purpose,
    required this.role,
    this.registrationIntentId,
    required this.registrationCompleted,
    this.entitlementStartsAt,
    this.entitlementExpiresAt,
  });

  factory PaymentVerifyResult.fromMap(Map<String, dynamic> map) {
    final ent = map['entitlement'] as Map<String, dynamic>?;
    return PaymentVerifyResult(
      verified: map['verified'] == true,
      alreadyProcessed: map['alreadyProcessed'] == true,
      orderId: (map['orderId'] as String?) ?? '',
      transactionId: (map['transactionId'] as String?) ?? '',
      providerPaymentId: (map['providerPaymentId'] as String?) ?? '',
      paymentStatus: (map['paymentStatus'] as String?) ?? '',
      purpose: (map['purpose'] as String?) ?? 'REGISTRATION',
      role: (map['role'] as String?) ?? '',
      registrationIntentId: map['registrationIntentId'] as String?,
      registrationCompleted: map['registrationCompleted'] == true,
      entitlementStartsAt: ent != null
          ? DateTime.tryParse((ent['starts_at'] ?? ent['startsAt'] ?? '').toString())
          : null,
      entitlementExpiresAt: ent != null
          ? DateTime.tryParse((ent['expires_at'] ?? ent['expiresAt'] ?? '').toString())
          : null,
    );
  }
}

class PlanCatalogInfo {
  final int annualPriceInr;
  final int annualPricePaise;
  final String currency;
  final int durationDays;
  final bool razorpayConfigured;
  final String? razorpayKeyId;
  final bool googlePlayAlternativeBillingEnrolled;
  final bool appleExternalPurchaseEnrolled;
  final Map<String, bool> rolePaymentRequired;
  final Map<String, int> roleAmountInr;
  final Map<String, int> roleAmountPaise;

  const PlanCatalogInfo({
    required this.annualPriceInr,
    required this.annualPricePaise,
    required this.currency,
    required this.durationDays,
    required this.razorpayConfigured,
    this.razorpayKeyId,
    required this.googlePlayAlternativeBillingEnrolled,
    required this.appleExternalPurchaseEnrolled,
    this.rolePaymentRequired = const {
      'ENGINEER': false,
      'ADMIN': false,
      'STUDENT': true,
      'DRAUGHTSMAN': true,
    },
    this.roleAmountInr = const {
      'ENGINEER': 0,
      'ADMIN': 0,
      'STUDENT': kAnnualAccessPriceInr,
      'DRAUGHTSMAN': kAnnualAccessPriceInr,
    },
    this.roleAmountPaise = const {
      'ENGINEER': 0,
      'ADMIN': 0,
      'STUDENT': kAnnualAccessPricePaise,
      'DRAUGHTSMAN': kAnnualAccessPricePaise,
    },
  });

  const PlanCatalogInfo.defaultCatalog()
      : annualPriceInr = kAnnualAccessPriceInr,
        annualPricePaise = kAnnualAccessPricePaise,
        currency = kAnnualAccessCurrency,
        durationDays = kAnnualAccessDurationDays,
        razorpayConfigured = false,
        razorpayKeyId = null,
        googlePlayAlternativeBillingEnrolled = false,
        appleExternalPurchaseEnrolled = false,
        rolePaymentRequired = const {
          'ENGINEER': false,
          'ADMIN': false,
          'STUDENT': true,
          'DRAUGHTSMAN': true,
        },
        roleAmountInr = const {
          'ENGINEER': 0,
          'ADMIN': 0,
          'STUDENT': kAnnualAccessPriceInr,
          'DRAUGHTSMAN': kAnnualAccessPriceInr,
        },
        roleAmountPaise = const {
          'ENGINEER': 0,
          'ADMIN': 0,
          'STUDENT': kAnnualAccessPricePaise,
          'DRAUGHTSMAN': kAnnualAccessPricePaise,
        };

  bool isPaymentRequiredForRole(String? role) {
    if (role == null) return false;
    final upper = role.trim().toUpperCase();
    if (!isPaidAccessRole(upper)) return false;
    return rolePaymentRequired[upper] ?? true;
  }

  int configuredAmountInrForRole(String? role) {
    if (role == null) return 0;
    final upper = role.trim().toUpperCase();
    if (!isPaidAccessRole(upper)) return 0;
    return roleAmountInr[upper] ?? kAnnualAccessPriceInr;
  }

  int amountInrForRole(String? role) {
    if (!isPaymentRequiredForRole(role)) return 0;
    return configuredAmountInrForRole(role);
  }

  int amountPaiseForRole(String? role) {
    return amountInrForRole(role) * 100;
  }

  factory PlanCatalogInfo.fromMap(Map<String, dynamic> map) {
    final providers = (map['providers'] as Map<String, dynamic>?) ?? const {};
    final rzp = (providers['razorpay'] as Map<String, dynamic>?) ?? const {};
    final gp = (providers['googlePlay'] as Map<String, dynamic>?) ?? const {};
    final apple = (providers['appleIap'] as Map<String, dynamic>?) ?? const {};
    final portalSettings =
        (map['portalPaymentSettings'] as Map<String, dynamic>?) ?? const {};
    final rawPlans = map['plans'];

    final plansByRole = <String, Map<String, dynamic>>{};
    if (rawPlans is Map<String, dynamic>) {
      for (final entry in rawPlans.entries) {
        if (entry.value is Map<String, dynamic>) {
          plansByRole[entry.key.toUpperCase()] =
              entry.value as Map<String, dynamic>;
        }
      }
    } else if (rawPlans is List) {
      for (final item in rawPlans) {
        if (item is Map<String, dynamic>) {
          final r = (item['role'] as String?)?.trim().toUpperCase();
          if (r != null && r.isNotEmpty) {
            plansByRole[r] = item;
          }
        }
      }
    }

    bool resolveRoleRequired(String roleKey, String settingKey) {
      if (portalSettings.containsKey(settingKey)) {
        return portalSettings[settingKey] == true;
      }
      final plan = plansByRole[roleKey];
      if (plan != null && plan.containsKey('paymentRequired')) {
        return plan['paymentRequired'] == true;
      }
      return true;
    }

    int resolveRoleAmountInr(String roleKey, String amountSettingKey) {
      final fromSettings = (portalSettings[amountSettingKey] as num?)?.toInt();
      if (fromSettings != null && fromSettings >= 1) {
        return fromSettings;
      }
      final plan = plansByRole[roleKey];
      final fromPlanConfigured = (plan?['configuredAmountInr'] as num?)?.toInt();
      if (fromPlanConfigured != null && fromPlanConfigured >= 1) {
        return fromPlanConfigured;
      }
      final fromPlanAmt = (plan?['amountInr'] as num?)?.toInt();
      if (fromPlanAmt != null && fromPlanAmt >= 1) {
        return fromPlanAmt;
      }
      return kAnnualAccessPriceInr;
    }

    final studentAmt = resolveRoleAmountInr('STUDENT', 'studentAmountInr');
    final draughtsmanAmt =
        resolveRoleAmountInr('DRAUGHTSMAN', 'draughtsmanAmountInr');

    return PlanCatalogInfo(
      annualPriceInr: studentAmt,
      annualPricePaise: studentAmt * 100,
      currency: (map['currency'] as String?) ?? kAnnualAccessCurrency,
      durationDays: (map['durationDays'] as num?)?.toInt() ?? kAnnualAccessDurationDays,
      razorpayConfigured: rzp['configured'] == true || rzp['enabled'] == true,
      razorpayKeyId: (rzp['keyId'] as String?)?.trim(),
      googlePlayAlternativeBillingEnrolled: gp['alternativeBillingEnrolled'] == true,
      appleExternalPurchaseEnrolled: apple['externalPurchaseEnrolled'] == true,
      rolePaymentRequired: {
        'ENGINEER': false,
        'ADMIN': false,
        'STUDENT': resolveRoleRequired('STUDENT', 'studentPaymentEnabled'),
        'DRAUGHTSMAN':
            resolveRoleRequired('DRAUGHTSMAN', 'draughtsmanPaymentEnabled'),
      },
      roleAmountInr: {
        'ENGINEER': 0,
        'ADMIN': 0,
        'STUDENT': studentAmt,
        'DRAUGHTSMAN': draughtsmanAmt,
      },
      roleAmountPaise: {
        'ENGINEER': 0,
        'ADMIN': 0,
        'STUDENT': studentAmt * 100,
        'DRAUGHTSMAN': draughtsmanAmt * 100,
      },
    );
  }
}

class PaymentHistoryEntry {
  final String id;
  final String provider;
  final String? providerOrderId;
  final String? providerPaymentId;
  final int amountPaise;
  final String currency;
  final String paymentStatus;
  final DateTime? capturedAt;
  final DateTime? createdAt;

  const PaymentHistoryEntry({
    required this.id,
    required this.provider,
    this.providerOrderId,
    this.providerPaymentId,
    required this.amountPaise,
    required this.currency,
    required this.paymentStatus,
    this.capturedAt,
    this.createdAt,
  });

  factory PaymentHistoryEntry.fromMap(Map<String, dynamic> map) {
    return PaymentHistoryEntry(
      id: (map['id'] as String?) ?? '',
      provider: (map['provider'] as String?) ?? 'RAZORPAY',
      providerOrderId: map['provider_order_id'] as String?,
      providerPaymentId: map['provider_payment_id'] as String?,
      amountPaise: (map['amount_paise'] as num?)?.toInt() ?? kAnnualAccessPricePaise,
      currency: (map['currency'] as String?) ?? kAnnualAccessCurrency,
      paymentStatus: ((map['payment_status'] as String?) ?? 'CREATED').toUpperCase(),
      capturedAt: DateTime.tryParse((map['captured_at'] ?? '').toString()),
      createdAt: DateTime.tryParse((map['created_at'] ?? '').toString()),
    );
  }
}

class SubscriptionStatusDetail {
  final bool registered;
  final String? role;
  final String? verificationStatus;
  final bool paymentRequired;
  final bool entitled;
  final String reasonCode;
  final String message;
  final bool hasExpiredPastEntitlement;
  final DateTime? startsAt;
  final DateTime? expiresAt;
  final int daysRemaining;
  final RegistrationIntentInfo? activeRegistrationIntent;
  final List<PaymentHistoryEntry> paymentHistory;
  final int amountInr;
  final int amountPaise;

  const SubscriptionStatusDetail({
    required this.registered,
    this.role,
    this.verificationStatus,
    required this.paymentRequired,
    required this.entitled,
    required this.reasonCode,
    required this.message,
    required this.hasExpiredPastEntitlement,
    this.startsAt,
    this.expiresAt,
    required this.daysRemaining,
    this.activeRegistrationIntent,
    required this.paymentHistory,
    this.amountInr = kAnnualAccessPriceInr,
    this.amountPaise = kAnnualAccessPricePaise,
  });

  factory SubscriptionStatusDetail.fromMap(Map<String, dynamic> map) {
    final activeMap = map['activeRegistrationIntent'] as Map<String, dynamic>?;
    final rawPayments = (map['paymentHistory'] as List?) ?? const [];
    final resolvedInr = (map['configuredAmountInr'] as num?)?.toInt() ??
        (map['amountInr'] as num?)?.toInt() ??
        kAnnualAccessPriceInr;

    return SubscriptionStatusDetail(
      registered: map['registered'] == true,
      role: map['role'] as String?,
      verificationStatus: map['verificationStatus'] as String?,
      paymentRequired: map['paymentRequired'] == true,
      entitled: map['entitled'] == true,
      reasonCode: (map['reasonCode'] as String?) ?? 'SUBSCRIPTION_REQUIRED',
      message: (map['message'] as String?) ?? '',
      hasExpiredPastEntitlement: map['hasExpiredPastEntitlement'] == true,
      startsAt: DateTime.tryParse((map['startsAt'] ?? '').toString()),
      expiresAt: DateTime.tryParse((map['expiresAt'] ?? '').toString()),
      daysRemaining: (map['daysRemaining'] as num?)?.toInt() ?? 0,
      activeRegistrationIntent:
          activeMap != null ? RegistrationIntentInfo.fromMap(activeMap) : null,
      paymentHistory: rawPayments
          .whereType<Map<String, dynamic>>()
          .map(PaymentHistoryEntry.fromMap)
          .toList(),
      amountInr: resolvedInr,
      amountPaise: (map['configuredAmountPaise'] as num?)?.toInt() ??
          (map['amountPaise'] as num?)?.toInt() ??
          (resolvedInr * 100),
    );
  }
}

bool isPaidAccessRole(String? role) {
  if (role == null) return false;
  final upper = role.trim().toUpperCase();
  return upper == 'STUDENT' || upper == 'DRAUGHTSMAN';
}
