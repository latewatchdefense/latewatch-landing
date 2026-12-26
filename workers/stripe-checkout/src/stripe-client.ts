import Stripe from "stripe";
import { STRIPE_API_VERSION } from "./config";
import type { StripeCheckoutClient, WorkerBindings } from "./types";

export function createStripeClient(env: WorkerBindings): StripeCheckoutClient {
  return new Stripe(env.STRIPE_SECRET_KEY, {
    apiVersion: STRIPE_API_VERSION,
    httpClient: Stripe.createFetchHttpClient(),
  }) as unknown as StripeCheckoutClient;
}

export function webhookCryptoProvider(): ReturnType<typeof Stripe.createSubtleCryptoProvider> {
  return Stripe.createSubtleCryptoProvider();
}
