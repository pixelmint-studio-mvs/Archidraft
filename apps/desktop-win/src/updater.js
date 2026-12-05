const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');

const DEFAULT_RELEASES_MANIFEST_URL =
  'https://archi-draft-worker.imserratex.workers.dev/api/public/downloads';

function compareSemver(a, b) {
  const parse = (raw) => {
    const cleaned = String(raw || '')
      .trim()
      .replace(/^[vV]/, '')
      .split('+')[0]
      .split('-')[0];
    const parts = cleaned.split('.');
    return [
      Number.parseInt(parts[0], 10) || 0,
      Number.parseInt(parts[1], 10) || 0,
      Number.parseInt(parts[2], 10) || 0,
    ];
  };

  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) {
      return pa[i] < pb[i] ? -1 : 1;
    }
  }
  return 0;
}

function selectWindowsInstallerRelease(manifest) {
  if (!manifest || typeof manifest !== 'object') return null;
  const topVersion = String(manifest.version || '').trim();
  const releases = Array.isArray(manifest.releases) ? manifest.releases : [];

  let best = null;
  for (const item of releases) {
    if (!item || item.platform !== 'windows') continue;
    const isInstaller =
      item.variant === 'installer-x64' ||
      String(item.slug || '').includes('Setup');
    if (!isInstaller) continue;
    if (!best || compareSemver(item.version || '0.0.0', best.version || '0.0.0') > 0) {
      best = item;
    }
  }

  if (best && best.url) {
    return {
      version: String(best.version || topVersion || '').trim(),
      downloadName: String(
        best.downloadName || `ARCHI-DRAFT-Setup-${best.version || topVersion}.exe`,
      ).trim(),
      url: String(best.url).trim(),
      sizeBytes: Number(best.sizeBytes) || 0,
      sha256: String(best.sha256 || '').trim().toUpperCase(),
    };
  }

  if (topVersion) {
    return {
      version: topVersion,
      downloadName: `ARCHI-DRAFT-Setup-${topVersion}.exe`,
      url: 'https://archi-draft-worker.imserratex.workers.dev/api/public/downloads/windows-installer',
      sizeBytes: 0,
      sha256: '',
    };
  }

  return null;
}

