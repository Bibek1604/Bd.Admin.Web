/**
 * Error tracking for the browser (AUDIT L7-01). Off unless VITE_SENTRY_DSN is
 * set at build time. Works with Sentry or a self-hosted GlitchTip.
 *
 * Instead of the 400 KB SDK, errors are posted straight to the ingest
 * endpoint in Sentry's public envelope format. Nothing personal is sent: the
 * page path without query string, the error type, message and stack, the
 * app name and the release. No user, cookies, headers or request data.
 * At most 10 reports per page load; repeats of the same error are dropped.
 */
const DSN = String(import.meta.env.VITE_SENTRY_DSN || '').trim();
const ENVIRONMENT = String(import.meta.env.VITE_SENTRY_ENVIRONMENT || import.meta.env.MODE || '');
const MAX_REPORTS = 10;

interface Target { url: string; key: string; dsn: string }

export function parseDsn(dsn: string): Target | null {
  try {
    const u = new URL(dsn);
    const project = u.pathname.replace(/^\/+|\/+$/g, '');
    if (!u.username || !project) return null;
    const base = `${u.protocol}//${u.host}`;
    return { url: `${base}/api/${project}/envelope/?sentry_key=${encodeURIComponent(u.username)}&sentry_version=7`, key: u.username, dsn: `${base.replace('//', `//${u.username}@`)}/${project}` };
  } catch {
    return null;
  }
}

const target = DSN && import.meta.env.MODE !== 'test' ? parseDsn(DSN) : null;
let app = 'web';
let sent = 0;
const seen = new Set<string>();

const eventId = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : String(Date.now()) + Math.random().toString(16).slice(2));

export function buildEnvelope(error: unknown, extra: Record<string, unknown>, info: { app: string; dsn: string; path: string; environment: string }) {
  const err = error instanceof Error ? error : new Error(typeof error === 'string' ? error : 'Non-Error thrown');
  const id = eventId();
  const event = {
    event_id: id,
    timestamp: Date.now() / 1000,
    platform: 'javascript',
    level: 'error',
    environment: info.environment,
    tags: { app: info.app },
    request: { url: info.path },
    exception: { values: [{ type: err.name || 'Error', value: String(err.message || '').slice(0, 1000) }] },
    extra: { stack: String(err.stack || '').slice(0, 8000), ...extra },
  };
  const header = JSON.stringify({ event_id: id, sent_at: new Date().toISOString(), dsn: info.dsn });
  return `${header}\n${JSON.stringify({ type: 'event' })}\n${JSON.stringify(event)}\n`;
}

/** Report an error (no-op without a DSN). */
export function reportError(error: unknown, context?: { componentStack?: string | null }): void {
  if (!target || sent >= MAX_REPORTS) return;
  const fingerprint = error instanceof Error ? `${error.name}:${error.message}` : String(error);
  if (seen.has(fingerprint)) return;
  seen.add(fingerprint);
  sent += 1;
  const body = buildEnvelope(error, context?.componentStack ? { componentStack: context.componentStack.slice(0, 4000) } : {}, {
    app, dsn: target.dsn, path: window.location.pathname, environment: ENVIRONMENT,
  });
  void fetch(target.url, { method: 'POST', body, keepalive: true, credentials: 'omit', headers: { 'Content-Type': 'text/plain;charset=UTF-8' } }).catch(() => undefined);
}

/** Start reporting uncaught errors and unhandled promise rejections (call once). */
export function initErrorTracking(appName: string): void {
  app = appName;
  if (!target) return;
  window.addEventListener('error', (e) => reportError(e.error || e.message));
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason));
}
