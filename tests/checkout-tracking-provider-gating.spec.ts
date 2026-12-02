import { expect, test, type FrameLocator, type Page } from '@playwright/test';
import { organiserOrigin, startCheckoutProxy, ticketsOrigin } from './support/embed-fixture/checkout-proxy';

const eventId = 'event_provider_gating_001';
const eventSlug = 'provider-gating-event';
const organizerId = 'org_provider_gating_001';
const ticketId = 'ticket_provider_gating_001';
const consentCookieValue = encodeURIComponent(
  JSON.stringify({
    analytics: true,
    marketing: true,
    guest: true,
    updatedAt: '2026-08-16T12:00:00.000Z',
    version: 2,
  }),
);

type Provider = 'none' | 'meta' | 'tiktok' | 'linked-google' | 'all';

const directGoogleAds = { conversionId: 'AW-123456789', purchaseConversionLabel: 'AbCdE123' };
const metaPixelId = '123456789012345';
const tiktokPixelId = 'CABC12345';

function buildEvent(provider: Provider) {
  return {
    id: eventId,
    organizerId,
    slug: eventSlug,
    title: 'Provider Gating Test Event',
    description: 'A fully mocked event for checkout tracking provider gating.',
    bannerImageUrl: null,
    startDatetime: '2030-05-01T18:00:00.000Z',
    endDatetime: '2030-05-01T20:00:00.000Z',
    timezone: 'Europe/London',
    isMultiDay: false,
    locationType: 'in_person',
    venue: 'Mock Community Hall',
    address: '123 Test Street',
    city: 'London',
    country: 'UK',
    onlineUrl: null,
    latitude: null,
    longitude: null,
    currency: 'GBP',
    organizerName: 'Provider Gating Organiser',
    organizerAvatarUrl: null,
    canContactOrganizer: false,
    category: null,
    absorbFee: false,
    feeTier: 'payg',
    customBookingFee: null,
    metaPixelId: provider === 'meta' || provider === 'all' ? metaPixelId : null,
    tracking: {
      metaPixelId: provider === 'meta' || provider === 'all' ? metaPixelId : null,
      googleAnalyticsMeasurementId: provider === 'linked-google' || provider === 'all' ? 'G-TEST123' : null,
      googleAnalyticsServerPurchase: provider === 'linked-google',
      tiktokPixelId: provider === 'tiktok' || provider === 'all' ? tiktokPixelId : null,
      googleAds: provider === 'all' ? directGoogleAds : null,
    },
    status: 'published',
    attendeeInfoMode: 'buyer_choice',
    customQuestions: [],
    totalCapacity: 100,
    ticketsSold: 0,
    remainingCapacity: 100,
    isSoldOut: false,
  };
}

const ticket = {
  id: ticketId,
  name: 'General Admission',
  description: null,
  price: '5.00',
  currency: 'GBP',
  maxQuantity: 10,
  minPerOrder: 1,
  maxPerOrder: 10,
  type: 'paid',
  visibility: 'public',
  salesStart: null,
  salesEnd: null,
  customFee: null,
  absorbFee: false,
  earlyBirdPrice: null,
  earlyBirdEndDate: null,
  ticketsSold: 0,
  remainingQuantity: 10,
  isSoldOut: false,
  soldOutReason: null,
};

async function routeCheckoutDependencies(page: Page, provider: Provider, free = false) {
  const total = free ? 0 : 5;
  // Safety boundary: specific mocks registered below take precedence. Any API
  // request we forgot to mock is aborted instead of reaching a live backend.
  await page.route('**/api/v1/**', async (route) => {
    await route.abort('blockedbyclient');
  });

  await page.route(`**/api/v1/public/events/${eventSlug}*`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        event: buildEvent(provider),
        tickets: [free ? { ...ticket, price: '0.00', type: 'free' } : ticket],
      }),
    });
  });

  await page.route(`**/api/v1/public/organizers/${organizerId}`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        organizer: {
          id: organizerId,
          name: 'Provider Gating Organiser',
          bio: null,
          avatarUrl: null,
          website: null,
          socialLinks: null,
          city: 'London',
          country: 'UK',
          followerCount: 0,
        },
        upcomingEvents: [],
        pastEvents: [],
      }),
    });
  });

  await page.route(`**/api/v1/events/${eventId}/checkout/quote`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        isFreeOrder: free,
        currency: 'GBP',
        subtotal: total,
        discount: 0,
        organizerFee: 0,
        platformFee: 0,
        processingFee: 0,
        processingFeeVat: 0,
        total,
        useCreditsApplied: false,
        creditsApplied: 0,
        paidTicketCount: free ? 0 : 1,
        promoCodeApplied: false,
        lineAllocations: [],
      }),
    });
  });

  await page.route(`**/api/v1/events/${eventId}/checkout/session`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        orderId: 'order_provider_gating_mock',
        totalAmount: 5,
        currency: 'GBP',
        tickets: [
          {
            id: 'ticket-instance-provider-gating-mock',
            ticketCode: 'MOCK-PROVIDER-GATING',
            ticketType: 'General Admission',
            attendeeName: 'Buyer Name',
            attendeeEmail: 'buyer@example.com',
          },
        ],
      }),
    });
  });

  await page.route('**/api/v1/orders/order_provider_gating_mock/status', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        orderId: 'order_provider_gating_mock',
        status: 'completed',
        totalAmount: 5,
        currency: 'GBP',
        organizerId,
        eventId,
        organizerName: 'Provider Gating Organiser',
        organizerContactEmail: null,
        metaPixelId: provider === 'meta' ? '123456789012345' : null,
        metaEventId: null,
        tiktokEventId: null,
        tracking: {
          googleAnalyticsMeasurementId: null,
          tiktokPixelId: provider === 'tiktok' ? 'CABC12345' : null,
          googleAds: null,
        },
        trackingItems: [],
        tickets: [],
      }),
    });
  });

  await page.route('**/api/v1/exchange-rates', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        base: 'GBP',
        date: '2030-01-01',
        rates: { GBP: 1, EUR: 1.17, USD: 1.27 },
        currencies: ['GBP', 'EUR', 'USD'],
        lastUpdated: '2030-01-01T00:00:00.000Z',
      }),
    });
  });

  await page.route('**/api/v1/consent/events', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true }),
    });
  });

  await page.route('**/gtag/js**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
  });
  await page.route('**connect.facebook.net/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
  });
  await page.route('**/analytics.tiktok.com/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
  });
}

