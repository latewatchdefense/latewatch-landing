import { describe, expect, it } from 'vitest';
import { bundledCatalog, INTEL_SHA256, INTEL_SIZE_BYTES, PLACEHOLDER_SHA256 } from '../src/releases';
import { dispatch, expectSecurityHeaders, ORIGIN, readJson } from './helpers';

describe('GET /releases.json', () => {
  it('returns the bundled catalog when R2 has no live manifest', async () => {
    const response = await dispatch('/releases.json');
    expect(response.status).toBe(200);
    expectSecurityHeaders(response);
    const body = await readJson<{
      schemaVersion: number;
      apps: Array<{
        appId: string;
        name: string;
        status: string;
        latestVersion: string;
        versionCode: number;
        minAndroidSdk: number;
        sha256: string;
        sha256Status: string;
        sizeBytes: number | null;
        changelog: string[];
        apkUrl: string;
      }>;
    }>(response);
    expect(body.schemaVersion).toBe(1);
    expect(body.apps).toHaveLength(4);
    expect(body.apps[0]).toMatchObject({
      appId: 'com.latewatchdefense.intel',
      name: 'Late Watch Intel™',
      status: 'ready-for-apk',
      latestVersion: '1.1.0',
      versionCode: 11,
      minAndroidSdk: 24,
      sha256: INTEL_SHA256,
      sha256Status: 'verified',
      sizeBytes: INTEL_SIZE_BYTES,
    });
    expect(INTEL_SHA256).toBe('75c32e7a37d68c35c393725ef39fb450e4bdf8109cf276f8d4a3ffb51cd69b72');
    expect(INTEL_SIZE_BYTES).toBe(5669401);
    expect(body.apps[0].changelog.length).toBeGreaterThan(0);
    expect(body.apps[0].apkUrl).toBe(
      `${ORIGIN}/download/com.latewatchdefense.intel/late-watch-intel-1.1.0.apk`,
    );
    expect(body.apps.slice(1).every((app) => app.status === 'coming-soon')).toBe(true);
  });

  it('prefers a live R2 manifest when present and keeps a valid 64-hex SHA-256 verified', async () => {
    const validSha = 'a'.repeat(64);
    const live = bundledCatalog(ORIGIN);
    live.updatedAt = '2026-12-28T12:00:00.000Z';
    live.apps[0].sha256 = validSha;
    live.apps[0].sha256Status = 'verified';
    live.apps[0].sizeBytes = 2048;
    live.apps[0].sizeBytesStatus = 'verified';

    const { createMemoryR2, baseEnv } = await import('./helpers');
    const response = await dispatch(
      '/releases.json',
      {},
      baseEnv({
        APKS: createMemoryR2({
          'releases/manifest.json': JSON.stringify(live),
        }),
      }),
    );
    const body = await readJson<{
      updatedAt: string;
      apps: Array<{ sha256: string; sha256Status: string; sizeBytes: number }>;
    }>(response);
    expect(body.updatedAt).toBe('2026-12-28T12:00:00.000Z');
    expect(body.apps[0].sha256).toBe(validSha);
    expect(body.apps[0].sha256Status).toBe('verified');
    expect(body.apps[0].sizeBytes).toBe(2048);
  });

  it('downgrades placeholder or non-64-hex hashes to pending even if marked verified', async () => {
    const live = bundledCatalog(ORIGIN);
    live.apps[0].sha256 = PLACEHOLDER_SHA256;
    live.apps[0].sha256Status = 'verified';

    const { createMemoryR2, baseEnv } = await import('./helpers');
    const placeholderResponse = await dispatch(
      '/releases.json',
      {},
      baseEnv({
        APKS: createMemoryR2({
          'releases/manifest.json': JSON.stringify(live),
        }),
      }),
    );
    const placeholderBody = await readJson<{
      apps: Array<{ sha256: string; sha256Status: string }>;
    }>(placeholderResponse);
    expect(placeholderBody.apps[0].sha256).toBe(PLACEHOLDER_SHA256);
    expect(placeholderBody.apps[0].sha256Status).toBe('pending');

    live.apps[0].sha256 = 'abc123verified';
    live.apps[0].sha256Status = 'verified';
    const shortResponse = await dispatch(
      '/releases.json',
      {},
      baseEnv({
        APKS: createMemoryR2({
          'releases/manifest.json': JSON.stringify(live),
        }),
      }),
    );
    const shortBody = await readJson<{
      apps: Array<{ sha256Status: string }>;
    }>(shortResponse);
    expect(shortBody.apps[0].sha256Status).toBe('pending');
  });

  it('falls back to the bundled catalog when the live manifest is invalid', async () => {
    const { createMemoryR2, baseEnv } = await import('./helpers');
    const response = await dispatch(
      '/releases.json',
      {},
      baseEnv({
        APKS: createMemoryR2({
          'releases/manifest.json': '{"nope":true}',
        }),
      }),
    );
    const body = await readJson<{ apps: Array<{ latestVersion: string }> }>(response);
    expect(body.apps[0].latestVersion).toBe('1.1.0');
  });
});

describe('GET /releases/<app-id>.json', () => {
  it('returns per-app release JSON for a known id', async () => {
    const response = await dispatch('/releases/com.latewatchdefense.intel.json');
    expect(response.status).toBe(200);
    expectSecurityHeaders(response);
    const body = await readJson<{ app: { appId: string; versionCode: number } }>(response);
    expect(body.app.appId).toBe('com.latewatchdefense.intel');
    expect(body.app.versionCode).toBe(11);
  });

  it('returns 404 JSON for an unknown app id', async () => {
    const response = await dispatch('/releases/com.example.unknown.json');
    expect(response.status).toBe(404);
    expectSecurityHeaders(response);
    await expect(response.json()).resolves.toMatchObject({
      code: 'unknown_app_id',
    });
  });

  it('rejects path-like app ids', async () => {
    const response = await dispatch('/releases/../etc/passwd.json');
    expect(response.status).toBe(404);
  });
});
