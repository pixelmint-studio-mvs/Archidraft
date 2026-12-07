import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;

import '../../features/api/data/api_client.dart';
import 'desktop_shell_info.dart';

const String kBundledReleaseVersion = '1.2.0';
const String kBundledAndroidReleaseVersion = '1.3.1';
const String kOfficialPublisherName = 'Draughtsman Studio';
const String kPublicStudioDownloadOrigin =
    'https://archidraft.draughtsmanstudio.com';
const String kDefaultReleaseApiOrigin =
    'https://archi-draft-worker.imserratex.workers.dev';
const String kFallbackWindowsInstallerUrl =
    '$kPublicStudioDownloadOrigin/downloads/ARCHI-DRAFT-Setup-1.2.0.exe';
const String kFallbackAndroidApkUrl =
    '$kPublicStudioDownloadOrigin/downloads/ARCHI-DRAFT-Android-1.3.1.apk';

String resolveStudioPublicDownloadUrl(String filename, {String? rawUrl}) {
  final trimmedName = filename.trim();
  if (trimmedName.isNotEmpty) {
    return '$kPublicStudioDownloadOrigin/downloads/${Uri.encodeComponent(trimmedName)}';
  }
  final candidate = (rawUrl ?? '').trim();
  if (candidate.contains('/api/public/downloads/')) {
    final slug = candidate.split('/api/public/downloads/').last;
    return '$kPublicStudioDownloadOrigin/downloads/$slug';
  }
  return candidate.isNotEmpty ? candidate : kFallbackWindowsInstallerUrl;
}

int compareSemver(String a, String b) {
  List<int> parseParts(String raw) {
    final cleaned = raw.trim().replaceFirst(RegExp(r'^[vV]'), '').split('+').first.split('-').first;
    final parts = cleaned.split('.');
    return [
      parts.isNotEmpty ? (int.tryParse(parts[0]) ?? 0) : 0,
      parts.length > 1 ? (int.tryParse(parts[1]) ?? 0) : 0,
      parts.length > 2 ? (int.tryParse(parts[2]) ?? 0) : 0,
    ];
  }

  final pa = parseParts(a);
  final pb = parseParts(b);
  for (var i = 0; i < 3; i++) {
    if (pa[i] != pb[i]) {
      return pa[i].compareTo(pb[i]);
    }
  }
  return 0;
}

class AppReleaseInfo {
  final String latestVersion;
  final String downloadFilename;
  final String downloadUrl;
  final int sizeBytes;
  final String sha256;
  final bool isElectronDesktop;
  final bool isWindowsPlatform;
  final String? installedDesktopVersion;
  final String publisher;
  final bool isAndroidApp;
  final bool isAndroidPlatform;
  final String? installedAndroidVersion;
  final bool isAndroidPackage;

  const AppReleaseInfo({
    required this.latestVersion,
    required this.downloadFilename,
    required this.downloadUrl,
    required this.sizeBytes,
    required this.sha256,
    required this.isElectronDesktop,
    required this.isWindowsPlatform,
    this.installedDesktopVersion,
    this.publisher = kOfficialPublisherName,
    this.isAndroidApp = false,
    this.isAndroidPlatform = false,
    this.installedAndroidVersion,
    this.isAndroidPackage = false,
  });

  bool get isAndroidBrowser => !isAndroidApp && isAndroidPackage;

  bool get isUpdateAvailable {
    if (isElectronDesktop) {
      final installed = installedDesktopVersion;
      if (installed == null || installed.isEmpty) {
        // Any Electron shell lacking the ArchiDraftDesktop/<version> tag introduced in v1.2.0
        // is an earlier distributed desktop build and should receive the live update prompt.
        return compareSemver('1.0.0', latestVersion) < 0;
      }
      return compareSemver(installed, latestVersion) < 0;
    }
    if (isAndroidApp) {
      final installed = installedAndroidVersion;
      if (installed == null || installed.isEmpty) {
        return compareSemver('1.0.0', latestVersion) < 0;
      }
      return compareSemver(installed, latestVersion) < 0;
    }
    return false;
  }

  String get formattedSizeMb {
    if (sizeBytes <= 0) return isAndroidPackage ? 'Android APK' : '~108 MB';
    final mb = sizeBytes / (1024 * 1024);
    return '${mb.toStringAsFixed(1)} MB';
  }

