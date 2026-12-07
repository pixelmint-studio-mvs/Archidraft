import 'dart:io' show Platform;
import 'dart:typed_data';

import 'desktop_shell_info_model.dart';
export 'desktop_shell_info_model.dart';

DesktopShellInfo readPlatformDesktopShellInfo() {
  final isAndroid = Platform.isAndroid;
  return DesktopShellInfo(
    isElectronDesktop: false,
    isWindowsPlatform: !isAndroid,
    isAndroidApp: isAndroid,
    isAndroidPlatform: isAndroid,
    installedAndroidVersion: isAndroid ? '1.3.1' : null,
  );
}

Future<bool> triggerPlatformBytesDownload({
  required Uint8List bytes,
  required String filename,
}) async {
  return false;
}
