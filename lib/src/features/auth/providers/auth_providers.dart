import '../../legal/providers/legal_providers.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/notifications/mobile_notification_service.dart';
import '../../notifications/providers/notification_providers.dart';
import '../data/auth_repository.dart';
import '../domain/user_profile.dart';
import '../../api/providers/api_providers.dart';

// ──────────────────────────────────────────
// FIREBASE INSTANCE PROVIDERS
// ──────────────────────────────────────────

final firebaseAuthProvider = Provider<FirebaseAuth>((ref) {
  return FirebaseAuth.instance;
});

// ──────────────────────────────────────────
// REPOSITORY PROVIDER
// ──────────────────────────────────────────

final authRepositoryProvider = Provider<AuthRepository>((ref) {
  return AuthRepository(
    ref.watch(firebaseAuthProvider),
    ref.watch(apiClientProvider),
  );
});

// ──────────────────────────────────────────
// AUTH STATE STREAM
// ──────────────────────────────────────────

final authStateChangesProvider = StreamProvider<User?>((ref) {
  return ref.watch(authRepositoryProvider).authStateChanges();
});

class RegistrationFlowGuard extends Notifier<bool> {
  @override
  bool build() => false;

  void setActive(bool active) {
    state = active;
  }
}

final registrationFlowActiveProvider =
    NotifierProvider<RegistrationFlowGuard, bool>(RegistrationFlowGuard.new);

// ──────────────────────────────────────────
// AUTH CONTROLLER
// ──────────────────────────────────────────

final authControllerProvider =
    NotifierProvider<AuthController, AsyncValue<void>>(AuthController.new);

class AuthController extends Notifier<AsyncValue<void>> {
  @override
  AsyncValue<void> build() {
    return const AsyncData(null);
  }

  Future<bool> register({
    required String email,
    required String password,
    required String name,
    required String mobile,
    required String role,
    List<int>? proofBytes,
    String? proofFileName,
    String? proofDocumentType,
    UploadedRegistrationProof? uploadedProof,
    String? registrationIntentId,
    String? registrationIntentToken,
  }) async {
    state = const AsyncLoading();
    try {
      await ref.read(authRepositoryProvider).registerWithEmailAndPassword(
        email: email,
        password: password,
        name: name,
        mobile: mobile,
        role: role,
        proofBytes: proofBytes,
        proofFileName: proofFileName,
        proofDocumentType: proofDocumentType,
        uploadedProof: uploadedProof,
        registrationIntentId: registrationIntentId,
        registrationIntentToken: registrationIntentToken,
      );
      ref.invalidate(userProfileProvider);
      ref.invalidate(registrationStatusProvider);
      ref.invalidate(userLegalStatusProvider);
      state = const AsyncData(null);
      return true;
    } catch (e, st) {
      state = AsyncError(e, st);
      return false;
    }
  }

  Future<bool> signIn({
    required String email,
    required String password,
  }) async {
    state = const AsyncLoading();
    try {
      await ref.read(authRepositoryProvider).signInWithEmailAndPassword(
        email: email,
        password: password,
      );
      ref.invalidate(userProfileProvider);
      ref.invalidate(registrationStatusProvider);
      ref.invalidate(userLegalStatusProvider);
      state = const AsyncData(null);
      return true;
    } catch (e, st) {
      state = AsyncError(e, st);
      return false;
    }
  }

  Future<void> signOut() async {
    state = const AsyncLoading();
    try {
      if (MobileNotificationService.instance.isAndroidRuntime) {
        try {
          final currentUid = ref.read(authRepositoryProvider).currentUser?.uid;
          await MobileNotificationService.instance.unregisterOnSignOut(
            uid: currentUid,
            repository: ref.read(notificationRepositoryProvider),
          );
        } catch (_) {}
      }
      ref.read(preLoginTermsProvider.notifier).reset();
      await ref.read(authRepositoryProvider).signOut();
      ref.invalidate(userProfileProvider);
      ref.invalidate(registrationStatusProvider);
      ref.invalidate(userLegalStatusProvider);
      state = const AsyncData(null);
    } catch (e, st) {
      state = AsyncError(e, st);
    }
  }

  Future<bool> sendEmailVerification() async {
    state = const AsyncLoading();
    try {
      await ref.read(authRepositoryProvider).sendEmailVerification();
      state = const AsyncData(null);
      return true;
    } catch (e, st) {
      state = AsyncError(e, st);
      return false;
    }
  }

  Future<bool> checkEmailVerified() async {
    try {
      return await ref.read(authRepositoryProvider).reloadUser();
    } catch (_) {
      return false;
    }
  }

  Future<bool> sendPasswordResetEmail({required String email}) async {
    state = const AsyncLoading();
    try {
      await ref.read(authRepositoryProvider).sendPasswordResetEmail(email: email);
      state = const AsyncData(null);
      return true;
    } catch (e, st) {
      state = AsyncError(e, st);
      return false;
    }
  }

  void resetState() {
    state = const AsyncData(null);
  }

  Future<bool> provisionLocalProfile({
    required String name,
    required String mobile,
    required String role,
  }) async {
    state = const AsyncLoading();
    try {
      await ref.read(authRepositoryProvider).provisionLocalProfile(
        name: name,
        mobile: mobile,
        role: role,
      );
      ref.invalidate(userProfileProvider);
      ref.invalidate(registrationStatusProvider);
      ref.invalidate(userLegalStatusProvider);
      state = const AsyncData(null);
      return true;
    } catch (e, st) {
      state = AsyncError(e, st);
      return false;
    }
  }

  Future<bool> provisionProfileWithProof({
    required String name,
    required String mobile,
    required String role,
    required List<int> proofBytes,
    required String proofFileName,
    String? proofDocumentType,
  }) async {
    state = const AsyncLoading();
    try {
      await ref.read(authRepositoryProvider).provisionProfileWithProof(
        name: name,
        mobile: mobile,
        role: role,
        proofBytes: proofBytes,
        proofFileName: proofFileName,
        proofDocumentType: proofDocumentType,
      );
      ref.invalidate(userProfileProvider);
      ref.invalidate(registrationStatusProvider);
      ref.invalidate(userLegalStatusProvider);
      state = const AsyncData(null);
      return true;
    } catch (e, st) {
      state = AsyncError(e, st);
      return false;
    }
  }
}

// ──────────────────────────────────────────
// USER PROFILE PROVIDER
// ──────────────────────────────────────────

final userProfileProvider = FutureProvider<UserProfile?>((ref) async {
  final authState = ref.watch(authStateChangesProvider);
  final user = authState.value;
  if (user == null) return null;

  final repository = ref.watch(authRepositoryProvider);
  return repository.getUserProfile(user.uid);
});

// ──────────────────────────────────────────
// REGISTRATION STATUS PROVIDER
// ──────────────────────────────────────────

final registrationStatusProvider = FutureProvider<Map<String, dynamic>?>((ref) async {
  final authState = ref.watch(authStateChangesProvider);
  final user = authState.value;
  if (user == null) return null;

  final repository = ref.watch(authRepositoryProvider);
  return repository.getRegistrationStatus();
});
