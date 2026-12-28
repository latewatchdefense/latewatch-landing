export const SCHEMA_VERSION = 1;
export const MANIFEST_KEY = 'releases/manifest.json';
export const INTEL_SHA256 = '75c32e7a37d68c35c393725ef39fb450e4bdf8109cf276f8d4a3ffb51cd69b72';
export const INTEL_SIZE_BYTES = 5669401;
export const INTEL_VERSION_CODE = 11;
export const PREP_SHA256 = 'b5e9a54081ed501420dbfeffb63294d507cd13372a1bcdef2c1932f8c54d9450';
export const PREP_SIZE_BYTES = 4313132;
export const PREP_VERSION_CODE = 5;
export const PREP_MIN_ANDROID_SDK = 24;
export const APLUS_SHA256 = '7ab416989fb0aac2527b81935780b022e7397f613eceeb2dae68516a683677a2';
export const APLUS_SIZE_BYTES = 4092233;
export const APLUS_VERSION_CODE = 4;
export const APLUS_MIN_ANDROID_SDK = 24;
export const SCAM_SHA256 = '3f6818c40520cb466d8906ee592d7d4d5d848c8942cf185e9f4ba618902f5166';
export const SCAM_SIZE_BYTES = 11236248;
export const SCAM_VERSION_CODE = 23;
export const SCAM_MIN_ANDROID_SDK = 26;
export const APK_CONTENT_TYPE = 'application/vnd.android.package-archive';
export const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/i;

export function isValidSha256(value: string | null | undefined): value is string {
  return typeof value === 'string' && SHA256_HEX_PATTERN.test(value);
}

export type AppStatus = 'ready-for-apk' | 'coming-soon';

export interface AppRelease {
  appId: string;
  name: string;
  status: AppStatus;
  latestVersion: string | null;
  versionCode: number | null;
  minAndroidSdk: number | null;
  filename: string | null;
  sha256: string | null;
  sha256Status: 'pending' | 'verified' | 'unavailable';
  sizeBytes: number | null;
  sizeBytesStatus: 'placeholder' | 'verified' | 'unavailable';
  changelog: string[];
  apkUrl: string | null;
}

export interface ReleaseManifest {
  schemaVersion: number;
  updatedAt: string;
  apps: AppRelease[];
}

export const APP_IDS = [
  'com.latewatchdefense.intel',
  'com.latewatchdefense.scamlogcheck',
  'com.latewatchdefense.prep',
  'com.latewatchdefense.aplusnetwork',
] as const;

export type AppId = (typeof APP_IDS)[number];

const APP_ID_SET = new Set<string>(APP_IDS);

export function isKnownAppId(value: string): value is AppId {
  return APP_ID_SET.has(value);
}

export function apkObjectKey(appId: string, version: string, filename: string): string {
  return `apks/${appId}/${version}/${filename}`;
}

