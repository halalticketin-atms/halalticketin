import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  admission, completedOrder, event, fullConsent, getFbqCalls, routeOrganizer, routeQuote, stubFbq,
} from './support/tracking';

const metaPixelId = '123456789012345';
const eventPayload = { event: { ...event, metaPixelId }, tickets: [admission] };
const successOrderPayload = { ...completedOrder, metaPixelId, metaEventId: 'meta_event_123' };

async function selectTicketWithDelayedQuote(page: Page) {
  await page.unroute('**/api/v1/events/event_001/checkout/quote');
  await routeQuote(page, 2500);
  await page.context().clearCookies();
  await page.goto('/events/test-event');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: /accept all/i }).click();
  const addTicket = page.locator('h4:has-text("General Admission")')
    .locator('xpath=ancestor::div[contains(@class,"justify-between")][1]').locator('button').nth(1);
  await addTicket.click();
  return addTicket;
}

test.describe('Meta Pixel smoke', () => {
  test.beforeEach(async ({ page, context }) => {
    await stubFbq(page);
    await context.addCookies([fullConsent]);
    await page.route('**/api/v1/public/events/test-event', route => route.fulfill({ json: eventPayload }));
    await routeOrganizer(page);
    await routeQuote(page);
    await page.route('**/api/v1/orders/order_123/status', route => route.fulfill({ json: successOrderPayload }));
  });

  test('fires PageView, ViewContent, AddToCart, and deduped InitiateCheckout after consent', async ({ page, context }) => {
    await context.clearCookies();
    await page.goto('/events/test-event');
    await page.waitForLoadState('networkidle');
    await expect.poll(async () => {
      const calls = await getFbqCalls(page);
      return calls.filter((call) => call[0] === 'trackSingle').length;
    }).toBe(0);

    await page.getByRole('button', { name: /accept all/i }).click();
    await expect.poll(async () => (await getFbqCalls(page)).length).toBeGreaterThan(0);

    const ticketCard = page
      .locator('h4:has-text("General Admission")')
      .locator('xpath=ancestor::div[contains(@class,"justify-between")][1]');

    await ticketCard.locator('button').nth(1).click();
    await expect.poll(async () => {
      const calls = await getFbqCalls(page);
      return calls.filter((call) => call[0] === 'trackSingle' && call[2] === 'AddToCart').length;
    }).toBeGreaterThan(0);

    await page.getByRole('button', { name: /proceed to checkout/i }).click();
    await expect.poll(async () => {
      const calls = await getFbqCalls(page);
      return calls.filter((call) => call[0] === 'trackSingle' && call[2] === 'InitiateCheckout').length;
    }).toBe(1);

    await page.getByRole('button', { name: /close checkout/i }).click();
    await page.getByRole('button', { name: /proceed to checkout/i }).click();
    await expect.poll(async () => {
      const calls = await getFbqCalls(page);
      return calls.filter((call) => call[0] === 'trackSingle' && call[2] === 'InitiateCheckout').length;
    }).toBe(1);

    await page.getByRole('button', { name: /close checkout/i }).click();
    await ticketCard.locator('button').nth(1).click();
    await page.getByRole('button', { name: /proceed to checkout/i }).click();
    await expect.poll(async () => {
      const calls = await getFbqCalls(page);
      return calls.filter((call) => call[0] === 'trackSingle' && call[2] === 'InitiateCheckout').length;
    }).toBe(2);

    await page.getByRole('button', { name: /close checkout/i }).click();
    await ticketCard.locator('button').first().click();

    const calls = await getFbqCalls(page);

    expect(calls).toEqual(
      expect.arrayContaining([
        ['consent', 'grant'],
        ['init', '123456789012345'],
        [
          'trackSingle',
          '123456789012345',
          'PageView',
          {
            page_path: '/events/test-event',
          },
        ],
        [
          'trackSingle',
          '123456789012345',
          'ViewContent',
          {
            currency: 'GBP',
            content_type: 'product',
            content_ids: ['event_001'],
            content_name: 'Test Event',
          },
        ],
      ]),
    );

    const addToCartCalls = calls.filter((call) => call[0] === 'trackSingle' && call[2] === 'AddToCart');
    expect(addToCartCalls).toHaveLength(2);
    expect(addToCartCalls).toContainEqual([
      'trackSingle',
      '123456789012345',
      'AddToCart',
      {
        value: 25,
        currency: 'GBP',
        num_items: 1,
        content_ids: ['event_001'],
        content_name: 'Test Event',
        content_type: 'product',
        contents: [
          {
            id: 'ticket_001',
            quantity: 1,
            item_price: 25,
          },
        ],
      },
    ]);

    const initiateCheckoutCalls = calls.filter((call) => call[0] === 'trackSingle' && call[2] === 'InitiateCheckout');
    expect(initiateCheckoutCalls).toContainEqual([
      'trackSingle',
      '123456789012345',
      'InitiateCheckout',
      {
        value: 29.2,
        currency: 'GBP',
        num_items: 1,
        content_ids: ['event_001'],
        content_name: 'Test Event',
        content_type: 'product',
        contents: [
          {
            id: 'ticket_001',
            quantity: 1,
            item_price: 25,
          },
        ],
      },
    ]);
    expect(initiateCheckoutCalls).toContainEqual([
      'trackSingle',
      '123456789012345',
      'InitiateCheckout',
      {
        value: 58.4,
        currency: 'GBP',
        num_items: 2,
        content_ids: ['event_001'],
        content_name: 'Test Event',
        content_type: 'product',
        contents: [
          {
            id: 'ticket_001',
            quantity: 2,
            item_price: 25,
          },
        ],
      },
    ]);
  });

  test('fires InitiateCheckout on checkout entry even while quote is still pending', async ({ page }) => {
    await selectTicketWithDelayedQuote(page);
    await page.getByRole('button', { name: /proceed to checkout/i }).click();

    await expect.poll(async () => {
      const calls = await getFbqCalls(page);
      return calls.filter((call) => call[0] === 'trackSingle' && call[2] === 'InitiateCheckout').length;
    }).toBe(1);

    const calls = await getFbqCalls(page);
    expect(calls).toContainEqual([
      'trackSingle',
      '123456789012345',
      'InitiateCheckout',
      {
        value: 25,
        currency: 'GBP',
        num_items: 1,
        content_ids: ['event_001'],
        content_name: 'Test Event',
        content_type: 'product',
        contents: [
          {
            id: 'ticket_001',
            quantity: 1,
            item_price: 25,
          },
        ],
      },
    ]);

    await expect(page.getByText('£29.20').first()).toBeVisible();
    await expect.poll(async () => {
      const nextCalls = await getFbqCalls(page);
      return nextCalls.filter((call) => call[0] === 'trackSingle' && call[2] === 'InitiateCheckout').length;
    }).toBe(1);
  });

  test('does not emit a stale InitiateCheckout when cart changes before fallback', async ({ page }) => {
    const addTicket = await selectTicketWithDelayedQuote(page);
    await page.getByRole('button', { name: /proceed to checkout/i }).click();
    await page.getByRole('button', { name: /close checkout/i }).click();
    await addTicket.click();
    await page.waitForTimeout(2300);

    let calls = await getFbqCalls(page);
    expect(calls.filter((call) => call[0] === 'trackSingle' && call[2] === 'InitiateCheckout')).toHaveLength(0);

    await page.getByRole('button', { name: /proceed to checkout/i }).click();
    await expect.poll(async () => {
      calls = await getFbqCalls(page);
      return calls.filter((call) => call[0] === 'trackSingle' && call[2] === 'InitiateCheckout').length;
    }).toBe(1);

    const initiateCheckoutCall = calls.find(
      (call) => call[0] === 'trackSingle' && call[2] === 'InitiateCheckout',
    );
    expect(initiateCheckoutCall).toEqual([
      'trackSingle',
      '123456789012345',
      'InitiateCheckout',
      expect.objectContaining({
        currency: 'GBP',
        num_items: 2,
        content_ids: ['event_001'],
        content_name: 'Test Event',
        content_type: 'product',
        contents: [
          {
            id: 'ticket_001',
            quantity: 2,
            item_price: 25,
          },
        ],
      }),
    ]);
    const initiateCheckoutPayload = initiateCheckoutCall?.[3] as { value?: number } | undefined;
    expect([50, 58.4]).toContain(initiateCheckoutPayload?.value);
  });

  test('falls back to subtotal when the matching quote is stale', async ({ page }) => {
    await selectTicketWithDelayedQuote(page);
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      const now = Date.now;
      Date.now = () => now() + 180_000;
    });
    await page.getByRole('button', { name: /proceed to checkout/i }).click();

    await expect.poll(async () => {
      const calls = await getFbqCalls(page);
      return calls.filter((call) => call[0] === 'trackSingle' && call[2] === 'InitiateCheckout').length;
    }).toBe(1);

    const calls = await getFbqCalls(page);
    expect(calls).toContainEqual([
      'trackSingle',
      '123456789012345',
      'InitiateCheckout',
      {
        value: 25,
        currency: 'GBP',
        num_items: 1,
        content_ids: ['event_001'],
        content_name: 'Test Event',
        content_type: 'product',
        contents: [
          {
            id: 'ticket_001',
            quantity: 1,
            item_price: 25,
          },
        ],
      },
    ]);

    await expect(page.getByText('£29.20').first()).toBeVisible();
    await expect.poll(async () => {
      const nextCalls = await getFbqCalls(page);
      return nextCalls.filter((call) => call[0] === 'trackSingle' && call[2] === 'InitiateCheckout').length;
    }).toBe(1);
  });

  test('fires Purchase on the success page with eventID', async ({ page }) => {
    await page.goto('/checkout/success?order_id=order_123');
    await page.waitForLoadState('networkidle');

    await expect.poll(async () => {
      const calls = await getFbqCalls(page);
      return calls.filter((call) => call[0] === 'trackSingle' && call[2] === 'Purchase').length;
    }).toBe(1);

    const calls = await getFbqCalls(page);
    expect(calls).toContainEqual([
      'trackSingle',
      '123456789012345',
      'Purchase',
      {
        value: 29.2,
        currency: 'GBP',
        content_type: 'product',
        num_items: 1,
        content_ids: ['event_001'],
        content_name: 'Test Event',
      },
      {
        eventID: 'meta_event_123',
      },
    ]);
  });

  test('does not send Purchase again when the success page is refreshed', async ({ page }) => {
    const purchases = async () => (await getFbqCalls(page)).filter((call) => call[2] === 'Purchase').length;
    await page.goto('/checkout/success?order_id=order_123');
    await expect.poll(purchases).toBe(1);

    await page.reload();
    await expect(page.getByText('TICKET-001')).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(await purchases()).toBe(0);
  });

  test('keeps hosted tickets visible after an account switch and only reports for the purchasing account', async ({ page }) => {
    const buyer = 'receipt-owner';
    const otherBuyer = 'switched-account';
    const tokenKey = 'halal-ticketin-access-token';
    const receiptProof = 'hosted-receipt-proof';
    const marker = createHash('sha256').update(JSON.stringify([successOrderPayload.orderId, buyer])).digest('hex');
    await page.addInitScript(({ tokenKey, buyer, orderId }) => {
      localStorage.setItem(tokenKey, buyer);
      sessionStorage.setItem(`checkout_email_${orderId}`, 'owner@example.test');
    }, { tokenKey, buyer, orderId: successOrderPayload.orderId });
    await page.route('**/api/web-session', (route) => route.fulfill({ status: 204 }));
    await page.route('**/api/v1/auth/me', (route) => route.fulfill({
      json: {
        user: { id: route.request().headers().authorization.slice(7), name: 'Test Buyer', dateOfBirth: '1997-12-01' },
        memberships: [],
        isOrganizer: false,
        needsOnboarding: false,
      },
    }));
    await page.route('**/api/v1/auth/me/consent', (route) => route.fulfill({
      json: { analytics: false, marketing: true, updatedAt: '2026-08-16T12:00:00.000Z', version: 2 },
    }));

    let releaseStatus!: () => void;
    const statusGate = new Promise<void>((resolve) => { releaseStatus = resolve; });
    await page.route('**/api/v1/orders/order_123/status', async (route) => {
      await statusGate;
      if (route.request().headers().authorization !== `Bearer ${receiptProof}`) {
        await route.fulfill({ status: 403, json: {} });
        return;
      }
      await route.fulfill({ json: { ...successOrderPayload, tracking: { purchaseAccountMarker: marker } } });
    });

    const waitForConsentOwner = async (id: string) => {
      await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('ht_consent') ?? 'null')?.accountUserId)).toBe(id);
    };
    const switchAccount = async (id: string) => {
      await page.evaluate(({ key, id }) => {
        const oldValue = localStorage.getItem(key);
        localStorage.setItem(key, id);
        window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue: id, storageArea: localStorage }));
      }, { key: tokenKey, id });
      await waitForConsentOwner(id);
    };
    const purchases = async () => (await getFbqCalls(page)).filter((call) => call[0] === 'trackSingle' && call[2] === 'Purchase');

    await page.goto(`/checkout/success?order_id=order_123#access=${receiptProof}`);
    await waitForConsentOwner(buyer);
    await switchAccount(otherBuyer);
    releaseStatus();
    await expect(page.getByRole('heading', { name: 'Payment Successful!' })).toBeVisible();
    await expect(page.getByText('General Admission')).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(await purchases()).toEqual([]);
    expect(JSON.stringify(await getFbqCalls(page))).not.toContain('owner@example.test');

    await switchAccount(buyer);
    await expect.poll(purchases).toEqual([
      ['trackSingle', '123456789012345', 'Purchase', expect.anything(), { eventID: 'meta_event_123' }],
    ]);
    expect(await getFbqCalls(page)).toContainEqual(['init', '123456789012345', { em: 'owner@example.test' }]);
  });

  test('keeps guest embedded purchase consent when a former account refused on this browser', async ({ page, context }) => {
    await context.clearCookies();
    await page.addInitScript(() => {
      localStorage.setItem('ht_consent', JSON.stringify({
        accountUserId: 'former-account', analytics: false, marketing: false, version: 2,
      }));
    });
    const { orderId, organizerId } = successOrderPayload;
    await context.addCookies([{
      name: `ht_embed_purchase_${orderId}`,
      value: encodeURIComponent(JSON.stringify({ orderId, organizerId, analytics: false, marketing: true, expiresAt: Date.now() + 60_000 })),
      domain: '127.0.0.1',
      path: '/checkout/success',
    }]);

    await page.goto(`/checkout/success?order_id=${orderId}#access=guest-receipt-proof`);
    await expect(page.getByRole('heading', { name: 'Payment Successful!' })).toBeVisible();
    await expect.poll(async () => (await getFbqCalls(page)).filter((call) => call[0] === 'trackSingle' && call[2] === 'Purchase')).toEqual([
      ['trackSingle', '123456789012345', 'Purchase', expect.anything(), { eventID: 'meta_event_123' }],
    ]);
  });
});
