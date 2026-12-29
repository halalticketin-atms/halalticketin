import { expect, test, type Page } from '@playwright/test';
import {
  admission, event, itemisedOrder, marketingOnly, routeConsentEvents, routeOrganizer, routeQuote,
} from './support/tracking';

const successOrderPayload = {
  ...itemisedOrder,
  tiktokEventId: 'tiktok_event_123',
  tracking: { googleAnalyticsMeasurementId: null, tiktokPixelId: 'CABC12345' },
};

function routeEvent(page: Page, details = event, tiktokPixelId = 'CABC12345') {
  const tracking = { metaPixelId: null, googleAnalyticsMeasurementId: null, tiktokPixelId };
  return page.route(`**/api/v1/public/events/${details.slug}`, route => route.fulfill({
    json: { event: { ...details, tracking }, tickets: [admission] },
  }));
}

async function routeTikTok(page: Page, scriptRequests: string[]) {
  await page.route('**analytics.tiktok.com/**', async (route) => {
    scriptRequests.push(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: '',
    });
  });
}

async function getTikTokPixelEvents(page: Page, pixelId: string) {
  return page.evaluate((targetPixelId) => {
    const ttq = (window as typeof window & {
      ttq?: { _i?: Record<string, unknown[]> };
    }).ttq;
    return ttq?._i?.[targetPixelId] ?? [];
  }, pixelId);
}

async function getTikTokRootCalls(page: Page) {
  return page.evaluate(() => {
    const ttq = (window as typeof window & { ttq?: unknown[] }).ttq;
    return Array.isArray(ttq) ? ttq : [];
  });
}

