import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../features/auth/presentation/forgot_password_screen.dart';
import '../../features/auth/presentation/landing_screen.dart';
import '../../features/auth/presentation/login_screen.dart';
import '../../features/auth/presentation/register_screen.dart';
import '../../features/auth/presentation/registration_confirmation_screen.dart';
import '../../features/auth/presentation/role_selection_screen.dart';
import '../../features/auth/providers/auth_providers.dart';
import '../../features/profile/domain/user_role.dart';
import '../../features/profile/presentation/profile_screen.dart';
import '../../features/profile/providers/profile_providers.dart';
import '../../features/engineer/presentation/engineer_projects_screen.dart';
import '../../features/engineer/presentation/engineer_activity_screen.dart';
import '../../features/projects/presentation/financials_screen.dart';
import '../../features/projects/presentation/collaboration_hub_screen.dart';
import '../../features/engineer/presentation/project_detail_screen.dart';
import '../../features/engineer/presentation/project_form_screen.dart';
import '../../features/projects/presentation/admin/admin_dashboard_screen.dart';
import '../../features/projects/presentation/admin/admin_project_detail_screen.dart';
import '../../features/projects/presentation/admin/admin_projects_screen.dart';
import '../../features/projects/presentation/admin/admin_assignments_screen.dart';
import '../../features/draughtsman/presentation/studio/draughtsman_studio_screen.dart';
import '../../features/draughtsman/presentation/assignments/draughtsman_assignment_detail_screen.dart';
import '../../features/draughtsman/presentation/workspace/draughtsman_workspace_screen.dart';
import '../../features/draughtsman/presentation/collaboration/draughtsman_collaboration_hub_screen.dart';
import '../../features/draughtsman/presentation/insights/draughtsman_insights_screen.dart';
import '../../features/draughtsman/presentation/drawings/draughtsman_drawings_screen.dart';
import '../../features/notifications/presentation/notifications_screen.dart';
import '../../features/projects/domain/assignment.dart';
import '../../features/profile/presentation/draughtsman_onboarding_screen.dart';
import '../../features/shell/presentation/app_shell.dart';
import '../../features/shell/presentation/placeholders/placeholder_screen.dart';
import '../../features/portfolio/presentation/student_portfolio_screen.dart';
import '../../features/projects/presentation/student/student_assignment_resolver_screen.dart';
import '../../features/projects/presentation/student/student_projects_screen.dart';
import '../../features/projects/presentation/student/student_project_workspace_screen.dart';
import '../../features/training/presentation/lesson_screen.dart';
import '../../features/training/presentation/student_drawings_screen.dart';
import '../../features/training/presentation/student_insights_screen.dart';
import '../../features/training/presentation/student_studio_screen.dart';
import '../../features/training/presentation/student_training_screen.dart';
import '../../features/training/presentation/training_module_detail_screen.dart';
import '../../features/verification/presentation/certificate_verification_screen.dart';
import '../../features/legal/presentation/legal_center_screen.dart';
import '../../features/legal/presentation/legal_onboarding_screen.dart';
import '../../features/legal/providers/legal_providers.dart';
import '../../features/payments/presentation/annual_membership_screen.dart';

/// Provides the GoRouter configuration with authentication-aware redirects.
///
/// Listens to [authStateChangesProvider] and [userProfileProvider] to reactively redirect users:
/// - Not logged in → /login
/// - Logged in but email not verified → /verify-email
/// - Logged in and verified → Role-specific dashboard
int parseLegalCenterTabIndex(String? raw) {
  if (raw == null || raw.isEmpty) return 0;
  final normalized = raw.trim().toLowerCase();
  final parsedInt = int.tryParse(normalized);
  if (parsedInt != null) {
    return parsedInt.clamp(0, 4);
  }
  switch (normalized) {
    case 'documents':
    case 'library':
      return 0;
    case 'consents':
    case 'consent':
      return 1;
    case 'my-data':
    case 'personal-data':
    case 'data':
      return 2;
    case 'deletion':
    case 'delete':
      return 3;
    case 'help':
    case 'grievance':
      return 4;
    default:
      return 0;
  }
}