async function openBuyerForm(scope: Page | FrameLocator) {
  const ticketCard = scope
    .locator('h4:has-text("General Admission")')
    .locator('xpath=ancestor::div[contains(@class,"justify-between")][1]');
  await expect(ticketCard).toBeVisible();
  await ticketCard.locator('button').nth(1).click();

  const openCheckoutButton = scope.getByRole('button', { name: /proceed to checkout/i });
  await expect(openCheckoutButton).toBeVisible();
  await openCheckoutButton.click();
}

async function submitCheckout(page: Page, buyerAge = '29', scope: Page | FrameLocator = page, submitName = /pay .* now/i) {
  await openBuyerForm(scope);
  await scope.locator('#buyerName').fill('Buyer Name');
  await scope.locator('#buyerEmail').fill('buyer@example.com');
  const ageField = scope.locator('#buyerAge');
  await ageField.fill('');
  await ageField.pressSequentially(buyerAge);
  await ageField.press('Tab');
  const gender = scope.getByRole('combobox').first();
  await gender.press('m');
  await expect(gender).toHaveText('Male');
  await scope.getByRole('button', { name: /^continue$/i }).click();

  const submitButton = scope.getByRole('button', { name: submitName });
  await expect(submitButton).toBeEnabled();

  const sessionRequestPromise = page.waitForRequest((request) => {
    return request.url().includes(`/api/v1/events/${eventId}/checkout/session`);
  });
  const sessionResponsePromise = page.waitForResponse((response) =>
    response.url().includes(`/api/v1/events/${eventId}/checkout/session`),
  );

  await submitButton.click();
  const sessionRequest = await sessionRequestPromise;
  expect((await sessionResponsePromise).status()).toBe(200);

  return sessionRequest.postDataJSON() as Record<string, unknown>;
}

async function preparePage(page: Page, provider: Provider, query = 'utm_source=newsletter&utm_medium=email&utm_campaign=summer-2026') {
  await routeCheckoutDependencies(page, provider);
  await page.goto(`/events/${eventSlug}?${query}`);
  await page.waitForLoadState('networkidle');
}

const stripeSession = 'cs_test_mock_embedded_purchase';
const stripeCheckoutUrl = `https://checkout.stripe.com/c/pay/${stripeSession}`;
const stripeForBrowser = (name?: string) =>
  name === 'webkit' ? `https://payment.example/c/pay/${stripeSession}` : stripeCheckoutUrl;
const embeddedOrder = 'order_embedded_browser_fixture';
const freeOrderProof = 'free_checkout_fixture_proof';
const otherOrder = 'order_other_browser_fixture';
const otherProof = 'cs_test_other_browser_fixture';
const privateHostValue = 'organiser-private-query-value';
const googleClick = 'embed-fixture-original-click';
const braidClick = 'embed-fixture-original-braid';
const metaClick = 'Embed-FB-Original_Click';
const tiktokClick = 'Embed-TT-Original_Click';
const metaEventId = 'backend_meta_purchase_id';
const tiktokEventId = 'backend_tiktok_purchase_id';
const embeddedClientId = '123456.78910';
const embeddedSessionId = '1841049600';

const receiptUrl = (orderId: string, proof?: string) =>
  `${ticketsOrigin}/checkout/success?order_id=${orderId}${proof ? `&session_id=${proof}` : ''}`;

const partitionedTest = test.extend<{ partitionedPage: Page }>({
  partitionedPage: async ({ playwright, browserName, channel, launchOptions, baseURL }, runWithPage) => {
    if (!baseURL) throw new Error('The embedded checkout test requires the local Next app baseURL');
    const checkoutProxy = await startCheckoutProxy(
      baseURL, stripeCheckoutUrl, receiptUrl(embeddedOrder, stripeSession), stripeForBrowser(browserName),
    );
    const browser = await playwright[browserName].launch({
      ...launchOptions,
      channel,
      ...(browserName === 'chromium' && {
        // Playwright disables this browser feature by default. The probe in
        // openEmbeddedCheckout fails if Chromium ignores the override.
        args: [
          ...(launchOptions.args ?? []),
          '--disable-features=HttpsUpgrades',
          '--enable-features=ThirdPartyStoragePartitioning',
          '--test-third-party-cookie-phaseout',
        ],
      }),
      ...(browserName === 'firefox' && { firefoxUserPrefs: { 'network.cookie.cookieBehavior': 5 } }),
    }).catch(async (error: unknown) => {
      await checkoutProxy.close();
      throw error;
    });
    try {
      const context = await browser.newContext({
        reducedMotion: 'reduce',
        serviceWorkers: 'block',
        ignoreHTTPSErrors: true,
        proxy: { server: checkoutProxy.url },
      });
      const page = await context.newPage();
      if (browserName === 'webkit') {
        await page.addInitScript(() => {
          // WebKit blocks HTTP loopback fetches from HTTPS before the API
          // fixtures can intercept them. Keep those mock fetches on HTTPS.
          const nativeFetch = window.fetch.bind(window);
          window.fetch = (input, init) => {
            if (typeof input === 'string') {
              const url = new URL(input, location.href);
              if (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname) &&
                  url.pathname.startsWith('/api/v1/')) {
                input = location.origin + url.pathname + url.search;
              }
            }
            return nativeFetch(input, init);
          };
        });
      }
      await runWithPage(page);
    } finally {
      await browser.close();
      await checkoutProxy.close();
    }
  },
});

