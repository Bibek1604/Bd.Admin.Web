import { describe, expect, it } from 'vitest';
import { buildEnvelope, parseDsn } from './errorTracking';

describe('errorTracking', () => {
  it('parses a DSN into the envelope endpoint', () => {
    expect(parseDsn('https://abc123@o1.ingest.example.io/42')).toEqual({
      url: 'https://o1.ingest.example.io/api/42/envelope/?sentry_key=abc123&sentry_version=7',
      key: 'abc123',
      dsn: 'https://abc123@o1.ingest.example.io/42',
    });
    expect(parseDsn('not a dsn')).toBeNull();
    expect(parseDsn('https://o1.ingest.example.io/42')).toBeNull();
  });

  it('builds a three-line envelope with no personal data', () => {
    const text = buildEnvelope(new TypeError('x is undefined'), {}, { app: 'admin', dsn: 'https://k@h/1', path: '/clients/123', environment: 'production' });
    const [header, item, event] = text.trim().split('\n').map((l) => JSON.parse(l));
    expect(header.dsn).toBe('https://k@h/1');
    expect(item).toEqual({ type: 'event' });
    expect(event.exception.values[0]).toEqual({ type: 'TypeError', value: 'x is undefined' });
    expect(event.request).toEqual({ url: '/clients/123' });
    expect(event.user).toBeUndefined();
    expect(event.tags).toEqual({ app: 'admin' });
  });
});
