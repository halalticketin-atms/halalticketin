import { expect, test } from '@playwright/test';
import {
  admission, adsOnlyOrder, adsTracking, analyticsOnly, event, getGtagCalls, marketingOnly,
  routeConsentEvents, routeOrganizer, stubGtag,
} from './support/tracking';

const googleAdsOnlyEventPayload = {
  event: { ...event, tracking: { metaPixelId: null, ...adsTracking } },
  tickets: [admission],
};

test.describe('Google Ads conversion smoke', () => {
  test.beforeEach(async ({ page }) => {
    await stubGtag(page);
    await routeConsentEvents(page);
    await page.route('**/api/v1/orders/order_123/status', route => route.fulfill({ json: adsOnlyOrder }));
  });

  test('requests marketing consent on an event configured only for Google Ads', async ({ page, context }) => {
    await context.clearCookies();

    await page.route('**/api/v1/public/events/test-event', route => route.fulfill({ json: googleAdsOnlyEventPayload }));

    await routeOrganizer(page);

    await page.goto('/events/test-event');

    await expect(page.getByRole('button', { name: /accept all/i })).toBeVisible();
  });

  test('fires purchase conversion with enhanced conversion email after marketing consent is accepted', async ({ page, context }) => {
    await context.clearCookies();
    await page.addInitScript(() => {
      window.sessionStorage.setItem('checkout_email_order_123', ' Buyer@Example.COM ');
    });

    await page.goto('/checkout/success?order_id=order_123');
    await page.waitForLoadState('networkidle');

    expect((await getGtagCalls(page)).filter((call) => call[0] === 'event')).toHaveLength(0);

    await page.getByRole('button', { name: /accept all/i }).click();

    await expect.poll(async () => {
      const calls = await getGtagCalls(page);
      return calls.filter((call) => call[0] === 'event' && call[1] === 'conversion').length;
    }).toBe(1);

    expect(await getGtagCalls(page)).toContainEqual([
      'config',
      'AW-123456789',
      {
        send_page_view: false,
        page_location: new URL('/checkout/success', page.url()).href,
      },
    ]);
    expect(await getGtagCalls(page)).toContainEqual([
      'set',
      'user_data',
      {
        email: 'buyer@example.com',
      },
    ]);
    expect(await getGtagCalls(page)).toContainEqual([
      'event',
      'conversion',
      {
        send_to: 'AW-123456789/abcDEFghiJKL',
        page_location: new URL('/checkout/success', page.url()).href,
        value: 29.2,
        currency: 'GBP',
        transaction_id: 'order_123',
      },
    ]);
  });

  test('fires purchase conversion once across refreshes', async ({ page, context }) => {
    await context.addCookies([marketingOnly]);

    await page.goto('/checkout/success?order_id=order_123');
    await page.waitForLoadState('networkidle');

    await expect.poll(async () => {
      const calls = await getGtagCalls(page);
      return calls.filter((call) => call[0] === 'event' && call[1] === 'conversion').length;
    }).toBe(1);

    await page.reload();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1000);

    const callsAfterReload = await getGtagCalls(page);
    expect(callsAfterReload.filter((call) => call[0] === 'event' && call[1] === 'conversion')).toHaveLength(0);
  });

  test('does not fire purchase conversion with analytics consent alone', async ({ page, context }) => {
    await context.addCookies([analyticsOnly]);

    await page.goto('/checkout/success?order_id=order_123');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1000);

    const calls = await getGtagCalls(page);
    expect(calls.filter((call) => call[0] === 'event' && call[1] === 'conversion')).toHaveLength(0);
  });
});