export function bundledCatalog(origin: string): ReleaseManifest {
  const intelFilename = 'late-watch-intel-1.1.0.apk';
  const scamFilename = 'ScamAndLogCheck-1.0.21-android.apk';
  const prepFilename = 'LateWatchPrep-SecPlus-1.1.0-android.apk';
  const aplusFilename = 'LateWatchPrep-APlusNetwork-1.1.0-android.apk';
  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: '2026-12-28T00:00:00.000Z',
    apps: [
      {
        appId: 'com.latewatchdefense.intel',
        name: 'Late Watch Intel™',
        status: 'ready-for-apk',
        latestVersion: '1.1.0',
        versionCode: INTEL_VERSION_CODE,
        minAndroidSdk: 24,
        filename: intelFilename,
        sha256: INTEL_SHA256,
        sha256Status: 'verified',
        sizeBytes: INTEL_SIZE_BYTES,
        sizeBytesStatus: 'verified',
        changelog: [
          'Command tab with Instant Security Shield, Live Pocket SOC Pulse, and Today\'s Brief.',
          'Navigation updated to Command, Threats, My Gear, and Network.',
          'Android DNS Monitor hardened. It reads DNS queries on-device, forwards UDP/53 queries to Cloudflare (1.1.1.1) or Google (8.8.8.8), and does not inspect or block non-DNS traffic.',
          'Verify the published SHA-256 checksum on apps.latewatchdefense.com before installing a signed APK.',
        ],
        apkUrl: `${origin}/download/com.latewatchdefense.intel/${intelFilename}`,
      },
      {
        appId: 'com.latewatchdefense.scamlogcheck',
        name: 'Scam & Log Check',
        status: 'ready-for-apk',
        latestVersion: '1.0.21',
        versionCode: SCAM_VERSION_CODE,
        minAndroidSdk: SCAM_MIN_ANDROID_SDK,
        filename: scamFilename,
        sha256: SCAM_SHA256,
        sha256Status: 'verified',
        sizeBytes: SCAM_SIZE_BYTES,
        sizeBytesStatus: 'verified',
        changelog: [
          'Helps you slow down before you trust a message, link, phone number, call, or log.',
          'On-device checks and log/image text analysis. No account, ads, or tracking.',
          'Verify the published SHA-256 checksum on apps.latewatchdefense.com before installing a signed APK.',
        ],
        apkUrl: `${origin}/download/com.latewatchdefense.scamlogcheck/${scamFilename}`,
      },
      {
        appId: 'com.latewatchdefense.prep',
        name: 'Late Watch Prep: CompTIA Security+ & CompTIA CySA+',
        status: 'ready-for-apk',
        latestVersion: '1.1.0',
        versionCode: PREP_VERSION_CODE,
        minAndroidSdk: PREP_MIN_ANDROID_SDK,
        filename: prepFilename,
        sha256: PREP_SHA256,
        sha256Status: 'verified',
        sizeBytes: PREP_SIZE_BYTES,
        sizeBytesStatus: 'verified',
        changelog: [
          'Independent exam preparation for CompTIA Security+ and CompTIA CySA+.',
          'Free tier is live on the Android storefront. Android Pro Upgrade coming soon.',
          'Verify the published SHA-256 checksum on apps.latewatchdefense.com before installing a signed APK.',
        ],
        apkUrl: `${origin}/download/com.latewatchdefense.prep/${prepFilename}`,
      },
      {
        appId: 'com.latewatchdefense.aplusnetwork',
        name: 'Late Watch Prep: CompTIA A+ & CompTIA Network+',
        status: 'ready-for-apk',
        latestVersion: '1.1.0',
        versionCode: APLUS_VERSION_CODE,
        minAndroidSdk: APLUS_MIN_ANDROID_SDK,
        filename: aplusFilename,
        sha256: APLUS_SHA256,
        sha256Status: 'verified',
        sizeBytes: APLUS_SIZE_BYTES,
        sizeBytesStatus: 'verified',
        changelog: [
          'Independent study companion for CompTIA A+ and CompTIA Network+.',
          'Free tier is live on the Android storefront. Android Pro Upgrade coming soon.',
          'Verify the published SHA-256 checksum on apps.latewatchdefense.com before installing a signed APK.',
        ],
        apkUrl: `${origin}/download/com.latewatchdefense.aplusnetwork/${aplusFilename}`,
      },
    ],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function normalizeStatus(value: unknown): AppStatus {
  return value === 'ready-for-apk' ? 'ready-for-apk' : 'coming-soon';
}

function normalizeShaStatus(
  sha256: string | null,
  explicit: unknown,
): AppRelease['sha256Status'] {
  if (isValidSha256(sha256)) return 'verified';
  if (!sha256 && explicit === 'unavailable') return 'unavailable';
  return 'pending';
}

function normalizeSizeStatus(
  sizeBytes: number | null,
  explicit: unknown,
): AppRelease['sizeBytesStatus'] {
  if (explicit === 'placeholder' || explicit === 'verified' || explicit === 'unavailable') {
    return explicit;
  }
  if (sizeBytes === null) return 'placeholder';
  return 'verified';
}

export function normalizeAppRelease(raw: unknown, origin: string): AppRelease | null {
  if (!isRecord(raw)) return null;
  const appId = asString(raw.appId);
  const name = asString(raw.name);
  if (!appId || !name || !isKnownAppId(appId)) return null;

  const status = normalizeStatus(raw.status);
  const latestVersion = asString(raw.latestVersion);
  const filename = asString(raw.filename);
  const sha256 = asString(raw.sha256);
  const sizeBytes = asNumber(raw.sizeBytes);
  const apkUrl =
    asString(raw.apkUrl) ??
    (filename && latestVersion ? `${origin}/download/${appId}/${filename}` : null);

  return {
    appId,
    name,
    status,
    latestVersion,
    versionCode: asNumber(raw.versionCode),
    minAndroidSdk: asNumber(raw.minAndroidSdk),
    filename,
    sha256,
    sha256Status: normalizeShaStatus(sha256, raw.sha256Status),
    sizeBytes,
    sizeBytesStatus: normalizeSizeStatus(sizeBytes, raw.sizeBytesStatus),
    changelog: asStringArray(raw.changelog),
    apkUrl: status === 'coming-soon' ? null : apkUrl,
  };
}

export function normalizeManifest(raw: unknown, origin: string): ReleaseManifest | null {
  if (!isRecord(raw) || !Array.isArray(raw.apps)) return null;
  const apps = raw.apps
    .map((entry) => normalizeAppRelease(entry, origin))
    .filter((entry): entry is AppRelease => entry !== null);
  if (apps.length === 0) return null;
  return {
    schemaVersion: asNumber(raw.schemaVersion) ?? SCHEMA_VERSION,
    updatedAt: asString(raw.updatedAt) ?? new Date().toISOString(),
    apps,
  };
}

export function findApp(manifest: ReleaseManifest, appId: string): AppRelease | undefined {
  return manifest.apps.find((app) => app.appId === appId);
}
