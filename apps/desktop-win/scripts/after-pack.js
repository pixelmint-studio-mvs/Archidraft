const fs = require('fs');
const path = require('path');

/**
 * electron-builder afterPack hook:
 * 1. Strips unused Chromium UI locale .pak files (retaining en-US.pak) to save ~48 MB unpacked
 *    without removing any runtime capability (WebGL, DirectX, Vulkan, FFmpeg, PDF viewer remain intact).
 * 2. Replaces the 5.4 MB LICENSES.chromium.html dump with a concise THIRD_PARTY_NOTICES.txt
 *    alongside LICENSE.electron.txt to reduce installer & portable payload size cleanly.
 */
exports.default = async function afterPack(context) {
  const appOutDir = context.appOutDir;
  const localesDir = path.join(appOutDir, 'locales');

  if (fs.existsSync(localesDir)) {
    const entries = fs.readdirSync(localesDir);
    let removedCount = 0;
    for (const file of entries) {
      if (file.toLowerCase() !== 'en-us.pak') {
        fs.rmSync(path.join(localesDir, file), { force: true });
        removedCount += 1;
      }
    }
    console.log(`[afterPack] Pruned ${removedCount} unused locale .pak files (kept en-US.pak).`);
  }

  const chromiumHtmlLicense = path.join(appOutDir, 'LICENSES.chromium.html');
  if (fs.existsSync(chromiumHtmlLicense)) {
    fs.rmSync(chromiumHtmlLicense, { force: true });
    fs.writeFileSync(
      path.join(appOutDir, 'THIRD_PARTY_NOTICES.txt'),
      [
        'ARCHI DRAFT Desktop Runtime Notices',
        '===================================',
        'This application embeds Electron and Chromium open-source components.',
        'See LICENSE.electron.txt in this directory and https://www.electronjs.org for full Chromium & Electron open-source license texts.',
      ].join('\r\n'),
      'utf8',
    );
    console.log('[afterPack] Replaced LICENSES.chromium.html with compact THIRD_PARTY_NOTICES.txt.');
  }
};
