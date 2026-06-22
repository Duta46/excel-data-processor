// Use relative URLs to leverage Vite proxy in development
// This ensures cookies work correctly (same-origin)
const rawAuthUrl = (import.meta.env.VITE_AUTH_SERVER_URL || '').trim();

// Always use relative path when:
// 1. Running in development (Vite will proxy to the correct server)
// 2. In production with same-origin deployment
const normalizedAuthUrl = (() => {
  // In development mode with localhost, use relative path to go through Vite proxy
  if (import.meta.env.DEV) {
    // Use relative path - Vite proxy handles forwarding to auth server
    return '';
  }

  // In production, check if auth URL matches current origin
  if (typeof window !== 'undefined' && rawAuthUrl.length > 0) {
    try {
      const authUrlObj = new URL(rawAuthUrl);
      const currentOrigin = window.location.origin;
      // If auth server URL matches current origin, use relative path
      if (authUrlObj.origin === currentOrigin) {
        return '';
      }
    } catch {
      // URL parsing failed, use raw URL
    }
    return rawAuthUrl.replace(/\/$/, '');
  }
  // Fallback
  return rawAuthUrl.length > 0 ? rawAuthUrl.replace(/\/$/, '') : '';
})();

export const AUTH_API_BASE_URL = `${normalizedAuthUrl}/api`;

export const getAuthApiUrl = (path: string) => {
  const normalizedPath = path.startsWith('/') ? path.slice(1) : path;
  return `${AUTH_API_BASE_URL}/${normalizedPath}`;
};