function fetchJsonWithRedirects(url, maxRedirects = 4) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https:') ? https : http;
    const req = client.get(
      url,
      { headers: { Accept: 'application/json' }, timeout: 8000 },
      (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          maxRedirects > 0
        ) {
          res.resume();
          const nextUrl = new URL(res.headers.location, url).toString();
          resolve(fetchJsonWithRedirects(nextUrl, maxRedirects - 1));
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode}`));
          return;
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            resolve(parsed);
          } catch (err) {
            reject(err);
          }
        });
      },
    );
    req.on('timeout', () => {
      req.destroy(new Error('Update manifest request timed out'));
    });
    req.on('error', reject);
  });
}

function downloadFileWithSha256(url, destPath, onProgress, maxRedirects = 4) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https:') ? https : http;
    const req = client.get(url, { timeout: 600000 }, (res) => {
      if (
        res.statusCode &&
        res.statusCode >= 300 &&
        res.statusCode < 400 &&
        res.headers.location &&
        maxRedirects > 0
      ) {
        res.resume();
        const nextUrl = new URL(res.headers.location, url).toString();
        resolve(downloadFileWithSha256(nextUrl, destPath, onProgress, maxRedirects - 1));
        return;
      }
      if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
        res.resume();
        reject(new Error(`Download failed with HTTP ${res.statusCode}`));
        return;
      }

      const total = Number.parseInt(res.headers['content-length'] || '0', 10) || 0;
      let received = 0;
      const hash = crypto.createHash('sha256');
      const fileStream = fs.createWriteStream(destPath);

      res.on('data', (chunk) => {
        received += chunk.length;
        hash.update(chunk);
        if (typeof onProgress === 'function') {
          onProgress(received, total);
        }
      });

      res.pipe(fileStream);

      fileStream.on('finish', () => {
        fileStream.close(() => {
          resolve({
            sha256: hash.digest('hex').toUpperCase(),
            bytes: received,
          });
        });
      });

      fileStream.on('error', (err) => {
        res.destroy();
        fs.unlink(destPath, () => {});
        reject(err);
      });
    });

    req.on('timeout', () => {
      req.destroy(new Error('Installer download timed out'));
    });
    req.on('error', (err) => {
      fs.unlink(destPath, () => {});
      reject(err);
    });
  });
}

function createDesktopUpdater({
  app,
  dialog,
  shell,
  getMainWindow,
  pkgVersion,
  iconPath,
  manifestUrl = DEFAULT_RELEASES_MANIFEST_URL,
  onBeforeInstallQuit,
}) {
  let checkInFlight = false;

  async function checkForUpdates({ manual = false } = {}) {
    if (checkInFlight) return;
    checkInFlight = true;
    const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
    const parent = win && !win.isDestroyed() ? win : undefined;

    try {
      const manifest = await fetchJsonWithRedirects(manifestUrl);
      const release = selectWindowsInstallerRelease(manifest);

      if (!release || !release.version) {
        if (manual) {
          await dialog.showMessageBox(parent, {
            type: 'info',
            icon: iconPath,
            title: 'ARCHI DRAFT Updates',
            message: `ARCHI DRAFT Desktop v${pkgVersion}`,
            detail: 'Publisher: Draughtsman Studio\nStatus: Up to date.',
            buttons: ['OK'],
          });
        }
        return;
      }

      if (compareSemver(pkgVersion, release.version) >= 0) {
        if (manual) {
          await dialog.showMessageBox(parent, {
            type: 'info',
            icon: iconPath,
            title: 'ARCHI DRAFT is Up to Date',
            message: `You are running the latest version (v${pkgVersion}).`,
            detail: 'Publisher: Draughtsman Studio\nEdition: Windows 64-bit Official Studio Edition',
            buttons: ['OK'],
          });
        }
        return;
      }

      const sizeText =
        release.sizeBytes > 0
          ? `${(release.sizeBytes / (1024 * 1024)).toFixed(1)} MB`
          : 'Windows x64 Setup';

      const promptResult = await dialog.showMessageBox(parent, {
        type: 'info',
        icon: iconPath,
        title: 'Live Update Available — ARCHI DRAFT',
        message: `ARCHI DRAFT v${release.version} is ready to install`,
        detail: [
          `Installed version: v${pkgVersion}`,
          `New version: v${release.version} (${sizeText})`,
          'Publisher: Draughtsman Studio',
          '',
          'Click "Download & Install Now" to automatically download the verified installer and upgrade ARCHI DRAFT in place.',
        ].join('\n'),
        buttons: ['Download & Install Now', 'Later'],
        defaultId: 0,
        cancelId: 1,
      });

      if (promptResult.response !== 0) {
        return;
      }

      const safeFilename = release.downloadName.replace(/[^a-zA-Z0-9._-]/g, '_');
      const tempDest = path.join(app.getPath('temp'), safeFilename);

      const dlResult = await downloadFileWithSha256(
        release.url,
        tempDest,
        (received, total) => {
          const activeWin = typeof getMainWindow === 'function' ? getMainWindow() : null;
          if (!activeWin || activeWin.isDestroyed()) return;
          const denom = total > 0 ? total : release.sizeBytes;
          if (denom > 0) {
            activeWin.setProgressBar(Math.min(1, Math.max(0, received / denom)));
          } else {
            activeWin.setProgressBar(2);
          }
        },
      );

      const activeWin = typeof getMainWindow === 'function' ? getMainWindow() : null;
      if (activeWin && !activeWin.isDestroyed()) {
        activeWin.setProgressBar(-1);
      }

      if (release.sha256 && dlResult.sha256 !== release.sha256) {
        fs.unlink(tempDest, () => {});
        throw new Error('Downloaded installer checksum mismatch.');
      }

      const child = spawn(tempDest, [], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();

      if (typeof onBeforeInstallQuit === 'function') {
        onBeforeInstallQuit();
      }
      setTimeout(() => {
        app.quit();
      }, 400);
    } catch (err) {
      const activeWin = typeof getMainWindow === 'function' ? getMainWindow() : null;
      if (activeWin && !activeWin.isDestroyed()) {
        activeWin.setProgressBar(-1);
      }
      if (manual) {
        const fallback = await dialog.showMessageBox(parent, {
          type: 'warning',
          icon: iconPath,
          title: 'Update Check Notice',
          message: 'Could not complete automatic update check.',
          detail: `${err && err.message ? err.message : 'Network error'}\n\nWould you like to open the official Draughtsman Studio download page instead?`,
          buttons: ['Open Download Page', 'Cancel'],
          defaultId: 0,
          cancelId: 1,
        });
        if (fallback.response === 0) {
          shell.openExternal('https://archidraft-app.pages.dev/download').catch(() => {});
        }
      }
    } finally {
      checkInFlight = false;
    }
  }

  return { checkForUpdates };
}

module.exports = {
  compareSemver,
  selectWindowsInstallerRelease,
  createDesktopUpdater,
};
