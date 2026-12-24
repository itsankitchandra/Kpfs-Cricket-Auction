export interface ParsedDeviceMetadata {
  browser: string;
  os: string;
  deviceType: 'Mobile' | 'Tablet' | 'Desktop';
}

const DEVICE_SESSION_STORAGE_KEY = 'kpfs_device_session_id';

/**
 * Generates or retrieves the persistent per-browser device session ID so specific devices
 * sharing the same Admin/Staff/Captain account can be individually monitored and revoked.
 */
export function getOrCreateDeviceSessionId(): string {
  if (typeof window === 'undefined') return 'server-session';
  try {
    const existing = window.localStorage.getItem(DEVICE_SESSION_STORAGE_KEY)?.trim();
    if (existing && existing.length >= 12) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(DEVICE_SESSION_STORAGE_KEY, generated);
    return generated;
  } catch {
    return `dev_${Date.now().toString(36)}`;
  }
}

/**
 * Parses a standard navigator.userAgent string into concise OS, browser, and form-factor labels.
 */
export function parseDeviceMetadata(userAgent: string): ParsedDeviceMetadata {
  const ua = String(userAgent || '');

  let os = 'Unknown OS';
  if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/iPhone|iPod/i.test(ua)) os = 'iOS';
  else if (/iPad/i.test(ua)) os = 'iPadOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux|X11/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/CriOS\//i.test(ua) || (/Chrome\//i.test(ua) && !/Edg\//i.test(ua))) browser = 'Chrome';
  else if (/FxiOS\/|Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome|CriOS|Edg/i.test(ua)) browser = 'Safari';

  const isTablet = /iPad|Tablet|PlayBook/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua));
  const isMobile = /Mobi|iPhone|iPod|Android.*Mobile/i.test(ua);
  const deviceType: ParsedDeviceMetadata['deviceType'] = isTablet
    ? 'Tablet'
    : isMobile
      ? 'Mobile'
      : 'Desktop';

  return { browser, os, deviceType };
}