final appRouterProvider = Provider<GoRouter>((ref) {
  final authNotifier = _GoRouterAuthNotifier(ref);
  ref.onDispose(authNotifier.dispose);

  return GoRouter(
    initialLocation: '/landing',
    refreshListenable: authNotifier,
    errorBuilder: (context, state) => Scaffold(
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.explore_off_outlined, size: 48),
              const SizedBox(height: 12),
              Text(
                'Page not found: ${state.uri.path}',
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 16),
              FilledButton(
                onPressed: () => context.go('/'),
                child: const Text('Return to Workspace'),
              ),
            ],
          ),
        ),
      ),
    ),
    redirect: (context, state) {
      final currentPath = state.matchedLocation;
      final authState = ref.read(authStateChangesProvider);
      if (authState.isLoading) {
        return null;
      }

      final user = authState.value;
      final isLoggedIn = user != null;

      // Public routes that don't require authentication
      const publicPaths = [
        '/landing',
        '/role-selection',
        '/terms-and-conditions',
        '/login',
        '/register',
        '/forgot-password',
        '/verify',
      ];
      final isPublicRoute = publicPaths.contains(currentPath) || currentPath.startsWith('/verify/') || currentPath.startsWith('/verify?');

      // Not logged in
      if (!isLoggedIn) {
        // Enforce Terms & Conditions gate for login and register:
        // User must have selected a role and accepted the terms in this flow
        if (currentPath == '/login' || currentPath == '/register') {
          final termsState = ref.read(preLoginTermsProvider);
          if (!termsState.accepted || termsState.role == null) {
            return '/role-selection';
          }
        }

        // Direct access to /terms-and-conditions without a selected role redirects to /role-selection
        if (currentPath == '/terms-and-conditions') {
          final termsState = ref.read(preLoginTermsProvider);
          final roleFromExtra = state.extra as String?;
          if (roleFromExtra == null && termsState.role == null) {
            return '/role-selection';
          }
        }

        // Already on a public route -> stay there
        if (isPublicRoute) return null;
        // Trying to access protected route -> redirect to landing
        return '/landing';
      }

      // Hold user on /register while pre-registration checkout & submission are actively executing
      if (currentPath == '/register' && ref.read(registrationFlowActiveProvider)) {
        return null;
      }

      // For logged in users, wait until profile is loaded
      final profileAsync = ref.read(userProfileProvider);
      if (profileAsync.isLoading) {
        return null; // Wait for profile to load
      }

      if (profileAsync.value == null) {
        return null;
      }

      final profile = profileAsync.value!;
      final role = ref.read(currentUserRoleProvider);
      final isProfileComplete = ref.read(isProfileCompleteProvider);

      // 1. Enforce registration verification governance:
      // Non-admin pending or rejected users MUST be on /registration-confirmation.
      // Their application access is restricted until explicit Admin approval.
      if (role != UserRole.admin && (profile.isPendingVerification || profile.isRejectedVerification)) {
        if (currentPath != '/registration-confirmation') {
          return '/registration-confirmation';
        }
        return null; // Stay on /registration-confirmation
      }

      // 2. If approved user or admin is on /registration-confirmation, redirect them to workspace
      if (currentPath == '/registration-confirmation') {
        if (role == UserRole.engineer || role == UserRole.client) return '/engineer/projects';
        if (role == UserRole.draughtsman) {
          return isProfileComplete ? '/draughtsman/studio' : '/draughtsman/onboarding';
        }
        if (role == UserRole.student) return '/student/dashboard';
        if (role == UserRole.admin) return '/admin/dashboard';
        return '/';
      }

      // Legacy paths redirect cleanly to workspace or confirmation
      if (currentPath == '/verify-email' || currentPath == '/provision-profile') {
        if (role != UserRole.admin && (profile.isPendingVerification || profile.isRejectedVerification)) {
          return '/registration-confirmation';
        }
        if (role == UserRole.engineer || role == UserRole.client) return '/engineer/projects';
        if (role == UserRole.draughtsman) {
          return isProfileComplete ? '/draughtsman/studio' : '/draughtsman/onboarding';
        }
        if (role == UserRole.student) return '/student/dashboard';
        if (role == UserRole.admin) return '/admin/dashboard';
        return '/';
      }

      // Enforce legal policy acceptance (Terms & Conditions)
      final legalStatusAsync = ref.read(userLegalStatusProvider);
      final cachedLegalStatus = legalStatusAsync.value;
      final isSessionAlreadyCompliant =
          authNotifier.isUserVerifiedCompliant(user.uid) ||
          (cachedLegalStatus != null &&
              cachedLegalStatus.userId.isNotEmpty &&
              !cachedLegalStatus.missingMandatoryDocs &&
              !cachedLegalStatus.requiresAction);

      // 1. While legal status is unresolved on initial entry (loading or network/server error),
      // do NOT grant normal protected workspace access. Hold the user on /legal/onboarding
      // where the explicit loading or recoverable error UI is presented.
      // Once a session has already verified legal compliance, background refreshes/reloads
      // (such as opening /legal/center or toggling optional consents) must NOT bounce the user
      // through /legal/onboarding back to the Home dashboard.
      if (legalStatusAsync.isLoading || legalStatusAsync.hasError) {
        if (isSessionAlreadyCompliant && currentPath != '/legal/onboarding') {
          return null;
        }
        if (role == UserRole.admin && currentPath.startsWith('/admin')) {
          return null; // Admin recovery operations permitted
        }
        if (currentPath != '/legal/onboarding') {
          return '/legal/onboarding';
        }
        return null;
      }

      final legalStatus = legalStatusAsync.value;

      // 2. Missing mandatory documents (Platform Policy Maintenance Mode)
      // When no effective mandatory terms document is available, hold users in maintenance mode.
      if (legalStatus == null || legalStatus.missingMandatoryDocs) {
        if (role == UserRole.admin && currentPath.startsWith('/admin')) {
          return null; // Admin access permitted to publish/repair documents
        }
        if (currentPath != '/legal/onboarding') {
          return '/legal/onboarding';
        }
        return null;
      }

      // 3. User requires mandatory legal action (unaccepted terms or new version effective)
      if (legalStatus.requiresAction) {
        if (currentPath != '/legal/onboarding') {
          return '/legal/onboarding';
        }
        return null;
      }

      // 4. User is fully legal-compliant; enforce annual subscription for paid roles
      if (role != UserRole.admin && (profile.subscription?.isBlocking ?? false)) {
        if (currentPath != '/subscription' && currentPath != '/legal/center') {
          return '/subscription';
        }
        return null;
      }

      // Redirect out of /legal/onboarding to their role dashboard
      if (currentPath == '/legal/onboarding') {
        if (role == UserRole.engineer || role == UserRole.client) return '/engineer/projects';
        if (role == UserRole.draughtsman) {
          return isProfileComplete ? '/draughtsman/studio' : '/draughtsman/onboarding';
        }
        if (role == UserRole.student) return '/student/dashboard';
        if (role == UserRole.admin) return '/admin/dashboard';
        return '/';
      }

      // Allow verification routes regardless of whether user is authenticated
      if (currentPath.startsWith('/verify/') || currentPath == '/verify') {
        return null;
      }

      // Redirect from public routes, verify-email, or root to the role dashboard
      if (isPublicRoute ||
          currentPath == '/verify-email' ||
          currentPath == '/') {
        if (role == UserRole.engineer || role == UserRole.client) return '/engineer/projects';
        if (role == UserRole.draughtsman) {
          return isProfileComplete
              ? '/draughtsman/studio'
              : '/draughtsman/onboarding';
        }
        if (role == UserRole.admin) return '/admin/dashboard';
        if (role == UserRole.student) return '/student/dashboard';
        // If role is null or unknown, stay on root to show error state in AppShell
        return '/';
      }

      // Enforce draughtsman onboarding completion
      if (role == UserRole.draughtsman) {
        if (!isProfileComplete && currentPath != '/draughtsman/onboarding') {
          return '/draughtsman/onboarding';
        }
        if (isProfileComplete && currentPath == '/draughtsman/onboarding') {
          return '/draughtsman/studio';
        }
      }

      // Enforce role-based access restrictions
      if (currentPath.startsWith('/engineer') && role != UserRole.engineer && role != UserRole.client) {
        return '/'; // Redirect unauthorized access
      }
      if (currentPath.startsWith('/draughtsman') &&
          role != UserRole.draughtsman) {
        return '/';
      }
      if (currentPath.startsWith('/admin') && role != UserRole.admin && role != UserRole.engineer) {
        return '/';
      }
      if (currentPath.startsWith('/student') && role != UserRole.student) {
        return '/';
      }

      // Allow access
      return null;
    },
    routes: [
      // ── PUBLIC ROUTES ──
      GoRoute(
        path: '/landing',
        builder: (context, state) => const LandingScreen(),
      ),
      GoRoute(
        path: '/role-selection',
        builder: (context, state) => const RoleSelectionScreen(),
      ),
      GoRoute(
        path: '/terms-and-conditions',
        builder: (context, state) {
          final role = (state.extra as String?) ?? ref.read(preLoginTermsProvider).role;
          return LegalOnboardingScreen(
            isPreLogin: true,
            preLoginRole: role,
          );
        },
      ),
      GoRoute(
        path: '/login',
        builder: (context, state) {
          final role = (state.extra as String?) ?? ref.read(preLoginTermsProvider).role;
          return LoginScreen(initialRole: role);
        },
      ),
      GoRoute(
        path: '/register',
        builder: (context, state) {
          final role = (state.extra as String?) ?? ref.read(preLoginTermsProvider).role;
          return RegisterScreen(role: role);
        },
      ),

      GoRoute(
        path: '/forgot-password',
        builder: (context, state) => const ForgotPasswordScreen(),
      ),
      GoRoute(
        path: '/verify-email',
        redirect: (context, state) => '/',
      ),
      GoRoute(
        path: '/registration-confirmation',
        builder: (context, state) => const RegistrationConfirmationScreen(),
      ),
      // Root route for initial loading or fallback error display
      GoRoute(
        path: '/',
        builder: (context, state) => const AppShell(child: SizedBox.shrink()),
      ),
      // Authenticated Shell Routes
      ShellRoute(
        builder: (context, state, child) => AppShell(child: child),
        routes: [
          // -- COMMON ROUTES --
          GoRoute(
            path: '/notifications',
            builder: (context, state) => const NotificationsScreen(),
          ),
          // -- ENGINEER ROUTES --
          GoRoute(
            path: '/engineer/projects',
            builder: (context, state) => const EngineerProjectsScreen(),
          ),
          GoRoute(
            path: '/engineer/projects/new',
            builder: (context, state) => const ProjectFormScreen(),
          ),
          GoRoute(
            path: '/engineer/projects/:projectId',
            builder: (context, state) {
              final projectId = state.pathParameters['projectId']!;
              return ProjectDetailScreen(projectId: projectId);
            },
          ),
          GoRoute(
            path: '/engineer/projects/:projectId/collaboration-hub',
            builder: (context, state) {
              final projectId = state.pathParameters['projectId']!;
              return CollaborationHubScreen(projectId: projectId);
            },
          ),
          GoRoute(
            path: '/engineer/activity',
            builder: (context, state) => const EngineerActivityScreen(),
          ),
          GoRoute(
            path: '/engineer/profile',
            builder: (context, state) => const ProfileScreen(),
          ),

          // ── DRAUGHTSMAN ROUTES ──
          GoRoute(
            path: '/draughtsman/onboarding',
            builder: (context, state) => const DraughtsmanOnboardingScreen(),
          ),
          GoRoute(
            path: '/draughtsman/studio',
            builder: (context, state) => const DraughtsmanStudioScreen(),
          ),
          GoRoute(
            path: '/draughtsman/assignments/:assignmentId',
            builder: (context, state) {
              final assignmentId = state.pathParameters['assignmentId']!;
              return DraughtsmanAssignmentDetailScreen(assignmentId: assignmentId);
            },
          ),
          GoRoute(
            path: '/draughtsman/workspace/:assignmentId',
            builder: (context, state) {
              final assignmentId = state.pathParameters['assignmentId']!;
              final tab = state.uri.queryParameters['tab'];
              return DraughtsmanWorkspaceScreen(
                assignmentId: assignmentId,
                initialTab: tab,
              );
            },
          ),
          GoRoute(
            path: '/draughtsman/workspace/:assignmentId/collaboration',
            builder: (context, state) {
              final assignmentId = state.pathParameters['assignmentId']!;
              return DraughtsmanCollaborationHubScreen(assignmentId: assignmentId);
            },
          ),
          GoRoute(
            path: '/draughtsman/collaboration/:assignmentId',
            builder: (context, state) {
              final assignmentId = state.pathParameters['assignmentId']!;
              return DraughtsmanCollaborationHubScreen(assignmentId: assignmentId);
            },
          ),
          GoRoute(
            path: '/draughtsman/drawings',
            builder: (context, state) {
              final assignmentId = state.uri.queryParameters['id'] ?? (state.extra as Assignment?)?.id;
              return DraughtsmanDrawingsScreen(initialAssignmentId: assignmentId);
            },
            routes: [
              GoRoute(
                path: ':assignmentId',
                builder: (context, state) {
                  final assignmentId = state.pathParameters['assignmentId'];
                  return DraughtsmanDrawingsScreen(initialAssignmentId: assignmentId);
                },
              ),
            ],
          ),
          GoRoute(
            path: '/draughtsman/insights',
            builder: (context, state) => const DraughtsmanInsightsScreen(),
          ),
          GoRoute(
            path: '/draughtsman/notifications',
            builder: (context, state) => const DraughtsmanNotificationsScreen(),
          ),
          GoRoute(
            path: '/draughtsman/profile',
            builder: (context, state) => const ProfileScreen(),
          ),

          // ── ADMIN ROUTES ──
          GoRoute(
            path: '/admin/dashboard',
            builder: (context, state) => const AdminDashboardScreen(),
          ),
          GoRoute(
            path: '/admin/projects',
            builder: (context, state) => const AdminProjectsScreen(),
          ),
          GoRoute(
            path: '/admin/assignments',
            builder: (context, state) => const AdminAssignmentsScreen(),
          ),
          GoRoute(
            path: '/admin/projects/:projectId',
            builder: (context, state) {
              final projectId = state.pathParameters['projectId']!;
              return AdminProjectDetailScreen(projectId: projectId);
            },
          ),
          GoRoute(
            path: '/admin/projects/:projectId/financials',
            builder: (context, state) {
              final projectId = state.pathParameters['projectId']!;
              return FinancialsScreen(projectId: projectId);
            },
          ),
          GoRoute(
            path: '/admin/users',
            builder: (context, state) => const PlaceholderScreen(
              title: 'User Management',
              description: 'Manage clients and draughtsmen accounts.',
              icon: Icons.people_outline_rounded,
            ),
          ),
          GoRoute(
            path: '/admin/system',
            builder: (context, state) => const PlaceholderScreen(
              title: 'System Settings',
              description: 'Configure platform-wide settings.',
              icon: Icons.settings_system_daydream_outlined,
            ),
          ),
          GoRoute(
            path: '/admin/profile',
            builder: (context, state) => const ProfileScreen(),
          ),
          // -- STUDENT ROUTES --
          GoRoute(
            path: '/student/dashboard',
            builder: (context, state) => const StudentStudioScreen(),
          ),
          GoRoute(
            path: '/student/training',
            builder: (context, state) => const StudentTrainingScreen(),
          ),
          GoRoute(
            path: '/student/training/:moduleId',
            builder: (context, state) {
              final moduleId = state.pathParameters['moduleId']!;
              return TrainingModuleDetailScreen(moduleId: moduleId);
            },
          ),
          GoRoute(
            path: '/student/training/lessons/:lessonId',
            builder: (context, state) {
              final lessonId = state.pathParameters['lessonId']!;
              return LessonScreen(lessonId: lessonId);
            },
          ),
          GoRoute(
            path: '/student/assignments/:assignmentId',
            builder: (context, state) {
              final assignmentId = state.pathParameters['assignmentId'] ?? '';
              final extra = state.extra;
              final assignment = extra is Assignment ? extra : null;
              return StudentAssignmentResolverScreen(
                assignmentId: assignmentId,
                initialAssignment: assignment,
              );
            },
          ),
          GoRoute(
            path: '/student/projects/:projectId',
            builder: (context, state) {
              final projectId = state.pathParameters['projectId']!;
              return ProjectDetailScreen(projectId: projectId);
            },
          ),
          GoRoute(
            path: '/student/workspace/:projectId',
            builder: (context, state) {
              final projectId = state.pathParameters['projectId']!;
              return StudentProjectWorkspaceScreen(projectId: projectId);
            },
          ),
          GoRoute(
            path: '/student/projects',
            builder: (context, state) => const StudentProjectsScreen(),
          ),
          GoRoute(
            path: '/student/profile',
            builder: (context, state) => const ProfileScreen(),
          ),
          GoRoute(
            path: '/student/portfolio',
            builder: (context, state) => const StudentPortfolioScreen(),
          ),
          GoRoute(
            path: '/student/drawings',
            builder: (context, state) => const StudentDrawingsScreen(),
          ),
          GoRoute(
            path: '/student/insights',
            builder: (context, state) => const StudentInsightsScreen(),
          ),
        ],
      ),
      GoRoute(
        path: '/verify',
        builder: (context, state) {
          final token = state.uri.queryParameters['token'] ?? state.uri.queryParameters['id'] ?? '';
          return CertificateVerificationScreen(token: token);
        },
      ),
      GoRoute(
        path: '/verify/:token',
        builder: (context, state) {
          final token = state.pathParameters['token'] ?? state.uri.queryParameters['token'] ?? state.uri.queryParameters['id'] ?? '';
          return CertificateVerificationScreen(token: token);
        },
      ),
      GoRoute(
        path: '/legal/onboarding',
        builder: (context, state) => const LegalOnboardingScreen(),
      ),
      GoRoute(
        path: '/legal/center',
        builder: (context, state) {
          final tab = state.uri.queryParameters['tab'];
          return LegalCenterScreen(
            initialTabIndex: parseLegalCenterTabIndex(tab),
          );
        },
      ),
      GoRoute(
        path: '/subscription',
        builder: (context, state) => const AnnualMembershipScreen(),
      ),
      GoRoute(
        path: '/provision-profile',
        redirect: (context, state) => '/',
      ),
    ],
  );
});

