import { describe, expect, it } from 'vitest';
import {
  APLUS_MIN_ANDROID_SDK,
  APLUS_SHA256,
  APLUS_SIZE_BYTES,
  APLUS_VERSION_CODE,
  bundledCatalog,
  INTEL_SHA256,
  INTEL_SIZE_BYTES,
  PREP_MIN_ANDROID_SDK,
  PREP_SHA256,
  PREP_SIZE_BYTES,
  PREP_VERSION_CODE,
  SCAM_MIN_ANDROID_SDK,
  SCAM_SHA256,
  SCAM_SIZE_BYTES,
  SCAM_VERSION_CODE,
} from '../src/releases';
import { dispatch, expectSecurityHeaders, ORIGIN, readJson } from './helpers';

const INVALID_SHA256 = 'pending-signed-apk-checksum';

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
        filename: string;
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
      filename: 'late-watch-intel-1.1.0.apk',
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

    expect(body.apps[1]).toMatchObject({
      appId: 'com.latewatchdefense.scamlogcheck',
      name: 'Scam & Log Check',
      status: 'ready-for-apk',
      latestVersion: '1.0.21',
      versionCode: SCAM_VERSION_CODE,
      minAndroidSdk: SCAM_MIN_ANDROID_SDK,
      filename: 'ScamAndLogCheck-1.0.21-android.apk',
      sha256: SCAM_SHA256,
      sha256Status: 'verified',
      sizeBytes: SCAM_SIZE_BYTES,
    });
    expect(SCAM_SHA256).toBe('3f6818c40520cb466d8906ee592d7d4d5d848c8942cf185e9f4ba618902f5166');
    expect(SCAM_SIZE_BYTES).toBe(11236248);
    expect(SCAM_VERSION_CODE).toBe(23);
    expect(SCAM_MIN_ANDROID_SDK).toBe(26);
    expect(body.apps[1].apkUrl).toBe(
      `${ORIGIN}/download/com.latewatchdefense.scamlogcheck/ScamAndLogCheck-1.0.21-android.apk`,
    );

    expect(body.apps[2]).toMatchObject({
      appId: 'com.latewatchdefense.prep',
      name: 'Late Watch Prep: CompTIA Security+ & CompTIA CySA+',
      status: 'ready-for-apk',
      latestVersion: '1.1.0',
      versionCode: PREP_VERSION_CODE,
      minAndroidSdk: PREP_MIN_ANDROID_SDK,
      filename: 'LateWatchPrep-SecPlus-1.1.0-android.apk',
      sha256: PREP_SHA256,
      sha256Status: 'verified',
      sizeBytes: PREP_SIZE_BYTES,
    });
    expect(PREP_SHA256).toBe('b5e9a54081ed501420dbfeffb63294d507cd13372a1bcdef2c1932f8c54d9450');
    expect(PREP_SIZE_BYTES).toBe(4313132);
    expect(PREP_VERSION_CODE).toBe(5);
    expect(PREP_MIN_ANDROID_SDK).toBe(24);
    expect(body.apps[2].apkUrl).toBe(
      `${ORIGIN}/download/com.latewatchdefense.prep/LateWatchPrep-SecPlus-1.1.0-android.apk`,
    );

    expect(body.apps[3]).toMatchObject({
      appId: 'com.latewatchdefense.aplusnetwork',
      name: 'Late Watch Prep: CompTIA A+ & CompTIA Network+',
      status: 'ready-for-apk',
      latestVersion: '1.1.0',
      versionCode: APLUS_VERSION_CODE,
      minAndroidSdk: APLUS_MIN_ANDROID_SDK,
      filename: 'LateWatchPrep-APlusNetwork-1.1.0-android.apk',
      sha256: APLUS_SHA256,
      sha256Status: 'verified',
      sizeBytes: APLUS_SIZE_BYTES,
    });
    expect(APLUS_SHA256).toBe('7ab416989fb0aac2527b81935780b022e7397f613eceeb2dae68516a683677a2');
    expect(APLUS_SIZE_BYTES).toBe(4092233);
    expect(APLUS_VERSION_CODE).toBe(4);
    expect(APLUS_MIN_ANDROID_SDK).toBe(24);
    expect(body.apps[3].apkUrl).toBe(
      `${ORIGIN}/download/com.latewatchdefense.aplusnetwork/LateWatchPrep-APlusNetwork-1.1.0-android.apk`,
    );
    expect(body.apps.every((app) => app.status === 'ready-for-apk')).toBe(true);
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
    live.apps[0].sha256 = INVALID_SHA256;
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
    expect(placeholderBody.apps[0].sha256).toBe(INVALID_SHA256);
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

  it('returns verified metadata for the three newly signed apps', async () => {
    const prep = await dispatch('/releases/com.latewatchdefense.prep.json');
    expect(prep.status).toBe(200);
    await expect(prep.json()).resolves.toMatchObject({
      app: {
        appId: 'com.latewatchdefense.prep',
        latestVersion: '1.1.0',
        versionCode: 5,
        minAndroidSdk: 24,
        sha256: PREP_SHA256,
        sizeBytes: PREP_SIZE_BYTES,
      },
    });

    const aplus = await dispatch('/releases/com.latewatchdefense.aplusnetwork.json');
    expect(aplus.status).toBe(200);
    await expect(aplus.json()).resolves.toMatchObject({
      app: {
        appId: 'com.latewatchdefense.aplusnetwork',
        latestVersion: '1.1.0',
        versionCode: 4,
        minAndroidSdk: 24,
        sha256: APLUS_SHA256,
        sizeBytes: APLUS_SIZE_BYTES,
      },
    });

    const scam = await dispatch('/releases/com.latewatchdefense.scamlogcheck.json');
    expect(scam.status).toBe(200);
    await expect(scam.json()).resolves.toMatchObject({
      app: {
        appId: 'com.latewatchdefense.scamlogcheck',
        latestVersion: '1.0.21',
        versionCode: 23,
        minAndroidSdk: 26,
        sha256: SCAM_SHA256,
        sizeBytes: SCAM_SIZE_BYTES,
      },
    });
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
