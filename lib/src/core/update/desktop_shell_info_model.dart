class DesktopShellInfo {
  final bool isElectronDesktop;
  final bool isWindowsPlatform;
  final bool isAndroidApp;
  final bool isAndroidPlatform;
  final String? installedDesktopVersion;
  final String? installedAndroidVersion;
  final String userAgent;

  const DesktopShellInfo({
    required this.isElectronDesktop,
    required this.isWindowsPlatform,
    this.isAndroidApp = false,
    this.isAndroidPlatform = false,
    this.installedDesktopVersion,
    this.installedAndroidVersion,
    this.userAgent = '',
  });

  static DesktopShellInfo fromUserAgent(
    String ua, {
    bool defaultWindows = false,
  }) {
    final trimmed = ua.trim();
    final isElectron =
        RegExp(r'\bElectron/', caseSensitive: false).hasMatch(trimmed);
    final isAndroid =
        RegExp(r'Android', caseSensitive: false).hasMatch(trimmed) &&
            !isElectron;
    final isWin = defaultWindows ||
        (RegExp(r'Windows|Win64|Win32', caseSensitive: false).hasMatch(trimmed) &&
            !isAndroid);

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
      isAndroidApp: false,
      isAndroidPlatform: isAndroid,
      installedDesktopVersion: version,
      userAgent: trimmed,
    );
  }
}