/// A [ChangeNotifier] that triggers GoRouter refresh when auth state or profile changes.
class _GoRouterAuthNotifier extends ChangeNotifier {
  _GoRouterAuthNotifier(this._ref) {
    _syncLegalCompliance(_ref.read(userLegalStatusProvider));

    _ref.listen(authStateChangesProvider, (_, next) {
      final uid = next.value?.uid;
      if (uid == null || uid != _compliantUid) {
        _compliantUid = null;
      }
      notifyListeners();
    });
    _ref.listen(userProfileProvider, (_, _) {
      notifyListeners();
    });
    _ref.listen<AsyncValue<dynamic>>(userLegalStatusProvider, (_, next) {
      _syncLegalCompliance(next);
      notifyListeners();
    });
    _ref.listen(preLoginTermsProvider, (_, _) {
      notifyListeners();
    });
    _ref.listen(registrationFlowActiveProvider, (_, _) {
      notifyListeners();
    });
  }

  final Ref _ref;
  String? _compliantUid;

  bool isUserVerifiedCompliant(String uid) =>
      uid.isNotEmpty && _compliantUid == uid;

  void _syncLegalCompliance(AsyncValue<dynamic> next) {
    if (!next.hasValue || next.value == null) return;
    final status = next.value;
    final activeUid = _ref.read(authStateChangesProvider).value?.uid;
    if (activeUid == null || activeUid.isEmpty) {
      _compliantUid = null;
      return;
    }
    if (status.missingMandatoryDocs == true || status.requiresAction == true) {
      _compliantUid = null;
    } else if (status.userId == activeUid || (status.userId as String).isNotEmpty) {
      _compliantUid = activeUid;
    }
  }
}