  factory AppReleaseInfo.fallback({DesktopShellInfo? shell}) {
    final info = shell ?? readPlatformDesktopShellInfo();
    if (info.isAndroidApp) {
      final installedVer =
          info.installedAndroidVersion ?? kBundledAndroidReleaseVersion;
      return AppReleaseInfo(
        latestVersion: installedVer,
        downloadFilename: 'ARCHI-DRAFT-Android-$installedVer.apk',
        downloadUrl: resolveStudioPublicDownloadUrl(
          'ARCHI-DRAFT-Android-$installedVer.apk',
        ),
        sizeBytes: 0,
        sha256: '',
        isElectronDesktop: false,
        isWindowsPlatform: false,
        isAndroidApp: true,
        isAndroidPlatform: true,
        installedAndroidVersion: installedVer,
        isAndroidPackage: true,
        publisher: kOfficialPublisherName,
      );
    }
    return AppReleaseInfo(
      latestVersion: kBundledReleaseVersion,
      downloadFilename: 'ARCHI-DRAFT-Setup-$kBundledReleaseVersion.exe',
      downloadUrl: kFallbackWindowsInstallerUrl,
      sizeBytes: 112784425,
      sha256:
          '19A2B697769DD1A9B36AB23D74A13D245F9E6BA82ACB772A60469AC559157855',
      isElectronDesktop: info.isElectronDesktop,
      isWindowsPlatform: info.isWindowsPlatform,
      installedDesktopVersion: info.installedDesktopVersion,
      isAndroidApp: info.isAndroidApp,
      isAndroidPlatform: info.isAndroidPlatform,
      installedAndroidVersion: info.installedAndroidVersion,
      publisher: kOfficialPublisherName,
    );
  }
}

class AppUpdateService {
  final http.Client? _httpClient;
  final DesktopShellInfo Function() _shellReader;

  AppUpdateService({
    http.Client? httpClient,
    DesktopShellInfo Function()? shellReader,
  })  : _httpClient = httpClient,
        _shellReader = shellReader ?? readPlatformDesktopShellInfo;

  String _resolveBaseOrigin() {
    try {
      return ApiClient.resolveBaseUrl();
    } catch (_) {
      return kDefaultReleaseApiOrigin;
    }
  }