async function openEmbeddedCheckout(page: Page, clickId: 'gclid' | 'gbraid' = 'gclid') {
  const click = clickId === 'gclid' ? googleClick : braidClick;
  const hostUrl = `${organiserOrigin}/book?${clickId}=${click}&utm_source=organiser-news&fbclid=${metaClick}&ttclid=${tiktokClick}&secret=${privateHostValue}`;
  await page.route(hostUrl, (route) => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><div data-halal-ticketin-checkout data-event-slug="${eventSlug}"></div>
      <script src="${ticketsOrigin}/embed/checkout.js"></script>`,
  }));
  await page.route(`${ticketsOrigin}/partition-probe`, (route) => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><title>First-party storage probe</title>',
  }));
  await page.goto(`${ticketsOrigin}/partition-probe`);
  expect(await page.evaluate(() => isSecureContext)).toBe(true);
  await page.evaluate(() => {
    localStorage.setItem('test-first-party-probe', 'first party');
    document.cookie = 'test-first-party-probe=present; Secure; SameSite=None; Path=/';
  });
  expect(await page.evaluate(() => document.cookie)).toContain('test-first-party-probe=present');
  await page.goto(hostUrl);
  const widget = page.frameLocator('iframe[title="Halal Ticketin Checkout"]');
  await expect(widget.getByText('General Admission')).toBeVisible({ timeout: 15_000 });
  const frameStorage = await widget.locator('html').evaluate(() => ({
    secure: isSecureContext,
    firstPartyProbe: localStorage.getItem('test-first-party-probe'),
    cookies: document.cookie,
  }));
  expect(frameStorage.secure).toBe(true);
  expect(frameStorage.cookies).not.toContain('test-first-party-probe=present');
  // Headless Playwright WebKit blocks the cookie but shares localStorage.
  if (page.context().browser()?.browserType().name() !== 'webkit') {
    expect(frameStorage.firstPartyProbe).toBeNull();
  }
  return widget;
}

async function mockEmbeddedPurchase(page: Page, free = false) {
  await routeCheckoutDependencies(page, 'all', free);
  const receiptCalls: unknown[][] = [];
  const metaCalls: unknown[][] = [];
  const receiptTagRequests: string[] = [];
  const stripeReferrers: string[] = [];
  const handoffStatuses: number[] = [];
  const receiptVisits: string[] = [];
  const proofHeaders: (string | null)[] = [];
  const withdrawals: unknown[] = [];
  const browserStripeUrl = stripeForBrowser(page.context().browser()?.browserType().name());
  let marketing = false;
  let analytics = false;
  const embeddedProof = free ? freeOrderProof : stripeSession;
  let paid = free;

  await page.exposeFunction('recordReceiptTagCall', (...call: unknown[]) => { receiptCalls.push(call); });
  await page.exposeFunction('recordReceiptMetaCall', (...call: unknown[]) => { metaCalls.push(call); });
  await page.addInitScript(({ origin, clientId, sessionId }) => {
    if (location.origin !== origin) return;
    if (location.pathname.startsWith('/embed/checkout/')) {
      window.gtag = (...[command, stream, field, callback]: unknown[]) => {
        if (command === 'get' && stream === 'G-TEST123' && typeof callback === 'function') {
          callback(field === 'client_id' ? clientId : Number(sessionId));
        }
      };
    } else if (location.pathname === '/checkout/success') {
      const receipt = window as Window & {
        recordReceiptTagCall?: (...call: unknown[]) => void;
        recordReceiptMetaCall?: (...call: unknown[]) => void;
      };
      window.gtag = (...args) => receipt.recordReceiptTagCall?.(...args);
      window.fbq = (...args) => receipt.recordReceiptMetaCall?.(...args);
    }
  }, { origin: ticketsOrigin, clientId: embeddedClientId, sessionId: embeddedSessionId });
  page.on('request', (request) => {
    if (request.url() === browserStripeUrl) stripeReferrers.push(request.headers().referer ?? '');
    if (/googletagmanager\.com|connect\.facebook\.net|analytics\.tiktok\.com/.test(request.url()) &&
        request.frame().url().startsWith(`${ticketsOrigin}/checkout/success`)) {
      receiptTagRequests.push(request.url());
    }
  });
  page.on('response', (response) => {
    if (response.url() === `${ticketsOrigin}/checkout/embed-handoff` && response.request().method() === 'POST') {
      handoffStatuses.push(response.status());
    }
  });
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame() && frame.url().startsWith(`${ticketsOrigin}/checkout/success`)) {
      receiptVisits.push(frame.url());
    }
  });

  await page.route(`**/api/v1/events/${eventId}/checkout/session`, async (route) => {
    const payload = route.request().postDataJSON();
    marketing = payload.attendeeAge >= 18 && payload.tracking.marketingConsent;
    analytics = payload.attendeeAge >= 18 && payload.tracking.analyticsConsent;
    const checkout = free
      ? {
          orderAccessToken: freeOrderProof,
          tickets: [{ id: 'embedded-free-ticket', ticketCode: 'FREE-TEST', ticketType: 'General Admission' }],
        }
      : { checkoutUrl: marketing || analytics ? stripeCheckoutUrl : browserStripeUrl };
    await route.fulfill({ json: { success: true, orderId: embeddedOrder, ...checkout } });
  });
  await page.route('**/api/v1/orders/*/status', async (route) => {
    const orderId = new URL(route.request().url()).pathname.split('/').at(-2);
    const isEmbeddedOrder = orderId === embeddedOrder;
    const proofHeader = await route.request().headerValue('authorization');
    proofHeaders.push(proofHeader);
    const proof = isEmbeddedOrder ? embeddedProof : otherProof;
    if (proofHeader !== `Bearer ${proof}`) {
      await route.fulfill({ status: 403, json: { message: 'Checkout proof required' } });
      return;
    }
    const completed = !isEmbeddedOrder || paid;
    await route.fulfill({
      json: {
        orderId,
        status: completed ? 'completed' : 'pending',
        isPending: !completed,
        totalAmount: free ? 0 : 5,
        currency: 'GBP',
        organizerId,
        eventId,
        organizerName: 'Provider Gating Organiser',
        metaPixelId: completed && isEmbeddedOrder && marketing ? metaPixelId : null,
        metaEventId,
        tiktokEventId,
        tracking: {
          googleAds: completed && (!isEmbeddedOrder || marketing) ? directGoogleAds : null,
          googleAnalyticsMeasurementId: completed && isEmbeddedOrder && analytics ? 'G-TEST123' : null,
          tiktokPixelId: completed && isEmbeddedOrder && marketing ? tiktokPixelId : null,
        },
        trackingItems: [],
        tickets: [],
      },
    });
  });
  await page.route('**/api/v1/consent/purchase-withdrawals', async (route) => {
    withdrawals.push(route.request().postDataJSON());
    await route.fulfill({ json: { success: true } });
  });
  return {
    conversions: () => receiptCalls.filter(([command, event]) => command === 'event' && event === 'conversion'),
    analyticsPurchases: () => receiptCalls.filter(([command, event]) => command === 'event' && event === 'purchase'),
    metaPurchases: () => metaCalls.filter(([command, , event]) => command === 'trackSingle' && event === 'Purchase'),
    receiptCalls,
    metaCalls,
    receiptTagRequests,
    stripeReferrers,
    handoffStatuses,
    receiptVisits,
    proofHeaders,
    withdrawals,
    completePayment: () => { paid = true; },
  };
}

async function acceptEmbeddedMarketing(scope: FrameLocator) {
  const banner = scope.getByRole('button', { name: /manage settings/i });
  await (await banner.isVisible() ? banner : scope.getByRole('button', { name: /manage cookies/i })).click();
  await scope.getByRole('switch', { name: /marketing storage/i }).click();
  await scope.getByRole('button', { name: /save preferences/i }).click();
}

async function tiktokPurchases(page: Page) {
  return page.evaluate((pixelId) => {
    const calls: unknown[] = window.ttq?._i?.[pixelId] ?? [];
    return calls.filter((call) => Array.isArray(call) && call[0] === 'track' && call[1] === 'Purchase');
  }, tiktokPixelId);
}

async function returnFromStripe(page: Page, widget: FrameLocator, age = '29') {
  const payload = await submitCheckout(page, age, widget);
  await expect(page).toHaveURL(stripeForBrowser(page.context().browser()?.browserType().name()));
  await page.getByRole('link', { name: 'Pay on Stripe' }).click();
  await expect(page).toHaveURL(receiptUrl(embeddedOrder));
  await expect(page.getByRole('heading', { name: /processing/i })).toBeVisible();
  return payload;
}

async function reloadReceipt(page: Page) {
  // Use browser-initiated reload: the Firefox automation command can replace
  // the top-level storage context after a cross-site navigation.
  await Promise.all([
    page.waitForEvent('framenavigated', (frame) => frame === page.mainFrame()),
    page.evaluate(() => location.reload()),
  ]);
}

async function simulateOtherTabRefusal(page: Page, accountUserId?: string) {
  await page.evaluate((accountUserId) => {
    const key = 'ht_consent';
    const oldValue = localStorage.getItem(key);
    const newValue = JSON.stringify({
      analytics: false, marketing: false, version: 2,
      accountUserId, guest: !accountUserId, updatedAt: new Date().toISOString(),
    });
    const cookie = accountUserId ? JSON.stringify({ version: 2, accountBound: true }) : newValue;
    document.cookie = `${key}=${encodeURIComponent(cookie)}; Path=/; Secure`;
    localStorage.setItem(key, newValue);
    window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue, storageArea: localStorage }));
  }, accountUserId);
}

partitionedTest.describe('Partitioned embedded Stripe purchase', () => {
  for (const [clickId, click] of [['gclid', googleClick], ['gbraid', braidClick]] as const) {
    partitionedTest(`carries consented providers and Ads attribution (${clickId}) to the proof-authenticated receipt`, async ({ partitionedPage: page }) => {
      const purchase = await mockEmbeddedPurchase(page);
      const widget = await openEmbeddedCheckout(page, clickId);
      const analytics = clickId === 'gclid';
      if (analytics) {
        await widget.getByRole('button', { name: /accept all/i }).click();
      } else {
        await acceptEmbeddedMarketing(widget);
      }
      const payload = await returnFromStripe(page, widget);
      expect(payload.tracking).toMatchObject({
        marketingConsent: true,
        analyticsConsent: analytics,
        fbclid: metaClick,
        fbc: expect.stringMatching(new RegExp(`^fb\\.1\\.\\d{13}\\.${metaClick}$`)),
        ttclid: tiktokClick,
        eventSourceUrl: `${ticketsOrigin}/embed/checkout/${eventSlug}`,
      });
      expect(JSON.stringify(payload.tracking)).not.toContain(privateHostValue);
      expect(purchase.handoffStatuses).toEqual([303]);
      expect(new Set(purchase.proofHeaders)).toEqual(new Set([`Bearer ${stripeSession}`]));
      expect(purchase.conversions()).toEqual([]);
      expect(purchase.metaPurchases()).toEqual([]);
      expect(await tiktokPurchases(page)).toEqual([]);
      expect(purchase.analyticsPurchases()).toEqual([]);

      purchase.completePayment();
      await expect(page.getByRole('heading', { name: 'Payment Successful!' })).toBeVisible();
      await expect.poll(purchase.conversions).toHaveLength(1);
      expect(purchase.conversions()[0]).toMatchObject([
        'event',
        'conversion',
        {
          send_to: 'AW-123456789/AbCdE123',
          transaction_id: embeddedOrder,
          value: 5,
          currency: 'GBP',
          [clickId === 'gclid' ? 'gclid' : 'gclgb']: click,
          page_location: expect.stringContaining(`${clickId}=${click}`),
        },
      ]);
      await expect.poll(purchase.metaPurchases).toEqual([[
        'trackSingle', metaPixelId, 'Purchase', expect.objectContaining({ value: 5, currency: 'GBP' }), { eventID: metaEventId },
      ]]);
      expect(purchase.metaCalls).toContainEqual(['set', 'firstPartyCookies', false]);
      await expect.poll(() => tiktokPurchases(page)).toEqual([[
        'track', 'Purchase', expect.objectContaining({ value: 5, currency: 'GBP', order_id: embeddedOrder }), { event_id: tiktokEventId },
      ]]);
      if (analytics) {
        await expect.poll(purchase.analyticsPurchases).toEqual([[
          'event', 'purchase', expect.objectContaining({
            send_to: 'G-TEST123', transaction_id: embeddedOrder, value: 5, currency: 'GBP', session_id: embeddedSessionId,
          }),
        ]]);
        expect(purchase.receiptCalls).toContainEqual(['config', 'G-TEST123', expect.objectContaining({ client_id: embeddedClientId })]);
        expect(purchase.receiptCalls).toContainEqual(['config', 'G-TEST123', expect.objectContaining({
          campaign_source: 'organiser-news',
        })]);
      } else {
        expect(purchase.analyticsPurchases()).toEqual([]);
        expect(JSON.stringify(purchase.receiptCalls)).not.toMatch(/G-TEST123|organiser-news/);
      }
      const outbound = JSON.stringify([purchase.receiptCalls, purchase.metaCalls, purchase.receiptTagRequests]);
      for (const leaked of [organiserOrigin, stripeCheckoutUrl, stripeForBrowser('webkit'), stripeSession, privateHostValue, metaClick, tiktokClick, 'buyer@example.com']) {
        expect(outbound).not.toContain(leaked);
      }
      expect(purchase.stripeReferrers).toHaveLength(1);
      expect(purchase.stripeReferrers[0]).not.toMatch(new RegExp(`${privateHostValue}|${click}`));
      expect(await page.evaluate(() => ({
        globalPurchase: window.dataLayer?.some((entry) => (entry as { event?: string })?.event === 'ht_purchase') ?? false,
        globalConsent: document.cookie.includes('ht_consent=') || localStorage.getItem('ht_consent') !== null,
      }))).toEqual({ globalPurchase: false, globalConsent: false });
      await expect(page.getByRole('button', { name: /accept all/i })).toHaveCount(0);
      await expect(page.getByRole('main').getByRole('button', { name: /manage cookies/i })).toBeVisible();

      await reloadReceipt(page);
      await expect(page.getByRole('heading', { name: 'Payment Successful!' })).toBeVisible();
      expect(await tiktokPurchases(page)).toEqual([]);
      await page.goto(receiptUrl(otherOrder, otherProof));
      await expect(page.getByRole('heading', { name: 'Payment Successful!' })).toBeVisible();
      await expect(page.getByRole('button', { name: /accept all/i })).toBeVisible();
      expect(purchase.proofHeaders).toContain(`Bearer ${otherProof}`);
      expect(purchase.conversions()).toHaveLength(1);
      expect(purchase.metaPurchases()).toHaveLength(1);
      expect(purchase.analyticsPurchases()).toHaveLength(analytics ? 1 : 0);
    });
  }

  partitionedTest('keeps a free order proof in the return fragment and measures the completed booking', async ({ partitionedPage: page }) => {
    const purchase = await mockEmbeddedPurchase(page, true);
    const widget = await openEmbeddedCheckout(page);
    await acceptEmbeddedMarketing(widget);
    await submitCheckout(page, '29', widget, /^confirm free order$/i);

    await expect(page).toHaveURL(receiptUrl(embeddedOrder));
    await expect(page.getByRole('heading', { name: 'Payment Successful!' })).toBeVisible();
    expect(purchase.receiptVisits).toContain(`${receiptUrl(embeddedOrder)}#access=${freeOrderProof}`);
    expect(new Set(purchase.proofHeaders)).toEqual(new Set([`Bearer ${freeOrderProof}`]));
    expect(purchase.handoffStatuses).toEqual([303]);
    expect(purchase.stripeReferrers).toEqual([]);
    await expect.poll(purchase.metaPurchases).toEqual([[
      'trackSingle', metaPixelId, 'Purchase', expect.objectContaining({ value: 0, currency: 'GBP' }), { eventID: metaEventId },
    ]]);
    await expect.poll(() => tiktokPurchases(page)).toEqual([[
      'track', 'Purchase', expect.objectContaining({ value: 0, currency: 'GBP', order_id: embeddedOrder }), { event_id: tiktokEventId },
    ]]);
    expect(JSON.stringify([purchase.receiptCalls, purchase.metaCalls, purchase.receiptTagRequests])).not.toContain(freeOrderProof);
  });

  partitionedTest('keeps an earlier hosted refusal after accepting marketing in the iframe', async ({ partitionedPage: page }) => {
    const purchase = await mockEmbeddedPurchase(page);
    await page.goto(receiptUrl(otherOrder, otherProof));
    await expect(page.getByRole('heading', { name: 'Payment Successful!' })).toBeVisible();
    await page.getByRole('button', { name: /reject optional/i }).click();
    const widget = await openEmbeddedCheckout(page);
    await acceptEmbeddedMarketing(widget);
    const payload = await returnFromStripe(page, widget);
    expect(payload.tracking).toMatchObject({ marketingConsent: true });
    purchase.completePayment();

    await expect(page.getByRole('heading', { name: 'Payment Successful!' })).toBeVisible();
    await expect(page.getByRole('button', { name: /accept all/i })).toHaveCount(0);
    expect(purchase.conversions()).toEqual([]);
    expect(purchase.receiptTagRequests).toEqual([]);
  });

  partitionedTest('withdraws consent on the pending receipt before the purchase can be recorded', async ({ partitionedPage: page }) => {
    const purchase = await mockEmbeddedPurchase(page);
    const widget = await openEmbeddedCheckout(page);
    await acceptEmbeddedMarketing(widget);
    await returnFromStripe(page, widget);
    const manageCookies = page.getByRole('main').getByRole('button', { name: /manage cookies/i });
    const preferences = page.getByRole('dialog');
    await manageCookies.click();
    await preferences.getByRole('switch', { name: /analytics storage/i }).click();
    await preferences.getByRole('switch', { name: /marketing storage/i }).click();
    await preferences.getByRole('button', { name: /save preferences/i }).click();

    await simulateOtherTabRefusal(page);
    const tokenWithdrawal = { tokens: [expect.any(String), expect.any(String)] };
    await expect.poll(() => purchase.withdrawals).toEqual([tokenWithdrawal]);
    await simulateOtherTabRefusal(page, 'another-browser-account');
    await manageCookies.click();
    await expect(preferences.getByRole('switch', { name: /marketing storage/i })).toHaveAttribute('aria-checked', 'false');
    expect(purchase.withdrawals).toEqual([tokenWithdrawal]);

    await preferences.getByRole('button', { name: /reject optional/i }).click();
    await expect.poll(() => purchase.withdrawals).toEqual([tokenWithdrawal, {
      order: { orderId: embeddedOrder, proof: stripeSession, categories: expect.arrayContaining(['marketing']) },
    }]);
    purchase.completePayment();

    await expect(page.getByRole('heading', { name: 'Payment Successful!' })).toBeVisible();
    await reloadReceipt(page);
    await expect(page.getByRole('heading', { name: 'Payment Successful!' })).toBeVisible();
    expect(purchase.conversions()).toEqual([]);
    expect(purchase.receiptTagRequests).toEqual([]);
  });

  for (const [condition, age] of [['consent is refused', '29'], ['the buyer is under 18', '17']] as const) {
    partitionedTest(`omits optional tracking for an embedded purchase when ${condition}`, async ({ partitionedPage: page }) => {
      const purchase = await mockEmbeddedPurchase(page);
      const widget = await openEmbeddedCheckout(page);
      if (age === '29') {
        await widget.getByRole('button', { name: /reject optional/i }).click();
      } else {
        await acceptEmbeddedMarketing(widget);
      }
      const payload = await returnFromStripe(page, widget, age);
      expect(payload.tracking).toEqual({ marketingConsent: false, analyticsConsent: false });
      expect(purchase.handoffStatuses).toEqual([]);
      purchase.completePayment();

      await expect(page.getByRole('heading', { name: 'Payment Successful!' })).toBeVisible();
      await expect(page.getByRole('button', { name: /accept all/i })).toHaveCount(0);
      expect(purchase.conversions()).toEqual([]);
      expect(purchase.receiptTagRequests).toEqual([]);
    });
  }
});

