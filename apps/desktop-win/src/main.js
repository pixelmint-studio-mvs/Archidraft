const path = require('path');
const { pathToFileURL } = require('url');
const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  Notification,
  dialog,
  screen,
  session,
  shell,
} = require('electron');

const {
  resolveAppTarget,
  classifyWindowOpen,
  classifyMainNavigation,
  isPermissionAllowed,
} = require('./window-policy');
const { loadWindowState, saveWindowState } = require('./window-state');
const { createDesktopUpdater } = require('./updater');
const pkg = require('../package.json');

const APP_ID = 'com.draughtsmanstudio.archidraft.desktop';
const ICON_PATH = path.join(__dirname, '..', 'assets', 'app_icon.ico');
const OFFLINE_PAGE_PATH = path.join(__dirname, 'offline.html');
const OFFLINE_PAGE_URL = pathToFileURL(OFFLINE_PAGE_PATH).toString();

if (process.platform === 'win32') {
  app.setAppUserModelId(APP_ID);
}

let mainWindow = null;
let appTray = null;
let isQuitting = false;

const desktopUpdater = createDesktopUpdater({
  app,
  dialog,
  shell,
  getMainWindow: () => mainWindow,
  pkgVersion: pkg.version,
  iconPath: ICON_PATH,
  onBeforeInstallQuit: () => {
    isQuitting = true;
  },
});

function focusOrRestoreMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.focus();
}

function showAboutDialog() {
  const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
  dialog.showMessageBox(parent, {
    type: 'info',
    icon: ICON_PATH,
    title: 'About ARCHI DRAFT',
    message: `ARCHI DRAFT Desktop v${pkg.version}`,
    detail: [
      'Publisher: Draughtsman Studio',
      'Platform: Windows 64-bit Official Studio Edition',
      'Security: ASAR Integrity Protection + Encrypted Session Storage',
      '',
      'PC Shortcuts:',
      '• Alt + Left / Right : Navigate Back / Forward',
      '• Ctrl + P : Print Current View / Sheet',
      '• Ctrl + J : Open Windows Downloads Folder',
      '• Ctrl + Plus / Minus / 0 : Zoom In / Out / Reset',
      '• F11 : Toggle Full Screen Workspace',
      '• F5 / Ctrl + R : Reload Workspace',
    ].join('\n'),
    buttons: ['OK'],
  }).catch(() => {});
}

function createAppMenu(target, debugEnabled) {
  const viewSubmenu = [
    {
      label: 'Navigate Back',
      accelerator: 'Alt+Left',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.navigationHistory.canGoBack()) {
          mainWindow.webContents.navigationHistory.goBack();
        }
      },
    },
    {
      label: 'Navigate Forward',
      accelerator: 'Alt+Right',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.navigationHistory.canGoForward()) {
          mainWindow.webContents.navigationHistory.goForward();
        }
      },
    },
    { type: 'separator' },
    { role: 'reload', label: 'Reload Workspace' },
    { role: 'forceReload', label: 'Hard Reload' },
    { type: 'separator' },
    { role: 'resetZoom', label: 'Actual Size (100%)' },
    { role: 'zoomIn', label: 'Zoom In' },
    { role: 'zoomOut', label: 'Zoom Out' },
    { type: 'separator' },
    { role: 'togglefullscreen', label: 'Toggle Full Screen' },
  ];

  if (debugEnabled) {
    viewSubmenu.push({ type: 'separator' }, { role: 'toggleDevTools' });
  }

  return Menu.buildFromTemplate([
    {
      label: 'File',
      submenu: [
        {
          label: 'Studio Home',
          accelerator: 'Alt+Home',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.loadURL(target.url);
            }
          },
        },
        {
          label: 'Open Downloads Folder',
          accelerator: 'CmdOrCtrl+J',
          click: () => {
            shell.openPath(app.getPath('downloads')).catch(() => {});
          },
        },
        {
          label: 'Print Current Sheet...',
          accelerator: 'CmdOrCtrl+P',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.print({ silent: false, printBackground: true });
            }
          },
        },
        { type: 'separator' },
        {
          label: 'Clear Cache && Reload',
          click: async () => {
            await session.defaultSession.clearCache();
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.loadURL(target.url);
            }
          },
        },
        { type: 'separator' },
        {
          label: 'Exit ARCHI DRAFT',
          accelerator: 'Alt+F4',
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: viewSubmenu,
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'close' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Check for Updates...',
          click: () => {
            desktopUpdater.checkForUpdates({ manual: true }).catch(() => {});
          },
        },
        { type: 'separator' },
        {
          label: 'Contact Draughtsman Studio Support',
          click: () => {
            shell.openExternal('mailto:support@draughtsmanstudio.com').catch(() => {});
          },
        },
        { type: 'separator' },
        {
          label: 'About ARCHI DRAFT',
          click: () => showAboutDialog(),
        },
      ],
    },
  ]);
}