  Future<AppReleaseInfo> fetchLatestRelease() async {
    final shell = _shellReader();
    final baseOrigin = _resolveBaseOrigin();
    final client = _httpClient ?? http.Client();
    final shouldClose = _httpClient == null;

    try {
      final uri = Uri.parse('$baseOrigin/api/public/downloads');
      final response = await client
          .get(uri, headers: const {'Accept': 'application/json'})
          .timeout(const Duration(seconds: 6));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is Map<String, dynamic>) {
          final topVersion =
              (decoded['version'] as String?)?.trim() ?? kBundledReleaseVersion;
          final releases = decoded['releases'];
          Map<String, dynamic>? winInstaller;
          Map<String, dynamic>? androidApk;
          if (releases is List) {
            for (final item in releases) {
              if (item is Map<String, dynamic> &&
                  item['platform'] == 'windows' &&
                  (item['variant'] == 'installer-x64' ||
                      (item['slug']?.toString().contains('Setup') ?? false))) {
                if (winInstaller == null ||
                    compareSemver(
                          item['version']?.toString() ?? '0.0.0',
                          winInstaller['version']?.toString() ?? '0.0.0',
                        ) >
                        0) {
                  winInstaller = item;
                }
              } else if (item is Map<String, dynamic> &&
                  item['platform'] == 'android') {
                if (androidApk == null ||
                    compareSemver(
                          item['version']?.toString() ?? '0.0.0',
                          androidApk['version']?.toString() ?? '0.0.0',
                        ) >
                        0) {
                  androidApk = item;
                }
              }
            }
          }

          if (shell.isAndroidApp || shell.isAndroidPlatform) {
            if (androidApk != null) {
              final ver = androidApk['version']?.toString().trim() ?? topVersion;
              final filename = androidApk['downloadName']?.toString().trim() ??
                  'ARCHI-DRAFT-Android-$ver.apk';
              final slug = androidApk['slug']?.toString().trim() ?? filename;
              final url = resolveStudioPublicDownloadUrl(
                slug,
                rawUrl: androidApk['url']?.toString(),
              );
              final sizeBytes =
                  (androidApk['sizeBytes'] as num?)?.toInt() ?? 0;
              final sha256 = androidApk['sha256']?.toString().trim() ?? '';

              return AppReleaseInfo(
                latestVersion: ver,
                downloadFilename: filename,
                downloadUrl: url,
                sizeBytes: sizeBytes,
                sha256: sha256,
                isElectronDesktop: false,
                isWindowsPlatform: false,
                isAndroidApp: shell.isAndroidApp,
                isAndroidPlatform: shell.isAndroidPlatform,
                installedAndroidVersion: shell.installedAndroidVersion,
                isAndroidPackage: true,
                publisher: kOfficialPublisherName,
              );
            }
            if (shell.isAndroidApp) {
              return AppReleaseInfo.fallback(shell: shell);
            }
          }

          if (winInstaller != null) {
            final ver =
                winInstaller['version']?.toString().trim() ?? topVersion;
            final filename = winInstaller['downloadName']?.toString().trim() ??
                'ARCHI-DRAFT-Setup-$ver.exe';
            final slug = winInstaller['slug']?.toString().trim() ?? filename;
            final url = resolveStudioPublicDownloadUrl(
              slug,
              rawUrl: winInstaller['url']?.toString(),
            );
            final sizeBytes =
                (winInstaller['sizeBytes'] as num?)?.toInt() ?? 112784425;
            final sha256 = winInstaller['sha256']?.toString().trim() ?? '';

            return AppReleaseInfo(
              latestVersion: ver,
              downloadFilename: filename,
              downloadUrl: url,
              sizeBytes: sizeBytes,
              sha256: sha256,
              isElectronDesktop: shell.isElectronDesktop,
              isWindowsPlatform: shell.isWindowsPlatform,
              installedDesktopVersion: shell.installedDesktopVersion,
              isAndroidApp: shell.isAndroidApp,
              isAndroidPlatform: shell.isAndroidPlatform,
              installedAndroidVersion: shell.installedAndroidVersion,
              publisher: kOfficialPublisherName,
            );
          }

          return AppReleaseInfo(
            latestVersion: topVersion,
            downloadFilename: 'ARCHI-DRAFT-Setup-$topVersion.exe',
            downloadUrl: resolveStudioPublicDownloadUrl(
              'ARCHI-DRAFT-Setup-$topVersion.exe',
            ),
            sizeBytes: 112784425,
            sha256: '',
            isElectronDesktop: shell.isElectronDesktop,
            isWindowsPlatform: shell.isWindowsPlatform,
            installedDesktopVersion: shell.installedDesktopVersion,
            isAndroidApp: shell.isAndroidApp,
            isAndroidPlatform: shell.isAndroidPlatform,
            installedAndroidVersion: shell.installedAndroidVersion,
            publisher: kOfficialPublisherName,
          );
        }
      }
    } catch (_) {
      // Fall back to bundled release metadata when offline or unreachable
    } finally {
      if (shouldClose) {
        client.close();
      }
    }

    return AppReleaseInfo.fallback(shell: shell);
  }

  /// Streams the installer binary directly inside the app with live byte progress,
  /// then triggers a same-origin Blob download so Electron's built-in download
  /// manager saves the `.exe` cleanly to Downloads without losing workspace context.
  Future<bool> downloadInstallerInApp({
    required AppReleaseInfo release,
    required void Function(int receivedBytes, int totalBytes) onProgress,
  }) async {
    final client = _httpClient ?? http.Client();
    final shouldClose = _httpClient == null;
    try {
      final request = http.Request('GET', Uri.parse(release.downloadUrl));
      final streamed =
          await client.send(request).timeout(const Duration(minutes: 10));
      if (streamed.statusCode < 200 || streamed.statusCode >= 300) {
        return false;
      }

      final expectedTotal = streamed.contentLength != null &&
              streamed.contentLength! > 0
          ? streamed.contentLength!
          : release.sizeBytes;
      final builder = BytesBuilder(copy: false);
      var received = 0;

      await for (final chunk in streamed.stream) {
        builder.add(chunk);
        received += chunk.length;
        onProgress(received, expectedTotal);
      }

      final bytes = builder.takeBytes();
      if (bytes.isEmpty) return false;
      return await triggerPlatformBytesDownload(
        bytes: bytes,
        filename: release.downloadFilename,
      );
    } catch (_) {
      return false;
    } finally {
      if (shouldClose) {
        client.close();
      }
    }
  }
}

final appUpdateServiceProvider = Provider<AppUpdateService>((ref) {
  return AppUpdateService();
});

final appUpdateBannerDismissedProvider =
    NotifierProvider<AppUpdateBannerDismissedNotifier, bool>(
  AppUpdateBannerDismissedNotifier.new,
);

class AppUpdateBannerDismissedNotifier extends Notifier<bool> {
  @override
  bool build() => false;

  void dismiss() => state = true;
}

final appUpdateProvider = FutureProvider<AppReleaseInfo>((ref) async {
  final isWidgetTest =
      WidgetsBinding.instance.runtimeType.toString().contains('Test');
  final service = ref.watch(appUpdateServiceProvider);
  if (isWidgetTest && service.runtimeType == AppUpdateService) {
    // Avoid live network I/O and timers during standard widget tests unless explicitly overridden
    return AppReleaseInfo.fallback();
  }
  return service.fetchLatestRelease();
});
