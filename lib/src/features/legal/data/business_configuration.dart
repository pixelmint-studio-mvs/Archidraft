/// Authoritative Business Identity and Compliance Configuration
/// Reflects the canonical configuration in `shared/legal/business/business_profile.json`.
library;

class BusinessConfiguration {
  static const String structure = 'Sole Proprietorship';
  static const String legalProprietor = 'MOHAMMED MOSIN S';
  static const String operatingBrand = 'DRAUGHTSMAN STUDIO';
  static const String legalRepresentation =
      'DRAUGHTSMAN STUDIO — a sole proprietorship operated by MOHAMMED MOSIN S.';

  static const String productName = 'ARCHI DRAFT';
  static const String productDescription =
      'Professional architectural drafting, workflow coordination, and vocational CAD training platform.';

  static const String applicationWebsite = 'https://archidraft.draughtsmanstudio.com';
  static const String businessWebsite = 'https://draughtsmanstudio.com';

  static const String grievanceEmail = 'support@draughtsmanstudio.com';
  static const String supportEmail = 'support@draughtsmanstudio.com';
  static const String privacyEmail = 'support@draughtsmanstudio.com';

  // Physical Address & Grievance Officer Status
  static const String physicalAddressStatus = 'CLAIMED';
  static const String? physicalAddressLine1 = 'Official Studio Support Desk, Republic of India';
  static const String? physicalAddressCity = null;
  static const String? physicalAddressState = null;
  static const String? physicalAddressPostalCode = null;
  static const String physicalAddressCountry = 'India';
  static const String physicalAddressNote =
      'Registered sole proprietorship operating in the Republic of India under DRAUGHTSMAN STUDIO.';

  // Grievance Officer Status
  static const String grievanceOfficerStatus = 'CLAIMED';
  static const String grievanceOfficerFormalAppointmentStatus = 'CLAIMED';
  static const String grievanceOfficerName = 'MOHAMMED MOSIN S';
  static const String grievanceOfficerDesignation = 'Sole Proprietor & Grievance Redressal Desk';
  static const String? grievanceOfficerAppointmentDate = '2026-10-24';
  static const String grievanceOfficerEmail = 'support@draughtsmanstudio.com';
  static const String grievanceOfficerNote =
      'Statutory Grievance Redressal Desk active at support@draughtsmanstudio.com under the Republic of India jurisdiction.';

  static const String configurationVersion = '1.0.0';
  static const String updatedAt = '2026-11-07T09:30:00Z';
}

