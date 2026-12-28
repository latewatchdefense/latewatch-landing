import type { StorefrontEnv } from '../src/env';
import worker from '../src/index';

export const ORIGIN = 'https://apps.latewatchdefense.com';

export interface StoredObject {
  body: Uint8Array;
  contentType?: string;
}

export function createMemoryR2(initial: Record<string, StoredObject | string> = {}): R2Bucket {
  const store = new Map<string, StoredObject>();
  for (const [key, value] of Object.entries(initial)) {
    if (typeof value === 'string') {
      store.set(key, { body: new TextEncoder().encode(value), contentType: 'application/json' });
    } else {
      store.set(key, value);
    }
  }

  const bucket = {
    async get(key: string) {
      const found = store.get(key);
      if (!found) return null;
      const bytes = found.body;
      return {
        key,
        size: bytes.byteLength,
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(bytes);
            controller.close();
          },
        }),
        async json() {
          return JSON.parse(new TextDecoder().decode(bytes));
        },
        async text() {
          return new TextDecoder().decode(bytes);
        },
        async arrayBuffer() {
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        },
      };
    },
  };

  return bucket as unknown as R2Bucket;
}

export function createMemoryD1(row: Record<string, unknown> | null): D1Database {
  const statement = {
    bind() {
      return statement;
    },
    async first() {
      return row;
    },
  };
  return {
    prepare() {
      return statement;
    },
  } as unknown as D1Database;
}

export function baseEnv(overrides: Partial<StorefrontEnv> = {}): StorefrontEnv {
  return {
    STRIPE_MODE: 'test',
    STOREFRONT_ORIGIN: ORIGIN,
    APKS: createMemoryR2(),
    ...overrides,
  };
}

export async function dispatch(
  path: string,
  init: RequestInit = {},
  env: StorefrontEnv = baseEnv(),
): Promise<Response> {
  const request = new Request(`https://apps.latewatchdefense.com${path}`, init);
  return worker.fetch(request, env);
}

export function expectSecurityHeaders(response: Response): void {
  if (response.headers.get('X-Content-Type-Options') !== 'nosniff') {
    throw new Error('missing nosniff');
  }
  if (response.headers.get('X-Frame-Options') !== 'DENY') {
    throw new Error('missing DENY');
  }
  if (response.headers.get('Referrer-Policy') !== 'strict-origin-when-cross-origin') {
    throw new Error('missing referrer policy');
  }
}

export async function generateP256Pkcs8Pem(): Promise<string> {
  const keyPair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const pkcs8 = (await crypto.subtle.exportKey('pkcs8', keyPair.privateKey)) as ArrayBuffer;
  const bytes = new Uint8Array(pkcs8);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const body = btoa(binary).replace(/(.{64})/g, '$1\n');
  return `-----BEGIN PRIVATE KEY-----\n${body}\n-----END PRIVATE KEY-----`;
}

export async function readJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}
