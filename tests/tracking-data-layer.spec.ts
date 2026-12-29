import { expect, test, type Page } from '@playwright/test';
import {
  admission, adsOnlyOrder, adsTracking, event, fullConsent, itemisedOrder,
  routeConsentEvents, routeOrganizer, routeQuote, stubFbq, stubGtag,
} from './support/tracking';

const tracking = { googleAnalyticsMeasurementId: 'G-ABC123', tiktokPixelId: 'CABC12345', googleAds: adsTracking.googleAds };
const metaPixelId = '123456789012345';
const eventPayload = {
  event: { ...event, metaPixelId, tracking: { metaPixelId, ...tracking } },
  tickets: [admission],
};
const successOrderPayload = {
  ...itemisedOrder, metaPixelId, metaEventId: 'meta_event_123', tiktokEventId: 'tiktok_event_123', tracking,
};

async function getHtDataLayerEvents(page: Page) {
  return page.evaluate(() => {
    const dataLayer = (window as typeof window & { dataLayer?: unknown[] }).dataLayer ?? [];
    return dataLayer.filter((entry): entry is Record<string, unknown> => (
      Boolean(entry) &&
      typeof entry === 'object' &&
      !Array.isArray(entry) &&
      typeof (entry as Record<string, unknown>).event === 'string' &&
      ((entry as Record<string, unknown>).event as string).startsWith('ht_')
    ));
  });
}

