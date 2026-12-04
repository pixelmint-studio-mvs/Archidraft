import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:archi_draft/src/features/auth/data/auth_repository.dart';
import 'package:archi_draft/src/features/auth/domain/user_profile.dart';
import 'package:archi_draft/src/features/auth/presentation/login_screen.dart';
import 'package:archi_draft/src/features/auth/presentation/widgets/auth_form_field.dart';
import 'package:archi_draft/src/features/auth/providers/auth_providers.dart';
import 'package:archi_draft/src/features/legal/providers/legal_providers.dart';
import 'package:archi_draft/src/features/payments/data/payment_repository.dart';
import 'package:archi_draft/src/features/payments/domain/subscription_models.dart';
import 'package:archi_draft/src/features/payments/providers/payment_providers.dart';

void main() {
  group('LoginScreen Security & Form Initialization Tests', () {
    testWidgets(
      'LoginScreen renders email and password fields and AUTHENTICATE button',
      (WidgetTester tester) async {
        await tester.pumpWidget(
          const ProviderScope(child: MaterialApp(home: LoginScreen())),
        );

        expect(find.byType(AuthFormField), findsNWidgets(2));
        expect(find.text('AUTHENTICATE'), findsWidgets);
      },
    );

    testWidgets(
      'LoginScreen starts with empty email and password fields by default',
      (WidgetTester tester) async {
        await tester.pumpWidget(
          const ProviderScope(child: MaterialApp(home: LoginScreen())),
        );

        final textFields = tester
            .widgetList<TextField>(find.byType(TextField))
            .toList();
        expect(textFields.length, equals(2));

        // Email field controller starts empty
        expect(textFields[0].controller?.text, isEmpty);
        // Password field controller starts empty
        expect(textFields[1].controller?.text, isEmpty);
      },
    );

    testWidgets('Password field starts obscured (hidden)', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        const ProviderScope(child: MaterialApp(home: LoginScreen())),
      );

      final passwordField = tester.widget<TextField>(
        find.byType(TextField).at(1),
      );
      expect(passwordField.obscureText, isTrue);
    });

    testWidgets(
      'Empty fields preserved across all role options: ENGINEER, DRAUGHTSMAN, STUDENT',
      (WidgetTester tester) async {
        for (final role in ['ENGINEER', 'DRAUGHTSMAN', 'STUDENT']) {
          await tester.pumpWidget(
            ProviderScope(
              child: MaterialApp(home: LoginScreen(initialRole: role)),
            ),
          );
          await tester.pumpAndSettle();

          final textFields = tester
              .widgetList<TextField>(find.byType(TextField))
              .toList();
          expect(
            textFields[0].controller?.text,
            isEmpty,
            reason: 'Email must be empty for role ',
          );
          expect(
            textFields[1].controller?.text,
            isEmpty,
            reason: 'Password must be empty for role ',
          );
        }
      },
    );

    testWidgets('Form fields configure appropriate AutofillHints', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        const ProviderScope(child: MaterialApp(home: LoginScreen())),
      );

      final authFormFields = tester
          .widgetList<AuthFormField>(find.byType(AuthFormField))
          .toList();
      expect(authFormFields[0].autofillHints, contains(AutofillHints.email));
      expect(authFormFields[1].autofillHints, contains(AutofillHints.password));

      final textFields = tester
          .widgetList<TextField>(find.byType(TextField))
          .toList();
      expect(textFields[0].autofillHints, contains(AutofillHints.email));
      expect(textFields[1].autofillHints, contains(AutofillHints.password));
    });

    testWidgets('Switching initialRole resets stale form credentials', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        const ProviderScope(
          child: MaterialApp(home: LoginScreen(initialRole: 'ENGINEER')),
        ),
      );
      await tester.pumpAndSettle();

      // Simulate user entering credentials
      await tester.enterText(
        find.byType(TextField).at(0),
        'stale@archidraft.test',
      );
      await tester.enterText(find.byType(TextField).at(1), 'StalePass123!');
      await tester.pumpAndSettle();

      expect(
        tester.widget<TextField>(find.byType(TextField).at(0)).controller?.text,
        equals('stale@archidraft.test'),
      );
      expect(
        tester.widget<TextField>(find.byType(TextField).at(1)).controller?.text,
        equals('StalePass123!'),
      );

      // Role changes to DRAUGHTSMAN
      await tester.pumpWidget(
        const ProviderScope(
          child: MaterialApp(home: LoginScreen(initialRole: 'DRAUGHTSMAN')),
        ),
      );
      await tester.pumpAndSettle();

      // Verify fields were cleared
      expect(
        tester.widget<TextField>(find.byType(TextField).at(0)).controller?.text,
        isEmpty,
      );
      expect(
        tester.widget<TextField>(find.byType(TextField).at(1)).controller?.text,
        isEmpty,
      );
    });

    testWidgets(
      'Recovers interrupted PAID registration intent to /register after Firebase login when D1 profile is missing',
      (WidgetTester tester) async {
        final fakeAuth = _FakeAuthRepository(profile: null);
        final fakePayments = _FakePaymentRepository(
          activeIntent: const RegistrationIntentInfo(
            id: 'rint-paid-123',
            role: 'STUDENT',
            status: 'PAID',
            paymentStatus: 'CAPTURED',
            amountInr: 1000,
            amountPaise: 100000,
          ),
        );

        Object? routedExtra;
        bool termsAcceptedAfterResume = false;
        String? termsRoleAfterResume;

        final router = GoRouter(
          initialLocation: '/login',
          routes: [
            GoRoute(
              path: '/login',
              builder: (context, state) => const LoginScreen(),
            ),
            GoRoute(
              path: '/register',
              builder: (context, state) {
                routedExtra = state.extra;
                return Consumer(
                  builder: (context, ref, _) {
                    final terms = ref.read(preLoginTermsProvider);
                    termsAcceptedAfterResume = terms.accepted;
                    termsRoleAfterResume = terms.role;
                    return const Scaffold(
                      body: Text('REGISTER_RECOVERY_TARGET'),
                    );
                  },
                );
              },
            ),
          ],
        );

        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              authRepositoryProvider.overrideWithValue(fakeAuth),
              paymentRepositoryProvider.overrideWithValue(fakePayments),
            ],
            child: MaterialApp.router(routerConfig: router),
          ),
        );
        await tester.pumpAndSettle();

        await tester.enterText(
          find.byType(TextField).at(0),
          'paid.student@college.edu',
        );
        await tester.enterText(
          find.byType(TextField).at(1),
          'StrongPass123!',
        );
        await tester.ensureVisible(find.byType(ElevatedButton));
        await tester.tap(find.byType(ElevatedButton));
        await tester.pumpAndSettle();

        expect(find.text('REGISTER_RECOVERY_TARGET'), findsOneWidget);
        expect(routedExtra, equals('STUDENT'));
        expect(termsAcceptedAfterResume, isTrue);
        expect(termsRoleAfterResume, equals('STUDENT'));
        expect(fakeAuth.signOutCalls, equals(0));
      },
    );

    testWidgets(
      'Signs out Firebase user without D1 profile when no paid registration intent exists',
      (WidgetTester tester) async {
        final fakeAuth = _FakeAuthRepository(profile: null);
        final fakePayments = _FakePaymentRepository(activeIntent: null);

        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              authRepositoryProvider.overrideWithValue(fakeAuth),
              paymentRepositoryProvider.overrideWithValue(fakePayments),
            ],
            child: const MaterialApp(home: LoginScreen()),
          ),
        );
        await tester.pumpAndSettle();

        await tester.enterText(
          find.byType(TextField).at(0),
          'orphan@college.edu',
        );
        await tester.enterText(
          find.byType(TextField).at(1),
          'StrongPass123!',
        );
        await tester.ensureVisible(find.byType(ElevatedButton));
        await tester.tap(find.byType(ElevatedButton));
        await tester.pumpAndSettle();

        expect(fakeAuth.signOutCalls, equals(1));
        expect(
          find.text(
            'Account registration is incomplete. Please select your role and complete registration.',
          ),
          findsOneWidget,
        );
      },
    );
  });
}

