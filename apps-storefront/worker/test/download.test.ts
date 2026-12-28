import { describe, expect, it } from 'vitest';
import { APK_CONTENT_TYPE, INTEL_SHA256, PLACEHOLDER_SHA256 } from '../src/releases';
import { baseEnv, createMemoryR2, dispatch, expectSecurityHeaders } from './helpers';

const INTEL_KEY = 'apks/com.latewatchdefense.intel/1.1.0/late-watch-intel-1.1.0.apk';
const APK_BYTES = new TextEncoder().encode('fake-signed-apk');

describe('GET /download/<app-id>/<filename>', () => {
  it('streams a signed APK with the required headers', async () => {
    const response = await dispatch(
      '/download/com.latewatchdefense.intel/late-watch-intel-1.1.0.apk',
      {},
      baseEnv({
        APKS: createMemoryR2({
          [INTEL_KEY]: { body: APK_BYTES },
        }),
      }),
    );

    expect(response.status).toBe(200);
    expectSecurityHeaders(response);
    expect(response.headers.get('Content-Type')).toBe(APK_CONTENT_TYPE);
    expect(response.headers.get('Content-Disposition')).toBe(
      'attachment; filename="late-watch-intel-1.1.0.apk"',
    );
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=3600');
    expect(response.headers.get('X-APK-SHA256')).toBe(INTEL_SHA256);
    expect(await response.text()).toBe('fake-signed-apk');
  });

  it('omits X-APK-SHA256 when the live manifest still has a placeholder checksum', async () => {
    const live = {
      schemaVersion: 1,
      updatedAt: '2026-12-28T12:00:00.000Z',
      apps: [
        {
          appId: 'com.latewatchdefense.intel',
          name: 'Late Watch Intel™',
          status: 'ready-for-apk',
          latestVersion: '1.1.0',
          versionCode: 10,
          minAndroidSdk: 24,
          filename: 'late-watch-intel-1.1.0.apk',
          sha256: PLACEHOLDER_SHA256,
          sha256Status: 'verified',
          sizeBytes: APK_BYTES.byteLength,
          changelog: ['Placeholder checksum must not be emitted.'],
        },
      ],
    };

    const response = await dispatch(
      '/download/com.latewatchdefense.intel/late-watch-intel-1.1.0.apk',
      {},
      baseEnv({
        APKS: createMemoryR2({
          'releases/manifest.json': JSON.stringify(live),
          [INTEL_KEY]: { body: APK_BYTES },
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('X-APK-SHA256')).toBeNull();
  });

  it('emits X-APK-SHA256 only for a valid 64-hex checksum', async () => {
    const validSha = 'b'.repeat(64);
    const live = {
      schemaVersion: 1,
      updatedAt: '2026-12-28T12:00:00.000Z',
      apps: [
        {
          appId: 'com.latewatchdefense.intel',
          name: 'Late Watch Intel™',
          status: 'ready-for-apk',
          latestVersion: '1.1.0',
          versionCode: 10,
          minAndroidSdk: 24,
          filename: 'late-watch-intel-1.1.0.apk',
          sha256: validSha,
          sha256Status: 'verified',
          sizeBytes: APK_BYTES.byteLength,
          changelog: ['Signed APK uploaded.'],
        },
      ],
    };

    const response = await dispatch(
      '/download/com.latewatchdefense.intel/late-watch-intel-1.1.0.apk',
      {},
      baseEnv({
        APKS: createMemoryR2({
          'releases/manifest.json': JSON.stringify(live),
          [INTEL_KEY]: { body: APK_BYTES },
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('X-APK-SHA256')).toBe(validSha);
  });

  it('returns JSON 404 when the APK has not been uploaded', async () => {
    const response = await dispatch('/download/com.latewatchdefense.intel/late-watch-intel-1.1.0.apk');
    expect(response.status).toBe(404);
    expectSecurityHeaders(response);
    await expect(response.json()).resolves.toMatchObject({ code: 'apk_not_uploaded' });
  });

  it('returns JSON 503 when the R2 binding is missing', async () => {
    const response = await dispatch(
      '/download/com.latewatchdefense.intel/late-watch-intel-1.1.0.apk',
      {},
      baseEnv({ APKS: undefined }),
    );
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ code: 'r2_unbound' });
  });

  it('returns JSON 404 for coming-soon apps', async () => {
    const response = await dispatch('/download/com.latewatchdefense.prep/late-watch-prep.apk');
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({ code: 'apk_not_published' });
  });

  it('returns JSON 404 for unknown app ids', async () => {
    const response = await dispatch('/download/com.evil.app/malware.apk');
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({ code: 'unknown_app_id' });
  });

  it('rejects filenames that are not APKs', async () => {
    const response = await dispatch('/download/com.latewatchdefense.intel/notes.txt');
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ code: 'invalid_filename' });
  });

  it('rejects a filename that does not match the current release', async () => {
    const response = await dispatch('/download/com.latewatchdefense.intel/other.apk');
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({ code: 'filename_mismatch' });
  });
});
