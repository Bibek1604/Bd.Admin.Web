import axios from 'axios';
import { BASE_URL } from './baseUrl';

/**
 * Exchange the httpOnly bd_rt cookie for a new access token.
 *
 * Single-flight: the backend rotates the refresh token and treats a second use
 * of the same one as replay (it revokes the whole family), so every caller —
 * the 401 interceptor and the startup restore — must share one request.
 */
let inFlight: Promise<string> | null = null;

// The same race exists ACROSS tabs: with the token in memory every tab
// refreshes on load, and two refreshes sending the same cookie at once are a
// replay. A Web Lock serialises them, so each one sends the cookie the
// previous refresh just rotated.
const acrossTabs = <T,>(fn: () => Promise<T>): Promise<T> => {
  const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
  return locks?.request ? (locks.request('bd-admin-auth-refresh', fn) as Promise<T>) : fn();
};

/**
 * The refresh got no verdict: the network dropped, the page is closing, or the
 * server itself failed. The session may be fine, so this must not sign out.
 */
export const isUnanswered = (error: unknown): boolean =>
  axios.isAxiosError(error) && (!error.response || error.response.status >= 500);

/**
 * A page reloaded DURING a refresh never sees the reply, so the next page used
 * to send the same, already spent cookie: a replay, which signed the user out.
 * `keepalive` lets the browser finish that request and store the new cookie;
 * the note left in localStorage tells the next page to give it time to.
 */
const REFRESH_STARTED_KEY = 'bd_admin_refresh_started';
const INTERRUPTED_REFRESH_MS = 5000; // a server busy with a large import can take about 3 s

const surviveReload = async <T,>(send: () => Promise<T>): Promise<T> => {
  const age = Date.now() - Number(localStorage.getItem(REFRESH_STARTED_KEY));
  if (age >= 0 && age < INTERRUPTED_REFRESH_MS) {
    await new Promise((resolve) => setTimeout(resolve, INTERRUPTED_REFRESH_MS - age));
  }
  localStorage.setItem(REFRESH_STARTED_KEY, String(Date.now()));
  try {
    const result = await send();
    localStorage.removeItem(REFRESH_STARTED_KEY);
    return result;
  } catch (error) {
    if (!isUnanswered(error)) localStorage.removeItem(REFRESH_STARTED_KEY);
    throw error;
  }
};

export const requestNewAccessToken = (): Promise<string> => {
  if (!inFlight) {
    inFlight = acrossTabs(() => surviveReload(() => axios
      .post(
        `${BASE_URL}api/auth/refresh`,
        {},
        // 'User-Agent': false stops axios' fetch adapter adding its own. Chrome ignores
        // that header, but Firefox sends it and the server's CORS rules refuse it, so
        // every page refresh in Firefox failed and left a blank screen.
        { headers: { 'Content-Type': 'application/json', 'User-Agent': false }, withCredentials: true, adapter: 'fetch', fetchOptions: { keepalive: true } }
      )))
      .then(({ data }) => {
        const token: string = data?.accessToken ?? data?.token ?? '';
        if (!token) throw new Error('Empty access token from refresh endpoint');
        return token;
      })
      .finally(() => {
        inFlight = null;
      });
  }
  return inFlight;
};