test.describe('Halal Ticketin data layer smoke', () => {
  test.beforeEach(async ({ page }) => {
    await stubGtag(page);
    await stubFbq(page);
    await page.route('**analytics.tiktok.com/**', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
    await routeConsentEvents(page);
  });

  test('separate grants do not duplicate event views or data layer events', async ({ page, context }) => {
    await context.clearCookies();
    await page.route('**/api/v1/public/events/test-event', route => route.fulfill({ json: eventPayload }));
    await routeOrganizer(page);
    await routeQuote(page);

    await page.goto('/events/test-event');
    await page.waitForLoadState('networkidle');

    expect(await getHtDataLayerEvents(page)).toHaveLength(0);

    await page.getByRole('button', { name: /manage settings/i }).click();
    await page.getByRole('switch', { name: /analytics storage/i }).click();
    await page.getByRole('button', { name: /save preferences/i }).click();

    const getViewCounts = () => page.evaluate(() => {
      const { __gtagCalls = [], __fbqCalls = [] } = window as Window & { __gtagCalls?: unknown[][]; __fbqCalls?: unknown[][] };
      return {
        gaPageViews: __gtagCalls.filter((call) => call[0] === 'event' && call[1] === 'page_view').length,
        gaItemViews: __gtagCalls.filter((call) => call[0] === 'event' && call[1] === 'view_item').length,
        metaViews: __fbqCalls.filter((call) => call[0] === 'trackSingle' && call[2] === 'ViewContent').length,
      };
    });
    await expect.poll(getViewCounts).toEqual({ gaPageViews: 1, gaItemViews: 1, metaViews: 0 });

    await page.getByRole('button', { name: /manage cookies/i }).click();
    await page.getByRole('switch', { name: /marketing storage/i }).click();
    await page.getByRole('button', { name: /save preferences/i }).click();
    await expect.poll(getViewCounts).toEqual({ gaPageViews: 1, gaItemViews: 1, metaViews: 1 });

    await expect.poll(async () => {
      const events = await getHtDataLayerEvents(page);
      return events.filter((event) => event.event === 'ht_event_viewed').length;
    }).toBe(1);

    expect(await getHtDataLayerEvents(page)).toContainEqual({
      event: 'ht_event_viewed',
      organizer_id: 'org_123',
      public_event_id: 'event_001',
      public_event_title: 'Test Event',
      currency: 'GBP',
    });

    const ticketCard = page
      .locator('h4:has-text("General Admission")')
      .locator('xpath=ancestor::div[contains(@class,"justify-between")][1]');
    await ticketCard.locator('button').nth(1).click();

    await expect.poll(async () => {
      const events = await getHtDataLayerEvents(page);
      return events.filter((event) => event.event === 'ht_tickets_added').length;
    }).toBe(1);

    await page.getByRole('button', { name: /proceed to checkout/i }).click();

    await expect.poll(async () => {
      const events = await getHtDataLayerEvents(page);
      return events.filter((event) => event.event === 'ht_checkout_started').length;
    }).toBe(1);

    const events = await getHtDataLayerEvents(page);
    expect(events.find((event) => event.event === 'ht_tickets_added')).toMatchObject({
      organizer_id: 'org_123',
      public_event_id: 'event_001',
      public_event_title: 'Test Event',
      value: 25,
      currency: 'GBP',
      items: [{ item_id: 'ticket_001', item_name: 'General Admission', quantity: 1, price: 25 }],
    });
    expect(events.find((event) => event.event === 'ht_checkout_started')).toMatchObject({
      organizer_id: 'org_123',
      public_event_id: 'event_001',
      public_event_title: 'Test Event',
      value: 29.2,
      currency: 'GBP',
    });
  });

  test('pushes one purchase data layer event per order and omits personal/payment details', async ({ page, context }) => {
    await context.addCookies([fullConsent]);

    await page.route('**/api/v1/orders/order_123/status', route => route.fulfill({ json: successOrderPayload }));

    await page.goto('/checkout/success?order_id=order_123');
    await page.waitForLoadState('networkidle');

    await expect.poll(async () => {
      const events = await getHtDataLayerEvents(page);
      return events.filter((event) => event.event === 'ht_purchase').length;
    }).toBe(1);

    const purchase = (await getHtDataLayerEvents(page)).find((event) => event.event === 'ht_purchase');
    expect(purchase).toMatchObject({
      event: 'ht_purchase',
      event_id: 'meta_event_123',
      transaction_id: 'order_123',
      organizer_id: 'org_123',
      public_event_id: 'event_001',
      value: 29.2,
      currency: 'GBP',
      items: [
        {
          item_id: 'ticket_001',
          item_name: 'General Admission',
          quantity: 1,
          price: 25,
        },
      ],
    });
    expect(JSON.stringify(purchase)).not.toContain('buyer@example.com');
    expect(JSON.stringify(purchase)).not.toContain('contact@example.com');
    expect(JSON.stringify(purchase)).not.toContain('ticket_instance_001');
    expect(JSON.stringify(purchase)).not.toContain('session');
    expect(JSON.stringify(purchase)).not.toContain('payment');

    await page.reload();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1000);

    expect((await getHtDataLayerEvents(page)).filter((event) => event.event === 'ht_purchase')).toHaveLength(0);
  });

  test('pushes itemized purchase data layer payload for Google Ads only orders', async ({ page, context }) => {
    await context.addCookies([fullConsent]);

    await page.route('**/api/v1/orders/order_123/status', route => route.fulfill({ json: adsOnlyOrder }));

    await page.goto('/checkout/success?order_id=order_123');
    await page.waitForLoadState('networkidle');

    await expect.poll(async () => {
      const events = await getHtDataLayerEvents(page);
      return events.filter((event) => event.event === 'ht_purchase').length;
    }).toBe(1);

    const purchase = (await getHtDataLayerEvents(page)).find((event) => event.event === 'ht_purchase');
    expect(purchase).toMatchObject({
      event: 'ht_purchase',
      event_id: 'order_123',
      transaction_id: 'order_123',
      organizer_id: 'org_123',
      public_event_id: 'event_001',
      value: 29.2,
      currency: 'GBP',
      items: [
        {
          item_id: 'ticket_001',
          item_name: 'General Admission',
          quantity: 1,
          price: 25,
        },
      ],
    });
  });
});
