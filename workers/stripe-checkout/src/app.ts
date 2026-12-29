import { handleCatalog } from "./catalog";
import { handleCheckout } from "./checkout";
import { handleDownload, type StudyPackStore } from "./download";
import { assertSandboxSecret } from "./config";
import { jsonResponse, logError } from "./http";
import { handleBillingPortal } from "./portal";
import { handleReceipt } from "./receipt";
import { handleCheckoutReturn, handleCheckoutStatus } from "./status";
import type { OrderStore } from "./store/types";
import { createStripeClient } from "./stripe-client";
import type { StripeCheckoutClient, WorkerBindings } from "./types";
import { handleStripeWebhook } from "./webhook";

export type AppDependencies = {
  store: OrderStore;
  stripe?: StripeCheckoutClient;
  packs?: StudyPackStore;
};

export async function handleRequest(
  request: Request,
  env: WorkerBindings,
  deps: AppDependencies,
): Promise<Response> {
  const url = new URL(request.url);

  try {
    if (url.pathname === "/api/checkout") {
      assertSandboxSecret(env);
      const stripe = deps.stripe ?? createStripeClient(env);
      return await handleCheckout(request, env, deps.store, stripe);
    }

    if (url.pathname === "/api/checkout/catalog" && request.method === "GET") {
      return handleCatalog(env);
    }

    if (url.pathname === "/api/checkout/receipt" && request.method === "GET") {
      assertSandboxSecret(env);
      const stripe = deps.stripe ?? createStripeClient(env);
      return await handleReceipt(request, env, deps.store, stripe);
    }

    if (url.pathname === "/api/checkout/download" && request.method === "GET") {
      assertSandboxSecret(env);
      const stripe = deps.stripe ?? createStripeClient(env);
      return await handleDownload(request, env, deps.store, stripe, deps.packs);
    }

    if (url.pathname === "/api/billing-portal") {
      if (request.method !== "POST") {
        return jsonResponse({ error: "Method not allowed" }, 405);
      }
      assertSandboxSecret(env);
      const stripe = deps.stripe ?? createStripeClient(env);
      return await handleBillingPortal(request, env, stripe);
    }

    if (url.pathname === "/api/stripe-webhook") {
      assertSandboxSecret(env);
      const stripe = deps.stripe ?? createStripeClient(env);
      return await handleStripeWebhook(request, env, deps.store, stripe);
    }

    if (url.pathname === "/checkout/return" && request.method === "GET") {
      const stripe = deps.stripe ?? createStripeClient(env);
      return await handleCheckoutReturn(request, env, deps.store, "return", stripe);
    }

    if (url.pathname === "/checkout/cancel" && request.method === "GET") {
      const stripe = deps.stripe ?? createStripeClient(env);
      return await handleCheckoutReturn(request, env, deps.store, "cancel", stripe);
    }

    if (url.pathname === "/api/checkout/status" && request.method === "GET") {
      return await handleCheckoutStatus(request, deps.store);
    }

    return jsonResponse({ error: "Not found" }, 404);
  } catch (error) {
    logError("unhandled worker error", {
      path: url.pathname,
      error: error instanceof Error ? error.message : "unknown",
    });
    return jsonResponse({ error: "Internal server error" }, 500);
  }
}
