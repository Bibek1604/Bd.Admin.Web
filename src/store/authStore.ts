import { create } from 'zustand';
import { clearServiceWorkerRuntime } from '../pwa/pwa';
import axios from 'axios';
import { BASE_URL } from '../api/baseUrl';
import { decodeJWT } from '../utils/authUtils';
import { isUnanswered, requestNewAccessToken } from '../api/sessionRefresh';

interface AuthState {
  token: string | null;
  user: any | null;
  isAuthenticated: boolean;
  /** True while a reload with an expired access token tries the refresh cookie. */
  isRestoring: boolean;
  /** Try the bd_rt cookie once; on failure fall back to the login screen. */
  restoreSession: () => Promise<void>;
  setAuth: (token: string, user: any, meta?: { refreshToken?: string; sessionId?: string | number; rawResponse?: unknown }) => void;
  /**
   * Silent local-only logout — clears client state without calling the server.
   * Used by the axios interceptor and auto-expiry logic.
   * Does NOT call /api/auth/logout so a fire-and-forget API call can never
   * race against a new login and terminate the freshly-created session.
   */
  logout: () => void;
  /**
   * Full sign-out — calls the server to terminate the session, then clears
   * local state. Use this only for explicit user-initiated "Sign Out" actions.
   */
  signOut: () => void;
}

/**
 * The access token lives in memory only (RISK_REPORT SEC-03): localStorage is
 * readable by any injected script. This non-secret marker is all that survives
 * a reload; it says "try the httpOnly bd_rt cookie" (restoreSession), and its
 * removal in another tab signs this one out too.
 */
export const SIGNED_IN_MARKER = 'adminSignedIn';

const clearLocalAuth = () => {
  localStorage.removeItem('adminToken'); // copy left by older builds
  localStorage.removeItem(SIGNED_IN_MARKER);
  // adminRefreshToken intentionally not stored in localStorage — httpOnly cookie only
  localStorage.removeItem('adminSessionId');
  sessionStorage.removeItem('adminLoginResponse');
  sessionStorage.removeItem('adminUser');
  // The service worker caches no admin data; this sweeps anything non-static anyway.
  clearServiceWorkerRuntime();
};

export const useAuthStore = create<AuthState>((set, get) => {
  // Older builds kept the token here; one found at startup only means "was
  // signed in". It is deleted and never used.
  const hadLegacyToken = !!localStorage.getItem('adminToken');
  localStorage.removeItem('adminToken');
  const wasSignedIn = hadLegacyToken || localStorage.getItem(SIGNED_IN_MARKER) === '1';

  const readStoredUser = () => {
    const storedUser = sessionStorage.getItem('adminUser');
    try {
      return storedUser ? JSON.parse(storedUser) : null;
    } catch {
      return null;
    }
  };

  // After a reload there is no token: a signed-in browser restores one from
  // the 7-day bd_rt cookie before any protected page renders.
  return {
    token: null,
    user: null,
    isAuthenticated: false,
    isRestoring: wasSignedIn,

    restoreSession: async () => {
      // The marker goes when the admin signs out, here or in another tab.
      const signedOut = () => !hadLegacyToken && localStorage.getItem(SIGNED_IN_MARKER) !== '1';
      try {
        const token = await requestNewAccessToken();
        if (signedOut()) throw new Error('Signed out during the refresh');
        const decoded = decodeJWT(token);
        const user = readStoredUser() ?? (decoded ? { id: decoded.id, email: decoded.email, role: decoded.role } : null);
        localStorage.setItem(SIGNED_IN_MARKER, '1');
        if (user) sessionStorage.setItem('adminUser', JSON.stringify(user));
        set({ token, user, isAuthenticated: true, isRestoring: false });
      } catch (error) {
        // Keep waiting (the refresh spaces its own attempts) rather than sign out.
        if (isUnanswered(error) && !signedOut()) return get().restoreSession();
        clearLocalAuth();
        set({ token: null, user: null, isAuthenticated: false, isRestoring: false });
      }
    },

    setAuth: (token: string, user: any, meta?: { refreshToken?: string; sessionId?: string | number; rawResponse?: unknown }) => {
      // Wipe any stale auth data before writing the new session so old
      // terminated sessions can never bleed into the new one.
      clearLocalAuth();
      localStorage.setItem(SIGNED_IN_MARKER, '1');
      sessionStorage.setItem('adminUser', JSON.stringify(user));
      // refreshToken goes only to the httpOnly bd_rt cookie (set server-side) — never localStorage
      if (meta?.sessionId !== undefined && meta?.sessionId !== null) {
        const sessionId = String(meta.sessionId).trim();
        const invalid = new Set(['nan', 'undefined', 'null', '']);
        if (!invalid.has(sessionId.toLowerCase())) {
          localStorage.setItem('adminSessionId', sessionId);
        }
      }
      if (meta?.rawResponse !== undefined) {
        sessionStorage.setItem('adminLoginResponse', JSON.stringify(meta.rawResponse));
      }
      set({ token, user, isAuthenticated: true, isRestoring: false });
    },

    // Silent local-only logout — no API call.
    logout: () => {
      clearLocalAuth();
      set({ token: null, user: null, isAuthenticated: false, isRestoring: false });
    },

    // Explicit sign-out — calls server then clears local state.
    signOut: () => {
      const sessionId = localStorage.getItem('adminSessionId');
      const accessToken = get().token;
      if (accessToken) {
        const scheme = /^[^.]+\.[^.]+\.[^.]+$/.test(accessToken.trim()) ? 'Bearer' : 'Token';
        void axios
          .post(
            `${BASE_URL}api/auth/logout`,
            { session_id: sessionId },
            { headers: { Authorization: `${scheme} ${accessToken}` }, withCredentials: true }
          )
          .catch(() => {});
      }
      clearLocalAuth();
      set({ token: null, user: null, isAuthenticated: false, isRestoring: false });
    },
  };
});
