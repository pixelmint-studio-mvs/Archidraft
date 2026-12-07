import 'dart:typed_data';
import 'package:file_picker/file_picker.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/utils/auth_error_mapper.dart';
import '../../../core/utils/validators.dart';
import '../../../shared/widgets/glass_card.dart';
import '../../../shared/widgets/hexagonal_monogram_3d_viewer.dart';
import '../../legal/providers/legal_providers.dart';
import '../../payments/domain/subscription_models.dart';
import '../../payments/providers/payment_providers.dart';
import '../data/auth_repository.dart';
import '../providers/auth_providers.dart';
import 'widgets/auth_form_field.dart';

class RegisterScreen extends ConsumerStatefulWidget {
  final String? role;
  const RegisterScreen({super.key, this.role});

  @override
  ConsumerState<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends ConsumerState<RegisterScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nameController = TextEditingController();
  final _emailController = TextEditingController();
  final _mobileController = TextEditingController();
  final _passwordController = TextEditingController();
  final _confirmPasswordController = TextEditingController();

  late String _selectedRole;

  Uint8List? _proofBytes;
  String? _proofFileName;
  int _proofFileSize = 0;
  String? _proofError;
  UploadedRegistrationProof? _uploadedProof;
  RegistrationIntentInfo? _recoveredPaidIntent;

  bool _resolveRequiresAnnualPayment([PlanCatalogInfo? catalog]) {
    if (!isPaidAccessRole(_selectedRole)) return false;
    final activeCatalog = catalog ?? ref.read(planCatalogProvider).value;
    if (activeCatalog == null) return true;
    return activeCatalog.isPaymentRequiredForRole(_selectedRole);
  }

