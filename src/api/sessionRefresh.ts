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

export const requestNewAccessToken = (): Promise<string> => {
  if (!inFlight) {
    inFlight = acrossTabs(() => axios
      .post(
        `${BASE_URL}api/auth/refresh`,
        {},
        { headers: { 'Content-Type': 'application/json' }, withCredentials: true }
      ))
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
