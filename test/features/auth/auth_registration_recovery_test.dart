import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:archi_draft/src/core/utils/auth_error_mapper.dart';
import 'package:archi_draft/src/features/api/data/api_client.dart';
import 'package:archi_draft/src/features/auth/data/auth_repository.dart';

class _FakeApiClient extends Fake implements ApiClient {}

class _FakeUserCredential extends Fake implements UserCredential {}

class _StubFirebaseAuth extends Fake implements FirebaseAuth {
  _StubFirebaseAuth({
    this.createException,
    this.signInException,
  });

  final FirebaseAuthException? createException;
  final FirebaseAuthException? signInException;
  int createCalls = 0;
  int signInCalls = 0;

  @override
  Future<UserCredential> createUserWithEmailAndPassword({
    required String email,
    required String password,
  }) async {
    createCalls += 1;
    if (createException != null) throw createException!;
    return _FakeUserCredential();
  }

  @override
  Future<UserCredential> signInWithEmailAndPassword({
    required String email,
    required String password,
  }) async {
    signInCalls += 1;
    if (signInException != null) throw signInException!;
    return _FakeUserCredential();
  }
}

void main() {
  group('AuthRegistrationRecovery', () {
    test('creates new Firebase account cleanly when email does not exist', () async {
      final auth = _StubFirebaseAuth();
      final repo = AuthRepository(auth, _FakeApiClient());

      await repo.ensureFirebaseAccountForRegistration(
        email: '  fresh@example.com ',
        password: 'Password123!',
      );

      expect(auth.createCalls, 1);
      expect(auth.signInCalls, 0);
    });

    test('resumes session when email-already-in-use matches password', () async {
      final auth = _StubFirebaseAuth(
        createException: FirebaseAuthException(code: 'email-already-in-use'),
      );
      final repo = AuthRepository(auth, _FakeApiClient());

      await repo.ensureFirebaseAccountForRegistration(
        email: 'resume@example.com',
        password: 'OriginalPassword123!',
      );

      expect(auth.createCalls, 1);
      expect(auth.signInCalls, 1);
    });

    test('maps email-already-in-use + wrong password to registration-email-in-use instead of invalid login', () async {
      final auth = _StubFirebaseAuth(
        createException: FirebaseAuthException(code: 'email-already-in-use'),
        signInException: FirebaseAuthException(code: 'invalid-credential'),
      );
      final repo = AuthRepository(auth, _FakeApiClient());

      await expectLater(
        () => repo.ensureFirebaseAccountForRegistration(
          email: 'existing@example.com',
          password: 'NewDifferentPassword123!',
        ),
        throwsA(
          isA<FirebaseAuthException>().having(
            (e) => e.code,
            'code',
            'registration-email-in-use',
          ),
        ),
      );
    });

    test('AuthErrorMapper renders clear guidance for registration-email-in-use', () {
      final msg = AuthErrorMapper.mapException(
        FirebaseAuthException(code: 'registration-email-in-use'),
      );
      expect(msg, contains('Forgot Password'));
      expect(msg, isNot(contains('Invalid email or password')));
    });
  });
}