test.describe('Checkout tracking provider gating browser flow', () => {
  test.beforeEach(async ({ context, page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await context.clearCookies();
    await context.addCookies([
      {
        name: 'ht_consent',
        value: consentCookieValue,
        domain: '127.0.0.1',
        path: '/',
      },
      {
        name: '_fbp',
        value: 'fb.1.1700000000000.1234567890',
        domain: '127.0.0.1',
        path: '/',
      },
      {
        name: '_fbc',
        value: 'fb.1.1700000000000.long-browser-click-id',
        domain: '127.0.0.1',
        path: '/',
      },
      {
        name: '_ttp',
        value: 'ttp_cookie_provider_gating',
        domain: '127.0.0.1',
        path: '/',
      },
    ]);
  });

  test('submits no provider identifiers when consent is granted but the event has no providers', async ({ page }) => {
    await preparePage(page, 'none');
    const payload = await submitCheckout(page);

    expect(payload).not.toBeNull();
    expect(payload).toMatchObject({
      items: [{ ticketTypeId: ticketId, quantity: 1 }],
      tracking: {
        analyticsConsent: true,
        marketingConsent: false,
        utmSource: 'newsletter',
        utmMedium: 'email',
        utmCampaign: 'summer-2026',
      },
    });

    const tracking = payload?.tracking as Record<string, unknown>;
    expect(tracking).not.toHaveProperty('fbp');
    expect(tracking).not.toHaveProperty('fbc');
    expect(tracking).not.toHaveProperty('fbclid');
    expect(tracking).not.toHaveProperty('ttclid');
    expect(tracking).not.toHaveProperty('ttp');
  });

  for (const changesAccount of [false, true]) {
    test(changesAccount
      ? 'omits optional tracking when the signed-in session changes during GA4 capture'
      : 'signed-in checkout emits the buyer’s bearer token for server-side consent checks', async ({ page }) => {
      const token = 'signed-buyer-fixture-token';
      await routeCheckoutDependencies(page, changesAccount ? 'linked-google' : 'meta');
      await page.addInitScript(({ accessToken, changesAccount }) => {
        localStorage.setItem('halal-ticketin-access-token', accessToken);
        if (!changesAccount) return;
        window.gtag = (...args: unknown[]) => {
          const [command, destination, field, callback] = args;
          if (command !== 'get' || destination !== 'G-TEST123' || typeof callback !== 'function') return;
          if (field === 'client_id') {
            window.setTimeout(() => {
              localStorage.setItem('halal-ticketin-access-token', 'replacement-fixture-token');
              localStorage.setItem('checkout-test-ga4-read', 'yes');
              callback('123456.78910');
            }, 0);
          } else {
            callback(1841049600);
          }
        };
      }, { accessToken: token, changesAccount });
      await page.route('**/api/web-session', (route) => route.fulfill({ status: 204 }));
      await page.route('**/api/v1/auth/me', (route) => route.fulfill({
        json: {
          user: { id: 'signed-buyer-fixture', name: 'Buyer Name', email: 'buyer@example.com', dateOfBirth: '1997-12-01' },
          memberships: [],
          isOrganizer: false,
          needsOnboarding: false,
        },
      }));
      await page.route('**/api/v1/auth/me/consent', (route) => route.fulfill({
        json: { analytics: true, marketing: true, updatedAt: '2026-08-16T12:00:00.000Z', version: 2 },
      }));

      await page.goto(`/events/${eventSlug}?utm_source=newsletter`);
      await page.waitForLoadState('networkidle');
      const checkoutRequest = page.waitForRequest((request) =>
        request.method() === 'POST' && request.url().endsWith(`/events/${eventId}/checkout/session`),
      );
      const payload = await submitCheckout(page);
      const authorization = await (await checkoutRequest).headerValue('authorization');
      if (changesAccount) {
        await page.waitForURL('**/checkout/success?order_id=order_provider_gating_mock*');
        expect(await page.evaluate(() => localStorage.getItem('checkout-test-ga4-read'))).toBe('yes');
        expect(authorization).toBeNull();
        expect(payload.tracking).toEqual({ analyticsConsent: false, marketingConsent: false });
      } else {
        expect(authorization).toBe(`Bearer ${token}`);
        expect(payload.tracking).toMatchObject({ analyticsConsent: true, marketingConsent: true });
      }
    });
  }

  test('submits Meta identifiers only when the event has a Meta target', async ({ page }) => {
    await preparePage(
      page,
      'meta',
      'utm_source=newsletter&utm_medium=email&utm_campaign=summer-2026&fbclid=browser-click-123&ttclid=tiktok-click-456&secret=private',
    );
    await page.goto(`/events/${eventSlug}`);
    const payload = await submitCheckout(page);

    expect(payload).toMatchObject({
      tracking: {
        marketingConsent: true,
        fbp: 'fb.1.1700000000000.1234567890',
        fbclid: 'browser-click-123',
        utmSource: 'newsletter',
        utmMedium: 'email',
        utmCampaign: 'summer-2026',
      },
    });
    const tracking = payload?.tracking as Record<string, unknown>;
    expect(tracking.eventSourceUrl).toMatch(new RegExp(`/events/${eventSlug}$`));
    expect(tracking.fbc).toMatch(/^fb\.1\.\d{13}\.browser-click-123$/);
    expect(tracking).not.toHaveProperty('ttclid');
    expect(tracking).not.toHaveProperty('ttp');
  });

  test('submits TikTok identifiers only when the event has a TikTok target', async ({ page }) => {
    await preparePage(
      page,
      'tiktok',
      'utm_source=newsletter&utm_medium=email&utm_campaign=summer-2026&fbclid=meta-click-123&ttclid=tiktok-click-456',
    );
    const payload = await submitCheckout(page);

    expect(payload).toMatchObject({
      tracking: {
        marketingConsent: true,
        ttclid: 'tiktok-click-456',
        ttp: 'ttp_cookie_provider_gating',
        utmSource: 'newsletter',
        utmMedium: 'email',
        utmCampaign: 'summer-2026',
      },
    });
    const tracking = payload?.tracking as Record<string, unknown>;
    expect(tracking).not.toHaveProperty('fbp');
    expect(tracking).not.toHaveProperty('fbc');
    expect(tracking).not.toHaveProperty('fbclid');
  });

  test('omits analytics and campaign data when only marketing is granted', async ({ context, page }) => {
    await context.addCookies([{
      name: 'ht_consent',
      domain: '127.0.0.1',
      path: '/',
      value: encodeURIComponent(JSON.stringify({ analytics: false, marketing: true, version: 2, guest: true })),
    }]);
    await preparePage(page, 'meta', 'utm_source=newsletter&fbclid=browser-click-123');
    const payload = await submitCheckout(page);
    expect(payload.tracking).toMatchObject({
      analyticsConsent: false,
      marketingConsent: true,
      fbclid: 'browser-click-123',
    });
    expect(payload.tracking).not.toHaveProperty('utmSource');
    expect(payload.tracking).not.toHaveProperty('analyticsConsentToken');
  });

  test('includes GA4 session attribution when linked Ads delivery is configured', async ({ page }) => {
    await page.addInitScript(() => {
      window.gtag = (...args: unknown[]) => {
        const [command, destination, field, callback] = args;
        if (command === 'get' && destination === 'G-TEST123' && typeof callback === 'function') {
          callback(field === 'client_id' ? '123456.78910' : 1841049600);
        }
      };
    });
    await preparePage(page, 'linked-google', 'utm_source=newsletter&gclid=ads-click');
    const payload = await submitCheckout(page);
    expect(payload.tracking).toMatchObject({
      analyticsConsent: true,
      marketingConsent: true,
      utmSource: 'newsletter',
      ga4Attribution: { measurementId: 'G-TEST123', clientId: '123456.78910', sessionId: '1841049600' },
    });
  });

  test('an embedded checkout carries the host campaign to its order after consent', async ({ context, page, baseURL }) => {
    await context.clearCookies();
    await routeCheckoutDependencies(page, 'meta');
    const host = new URL('/robots.txt?utm_source=newsletter&fbclid=host-click&secret=private', baseURL);
    host.hostname = host.hostname === 'localhost' ? '127.0.0.1' : 'localhost';
    await page.route(`${baseURL}/embed/checkout.js`, (route) => route.fulfill({
      path: `${process.cwd()}/public/embed/checkout.js`,
      contentType: 'application/javascript',
    }));
    // Load the fixture through loopback so Chromium treats both sides as local.
    await page.goto(host.href);
    await page.setContent(`<div data-halal-ticketin-checkout data-event-slug="${eventSlug}"></div><script src="${baseURL}/embed/checkout.js"></script>`);
    const widget = page.frameLocator('iframe[title="Halal Ticketin Checkout"]');
    await widget.getByRole('button', { name: /accept all/i }).click();
    const payload = await submitCheckout(page, '29', widget);
    expect(payload.tracking).toMatchObject({
      analyticsConsent: true,
      marketingConsent: true,
      utmSource: 'newsletter',
      fbclid: 'host-click',
      eventSourceUrl: `${baseURL}/embed/checkout/${eventSlug}`,
    });
    expect(JSON.stringify(payload.tracking)).not.toContain('private');
  });

  test('a restored under-18 buyer can book without any optional identifiers or SDK requests', async ({ page }) => {
    const pixelRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('connect.facebook.net')) pixelRequests.push(request.url());
    });
    await page.addInitScript(({ eventId }) => {
      sessionStorage.setItem(`checkout_draft_${eventId}`, JSON.stringify({ attendeeAge: '17', savedAt: Date.now() }));
    }, { eventId });

    await preparePage(page, 'meta', 'utm_source=newsletter&fbclid=browser-click-123');
    expect(pixelRequests).toEqual([]);
    const payload = await submitCheckout(page, '17');
    expect(payload.tracking).toEqual({ analyticsConsent: false, marketingConsent: false });
  });

  test('a guest under-18 restriction follows them across events and allows an age correction', async ({ page }) => {
    const metaRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('connect.facebook.net')) metaRequests.push(request.url());
    });
    await preparePage(page, 'meta');
    await expect.poll(() => metaRequests.length).toBeGreaterThan(0);
    const firstEventMetaRequests = metaRequests.length;
    await openBuyerForm(page);
    await page.locator('#buyerAge').fill('1');
    expect(await page.evaluate(() => sessionStorage.getItem('ht_under18_tracking'))).toBeNull();
    await page.locator('#buyerAge').fill('16');
    await page.locator('#buyerEmail').focus();
    expect(await page.evaluate(() => sessionStorage.getItem('ht_under18_tracking'))).toBe('1');

    const otherSlug = 'other-provider-gating-event';
    await page.route(`**/api/v1/public/events/${otherSlug}*`, (route) => route.fulfill({
      json: {
        event: { ...buildEvent('meta'), id: 'other-fixture-event', slug: otherSlug, title: 'Other fixture event' },
        tickets: [ticket],
      },
    }));
    await page.goto(`/events/${otherSlug}`);
    await expect(page.getByRole('heading', { name: 'Other fixture event' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(metaRequests).toHaveLength(firstEventMetaRequests);

    await page.goto(`/events/${eventSlug}`);
    await openBuyerForm(page);
    await page.locator('#buyerAge').fill('24');
    await page.locator('#buyerEmail').focus();
    await expect.poll(() => metaRequests.length).toBeGreaterThan(firstEventMetaRequests);
  });
});
