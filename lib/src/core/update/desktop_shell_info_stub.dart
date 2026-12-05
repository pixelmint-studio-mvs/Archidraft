import 'dart:typed_data';

class DesktopShellInfo {
  final bool isElectronDesktop;
  final bool isWindowsPlatform;
  final String? installedDesktopVersion;
  final String userAgent;

  const DesktopShellInfo({
    required this.isElectronDesktop,
    required this.isWindowsPlatform,
    this.installedDesktopVersion,
    this.userAgent = '',
  });

  static DesktopShellInfo fromUserAgent(String ua, {bool defaultWindows = false}) {
    final trimmed = ua.trim();
    final isElectron = RegExp(r'\bElectron/', caseSensitive: false).hasMatch(trimmed);
    final isWin = defaultWindows ||
        (RegExp(r'Windows|Win64|Win32', caseSensitive: false).hasMatch(trimmed) &&
            !RegExp(r'Android', caseSensitive: false).hasMatch(trimmed));

    String? version;
    final match = RegExp(
      r'(?:archidraftdesktop|archidraft-desktop-win|archi[\s_-]*draft)/(\d+\.\d+\.\d+)',
      caseSensitive: false,
    ).firstMatch(trimmed);
    if (match != null) {
      version = match.group(1);
    }

    return DesktopShellInfo(
      isElectronDesktop: isElectron,
      isWindowsPlatform: isWin,
      installedDesktopVersion: version,
      userAgent: trimmed,
    );
  }
}

DesktopShellInfo readPlatformDesktopShellInfo() {
  return const DesktopShellInfo(
    isElectronDesktop: false,
    isWindowsPlatform: true,
  );
}

Future<bool> triggerPlatformBytesDownload({
  required Uint8List bytes,
  required String filename,
}) async {
  return false;
}
