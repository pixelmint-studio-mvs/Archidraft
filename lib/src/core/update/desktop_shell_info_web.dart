import 'dart:js_interop';
import 'dart:typed_data';
import 'package:web/web.dart' as web;

import 'desktop_shell_info_model.dart';
export 'desktop_shell_info_model.dart' show DesktopShellInfo;

DesktopShellInfo readPlatformDesktopShellInfo() {
  try {
    final ua = web.window.navigator.userAgent;
    return DesktopShellInfo.fromUserAgent(ua);
  } catch (_) {
    return const DesktopShellInfo(
      isElectronDesktop: false,
      isWindowsPlatform: false,
    );
  }
}

Future<bool> triggerPlatformBytesDownload({
  required Uint8List bytes,
  required String filename,
}) async {
  try {
    final jsPart = bytes.toJS;
    final parts = <JSAny>[jsPart].toJS;
    final blob = web.Blob(
      parts,
      web.BlobPropertyBag(type: 'application/octet-stream'),
    );
    final objectUrl = web.URL.createObjectURL(blob);
    final anchor = web.document.createElement('a') as web.HTMLAnchorElement
      ..href = objectUrl
      ..download = filename
      ..style.display = 'none';
    web.document.body?.appendChild(anchor);
    anchor.click();
    anchor.remove();
    Future<void>.delayed(const Duration(seconds: 30), () {
      try {
        web.URL.revokeObjectURL(objectUrl);
      } catch (_) {}
    });
    return true;
  } catch (_) {
    return false;
  }
}
