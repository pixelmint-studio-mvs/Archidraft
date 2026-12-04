import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:archi_draft/src/features/verification/domain/certificate_links.dart';
import 'package:archi_draft/src/features/verification/domain/certificate_verification_result.dart';
import 'package:archi_draft/src/features/verification/presentation/certificate_verification_screen.dart';
import 'package:archi_draft/src/features/verification/providers/certificate_verification_providers.dart';

void main() {
  testWidgets('CertificateVerificationScreen renders loading indicator while verification is in progress',
      (WidgetTester tester) async {
    final completer = Completer<CertificateVerificationResult>();

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          certificateVerificationProvider('token_loading').overrideWith(
            (ref) => completer.future,
          ),
        ],
        child: const MaterialApp(
          home: CertificateVerificationScreen(token: 'token_loading'),
        ),
      ),
    );

    await tester.pump();

    expect(find.byType(CircularProgressIndicator), findsOneWidget);
    expect(find.text('Certificate Verification'), findsOneWidget);
  });

  testWidgets('CertificateVerificationScreen renders valid UI with certificate details when token is valid',
      (WidgetTester tester) async {
    final validData = {
      'id': 'cert_100',
      'title': 'Advanced Structural Drafting',
      'recipientName': 'Bob Student',
      'issuedAt': '2026-09-15T10:00:00.000Z',
      'type': 'SPECIALIZATION',
    };

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          certificateVerificationProvider('token_valid').overrideWith(
            (ref) => CertificateVerificationResult.valid(validData),
          ),
        ],
        child: const MaterialApp(
          home: CertificateVerificationScreen(token: 'token_valid'),
        ),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.text('VERIFIED CERTIFICATE'), findsOneWidget);
    expect(find.text('✓ Valid Certificate'), findsOneWidget);
    expect(find.text('Advanced Structural Drafting'), findsOneWidget);
    expect(find.text('Bob Student'), findsOneWidget);
    expect(find.text('15/9/2026'), findsOneWidget);
    expect(find.text('SPECIALIZATION'), findsOneWidget);
    expect(find.textContaining('Verified by Archi Draft'), findsOneWidget);
    expect(find.byIcon(Icons.verified), findsOneWidget);
  });

  testWidgets('CertificateVerificationScreen renders invalid UI when certificate is not found',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          certificateVerificationProvider('token_not_found').overrideWith(
            (ref) => const CertificateVerificationResult.invalid('Certificate not found'),
          ),
        ],
        child: const MaterialApp(
          home: CertificateVerificationScreen(token: 'token_not_found'),
        ),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.byIcon(Icons.error_outline), findsOneWidget);
    expect(find.text('Certificate not found'), findsOneWidget);
    expect(find.text('This certificate could not be verified in our records.'), findsOneWidget);
  });

  testWidgets('CertificateVerificationScreen renders error UI when network error occurs',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          certificateVerificationProvider('token_err').overrideWith(
            (ref) => const CertificateVerificationResult.error('Network error during verification'),
          ),
        ],
        child: const MaterialApp(
          home: CertificateVerificationScreen(token: 'token_err'),
        ),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.byIcon(Icons.error_outline), findsOneWidget);
    expect(find.text('Network error during verification'), findsOneWidget);
    expect(find.text('This certificate could not be verified in our records.'), findsOneWidget);
  });

  testWidgets('CertificateVerificationScreen functions publicly without requiring authentication state',
      (WidgetTester tester) async {
    // No auth providers or user logged in
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          certificateVerificationProvider('public_token').overrideWith(
            (ref) => CertificateVerificationResult.valid({
              'id': 'cert_public',
              'title': 'Public Diploma',
              'recipientName': 'Public Viewer',
              'issuedAt': '2026-01-01T00:00:00.000Z',
              'type': 'PUBLIC_VERIFY',
            }),
          ),
        ],
        child: const MaterialApp(
          home: CertificateVerificationScreen(token: 'public_token'),
        ),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.text('VERIFIED CERTIFICATE'), findsOneWidget);
    expect(find.text('Public Diploma'), findsOneWidget);
    expect(find.text('Public Viewer'), findsOneWidget);
  });

  testWidgets('CertificateVerificationScreen renders idle search state when token is empty',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      const ProviderScope(
        child: MaterialApp(
          home: CertificateVerificationScreen(token: ''),
        ),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.text('Enter Certificate Identifier'), findsOneWidget);
    expect(find.text('OFFICIAL REGISTRY LOOKUP'), findsOneWidget);
    expect(find.byType(TextField), findsOneWidget);
    expect(find.text('Verify'), findsOneWidget);
  });

  testWidgets('CertificateVerificationScreen renders revoked UI when certificate is formally revoked',
      (WidgetTester tester) async {
    final revokedData = {
      'id': 'cert_revoked_123',
      'title': 'Diploma in Drafting Systems',
      'recipientName': 'Revoked Student',
      'revokedAt': '2026-11-01T12:00:00.000Z',
      'revocationReason': 'Violated terms of accreditation',
    };

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          certificateVerificationProvider('token_revoked').overrideWith(
            (ref) => CertificateVerificationResult.revoked(
              credentialData: revokedData,
              error: 'This certificate has been formally revoked by administrative authority.',
            ),
          ),
        ],
        child: const MaterialApp(
          home: CertificateVerificationScreen(token: 'token_revoked'),
        ),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.text('CERTIFICATE REVOKED'), findsOneWidget);
    expect(find.text('This certificate has been formally revoked by administrative authority.'), findsOneWidget);
    expect(find.text('Violated terms of accreditation'), findsOneWidget);
    expect(find.text('Revoked Student'), findsOneWidget);
    expect(find.byIcon(Icons.gpp_bad_rounded), findsOneWidget);
  });

  test('buildPublicVerificationUrl and buildLinkedInAddCertificationUrl build valid URLs', () {
    final verifyUrl = buildPublicVerificationUrl(
      credentialId: 'DS-AD-MOD-9911',
      verificationToken: 'tok123abc',
    );
    expect(
      verifyUrl,
      'https://www.draughtsmanstudio.com/verify?id=DS-AD-MOD-9911&token=tok123abc',
    );

    final linkedInUrl = buildLinkedInAddCertificationUrl(
      certificateName: 'Architectural AutoCAD Essentials',
      credentialId: 'DS-AD-MOD-9911',
      issuedAt: DateTime(2026, 12, 4),
      verificationToken: 'tok123abc',
    );
    final parsed = Uri.parse(linkedInUrl);
    expect(parsed.host, 'www.linkedin.com');
    expect(parsed.path, '/profile/add');
    expect(parsed.queryParameters['startTask'], 'CERTIFICATION_NAME');
    expect(parsed.queryParameters['name'], 'Architectural AutoCAD Essentials');
    expect(parsed.queryParameters['organizationName'], 'Draughtsman Studio');
    expect(parsed.queryParameters['certId'], 'DS-AD-MOD-9911');
    expect(parsed.queryParameters['certUrl'], verifyUrl);
    expect(parsed.queryParameters['issueYear'], '2026');
    expect(parsed.queryParameters['issueMonth'], '12');
  });

  testWidgets('Valid verification screen renders Verify on Website and Add to LinkedIn buttons',
      (WidgetTester tester) async {
    final validData = {
      'id': 'DS-AD-MOD-5522',
      'title': 'Module Certification',
      'moduleTitle': 'Commercial CAD Drafting',
      'recipientName': 'Jane Architect',
      'issuedAt': '2026-11-15T10:00:00.000Z',
      'type': 'MODULE_COMPLETION',
      'verificationToken': 'verifytoken5522',
    };

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          certificateVerificationProvider('verifytoken5522').overrideWith(
            (ref) => CertificateVerificationResult.valid(validData),
          ),
        ],
        child: const MaterialApp(
          home: CertificateVerificationScreen(token: 'verifytoken5522'),
        ),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.text('Verify on Website'), findsOneWidget);
    expect(find.text('Add to LinkedIn'), findsOneWidget);
  });
}
