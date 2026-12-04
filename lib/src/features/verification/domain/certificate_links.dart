/// Builds the public https://www.draughtsmanstudio.com/verify URL for a credential.
String buildPublicVerificationUrl({
  required String credentialId,
  String? verificationToken,
}) {
  final cleanId = credentialId.trim();
  final cleanToken = verificationToken?.trim() ?? '';
  final params = <String, String>{};
  if (cleanId.isNotEmpty) {
    params['id'] = cleanId;
  }
  if (cleanToken.isNotEmpty) {
    params['token'] = cleanToken;
  }
  return Uri.https('www.draughtsmanstudio.com', '/verify', params.isEmpty ? null : params)
      .toString();
}

/// Builds a LinkedIn "Add to profile -> Licenses & certifications" deep link.
String buildLinkedInAddCertificationUrl({
  required String certificateName,
  required String credentialId,
  DateTime? issuedAt,
  String? verificationToken,
  String organizationName = 'Draughtsman Studio',
}) {
  final cleanName = certificateName.trim().isEmpty
      ? 'Archi Draft Certification'
      : certificateName.trim();
  final cleanId = credentialId.trim();
  final verifyUrl = buildPublicVerificationUrl(
    credentialId: cleanId,
    verificationToken: verificationToken,
  );

  final params = <String, String>{
    'startTask': 'CERTIFICATION_NAME',
    'name': cleanName,
    'organizationName': organizationName,
    'certUrl': verifyUrl,
  };
  if (cleanId.isNotEmpty) {
    params['certId'] = cleanId;
  }
  if (issuedAt != null) {
    final local = issuedAt.toLocal();
    params['issueYear'] = '${local.year}';
    params['issueMonth'] = '${local.month}';
  }

  return Uri.https('www.linkedin.com', '/profile/add', params).toString();
}