function setupSystemTray(target) {
  if (appTray) return;
  try {
    appTray = new Tray(ICON_PATH);
    appTray.setToolTip(`ARCHI DRAFT — Draughtsman Studio (v${pkg.version})`);
    const trayMenu = Menu.buildFromTemplate([
      {
        label: 'Open ARCHI DRAFT',
        click: () => focusOrRestoreMainWindow(),
      },
      {
        label: 'Studio Home',
        click: () => {
          focusOrRestoreMainWindow();
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.loadURL(target.url).catch(() => {});
          }
        },
      },
      {
        label: 'Open Downloads Folder',
        click: () => {
          shell.openPath(app.getPath('downloads')).catch(() => {});
        },
      },
      {
        label: 'Reload Workspace',
        click: () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.reload();
          }
        },
      },
      { type: 'separator' },
      {
        label: 'Check for Updates...',
        click: () => {
          desktopUpdater.checkForUpdates({ manual: true }).catch(() => {});
        },
      },
      {
        label: 'About ARCHI DRAFT',
        click: () => showAboutDialog(),
      },
      {
        label: 'Exit ARCHI DRAFT',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);
    appTray.setContextMenu(trayMenu);
    appTray.on('click', () => focusOrRestoreMainWindow());
    appTray.on('double-click', () => focusOrRestoreMainWindow());
  } catch (_) {
    // Non-fatal in headless environments where Explorer tray is absent.
  }
}

function attachWindowSecurityAndHandlers(win, target, { isPopup = false, debugEnabled = false } = {}) {
  const wc = win.webContents;

  if (!debugEnabled) {
    wc.on('devtools-opened', () => {
      wc.closeDevTools();
    });

    wc.on('before-input-event', (event, input) => {
      const key = String(input.key || '').toUpperCase();
      const blockedDevToolsCombo =
        key === 'F12' ||
        ((input.control || input.meta) && input.shift && (key === 'I' || key === 'J' || key === 'C'));
      if (blockedDevToolsCombo) {
        event.preventDefault();
      }
    });
  }

  // Enforce safe popup routing while preserving window.opener for Razorpay 3DS / bank popups and blob PDF previews.
  wc.setWindowOpenHandler((details) => {
    const decision = classifyWindowOpen({
      url: details.url,
      referrerUrl: details.referrer ? details.referrer.url : '',
      primaryOrigin: target.origin,
    });

    if (decision.action === 'allow-popup') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
          width: 1024,
          height: 760,
          minWidth: 480,
          minHeight: 480,
          autoHideMenuBar: true,
          backgroundColor: '#07111e',
          icon: ICON_PATH,
          title: 'ARCHI DRAFT',
          webPreferences: {
            plugins: Boolean(decision.plugins),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            devTools: Boolean(debugEnabled),
          },
        },
      };
    }

    if (decision.action === 'open-external') {
      setImmediate(() => {
        shell.openExternal(details.url).catch(() => {});
      });
    }

    return { action: 'deny' };
  });

  wc.on('did-create-window', (childWindow) => {
    attachWindowSecurityAndHandlers(childWindow, target, { isPopup: true, debugEnabled });
  });

  wc.on('will-navigate', (event, navigationUrl) => {
    // Bank 3DS and Razorpay popup flows redirect across banking domains inside child windows.
    if (isPopup) {
      if (
        !navigationUrl.startsWith('https://') &&
        !navigationUrl.startsWith('http://') &&
        !navigationUrl.startsWith('blob:') &&
        navigationUrl !== 'about:blank'
      ) {
        event.preventDefault();
        if (
          navigationUrl.startsWith('mailto:') ||
          navigationUrl.startsWith('tel:') ||
          navigationUrl.startsWith('upi:')
        ) {
          shell.openExternal(navigationUrl).catch(() => {});
        }
      }
      return;
    }

    const decision = classifyMainNavigation({
      url: navigationUrl,
      primaryOrigin: target.origin,
      offlineUrl: OFFLINE_PAGE_URL,
    });

    if (decision.action === 'open-external') {
      event.preventDefault();
      shell.openExternal(navigationUrl).catch(() => {});
    } else if (decision.action === 'deny') {
      event.preventDefault();
    }
  });
}