class _FakeRecoveryUser extends Fake implements User {
  @override
  String get uid => 'usr-recovery-01';

  @override
  String? get email => 'paid.student@college.edu';
}

class _FakeRecoveryUserCredential extends Fake implements UserCredential {
  @override
  User? get user => _FakeRecoveryUser();
}

class _FakeAuthRepository extends Fake implements AuthRepository {
  _FakeAuthRepository({this.profile});

  final UserProfile? profile;
  final User _user = _FakeRecoveryUser();
  bool _signedIn = false;
  int signOutCalls = 0;

  @override
  Stream<User?> authStateChanges() => const Stream.empty();

  @override
  User? get currentUser => _signedIn ? _user : null;

  @override
  Future<UserCredential> signInWithEmailAndPassword({
    required String email,
    required String password,
  }) async {
    _signedIn = true;
    return _FakeRecoveryUserCredential();
  }

  @override
  Future<UserProfile?> getUserProfile(String uid) async => profile;

  @override
  Future<void> signOut() async {
    signOutCalls += 1;
    _signedIn = false;
  }
}

class _FakePaymentRepository extends Fake implements PaymentRepository {
  _FakePaymentRepository({this.activeIntent});

  final RegistrationIntentInfo? activeIntent;

  @override
  Future<RegistrationIntentInfo?> fetchActiveRegistrationIntent() async =>
      activeIntent;
}
