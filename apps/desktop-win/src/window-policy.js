const DEFAULT_APP_URL = 'https://archidraft-app.pages.dev';
const LEGACY_LIVE_APP_URL = 'https://archidraft-live.pages.dev';

const EXTERNAL_BROWSER_HOSTS = new Set([
  'play.google.com',
  'apps.apple.com',
  'www.draughtsmanstudio.com',
  'draughtsmanstudio.com',
  'archidraft.draughtsmanstudio.com',
  'www.linkedin.com',
  'linkedin.com',
]);

const ALLOWED_MEDIA_PERMISSIONS = new Set([
  'media',
  'fullscreen',
  'clipboard-sanitized-write',
  'clipboard-read',
]);

/**
 * Checks whether a hostname belongs to Razorpay or a subdomain of it.
 */
function isRazorpayHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  return host === 'razorpay.com' || host.endsWith('.razorpay.com');
}

/**
 * Checks whether a hostname is a trusted auth provider domain.
 */
function isTrustedAuthHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  return (
    host === 'accounts.google.com' ||
    host.endsWith('.firebaseapp.com') ||
    host.endsWith('.web.app')
  );
}

/**
 * Checks whether a hostname is an allowed ArchiDraft Pages origin or localhost.
 */
function isTrustedAppHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  return (
    host === 'archidraft-live.pages.dev' ||
    host === 'archidraft-app.pages.dev' ||
    host.endsWith('.archidraft-live.pages.dev') ||
    host.endsWith('.archidraft-app.pages.dev') ||
    host === 'localhost' ||
    host === '127.0.0.1'
  );
}

/**
 * Resolves the target ArchiDraft origin from CLI flags and environment.
 */
function resolveAppTarget({ argv = [], env = {} } = {}) {
  const overrideRaw = typeof env.ARCHIDRAFT_DESKTOP_URL === 'string'
    ? env.ARCHIDRAFT_DESKTOP_URL.trim()
    : '';

  if (overrideRaw) {
    try {
      const parsed = new URL(overrideRaw);
      const isLocal =
        (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') &&
        (parsed.protocol === 'http:' || parsed.protocol === 'https:');
      const isTrustedRemote =
        parsed.protocol === 'https:' && isTrustedAppHost(parsed.hostname);

      if (isLocal || isTrustedRemote) {
        return {
          url: parsed.toString().replace(/\/$/, ''),
          origin: parsed.origin,
          isStaging: false,
        };
      }
    } catch (_) {
      // Fall back to default URL when env override is malformed.
    }
  }

  const parsedSelected = new URL(DEFAULT_APP_URL);

  return {
    url: DEFAULT_APP_URL,
    origin: parsedSelected.origin,
    isStaging: false,
  };
}

/**
 * Classifies window.open / target="_blank" popup requests so Razorpay 3DS,
 * NetBanking bank pages, and same-origin PDF/image blob previews keep window.opener
 * while Play Store / UPI / mail links dispatch safely to Windows.
 */
function classifyWindowOpen({
  url = '',
  referrerUrl = '',
  primaryOrigin = DEFAULT_APP_URL,
} = {}) {
  const rawUrl = String(url || '').trim();

  if (rawUrl === '' || rawUrl === 'about:blank') {
    return {
      action: 'allow-popup',
      plugins: true,
      preserveOpener: true,
    };
  }

  if (rawUrl.startsWith('blob:')) {
    const inner = rawUrl.slice('blob:'.length);
    try {
      const parsedInner = new URL(inner);
      if (parsedInner.origin === primaryOrigin) {
        return {
          action: 'allow-popup',
          plugins: true,
          preserveOpener: true,
        };
      }
    } catch (_) {
      return { action: 'deny' };
    }
    return { action: 'deny' };
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch (_) {
    return { action: 'deny' };
  }

  const protocol = parsedUrl.protocol.toLowerCase();
  if (protocol === 'mailto:' || protocol === 'tel:' || protocol === 'upi:') {
    return { action: 'open-external' };
  }

  if (protocol !== 'https:' && protocol !== 'http:') {
    return { action: 'deny' };
  }

  const hostname = parsedUrl.hostname.toLowerCase();
  if (EXTERNAL_BROWSER_HOSTS.has(hostname)) {
    return { action: 'open-external' };
  }

  if (
    parsedUrl.origin === primaryOrigin ||
    isRazorpayHost(hostname) ||
    isTrustedAuthHost(hostname)
  ) {
    return {
      action: 'allow-popup',
      plugins: true,
      preserveOpener: true,
    };
  }

  // Bank 3DS ACS and NetBanking popups spawned inside Razorpay's iframe
  // require an in-app popup window so window.opener callbacks complete checkout.
  if (referrerUrl) {
    try {
      const refParsed = new URL(referrerUrl);
      if (isRazorpayHost(refParsed.hostname)) {
        return {
          action: 'allow-popup',
          plugins: true,
          preserveOpener: true,
        };
      }
    } catch (_) {
      // Ignore malformed referrer URL.
    }
  }

  return { action: 'open-external' };
}

/**
 * Classifies top-level navigations inside the main desktop window.
 */
function classifyMainNavigation({
  url = '',
  primaryOrigin = DEFAULT_APP_URL,
  offlineUrl = '',
} = {}) {
  const rawUrl = String(url || '').trim();
  if (!rawUrl || rawUrl === 'about:blank') {
    return { action: 'allow' };
  }

  if (offlineUrl && rawUrl.startsWith(offlineUrl)) {
    return { action: 'allow' };
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch (_) {
    return { action: 'deny' };
  }

  const protocol = parsedUrl.protocol.toLowerCase();
  if (protocol === 'mailto:' || protocol === 'tel:' || protocol === 'upi:') {
    return { action: 'open-external' };
  }

  if (protocol !== 'https:' && protocol !== 'http:') {
    return { action: 'deny' };
  }

  const hostname = parsedUrl.hostname.toLowerCase();
  if (EXTERNAL_BROWSER_HOSTS.has(hostname)) {
    return { action: 'open-external' };
  }

  if (
    parsedUrl.origin === primaryOrigin ||
    isRazorpayHost(hostname) ||
    isTrustedAuthHost(hostname)
  ) {
    return { action: 'allow' };
  }

  return { action: 'open-external' };
}

/**
 * Checks whether a Chromium runtime permission request should be granted.
 */
function isPermissionAllowed({
  permission = '',
  requestingOrigin = '',
  primaryOrigin = DEFAULT_APP_URL,
} = {}) {
  if (!ALLOWED_MEDIA_PERMISSIONS.has(permission)) {
    return false;
  }

  if (requestingOrigin === primaryOrigin) {
    return true;
  }

  try {
    const parsed = new URL(requestingOrigin);
    return isRazorpayHost(parsed.hostname) && permission === 'fullscreen';
  } catch (_) {
    return false;
  }
}

module.exports = {
  DEFAULT_APP_URL,
  LEGACY_LIVE_APP_URL,
  resolveAppTarget,
  classifyWindowOpen,
  classifyMainNavigation,
  isPermissionAllowed,
  isRazorpayHost,
  isTrustedAuthHost,
  isTrustedAppHost,
};
