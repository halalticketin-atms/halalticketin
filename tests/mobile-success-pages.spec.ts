import { expect, test, type Page } from '@playwright/test';

const completedOrder = {
  orderId: 'order_123',
  status: 'completed',
  totalAmount: 25,
  currency: 'EUR',
  organizerId: 'org_123',
  eventId: 'event_123',
  organizerName: 'GUM Events',
  organizerContactEmail: 'info@growingupmuslimevents.com',
  metaPixelId: null,
  tickets: [
    {
      id: 'ticket_1',
      ticketCode: 'TICKET-ABC-123',
      ticketType: 'General Admission',
      attendeeName: 'Test Guest',
      attendeeEmail: 'guest@example.com',
    },
  ],
};

async function getOverflowInfo(page: Page) {
  return page.evaluate(() => ({
    bodyWidth: document.body.scrollWidth,
    viewportWidth: window.innerWidth,
    hasOverflow: document.body.scrollWidth > window.innerWidth,
  }));
}

test.describe('Mobile success pages', () => {
  test('updated event success page stays within the mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    await page.addInitScript(() => {
      window.localStorage.setItem('halal-ticketin-access-token', 'test-access-token');
      window.localStorage.setItem('halal-ticketin-refresh-token', 'test-refresh-token');
    });

    await page.route('**/api/v1/auth/me', route => {
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: { id: 'user_1', email: 'test@example.com' },
          memberships: [
            {
              organizerId: 'org_123',
              role: 'owner',
              status: 'active',
            },
          ],
          isOrganizer: true,
        }),
      });
    });

    await page.route('**/api/v1/organizers', route => {
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          organizers: [
            {
              id: 'org_123',
              name: 'Test Organizer',
              avatarUrl: null,
              bio: null,
              website: null,
              replyToEmail: null,
              socialLinks: null,
              city: 'Dublin',
              country: 'Ireland',
              defaultTimezone: 'Europe/Dublin',
              defaultCurrency: 'EUR',
              metaPixelId: null,
              feeTier: 'payg',
              charityNumber: null,
              isCharityVerified: false,
              role: 'owner',
              status: 'active',
              membershipId: 'membership_123',
              eventScope: {
                mode: 'all',
                eventIds: [],
              },
            },
          ],
        }),
      });
    });

    await page.goto(
      '/events/published?title=Copy%20of%20UNAPOLOGETIC%3A%20Sonny%20Bill%20Williams&date=2026-04-16&time=00%3A00&venue=RDS%20Hall%207%20(Concert%20Hall)&city=Dublin&slug=copy-of-unapologetic-sonny-bill-williams&private=true&mode=updated&organizer=org_123'
    );

    await expect(page.getByRole('heading', { name: 'Updated!' })).toBeVisible();
    await expect(page.getByText(/16 April 2026/)).toBeVisible();
    await expect(page.getByText(/Share your event/i)).toBeVisible();

    const overflow = await getOverflowInfo(page);
    expect(overflow.hasOverflow).toBe(false);
    expect(overflow.bodyWidth).toBeLessThanOrEqual(overflow.viewportWidth + 2);
  });

  test('checkout success page shows visible ticket downloads on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    await page.route('**/api/v1/orders/order_123/status', route => {
      expect(route.request().headers().authorization).toBe('Bearer checkout-proof');
      return route.fulfill({ json: completedOrder });
    });

    await page.goto('/checkout/success?order_id=order_123#access=checkout-proof');
    await expect(page).toHaveURL(/\/checkout\/success\?order_id=order_123$/);

    await expect(page.getByRole('heading', { name: /Your Tickets|Ticket Summary/i })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('heading', { name: /Your Tickets|Ticket Summary/i })).toBeVisible();
    const downloadButton = page.getByRole('button', { name: /QR Code/i }).first();
    await expect(downloadButton).toBeVisible();

    const downloadButtonBox = await downloadButton.boundingBox();
    expect(downloadButtonBox).not.toBeNull();
    expect(downloadButtonBox!.width).toBeGreaterThan(240);
    expect(downloadButtonBox!.height).toBeGreaterThan(36);

    const overflow = await getOverflowInfo(page);
    expect(overflow.hasOverflow).toBe(false);
    expect(overflow.bodyWidth).toBeLessThanOrEqual(overflow.viewportWidth + 2);
  });

  test('receipt retries rate limits and keeps tickets only through temporary failures', async ({ page }) => {
    const endpoint = '**/api/v1/orders/order_123/status';
    let status = 429;
    await page.route(endpoint, route => {
      if (status === 429) {
        status = 200;
        return route.fulfill({
          status: 429,
          headers: { 'Retry-After': '1', 'Access-Control-Expose-Headers': 'Retry-After' },
          json: { error: { retryAfter: 0 } },
        });
      }
      return route.fulfill({ status, json: status === 200 ? completedOrder : {} });
    });

    await page.goto('/checkout/success?order_id=order_123#access=checkout-proof');
    await expect(page.getByText(/retry automatically/i)).toBeVisible();
    const download = page.getByRole('button', { name: /QR Code/i }).first();
    await expect(download).toBeVisible();

    status = 503;
    const failed = page.waitForResponse(response =>
      response.url().endsWith('/orders/order_123/status') && response.status() === 503);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await (await failed).finished();
    await page.evaluate(() => new Promise<void>(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(download).toBeVisible();

    status = 403;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByRole('heading', { name: 'Please check your email' })).toBeVisible();
    await expect(download).toHaveCount(0);
  });

  test('expired checkout links explain how to retrieve tickets without exposing them', async ({ page }) => {
    await page.route('**/api/v1/orders/order_expired/status', route => route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'FORBIDDEN', message: 'This checkout link has expired. Please use your confirmation email to view your tickets.' } }),
    }));
    await page.goto('/checkout/success?order_id=order_expired');
    await expect(page.getByRole('heading', { name: 'Please check your email' })).toBeVisible();
    await expect(page.getByText('Open your confirmation email to view and download your tickets.')).toBeVisible();
    await expect(page.getByText('Something went wrong')).toHaveCount(0);
    await expect(page.getByText('Unable to load tickets')).toHaveCount(0);
    await expect(page.locator('.bg-red-100')).toHaveCount(0);
    await expect(page.getByText('Download your QR codes for this order')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /QR Code/i })).toHaveCount(0);
  });

});
