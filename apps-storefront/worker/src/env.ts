export interface StorefrontEnv {
  APKS?: R2Bucket;
  DB?: D1Database;
  STRIPE_MODE?: string;
  STOREFRONT_ORIGIN?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_PRICE_INTEL_MONTHLY?: string;
  STRIPE_PRICE_INTEL_YEARLY?: string;
  STRIPE_PRICE_INTEL_LIFETIME?: string;
  LICENSE_SIGNING_SECRET?: string;
  STRIPE_INVOICE_CREATION_ENABLED?: string;
}

export function invoiceCreationEnabled(env: StorefrontEnv): boolean {
  return (env.STRIPE_INVOICE_CREATION_ENABLED ?? 'false').trim().toLowerCase() === 'true';
}

export const DEFAULT_ORIGIN = 'https://apps.latewatchdefense.com';

export function storefrontOrigin(env: StorefrontEnv): string {
  return env.STOREFRONT_ORIGIN?.replace(/\/$/, '') || DEFAULT_ORIGIN;
}
