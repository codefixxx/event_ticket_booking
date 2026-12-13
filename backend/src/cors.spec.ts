import { buildCorsOptions } from './cors.js';

type OriginCallback = (err: Error | null, allow?: boolean) => void;
type OriginFn = (origin: string | undefined, callback: OriginCallback) => void;

const checkOrigin = (
  originFn: OriginFn,
  origin: string | undefined,
): Promise<{ err: Error | null; allow?: boolean }> =>
  new Promise((resolve) => {
    originFn(origin, (err, allow) => resolve({ err, allow }));
  });

describe('buildCorsOptions', () => {
  it('C1: allows configured comma-separated origins and rejects unlisted origins', async () => {
    const options = buildCorsOptions(
      ' http://localhost:5173 , https://events.example.com ',
      'production',
    );
    const originFn = options.origin as OriginFn;

    expect(await checkOrigin(originFn, 'http://localhost:5173')).toEqual({
      err: null,
      allow: true,
    });
    expect(await checkOrigin(originFn, 'https://events.example.com')).toEqual({
      err: null,
      allow: true,
    });
    expect(await checkOrigin(originFn, 'https://evil.example.com')).toEqual({
      err: null,
      allow: false,
    });
  });

  it('C2: allows required HTTP methods and Authorization + Content-Type headers', () => {
    const options = buildCorsOptions('http://localhost:5173', 'development');

    expect(options.methods).toEqual(
      expect.arrayContaining(['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']),
    );
    expect(options.allowedHeaders).toEqual(
      expect.arrayContaining(['Authorization', 'Content-Type']),
    );
  });

  it('C3: denies all cross-origin requests in production when CORS_ORIGINS is empty or wildcard, and defaults to localhost:5173 in non-production', async () => {
    const prodEmpty = buildCorsOptions(undefined, 'production');
    expect(
      await checkOrigin(prodEmpty.origin as OriginFn, 'http://localhost:5173'),
    ).toEqual({ err: null, allow: false });

    const prodWildcard = buildCorsOptions('*', 'production');
    expect(
      await checkOrigin(prodWildcard.origin as OriginFn, 'https://any.example.com'),
    ).toEqual({ err: null, allow: false });

    const devDefault = buildCorsOptions(undefined, 'development');
    expect(
      await checkOrigin(devDefault.origin as OriginFn, 'http://localhost:5173'),
    ).toEqual({ err: null, allow: true });
    expect(
      await checkOrigin(devDefault.origin as OriginFn, 'https://evil.example.com'),
    ).toEqual({ err: null, allow: false });
  });
});
