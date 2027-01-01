import type { Page } from '@playwright/test';

function consent(analytics: boolean, marketing: boolean) {
  const grant = { analytics, marketing, guest: true, updatedAt: '2026-04-12T12:00:00.000Z', version: 2 };
  return { name: 'ht_consent', value: encodeURIComponent(JSON.stringify(grant)), domain: '127.0.0.1', path: '/' };
}

export const analyticsOnly = consent(true, false);
export const marketingOnly = consent(false, true);
export const fullConsent = consent(true, true);

export const event = {
  id: 'event_001',
  organizerId: 'org_123',
  title: 'Test Event',
  slug: 'test-event',
  description: 'A wonderful test event for the community.',
  startDatetime: '2030-05-01T18:00:00.000Z',
  endDatetime: '2030-05-01T20:00:00.000Z',
  timezone: 'Europe/London',
  locationType: 'in_person',
  venue: 'Community Hall',
  address: '123 Test Street',
  city: 'London',
  country: 'UK',
  currency: 'GBP',
  organizerName: 'Test Organizer',
  organizerAvatarUrl: null,
  canContactOrganizer: true,
  category: 'Conference',
  absorbFee: false,
  feeTier: 'payg',
  customBookingFee: null,
  metaPixelId: null,
  status: 'published',
  attendeeInfoMode: 'buyer_only',
  customQuestions: [],
  totalCapacity: 100,
  ticketsSold: 0,
  remainingCapacity: 100,
  isSoldOut: false,
  isFavorited: null,
};

export const admission = {
  id: 'ticket_001',
  name: 'General Admission',
  description: null,
  price: '25.00',
  currency: 'GBP',
  maxQuantity: 10,
  minPerOrder: null,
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

export const completedOrder = {
  orderId: 'order_123',
  status: 'completed',
  totalAmount: 29.2,
  currency: 'GBP',
  organizerId: event.organizerId,
  eventId: event.id,
  eventTitle: event.title,
  organizerName: event.organizerName,
  organizerContactEmail: 'contact@example.com',
  metaPixelId: null,
  metaEventId: null,
  tickets: [{
    id: 'ticket_instance_001',
    ticketCode: 'TICKET-001',
    ticketType: admission.name,
    attendeeName: 'Buyer Name',
    attendeeEmail: 'buyer@example.com',
  }],
};

export const itemisedOrder = {
  ...completedOrder,
  trackingItems: [{ ticketTypeId: admission.id, ticketName: admission.name, quantity: 1, unitPrice: 25 }],
};

export const adsTracking = {
  googleAnalyticsMeasurementId: null,
  tiktokPixelId: null,
  googleAds: { conversionId: 'AW-123456789', purchaseConversionLabel: 'abcDEFghiJKL' },
};

export const adsOnlyOrder = { ...itemisedOrder, tiktokEventId: null, tracking: adsTracking };

export async function stubGtag(page: Page, recordPurchaseUrl = false) {
  await page.addInitScript(recordUrl => {
    const calls: unknown[][] = [];
    const gtag = (...args: unknown[]) => {
      calls.push(args);
      if (recordUrl && args[0] === 'event' && args[1] === 'purchase') {
        sessionStorage.setItem('test-purchase-url', window.location.href);
      }
    };
    Object.assign(window, { dataLayer: [], gtag, __gtagCalls: calls });
  }, recordPurchaseUrl);
  await page.route('**/gtag/js**', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
}

export async function stubFbq(page: Page) {
  await page.addInitScript(() => {
    const calls: unknown[][] = [];
    const fbq = (...args: unknown[]) => { calls.push(args); };
    Object.assign(fbq, { queue: calls, push: fbq, callMethod: fbq });
    Object.assign(window, { fbq, _fbq: fbq, __fbqCalls: calls });
  });
  await page.route('**connect.facebook.net/**', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
}

export function getGtagCalls(page: Page) {
  return page.evaluate(() => (window as Window & { __gtagCalls?: unknown[][] }).__gtagCalls ?? []);
}

export function getFbqCalls(page: Page) {
  return page.evaluate(() => (window as Window & { __fbqCalls?: unknown[][] }).__fbqCalls ?? []);
}

export function routeConsentEvents(page: Page) {
  return page.route('**/api/v1/consent/events', route => route.fulfill({ json: { success: true } }));
}

export function routeOrganizer(page: Page, id = event.organizerId) {
  return page.route(`**/api/v1/public/organizers/${id}`, route => route.fulfill({ json: {
    organizer: {
      id, name: event.organizerName, bio: null, avatarUrl: null, website: null, socialLinks: null,
      city: event.city, country: event.country, followerCount: 0,
    },
    upcomingEvents: [],
    pastEvents: [],
  } }));
}

export function routeQuote(page: Page, delayMs = 0) {
  return page.route('**/api/v1/events/event_001/checkout/quote', async route => {
    const request = route.request().postDataJSON() as { items?: Array<{ quantity?: number }> } | null;
    const quantity = request?.items?.reduce((sum, item) => sum + (item.quantity ?? 0), 0) || 1;
    if (delayMs) await new Promise(resolve => setTimeout(resolve, delayMs));
    const subtotal = 25 * quantity;
    const platformFee = 3 * quantity;
    const processingFee = quantity;
    const processingFeeVat = 0.2 * quantity;
    await route.fulfill({ json: {
      success: true,
      currency: 'GBP',
      subtotal,
      discount: 0,
      organizerFee: 0,
      platformFee,
      processingFee,
      processingFeeVat,
      total: subtotal + platformFee + processingFee + processingFeeVat,
      useCreditsApplied: false,
      creditsApplied: 0,
      paidTicketCount: quantity,
      promoCodeApplied: false,
      lineAllocations: [{
        lineIndex: 0,
        ticketTypeId: admission.id,
        requestedQuantity: quantity,
        promoCoveredQuantity: 0,
        creditCoveredQuantity: 0,
        feeBearingQuantity: quantity,
        organizerFeePerCreditUnit: 0,
      }],
    } });
  });
}