function createMainWindow(target, debugEnabled) {
  const statePath = path.join(app.getPath('userData'), 'window-state.json');
  const displays = screen.getAllDisplays();
  const savedState = loadWindowState(statePath, displays);

  const win = new BrowserWindow({
    width: savedState.width,
    height: savedState.height,
    ...(Number.isFinite(savedState.x) && Number.isFinite(savedState.y)
      ? { x: savedState.x, y: savedState.y }
      : {}),
    minWidth: 1024,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#07111e',
    icon: ICON_PATH,
    title: 'ARCHI DRAFT — Draughtsman Studio',
    webPreferences: {
      plugins: true, // Required so Chromium renders blob: PDF iframes inline cleanly.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: true,
      devTools: Boolean(debugEnabled),
    },
  });

  let normalBounds = {
    width: savedState.width,
    height: savedState.height,
    ...(Number.isFinite(savedState.x) ? { x: savedState.x } : {}),
    ...(Number.isFinite(savedState.y) ? { y: savedState.y } : {}),
  };

  const persistCurrentState = () => {
    if (win.isDestroyed()) return;
    if (!win.isMaximized() && !win.isMinimized() && !win.isFullScreen()) {
      normalBounds = win.getBounds();
    }
    saveWindowState(statePath, {
      ...normalBounds,
      isMaximized: win.isMaximized(),
      zoomFactor: win.webContents.getZoomFactor(),
    });
  };

  let saveTimer = null;
  const schedulePersist = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(persistCurrentState, 350);
    saveTimer.unref();
  };

  win.on('resize', schedulePersist);
  win.on('move', schedulePersist);
  win.on('close', persistCurrentState);

  let revealed = false;
  const revealWindow = () => {
    if (!revealed && !win.isDestroyed()) {
      revealed = true;
      if (savedState.isMaximized) {
        win.maximize();
      }
      if (savedState.zoomFactor && savedState.zoomFactor !== 1.0) {
        win.webContents.setZoomFactor(savedState.zoomFactor);
      }
      win.show();
    }
  };

  win.once('ready-to-show', revealWindow);
  const fallbackShowTimer = setTimeout(revealWindow, 5000);
  fallbackShowTimer.unref();

  attachWindowSecurityAndHandlers(win, target, { isPopup: false, debugEnabled });

  win.webContents.on(
    'did-fail-load',
    (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      // Ignore intentional aborts (-3) and child iframe cancellations.
      if (!isMainFrame || errorCode === -3) {
        return;
      }
      if (validatedURL && validatedURL.startsWith(OFFLINE_PAGE_URL)) {
        return;
      }

      const query = new URLSearchParams({
        target: target.url,
        reason: `${errorDescription} (${errorCode})`,
      }).toString();

      win.loadURL(`${OFFLINE_PAGE_URL}?${query}`).catch(() => {});
    },
  );

  win.on('closed', () => {
    mainWindow = null;
  });

  Menu.setApplicationMenu(createAppMenu(target, debugEnabled));
  const defaultUa = win.webContents.getUserAgent();
  if (!defaultUa.includes('ArchiDraftDesktop/')) {
    win.webContents.setUserAgent(`${defaultUa} ArchiDraftDesktop/${pkg.version}`);
  }
  win.loadURL(target.url).catch(() => {});
  return win;
}

function configureSession(target) {
  const defaultSession = session.defaultSession;

  defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    return isPermissionAllowed({
      permission,
      requestingOrigin,
      primaryOrigin: target.origin,
    });
  });

  defaultSession.setPermissionRequestHandler(
    (_webContents, permission, callback, details) => {
      const origin = details && details.requestingUrl
        ? new URL(details.requestingUrl).origin
        : target.origin;
      callback(
        isPermissionAllowed({
          permission,
          requestingOrigin: origin,
          primaryOrigin: target.origin,
        }),
      );
    },
  );

  defaultSession.on('will-download', (_event, item) => {
    const filename = item.getFilename() || 'download';
    item.setSaveDialogOptions({
      title: 'Save File — ARCHI DRAFT',
      defaultPath: path.join(app.getPath('downloads'), filename),
    });

    item.on('updated', (_evt, state) => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (state === 'progressing' && !item.isPaused()) {
        const total = item.getTotalBytes();
        const received = item.getReceivedBytes();
        if (total > 0) {
          mainWindow.setProgressBar(Math.min(1, Math.max(0, received / total)));
        } else {
          mainWindow.setProgressBar(2); // Indeterminate taskbar pulse
        }
      }
    });

    item.once('done', (_evt, state) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setProgressBar(-1);
      }
      if (state === 'completed') {
        const savedPath = item.getSavePath();
        if (Notification.isSupported()) {
          const toast = new Notification({
            title: 'Download Complete — ARCHI DRAFT',
            body: `${filename} saved. Click to show in folder.`,
            icon: ICON_PATH,
          });
          toast.on('click', () => {
            if (savedPath) {
              shell.showItemInFolder(savedPath);
            }
          });
          toast.show();
        }
      }
    });
  });
}

const singleInstanceLock = app.requestSingleInstanceLock();
if (!singleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    focusOrRestoreMainWindow();
  });

  app.whenReady().then(() => {
    const target = resolveAppTarget({ argv: process.argv, env: process.env });
    const debugEnabled =
      process.argv.includes('--debug') || process.env.ARCHIDRAFT_DESKTOP_DEBUG === '1';

    configureSession(target);
    mainWindow = createMainWindow(target, debugEnabled);
    setupSystemTray(target);

    const startupUpdateTimer = setTimeout(() => {
      desktopUpdater.checkForUpdates({ manual: false }).catch(() => {});
    }, 6000);
    startupUpdateTimer.unref();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    if (appTray) {
      appTray.destroy();
      appTray = null;
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' || isQuitting) {
      app.quit();
    }
  });
}
