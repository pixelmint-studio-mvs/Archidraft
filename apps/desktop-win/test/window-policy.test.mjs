import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  DEFAULT_APP_URL,
  resolveAppTarget,
  classifyWindowOpen,
  classifyMainNavigation,
  isPermissionAllowed,
} = require('../src/window-policy.js');
const {
  DEFAULT_STATE,
  loadWindowState,
  saveWindowState,
} = require('../src/window-state.js');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('resolveAppTarget defaults to unified archidraft-app.pages.dev origin', () => {
  const target = resolveAppTarget({ argv: [], env: {} });
  assert.equal(target.url, 'https://archidraft-app.pages.dev');
  assert.equal(target.origin, 'https://archidraft-app.pages.dev');
  assert.equal(target.isStaging, false);
});

test('resolveAppTarget permits localhost override and rejects arbitrary domains', () => {
  const local = resolveAppTarget({
    env: { ARCHIDRAFT_DESKTOP_URL: 'http://127.0.0.1:4123/' },
  });
  assert.equal(local.origin, 'http://127.0.0.1:4123');

  const untrusted = resolveAppTarget({
    env: { ARCHIDRAFT_DESKTOP_URL: 'https://evil.example.com' },
  });
  assert.equal(untrusted.url, DEFAULT_APP_URL);
});

test('classifyWindowOpen allows same-origin blob previews with PDF plugins', () => {
  const decision = classifyWindowOpen({
    url: 'blob:https://archidraft-app.pages.dev/550e8400-e29b-41d4-a716-446655440000',
    primaryOrigin: DEFAULT_APP_URL,
  });
  assert.deepEqual(decision, {
    action: 'allow-popup',
    plugins: true,
    preserveOpener: true,
  });

  const foreignBlob = classifyWindowOpen({
    url: 'blob:https://evil.example.com/123',
    primaryOrigin: DEFAULT_APP_URL,
  });
  assert.deepEqual(foreignBlob, { action: 'deny' });
});

test('classifyWindowOpen preserves window.opener for Razorpay and bank 3DS popups', () => {
  const blankPopup = classifyWindowOpen({
    url: 'about:blank',
    primaryOrigin: DEFAULT_APP_URL,
  });
  assert.equal(blankPopup.action, 'allow-popup');
  assert.equal(blankPopup.preserveOpener, true);

  const rzpPopup = classifyWindowOpen({
    url: 'https://api.razorpay.com/v1/payments/authorize',
    primaryOrigin: DEFAULT_APP_URL,
  });
  assert.equal(rzpPopup.action, 'allow-popup');
  assert.equal(rzpPopup.preserveOpener, true);

  const bank3dsPopup = classifyWindowOpen({
    url: 'https://acs.hdfcbank.com/3ds/challenge',
    referrerUrl: 'https://api.razorpay.com/v1/checkout/public',
    primaryOrigin: DEFAULT_APP_URL,
  });
  assert.equal(bank3dsPopup.action, 'allow-popup');
  assert.equal(bank3dsPopup.preserveOpener, true);
});

test('classifyWindowOpen dispatches external links and deep schemes outside Electron', () => {
  assert.deepEqual(
    classifyWindowOpen({
      url: 'https://play.google.com/store/apps/details?id=com.autodesk.autocadws',
      primaryOrigin: DEFAULT_APP_URL,
    }),
    { action: 'open-external' },
  );

  assert.deepEqual(
    classifyWindowOpen({
      url: 'upi://pay?pa=example@okaxis',
      primaryOrigin: DEFAULT_APP_URL,
    }),
    { action: 'open-external' },
  );

  assert.deepEqual(
    classifyWindowOpen({
      url: 'https://www.draughtsmanstudio.com/verify?id=cert-1&token=tok-1',
      primaryOrigin: DEFAULT_APP_URL,
    }),
    { action: 'open-external' },
  );

  assert.deepEqual(
    classifyWindowOpen({
      url: 'https://www.linkedin.com/profile/add?startTask=CERTIFICATION_NAME&name=CAD',
      primaryOrigin: DEFAULT_APP_URL,
    }),
    { action: 'open-external' },
  );

  assert.deepEqual(
    classifyWindowOpen({
      url: 'javascript:alert(1)',
      primaryOrigin: DEFAULT_APP_URL,
    }),
    { action: 'deny' },
  );
});

test('classifyMainNavigation keeps app and Razorpay inside main window and blocks untrusted schemes', () => {
  assert.deepEqual(
    classifyMainNavigation({
      url: 'https://archidraft-app.pages.dev/#/login',
      primaryOrigin: DEFAULT_APP_URL,
    }),
    { action: 'allow' },
  );

  assert.deepEqual(
    classifyMainNavigation({
      url: 'https://play.google.com/store/apps/details?id=com.autodesk.autocadws',
      primaryOrigin: DEFAULT_APP_URL,
    }),
    { action: 'open-external' },
  );

  assert.deepEqual(
    classifyMainNavigation({
      url: 'file:///C:/Windows/System32/cmd.exe',
      primaryOrigin: DEFAULT_APP_URL,
    }),
    { action: 'deny' },
  );
});

test('isPermissionAllowed grants media and fullscreen only for trusted origins', () => {
  assert.equal(
    isPermissionAllowed({
      permission: 'media',
      requestingOrigin: DEFAULT_APP_URL,
      primaryOrigin: DEFAULT_APP_URL,
    }),
    true,
  );

  assert.equal(
    isPermissionAllowed({
      permission: 'geolocation',
      requestingOrigin: DEFAULT_APP_URL,
      primaryOrigin: DEFAULT_APP_URL,
    }),
    false,
  );

  assert.equal(
    isPermissionAllowed({
      permission: 'media',
      requestingOrigin: 'https://untrusted.example.com',
      primaryOrigin: DEFAULT_APP_URL,
    }),
    false,
  );
});

test('window-state persists layout, clamps zoom/bounds, and recovers from unplugged monitor', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'archidraft-winstate-'));
  const stateFile = path.join(tmpDir, 'window-state.json');

  try {
    const initial = loadWindowState(stateFile, []);
    assert.deepEqual(initial, DEFAULT_STATE);

    const saved = saveWindowState(stateFile, {
      width: 1440,
      height: 900,
      x: 120,
      y: 80,
      isMaximized: true,
      zoomFactor: 1.25,
    });
    assert.equal(saved, true);

    const primaryDisplay = [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }];
    const restored = loadWindowState(stateFile, primaryDisplay);
    assert.equal(restored.width, 1440);
    assert.equal(restored.height, 900);
    assert.equal(restored.x, 120);
    assert.equal(restored.y, 80);
    assert.equal(restored.isMaximized, true);
    assert.equal(restored.zoomFactor, 1.25);

    // Simulate unplugged second monitor where (x: 3200, y: 200) is off-screen
    saveWindowState(stateFile, {
      width: 800, // below minWidth 1024 -> should clamp to 1024
      height: 500, // below minHeight 680 -> should clamp to 680
      x: 3200,
      y: 200,
      isMaximized: false,
      zoomFactor: 9.0, // above max 2.5 -> should clamp to 2.5
    });
    const recovered = loadWindowState(stateFile, primaryDisplay);
    assert.equal(recovered.width, 1024);
    assert.equal(recovered.height, 680);
    assert.equal(recovered.x, undefined);
    assert.equal(recovered.y, undefined);
    assert.equal(recovered.zoomFactor, 2.5);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