  @override
  void initState() {
    super.initState();
    final fallbackRole = ref.read(preLoginTermsProvider).role;
    _selectedRole = (widget.role ?? fallbackRole)?.toUpperCase() ?? 'ENGINEER';
    if (_selectedRole == 'CLIENT') _selectedRole = 'ENGINEER';

    if (isPaidAccessRole(_selectedRole)) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        _checkForInterruptedPaidSession();
      });
    }
  }

  Future<void> _checkForInterruptedPaidSession() async {
    try {
      if (Firebase.apps.isEmpty) return;
      final auth = ref.read(firebaseAuthProvider);
      final user = auth.currentUser;
      if (user == null) return;
      if (_emailController.text.trim().isEmpty && (user.email ?? '').isNotEmpty) {
        _emailController.text = user.email!;
      }
      final active = await ref
          .read(paymentRepositoryProvider)
          .fetchActiveRegistrationIntent();
      if (mounted && active != null && active.isPaid) {
        setState(() {
          _recoveredPaidIntent = active;
          if (active.role == 'STUDENT' || active.role == 'DRAUGHTSMAN') {
            _selectedRole = active.role;
          }
        });
      }
    } catch (_) {
      // Safe no-op in unauthenticated or widget test contexts
    }
  }

  String get _roleTitle {
    if (_selectedRole == 'STUDENT') return 'Student Registration';
    if (_selectedRole == 'DRAUGHTSMAN') return 'Draughtsman Registration';
    return 'Engineer/Architect Registration';
  }

  String get _roleSubtitle {
    if (_selectedRole == 'STUDENT') {
      return 'Create your student account to begin training';
    }
    if (_selectedRole == 'DRAUGHTSMAN') {
      return 'Create your draughtsman account to join the studio';
    }
    return 'Create your engineer/architect account to join the studio';
  }

  String get _roleLabel {
    if (_selectedRole == 'STUDENT') return 'Student';
    if (_selectedRole == 'DRAUGHTSMAN') return 'Draughtsman';
    return 'Engineer/Architect';
  }

  String get _requiredProofLabel {
    if (_selectedRole == 'STUDENT') {
      return 'Valid Student ID card';
    }
    if (_selectedRole == 'DRAUGHTSMAN') {
      return 'Draughtsmanship degree, diploma, or relevant qualification certificate';
    }
    return 'Engineering degree or relevant qualification certificate';
  }

  String get _proofDocType {
    if (_selectedRole == 'STUDENT') return 'STUDENT_ID';
    if (_selectedRole == 'DRAUGHTSMAN') return 'QUALIFICATION_CERTIFICATE';
    return 'DEGREE_CERTIFICATE';
  }

  @override
  void dispose() {
    _nameController.dispose();
    _emailController.dispose();
    _mobileController.dispose();
    _passwordController.dispose();
    _confirmPasswordController.dispose();
    super.dispose();
  }

  Future<void> _pickProofDocument() async {
    try {
      final result = await FilePicker.pickFiles(
        type: FileType.custom,
        allowedExtensions: ['pdf', 'jpg', 'jpeg', 'png'],
      );

      if (result.isEmpty) return;
      final file = result.first;

      final extension = (file.extension ?? '').toLowerCase();
      if (!['pdf', 'jpg', 'jpeg', 'png'].contains(extension)) {
        setState(() {
          _proofError =
              'Invalid file type. Only PDF, JPG, and PNG files are accepted.';
        });
        return;
      }

      Uint8List? bytes;
      try {
        bytes = await file.readAsBytes();
      } catch (_) {
        // Fallback for platforms with sync bytes
      }

      final fileSize = bytes?.length ?? file.lengthSync() ?? 0;
      if (fileSize > 10 * 1024 * 1024) {
        setState(() {
          _proofError = 'File size exceeds the 10MB limit.';
        });
        return;
      }

      setState(() {
        _proofBytes = bytes;
        _proofFileName = file.name;
        _proofFileSize = fileSize;
        _uploadedProof = null;
        _proofError = null;
      });
    } catch (e) {
      setState(() {
        _proofError = 'Failed to select document: $e';
      });
    }
  }

  String _formatFileSize(int bytes) {
    if (bytes <= 0) return '0 B';
    if (bytes < 1024 * 1024) {
      return '${(bytes / 1024).toStringAsFixed(1)} KB';
    }
    return '${(bytes / (1024 * 1024)).toStringAsFixed(2)} MB';
  }

  Future<void> _handleRegister() async {
    if (!_formKey.currentState!.validate()) return;

    if (_proofBytes == null || _proofBytes!.isEmpty) {
      setState(() {
        _proofError =
            'Proof document is mandatory. Please upload your $_requiredProofLabel.';
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Please upload your $_requiredProofLabel.'),
          backgroundColor: AppColors.error,
        ),
      );
      return;
    }

    final flowGuard = ref.read(registrationFlowActiveProvider.notifier);
    flowGuard.setActive(true);
    try {
      bool requiresAnnualPayment = _resolveRequiresAnnualPayment();
      if (isPaidAccessRole(_selectedRole)) {
        try {
          final latestCatalog =
              await ref.read(paymentRepositoryProvider).fetchPlanCatalog();
          requiresAnnualPayment =
              latestCatalog.isPaymentRequiredForRole(_selectedRole);
          if (mounted) {
            ref.invalidate(planCatalogProvider);
          }
        } catch (_) {
          // Retain last resolved requirement if catalog refresh fails transiently
        }
      }

      final authRepo = ref.read(authRepositoryProvider);
      RegistrationIntentInfo? activeIntent = _recoveredPaidIntent;
      if (requiresAnnualPayment && activeIntent == null) {
        try {
          await authRepo.ensureFirebaseAccountForRegistration(
            email: _emailController.text,
            password: _passwordController.text,
          );
        } catch (authErr) {
          if (!mounted) return;
          final msg = authErr is FirebaseAuthException
              ? AuthErrorMapper.mapException(authErr)
              : authErr.toString().replaceAll('Exception: ', '');
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(msg), backgroundColor: AppColors.error),
          );
          return;
        }

        // Check whether this email already belongs to a registered D1 account
        final currentUid = authRepo.currentUser?.uid;
        if (currentUid != null) {
          try {
            final existingProfile = await authRepo.getUserProfile(currentUid);
            if (existingProfile != null) {
              if (existingProfile.isPendingVerification ||
                  existingProfile.isRejectedVerification) {
                ref.invalidate(userProfileProvider);
                ref.invalidate(registrationStatusProvider);
                flowGuard.setActive(false);
                if (!mounted) return;
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(
                    content: Text(
                      'This email is already registered (${existingProfile.verificationStatus}). Opening your registration status...',
                    ),
                  ),
                );
                context.go('/registration-confirmation');
                return;
              }
              await authRepo.signOut();
              if (!mounted) return;
              ScaffoldMessenger.of(context).showSnackBar(
                SnackBar(
                  content: Text(
                    'An account with ${_emailController.text.trim()} already exists (${existingProfile.role}). Please tap SIGN IN below to access or renew that account, or enter a new email to register.',
                  ),
                  backgroundColor: AppColors.error,
                ),
              );
              return;
            }
          } catch (_) {
            // Proceed if profile check encounters transient error
          }
        }

        // Upload proof document to R2 BEFORE opening Razorpay Checkout so server webhook can queue immediately on capture
        try {
          _uploadedProof ??= await authRepo.uploadRegistrationProof(
            proofBytes: _proofBytes!,
            proofFileName: _proofFileName ?? 'proof_document.pdf',
            role: _selectedRole,
            proofDocumentType: _proofDocType,
          );
        } catch (uploadErr) {
          if (!mounted) return;
          final msg = uploadErr.toString().replaceAll('Exception: ', '');
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(
                msg.isNotEmpty ? msg : 'Failed to upload proof document.',
              ),
              backgroundColor: AppColors.error,
            ),
          );
          return;
        }

        activeIntent = await ref
            .read(paymentFlowControllerProvider.notifier)
            .ensurePaidRegistrationIntent(
              role: _selectedRole,
              email: _emailController.text,
              name: _nameController.text,
              mobile: _mobileController.text,
              stagedProof: _uploadedProof?.toStagedMap(),
            );

        if (!mounted) return;
        if (activeIntent == null) {
          final payErr = ref.read(paymentFlowControllerProvider).errorMessage;
          if (payErr != null && payErr.isNotEmpty) {
            ScaffoldMessenger.of(context).showSnackBar(
              SnackBar(content: Text(payErr), backgroundColor: AppColors.error),
            );
          }
          return;
        }
        setState(() => _recoveredPaidIntent = activeIntent);
      }

      final controller = ref.read(authControllerProvider.notifier);
      final success = await controller.register(
        email: _emailController.text,
        password: _passwordController.text,
        name: _nameController.text,
        mobile: _mobileController.text,
        role: _selectedRole,
        proofBytes: _proofBytes,
        proofFileName: _proofFileName,
        proofDocumentType: _proofDocType,
        uploadedProof: _uploadedProof,
        registrationIntentId: activeIntent?.id,
        registrationIntentToken: activeIntent?.intentToken,
      );

      if (!mounted) return;

      if (success) {
        flowGuard.setActive(false);
        context.go('/registration-confirmation');
      } else {
        final errorState = ref.read(authControllerProvider);
        if (errorState.hasError) {
          String message;
          if (errorState.error is FirebaseAuthException) {
            message = AuthErrorMapper.mapException(errorState.error!);
          } else {
            final raw =
                errorState.error.toString().replaceAll('Exception: ', '');
            message =
                raw.isNotEmpty ? raw : 'Registration failed. Please try again.';
          }
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(message),
              backgroundColor: AppColors.error,
            ),
          );
        }
      }
    } finally {
      if (mounted) {
        flowGuard.setActive(false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authControllerProvider);
    final paymentState = ref.watch(paymentFlowControllerProvider);
    final catalog = ref.watch(planCatalogProvider).value;
    final requiresAnnualPayment = _resolveRequiresAnnualPayment(catalog);
    final portalPaymentOff =
        isPaidAccessRole(_selectedRole) && !requiresAnnualPayment;
    final configuredAmtInr =
        catalog?.configuredAmountInrForRole(_selectedRole) ??
            kAnnualAccessPriceInr;
    final feeLabel = formatInrAmount(configuredAmtInr);
    final isLoading = authState.isLoading || paymentState.isBusy;
    final theme = Theme.of(context);
    final isCompactMobile = MediaQuery.sizeOf(context).width < 480;

    return Scaffold(
      backgroundColor: AppColors.surface,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: EdgeInsets.symmetric(
              horizontal: isCompactMobile ? 16.0 : AppSpacing.xl,
              vertical: isCompactMobile ? 20.0 : AppSpacing.xl,
            ),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: GlassCard(
                child: Padding(
                  padding: EdgeInsets.all(
                    isCompactMobile ? 20.0 : AppSpacing.xl,
                  ),
                  child: Form(
                    key: _formKey,
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        const Center(
                          child: HexagonalMonogram3DViewer(
                            width: 68,
                            height: 68,
                            autoRotate: true,
                            rotationSpeed: '36deg',
                          ),
                        ),
                        const SizedBox(height: 12),
                        Text(
                          'ARCHI DRAFT',
                          style: theme.textTheme.headlineMedium?.copyWith(
                            color: AppColors.primary,
                            fontWeight: FontWeight.bold,
                            letterSpacing: 2.0,
                          ),
                          textAlign: TextAlign.center,
                        ),
                        const SizedBox(height: 8),
                        Text(
                          _roleTitle,
                          style: theme.textTheme.titleMedium?.copyWith(
                            color: AppColors.onSurface,
                            fontWeight: FontWeight.w600,
                          ),
                          textAlign: TextAlign.center,
                        ),
                        const SizedBox(height: 4),
                        Text(
                          _roleSubtitle,
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: AppColors.outline,
                          ),
                          textAlign: TextAlign.center,
                        ),
                        const SizedBox(height: 32),

                        AuthFormField(
                          controller: _nameController,
                          label: 'FULL NAME',
                          hint: 'Er. Jane Doe',
                          prefixIcon: Icons.person_outline,
                          textCapitalization: TextCapitalization.words,
                          validator: Validators.name,
                          enabled: !isLoading,
                        ),
                        const SizedBox(height: 16),

                        AuthFormField(
                          controller: _emailController,
                          label: 'EMAIL',
                          hint: 'name@firm.com',
                          prefixIcon: Icons.email_outlined,
                          keyboardType: TextInputType.emailAddress,
                          validator: Validators.email,
                          enabled: !isLoading,
                        ),
                        const SizedBox(height: 16),

                        AuthFormField(
                          controller: _mobileController,
                          label: 'MOBILE NUMBER',
                          hint: '+91 98765 43210',
                          prefixIcon: Icons.phone_outlined,
                          keyboardType: TextInputType.phone,
                          validator: Validators.phone,
                          enabled: !isLoading,
                        ),
                        const SizedBox(height: 24),

                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.symmetric(
                            vertical: 16,
                            horizontal: 16,
                          ),
                          decoration: BoxDecoration(
                            color: AppColors.surfaceContainerLowest,
                            borderRadius: BorderRadius.circular(
                              AppSpacing.radiusMd,
                            ),
                            border: Border.all(color: AppColors.outlineVariant),
                          ),
                          child: Row(
                            children: [
                              Icon(
                                _selectedRole == 'DRAUGHTSMAN'
                                    ? Icons.architecture_outlined
                                    : (_selectedRole == 'STUDENT'
                                          ? Icons.school_outlined
                                          : Icons.engineering_outlined),
                                size: 20,
                                color: AppColors.outline,
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Text(
                                  'Registering as: $_roleLabel',
                                  style: theme.textTheme.labelMedium?.copyWith(
                                    color: AppColors.outline,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 24),

                        // Role-specific mandatory proof upload section
                        Container(
                          padding: const EdgeInsets.all(AppSpacing.md),
                          decoration: BoxDecoration(
                            color: _proofError != null
                                ? AppColors.errorContainer.withValues(alpha: 0.1)
                                : AppColors.surfaceContainerLowest,
                            borderRadius:
                                BorderRadius.circular(AppSpacing.radiusMd),
                            border: Border.all(
                              color: _proofError != null
                                  ? AppColors.error
                                  : AppColors.outlineVariant,
                            ),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Icon(
                                    Icons.verified_user_outlined,
                                    size: 18,
                                    color: _proofError != null
                                        ? AppColors.error
                                        : AppColors.primary,
                                  ),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: Text(
                                      'REQUIRED PROOF UPLOAD',
                                      style: TextStyle(
                                        fontWeight: FontWeight.bold,
                                        fontSize: 12,
                                        letterSpacing: 1.0,
                                        color: _proofError != null
                                            ? AppColors.error
                                            : AppColors.primary,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 6),
                              Text(
                                _requiredProofLabel,
                                style: theme.textTheme.bodyMedium?.copyWith(
                                  fontWeight: FontWeight.w600,
                                  color: AppColors.onSurface,
                                ),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                'Formats: PDF, JPG, PNG (Max 10MB)',
                                style: theme.textTheme.bodySmall?.copyWith(
                                  color: AppColors.outline,
                                  fontSize: 11,
                                ),
                              ),
                              const SizedBox(height: 12),

                              if (_proofBytes == null) ...[
                                OutlinedButton.icon(
                                  onPressed:
                                      isLoading ? null : _pickProofDocument,
                                  icon: const Icon(Icons.upload_file, size: 18),
                                  label: const Text('CHOOSE DOCUMENT'),
                                  style: OutlinedButton.styleFrom(
                                    side: BorderSide(
                                      color: _proofError != null
                                          ? AppColors.error
                                          : AppColors.primary,
                                    ),
                                    padding: const EdgeInsets.symmetric(
                                      vertical: 12,
                                      horizontal: 16,
                                    ),
                                  ),
                                ),
                              ] else ...[
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 12,
                                    vertical: 8,
                                  ),
                                  decoration: BoxDecoration(
                                    color: Colors.green.withValues(alpha: 0.1),
                                    borderRadius: BorderRadius.circular(6),
                                    border: Border.all(
                                      color: Colors.green.shade600,
                                    ),
                                  ),
                                  child: Row(
                                    children: [
                                      Icon(
                                        _proofFileName?.toLowerCase().endsWith('.pdf') ==
                                                true
                                            ? Icons.picture_as_pdf
                                            : Icons.image_outlined,
                                        size: 20,
                                        color: Colors.green.shade800,
                                      ),
                                      const SizedBox(width: 8),
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment:
                                              CrossAxisAlignment.start,
                                          children: [
                                            Text(
                                              _proofFileName ?? 'Document',
                                              style: TextStyle(
                                                fontSize: 12,
                                                fontWeight: FontWeight.w600,
                                                color: Colors.green.shade900,
                                              ),
                                              overflow: TextOverflow.ellipsis,
                                            ),
                                            Text(
                                              _formatFileSize(_proofFileSize),
                                              style: TextStyle(
                                                fontSize: 10,
                                                color: Colors.green.shade700,
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                      TextButton(
                                        onPressed: isLoading
                                            ? null
                                            : _pickProofDocument,
                                        style: TextButton.styleFrom(
                                          visualDensity: VisualDensity.compact,
                                          foregroundColor:
                                              AppColors.primary,
                                        ),
                                        child: const Text('Replace'),
                                      ),
                                    ],
                                  ),
                                ),
                              ],

                              if (_proofError != null) ...[
                                const SizedBox(height: 8),
                                Text(
                                  _proofError!,
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: AppColors.error,
                                    fontWeight: FontWeight.w500,
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                        const SizedBox(height: 24),

                        AuthFormField(
                          controller: _passwordController,
                          label: 'PASSWORD',
                          hint: 'Min 8 chars, uppercase, lowercase, number',
                          prefixIcon: Icons.lock_outline,
                          obscureText: true,
                          validator: Validators.password,
                          enabled: !isLoading,
                        ),
                        const SizedBox(height: 16),

                        AuthFormField(
                          controller: _confirmPasswordController,
                          label: 'CONFIRM PASSWORD',
                          hint: 'Re-enter your password',
                          prefixIcon: Icons.lock_outline,
                          obscureText: true,
                          textInputAction: TextInputAction.done,
                          validator: (value) => Validators.confirmPassword(
                            value,
                            _passwordController.text,
                          ),
                          onFieldSubmitted: (_) => _handleRegister(),
                          enabled: !isLoading,
                        ),
                        const SizedBox(height: 24),

                        if (portalPaymentOff) ...[
                          Container(
                            padding: const EdgeInsets.all(AppSpacing.md),
                            decoration: BoxDecoration(
                              color: Colors.green.withValues(alpha: 0.08),
                              borderRadius:
                                  BorderRadius.circular(AppSpacing.radiusMd),
                              border: Border.all(
                                color: Colors.green.withValues(alpha: 0.35),
                              ),
                            ),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Icon(
                                  Icons.verified_outlined,
                                  size: 18,
                                  color: Colors.green.shade700,
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Text(
                                    '${_selectedRole == 'STUDENT' ? 'STUDENT' : 'DRAUGHTSMAN'} PORTAL PAYMENT OFF — Registration is currently free with no $feeLabel annual fee required.',
                                    style: theme.textTheme.bodySmall?.copyWith(
                                      color: Colors.green.shade800,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(height: 24),
                        ] else if (requiresAnnualPayment) ...[
                          Container(
                            padding: const EdgeInsets.all(AppSpacing.md),
                            decoration: BoxDecoration(
                              color: (_recoveredPaidIntent != null
                                      ? Colors.green
                                      : AppColors.primary)
                                  .withValues(alpha: 0.06),
                              borderRadius:
                                  BorderRadius.circular(AppSpacing.radiusMd),
                              border: Border.all(
                                color: (_recoveredPaidIntent != null
                                        ? Colors.green
                                        : AppColors.primary)
                                    .withValues(alpha: 0.35),
                              ),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    Icon(
                                      _recoveredPaidIntent != null
                                          ? Icons.verified_user
                                          : Icons.workspace_premium_outlined,
                                      size: 18,
                                      color: _recoveredPaidIntent != null
                                          ? Colors.green
                                          : AppColors.primary,
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(
                                        _recoveredPaidIntent != null
                                            ? 'PAID ACCESS VERIFIED (${formatInrAmount(_recoveredPaidIntent?.amountInr ?? configuredAmtInr)} / 365 DAYS)'
                                            : '${_selectedRole == 'STUDENT' ? 'STUDENT' : 'DRAUGHTSMAN'} ANNUAL ACCESS — $feeLabel / YEAR',
                                        style:
                                            theme.textTheme.labelSmall?.copyWith(
                                          fontWeight: FontWeight.bold,
                                          color: _recoveredPaidIntent != null
                                              ? Colors.green.shade700
                                              : AppColors.primary,
                                          letterSpacing: 0.4,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 6),
                                Text(
                                  _recoveredPaidIntent != null
                                      ? 'Your ${formatInrAmount(_recoveredPaidIntent?.amountInr ?? configuredAmtInr)} annual membership payment is captured and verified. Complete registration below without paying again.'
                                      : 'Access costs $feeLabel INR for 365 days (manual annual renewal, no auto-debit). Verified payment is required before registration completes.',
                                  style: theme.textTheme.bodySmall?.copyWith(
                                    color: AppColors.onSurfaceVariant,
                                  ),
                                ),
                                if (paymentState.stageMessage != null) ...[
                                  const SizedBox(height: 8),
                                  LinearProgressIndicator(
                                    borderRadius: BorderRadius.circular(4),
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    paymentState.stageMessage!,
                                    style: theme.textTheme.bodySmall?.copyWith(
                                      color: AppColors.primary,
                                      fontWeight: FontWeight.w500,
                                    ),
                                  ),
                                ],
                                if (paymentState.errorMessage != null) ...[
                                  const SizedBox(height: 8),
                                  Text(
                                    paymentState.errorMessage!,
                                    style: TextStyle(
                                      fontSize: 12,
                                      color: AppColors.error,
                                      fontWeight: FontWeight.w500,
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                          const SizedBox(height: 24),
                        ],

                        SizedBox(
                          width: double.infinity,
                          child: FilledButton(
                            onPressed: isLoading ? null : _handleRegister,
                            style: FilledButton.styleFrom(
                              backgroundColor: AppColors.primaryContainer,
                              minimumSize: const Size(double.infinity, 52),
                              padding: const EdgeInsets.symmetric(
                                horizontal: 16,
                                vertical: 16,
                              ),
                            ),
                            child: isLoading
                                ? const SizedBox(
                                    height: 20,
                                    width: 20,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                      color: Colors.white,
                                    ),
                                  )
                                : Row(
                                    mainAxisAlignment: MainAxisAlignment.center,
                                    children: [
                                      if (requiresAnnualPayment &&
                                          _recoveredPaidIntent == null) ...[
                                        const Icon(
                                          Icons.lock_open_rounded,
                                          size: 18,
                                        ),
                                        const SizedBox(width: 8),
                                      ],
                                      Flexible(
                                        child: Text(
                                          !requiresAnnualPayment
                                              ? 'CREATE ACCOUNT'
                                              : (_recoveredPaidIntent != null
                                                  ? 'COMPLETE REGISTRATION'
                                                  : 'PAY $feeLabel & CREATE ACCOUNT'),
                                          textAlign: TextAlign.center,
                                          maxLines: 2,
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                      ),
                                    ],
                                  ),
                          ),
                        ),
                        const SizedBox(height: 24),

                        Wrap(
                          alignment: WrapAlignment.center,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          spacing: 4,
                          runSpacing: 4,
                          children: [
                            Text(
                              'ALREADY REGISTERED?',
                              style: theme.textTheme.labelSmall?.copyWith(
                                color: AppColors.onSurfaceVariant,
                              ),
                            ),
                            TextButton(
                              onPressed: isLoading ? null : () => context.pop(),
                              style: TextButton.styleFrom(
                                foregroundColor: AppColors.secondary,
                                textStyle: theme.textTheme.labelSmall?.copyWith(
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              child: const Text('SIGN IN'),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
