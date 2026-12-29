import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkoutPaymentAllowsAccess } from '../src/payment-access';
import { buildReceiptView, maskEmail, renderReceiptHtml } from '../src/receipt';
import { isCheckoutSessionId } from '../src/session-id';
import { resetRateLimitForTests } from '../src/rate-limit';
import { baseEnv, createMemoryD1, dispatch, sampleOrder } from './helpers';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetRateLimitForTests();
});

const paidSession = {
  id: 'cs_test_paidreceipt01',
  object: 'checkout.session',
  payment_status: 'paid',
  status: 'complete',
  amount_total: 1999,
  currency: 'usd',
  created: 1766880000,
  customer: 'cus_test_paid',
  customer_details: { email: 'Buyer@Example.com' },
  metadata: { app_id: 'com.latewatchdefense.intel', plan: 'yearly' },
  invoice: {
    hosted_invoice_url: 'https://invoice.stripe.com/i/acct_test/inv_test',
    invoice_pdf: 'https://pay.stripe.com/invoice/acct_test/inv_test/pdf',
  },
};

describe('Checkout Session id validation', () => {
  it('accepts Stripe Checkout Session ids and rejects other values', () => {
    expect(isCheckoutSessionId('cs_test_paidreceipt01')).toBe(true);
    expect(isCheckoutSessionId('cs_live_abc123XYZ')).toBe(true);
    expect(isCheckoutSessionId('cs_test_')).toBe(false);
    expect(isCheckoutSessionId('pi_test_123')).toBe(false);
    expect(isCheckoutSessionId('cs_test_abc/../secret')).toBe(false);
    expect(isCheckoutSessionId(`cs_test_${'a'.repeat(80)}`)).toBe(false);
  });
});

describe('receipt rendering', () => {
  it('masks email and renders a printable receipt without leaking the full address', () => {
    expect(maskEmail('Buyer@Example.com')).toBe('B***@Example.com');
    const view = buildReceiptView({
      session: paidSession,
      licenseKey: 'LWD-INTEL-0123456789ABCDEF0123456789ABCDEF',
      orderNumber: 'cs_test_paidreceipt01',
    });
    expect(view).toMatchObject({
      item: 'Late Watch Intel™ Pro · Yearly subscription',
      amountPaid: '$19.99',
      emailMasked: 'B***@Example.com',
      invoiceUrl: 'https://invoice.stripe.com/i/acct_test/inv_test',
    });
    const html = renderReceiptHtml(view!);
    expect(html).toContain('Thank you for your order');
    expect(html).toContain('$19.99');
    expect(html).toContain('B***@Example.com');
    expect(html).not.toContain('Buyer@Example.com');
    expect(html).toContain('https://invoice.stripe.com/i/acct_test/inv_test');
  });

  it('shows a discount from Checkout total_details.amount_discount', () => {
    const view = buildReceiptView({
      session: {
        ...paidSession,
        amount_total: 1499,
        total_details: { amount_discount: 500, amount_tax: 0, amount_shipping: 0 },
      },
    });
    expect(view?.amountPaid).toBe('$14.99');
    expect(view?.amountDiscount).toBe('$5.00');
    expect(renderReceiptHtml(view!)).toContain('Discount $5.00');
  });

  it('drops invoice URLs that are not Stripe-hosted', () => {
    const view = buildReceiptView({
      session: {
        ...paidSession,
        invoice: {
          hosted_invoice_url: 'https://evil.example/phish',
          invoice_pdf: 'javascript:alert(1)',
        },
      },
    });
    expect(view?.invoiceUrl).toBeNull();
    expect(view?.invoicePdfUrl).toBeNull();
  });
});

describe('checkout payment access', () => {
  it('allows paid sessions and zero-amount no_payment_required sessions only', () => {
    expect(checkoutPaymentAllowsAccess({ payment_status: 'paid', amount_total: 1999 })).toBe(true);
    expect(checkoutPaymentAllowsAccess({ payment_status: 'no_payment_required', amount_total: 0 })).toBe(true);
    expect(checkoutPaymentAllowsAccess({ payment_status: 'no_payment_required', amount_total: 1999 })).toBe(false);
    expect(checkoutPaymentAllowsAccess({ payment_status: 'unpaid', amount_total: 1999 })).toBe(false);
  });
});

describe('GET /api/storefront/receipt', () => {
  it('rejects malformed session ids before calling Stripe', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const response = await dispatch('/api/storefront/receipt?session_id=not-a-session');
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ code: 'invalid_session_id' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns a sanitized receipt for a paid Intel session', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(paidSession), { status: 200 })),
    );
    const response = await dispatch(
      '/api/storefront/receipt?session_id=cs_test_paidreceipt01',
      {},
      baseEnv({
        STRIPE_SECRET_KEY: 'sk_test_placeholder',
        DB: createMemoryD1(sampleOrder({ checkout_session_id: 'cs_test_paidreceipt01', id: 'cs_test_paidreceipt01' })),
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { receipt: { emailMasked: string; licenseKey: string } };
    expect(body.receipt.emailMasked).toBe('B***@Example.com');
    expect(JSON.stringify(body)).not.toContain('Buyer@Example.com');
    expect(body.receipt.licenseKey).toContain('LWD-INTEL-');
  });

  it('does not return another product session as an Intel receipt', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ...paidSession,
              metadata: { app_id: 'com.other.app', plan: 'yearly' },
            }),
            { status: 200 },
          ),
      ),
    );
    const response = await dispatch(
      '/api/storefront/receipt?session_id=cs_test_paidreceipt01',
      {},
      baseEnv({ STRIPE_SECRET_KEY: 'sk_test_placeholder' }),
    );
    expect(response.status).toBe(404);
  });

  it('rejects a complete session that is still unpaid', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ ...paidSession, payment_status: 'unpaid', status: 'complete' }), {
            status: 200,
          }),
      ),
    );
    const response = await dispatch(
      '/api/storefront/receipt?session_id=cs_test_paidreceipt01',
      {},
      baseEnv({ STRIPE_SECRET_KEY: 'sk_test_placeholder' }),
    );
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ code: 'payment_incomplete' });
  });

  it('returns a receipt for a zero-amount no_payment_required session', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ...paidSession,
              payment_status: 'no_payment_required',
              amount_total: 0,
            }),
            { status: 200 },
          ),
      ),
    );
    const response = await dispatch(
      '/api/storefront/receipt?session_id=cs_test_paidreceipt01',
      {},
      baseEnv({
        STRIPE_SECRET_KEY: 'sk_test_placeholder',
        DB: createMemoryD1(sampleOrder({ checkout_session_id: 'cs_test_paidreceipt01', id: 'cs_test_paidreceipt01' })),
      }),
    );
    expect(response.status).toBe(200);
  });

  it('omits the license key unless the order is active', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(paidSession), { status: 200 })),
    );
    const response = await dispatch(
      '/api/storefront/receipt?session_id=cs_test_paidreceipt01',
      {},
      baseEnv({
        STRIPE_SECRET_KEY: 'sk_test_placeholder',
        DB: createMemoryD1(
          sampleOrder({
            checkout_session_id: 'cs_test_paidreceipt01',
            id: 'cs_test_paidreceipt01',
            status: 'pending',
          }),
        ),
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { receipt: { licenseKey: string | null } };
    expect(body.receipt.licenseKey).toBeNull();
  });
});