test.describe('TikTok Pixel smoke', () => {
  test.beforeEach(async ({ page }) => {
    await routeConsentEvents(page);
  });

  test('loads TikTok only after marketing consent and sends event-page checkout events', async ({ page, context }) => {
    const scriptRequests: string[] = [];
    await routeTikTok(page, scriptRequests);
    await context.clearCookies();

    await routeEvent(page);
    await routeOrganizer(page);
    await routeQuote(page);

    await page.goto('/events/test-event');
    await page.waitForLoadState('networkidle');

    expect(scriptRequests).toHaveLength(0);
    expect(await getTikTokPixelEvents(page, 'CABC12345')).toHaveLength(0);

    await page.getByRole('button', { name: /accept all/i }).click();

    await expect.poll(async () => {
      const calls = await getTikTokPixelEvents(page, 'CABC12345');
      return calls.filter((call) => Array.isArray(call) && call[0] === 'track' && call[1] === 'ViewContent').length;
    }).toBe(1);
    expect(scriptRequests.some((url) => url.includes('sdkid=CABC12345'))).toBe(true);

    const ticketCard = page
      .locator('h4:has-text("General Admission")')
      .locator('xpath=ancestor::div[contains(@class,"justify-between")][1]');
    await ticketCard.locator('button').nth(1).click();

    await expect.poll(async () => {
      const calls = await getTikTokPixelEvents(page, 'CABC12345');
      return calls.filter((call) => Array.isArray(call) && call[0] === 'track' && call[1] === 'AddToCart').length;
    }).toBe(1);

    await page.getByRole('button', { name: /proceed to checkout/i }).click();

    await expect.poll(async () => {
      const calls = await getTikTokPixelEvents(page, 'CABC12345');
      return calls.filter((call) => Array.isArray(call) && call[0] === 'track' && call[1] === 'InitiateCheckout').length;
    }).toBe(1);
  });

  test('fires TikTok Purchase once with event_id on checkout success', async ({ page, context }) => {
    const scriptRequests: string[] = [];
    await routeTikTok(page, scriptRequests);
    await context.addCookies([marketingOnly]);

    await page.route('**/api/v1/orders/order_123/status', route => route.fulfill({ json: successOrderPayload }));

    await page.goto('/checkout/success?order_id=order_123');
    await page.waitForLoadState('networkidle');

    await expect.poll(async () => {
      const calls = await getTikTokPixelEvents(page, 'CABC12345');
      return calls.filter((call) => Array.isArray(call) && call[0] === 'track' && call[1] === 'Purchase').length;
    }).toBe(1);

    expect(await getTikTokPixelEvents(page, 'CABC12345')).toContainEqual([
      'track',
      'Purchase',
      {
        content_type: 'product',
        value: 29.2,
        currency: 'GBP',
        contents: [
          {
            content_id: 'ticket_001',
            content_name: 'General Admission',
            quantity: 1,
            price: 25,
          },
        ],
        order_id: 'order_123',
      },
      {
        event_id: 'tiktok_event_123',
      },
    ]);
    expect(scriptRequests.some((url) => url.includes('sdkid=CABC12345'))).toBe(true);

    await page.reload();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1000);

    const callsAfterReload = await getTikTokPixelEvents(page, 'CABC12345');
    expect(callsAfterReload.filter((call) => Array.isArray(call) && call[0] === 'track' && call[1] === 'Purchase')).toHaveLength(0);
  });

  test('revokes TikTok consent and clears TikTok identifiers when marketing is disabled', async ({ page, context }) => {
    const scriptRequests: string[] = [];
    await routeTikTok(page, scriptRequests);
    await context.addCookies([
      marketingOnly,
      {
        name: '_ttp',
        value: 'ttp_cookie_123',
        domain: '127.0.0.1',
        path: '/',
      },
      {
        name: '_tt_enable_cookie',
        value: '1',
        domain: '127.0.0.1',
        path: '/',
      },
    ]);
    await routeEvent(page);
    await routeOrganizer(page);
    await routeQuote(page);

    await page.goto('/events/test-event');
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Manage cookies' }).click();
    await page.getByRole('switch', { name: 'Marketing storage' }).click();
    await page.getByRole('button', { name: 'Save preferences' }).click();

    await expect.poll(async () => {
      const calls = await getTikTokRootCalls(page);
      return calls.some((call) => Array.isArray(call) && call[0] === 'revokeConsent');
    }).toBe(true);
    expect(await getTikTokRootCalls(page)).toContainEqual(['disableCookie']);

    const cookies = await context.cookies();
    expect(cookies.some((cookie) => cookie.name === '_ttp')).toBe(false);
    expect(cookies.some((cookie) => cookie.name === '_tt_enable_cookie')).toBe(false);
  });

  test('targets the current event pixel after navigating between events', async ({ page, context }) => {
    const scriptRequests: string[] = [];
    await routeTikTok(page, scriptRequests);
    await context.addCookies([marketingOnly]);

    await routeEvent(page, { ...event, title: 'First Event' });
    await routeEvent(page, {
      ...event, slug: 'second-event', id: 'event_002', organizerId: 'org_456', title: 'Second Event',
    }, 'CSECOND999');
    await routeOrganizer(page, 'org_123');
    await routeOrganizer(page, 'org_456');

    await page.goto('/events/test-event');
    await page.waitForLoadState('networkidle');
    await expect.poll(async () => {
      const calls = await getTikTokPixelEvents(page, 'CABC12345');
      return calls.filter((call) => Array.isArray(call) && call[0] === 'track' && call[1] === 'ViewContent').length;
    }).toBe(1);

    await page.goto('/events/second-event');
    await page.waitForLoadState('networkidle');
    await expect.poll(async () => {
      const calls = await getTikTokPixelEvents(page, 'CSECOND999');
      return calls.filter((call) => Array.isArray(call) && call[0] === 'track' && call[1] === 'ViewContent').length;
    }).toBe(1);

    expect(scriptRequests.filter((url) => url.includes('sdkid=CABC12345'))).toHaveLength(1);
    expect(scriptRequests.filter((url) => url.includes('sdkid=CSECOND999'))).toHaveLength(1);
    expect(await getTikTokPixelEvents(page, 'CABC12345')).toHaveLength(0);
  });
});
