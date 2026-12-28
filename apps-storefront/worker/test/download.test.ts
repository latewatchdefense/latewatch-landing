import { describe, expect, it } from 'vitest';
import {
  APK_CONTENT_TYPE,
  APLUS_SHA256,
  INTEL_SHA256,
  PREP_SHA256,
  SCAM_SHA256,
} from '../src/releases';
import { baseEnv, createMemoryR2, dispatch, expectSecurityHeaders } from './helpers';

const INTEL_KEY = 'apks/com.latewatchdefense.intel/1.1.0/late-watch-intel-1.1.0.apk';
const PREP_KEY = 'apks/com.latewatchdefense.prep/1.1.0/LateWatchPrep-SecPlus-1.1.0-android.apk';
const APLUS_KEY =
  'apks/com.latewatchdefense.aplusnetwork/1.1.0/LateWatchPrep-APlusNetwork-1.1.0-android.apk';
const SCAM_KEY = 'apks/com.latewatchdefense.scamlogcheck/1.0.21/ScamAndLogCheck-1.0.21-android.apk';
const APK_BYTES = new TextEncoder().encode('fake-signed-apk');
const INVALID_SHA256 = 'pending-signed-apk-checksum';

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

  it('streams the three newly signed APKs with verified SHA-256 headers', async () => {
    const cases = [
      {
        path: '/download/com.latewatchdefense.prep/LateWatchPrep-SecPlus-1.1.0-android.apk',
        key: PREP_KEY,
        filename: 'LateWatchPrep-SecPlus-1.1.0-android.apk',
        sha256: PREP_SHA256,
      },
      {
        path: '/download/com.latewatchdefense.aplusnetwork/LateWatchPrep-APlusNetwork-1.1.0-android.apk',
        key: APLUS_KEY,
        filename: 'LateWatchPrep-APlusNetwork-1.1.0-android.apk',
        sha256: APLUS_SHA256,
      },
      {
        path: '/download/com.latewatchdefense.scamlogcheck/ScamAndLogCheck-1.0.21-android.apk',
        key: SCAM_KEY,
        filename: 'ScamAndLogCheck-1.0.21-android.apk',
        sha256: SCAM_SHA256,
      },
    ];

    for (const entry of cases) {
      const response = await dispatch(
        entry.path,
        {},
        baseEnv({
          APKS: createMemoryR2({
            [entry.key]: { body: APK_BYTES },
          }),
        }),
      );
      expect(response.status).toBe(200);
      expectSecurityHeaders(response);
      expect(response.headers.get('Content-Type')).toBe(APK_CONTENT_TYPE);
      expect(response.headers.get('Content-Disposition')).toBe(
        `attachment; filename="${entry.filename}"`,
      );
      expect(response.headers.get('X-APK-SHA256')).toBe(entry.sha256);
      expect(await response.text()).toBe('fake-signed-apk');
    }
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
          sha256: INVALID_SHA256,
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

  it('returns JSON 404 for coming-soon apps in a live manifest', async () => {
    const live = {
      schemaVersion: 1,
      updatedAt: '2026-12-28T12:00:00.000Z',
      apps: [
        {
          appId: 'com.latewatchdefense.prep',
          name: 'Late Watch Prep: CompTIA Security+ & CompTIA CySA+',
          status: 'coming-soon',
          latestVersion: null,
          versionCode: null,
          minAndroidSdk: null,
          filename: null,
          sha256: null,
          sha256Status: 'unavailable',
          sizeBytes: null,
          changelog: ['Coming soon.'],
        },
      ],
    };
    const response = await dispatch(
      '/download/com.latewatchdefense.prep/LateWatchPrep-SecPlus-1.1.0-android.apk',
      {},
      baseEnv({
        APKS: createMemoryR2({
          'releases/manifest.json': JSON.stringify(live),
        }),
      }),
    );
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
