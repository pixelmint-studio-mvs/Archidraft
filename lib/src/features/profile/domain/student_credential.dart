import '../../verification/domain/certificate_links.dart';

class StudentCredential {
  final String id;
  final String type;
  final String title;
  final String description;
  final String referenceId;
  final DateTime issuedAt;
  final String? certificateObjectKey;
  final String? verificationToken;
  final String? lessonTitle;
  final String? moduleTitle;

  StudentCredential({
    required this.id,
    required this.type,
    required this.title,
    required this.description,
    required this.referenceId,
    required this.issuedAt,
    this.certificateObjectKey,
    this.verificationToken,
    this.lessonTitle,
    this.moduleTitle,
  });

  bool get isLessonCompletion => type == 'LESSON_COMPLETION';
  bool get isModuleCertification =>
      type == 'MODULE_CERTIFICATION' || type == 'MODULE_COMPLETION';

  String get displayTitle {
    if (lessonTitle != null && lessonTitle!.isNotEmpty) {
      return lessonTitle!;
    }
    if (isModuleCertification && moduleTitle != null && moduleTitle!.isNotEmpty) {
      return '$moduleTitle — $title';
    }
    return title;
  }

  String get verificationLookupId =>
      (verificationToken != null && verificationToken!.trim().isNotEmpty)
          ? verificationToken!.trim()
          : id;

  String get publicVerificationUrl => buildPublicVerificationUrl(
        credentialId: id,
        verificationToken: verificationToken,
      );

  String get linkedInAddUrl => buildLinkedInAddCertificationUrl(
        certificateName: displayTitle,
        credentialId: id,
        issuedAt: issuedAt,
        verificationToken: verificationToken,
      );

  factory StudentCredential.fromJson(Map<String, dynamic> json) {
    return StudentCredential(
      id: json['id'] as String,
      type: json['type'] as String,
      title: json['title'] as String,
      description: json['description'] as String? ?? '',
      referenceId: json['referenceId'] as String,
      issuedAt: DateTime.parse(json['issuedAt'] as String),
      certificateObjectKey: json['certificateObjectKey'] as String?,
      verificationToken: json['verificationToken'] as String?,
      lessonTitle: json['lessonTitle'] as String?,
      moduleTitle: json['moduleTitle'] as String?,
    );
  }
}
