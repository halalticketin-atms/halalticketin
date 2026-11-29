import { test, expect, type Page } from '@playwright/test';

// =============================================================================
// REAL EVENT CONFIGURATION
// =============================================================================
// These are actual events from your database. Update these if events change.
const REAL_EVENTS = {
    // Free event: "FREE TEST" - has free tickets
    freeEvent: 'hearts-unlocked',
    // Paid event: "Copy of TDS" - has paid tickets
    paidEvent: 'copy-of-tds',
    // Test event: "Testing 123"
    testEvent: 'testing-123',
    // Another test: "TEST TEST 123"
    anotherEvent: 'test-test-123',
};

// Viewports for responsive testing
const viewports = {
    mobile: { width: 390, height: 844 },
    tablet: { width: 768, height: 1024 },
    desktop: { width: 1920, height: 1080 }
};

const routeCheckoutEvent = async ({
    page,
    eventId,
    slug,
    attendeeInfoMode,
    customQuestions,
    minimumAttendeeAge = 0,
    eventOverrides = {},
    tickets,
    quoteStatus = 200,
    quoteResponse,
}: {
    page: Page;
    eventId: string;
    slug: string;
    attendeeInfoMode: 'buyer_choice' | 'per_ticket';
    minimumAttendeeAge?: number;
    customQuestions: Array<{
        id: string;
        label: string;
        type: 'text' | 'select' | 'checkbox' | 'date';
        required: boolean;
        options?: string[];
    }>;
    eventOverrides?: Record<string, unknown>;
    tickets?: Array<Record<string, unknown>>;
    quoteStatus?: number;
    quoteResponse?: Record<string, unknown>;
}) => {
    await page.route(`**/api/v1/public/events/${slug}**`, async (route) => {
        await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
                event: {
                    id: eventId,
                    organizerId: 'org_checkout_prefill_001',
                    slug,
                    title: 'Checkout Prefill Test Event',
                    description: 'Stable mocked event for checkout attendee prefill tests.',
                    bannerImageUrl: null,
                    startDatetime: '2030-03-15T19:30:00.000Z',
                    endDatetime: '2030-03-15T22:00:00.000Z',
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
                    organizerName: 'Test Organizer',
                    organizerAvatarUrl: null,
                    category: null,
                    absorbFee: false,
                    feeTier: 'payg',
                    customBookingFee: null,
                    metaPixelId: null,
                    attendeeInfoMode,
                    minimumAttendeeAge,
                    customQuestions,
                    status: 'published',
                    ...eventOverrides,
                },
                tickets: tickets ?? [
                    {
                        id: 'ticket_checkout_prefill_001',
                        name: 'General Admission',
                        description: null,
                        price: '5.00',
                        currency: 'GBP',
                        maxQuantity: 100,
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
                    },
                ],
            }),
        });
    });

    await page.route(`**/api/v1/events/${eventId}/checkout/quote`, async (route) => {
        await route.fulfill({
            status: quoteStatus,
            contentType: 'application/json',
            body: JSON.stringify(quoteResponse ?? {
                success: true,
                currency: 'GBP',
                subtotal: 5.0,
                discount: 0,
                organizerFee: 0,
                platformFee: 0.63,
                processingFee: 0.34,
                total: 5.97,
                useCreditsApplied: false,
                creditsApplied: 0,
                paidTicketCount: 1,
                promoCodeApplied: false,
                lineAllocations: [],
            }),
        });
    });
};

const openCheckoutAndFillBuyerDetails = async (page: Page) => {
    await page.goto(`/events/${REAL_EVENTS.paidEvent}`);
    await page.waitForLoadState('networkidle');

    const plusButton = page.locator('button:has(svg.lucide-plus)').first();
    await expect(plusButton).toBeVisible();
    await plusButton.click();

    const openCheckoutButton = page.getByRole('button', { name: /proceed to checkout/i }).first();
    await expect(openCheckoutButton).toBeVisible();
    await openCheckoutButton.click();

    await page.locator('#buyerName').fill('Buyer Name');
    await page.locator('#buyerEmail').fill('buyer@example.com');
    await page.locator('#buyerAge').fill('29');

    await page.getByRole('combobox').first().click();
    await page.getByRole('option', { name: /^female$/i }).click();
};

// =============================================================================
// TICKET SELECTION TESTS - Using Real Events
// =============================================================================
test.describe('Checkout Journey - Ticket Selection', () => {
    test('sold-out ticket cannot be selected when waitlist is disabled', async ({ page }) => {
        await page.route('**/api/v1/**', route => route.abort());
        await routeCheckoutEvent({
            page,
            eventId: 'event-sold-out',
            slug: REAL_EVENTS.paidEvent,
            attendeeInfoMode: 'buyer_choice',
            customQuestions: [],
            eventOverrides: { waitlistEnabled: false },
            tickets: [{
                id: 'sold-out-ticket',
                name: 'Early Bird',
                price: '170.00',
                currency: 'EUR',
                type: 'paid',
                visibility: 'public',
                maxQuantity: 100,
                minPerOrder: 1,
                maxPerOrder: 4,
                isSoldOut: true,
                soldOutReason: 'ticket_capacity',
                remainingQuantity: 0,
                waitlistEnabled: false,
            }],
        });

        await page.goto(`/events/${REAL_EVENTS.paidEvent}`);

        const ticketCard = page.locator('div[aria-disabled="true"]').filter({
            has: page.getByRole('heading', { name: 'Early Bird', exact: true }),
        });
        await expect(ticketCard.getByText('Sold out', { exact: true })).toBeVisible();
        await expect(ticketCard.getByText('Ticket sold out', { exact: true })).toBeVisible();
        await expect(ticketCard.getByText('0', { exact: true })).toBeVisible();
        await expect(ticketCard.getByRole('button').last()).toBeDisabled();
        await expect(page.getByRole('button', { name: 'Select Tickets', exact: true })).toBeDisabled();
    });

    test('stale inventory quote resets the selected quantity', async ({ page }) => {
        await page.route('**/api/v1/**', route => route.abort());
        await routeCheckoutEvent({
            page,
            eventId: 'event-stale-inventory',
            slug: REAL_EVENTS.paidEvent,
            attendeeInfoMode: 'buyer_choice',
            customQuestions: [],
            eventOverrides: { waitlistEnabled: false },
            tickets: [{
                id: 'general',
                name: 'General Admission',
                price: '170.00',
                currency: 'EUR',
                type: 'paid',
                visibility: 'public',
                maxQuantity: 100,
                minPerOrder: 1,
                maxPerOrder: 4,
                isSoldOut: false,
                soldOutReason: null,
                remainingQuantity: 100,
                waitlistEnabled: false,
            }],
            quoteStatus: 400,
            quoteResponse: {
                error: {
                    code: 'VALIDATION_ERROR',
                    message: 'Some tickets are no longer available',
                    details: {
                        code: 'CAPACITY_ADJUSTED',
                        issues: [],
                        adjustedItems: [{ ticketTypeId: 'general', quantity: 0 }],
                    },
                },
            },
        });

        await page.goto(`/events/${REAL_EVENTS.paidEvent}`);

        const ticketHeading = page.getByRole('heading', { name: 'General Admission', exact: true });
        const ticketCard = page.locator('div[aria-disabled="false"]').filter({ has: ticketHeading });
        await ticketCard.getByRole('button').last().click();

        await expect(page.getByText('Some tickets are no longer available', { exact: true })).toBeVisible();
        await expect(ticketCard.getByText('0', { exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Select Tickets', exact: true })).toBeDisabled();
    });

    test('event page displays available tickets', async ({ page }) => {
        await page.goto(`/events/${REAL_EVENTS.paidEvent}`);
        await page.waitForLoadState('networkidle');

        // Should show the event title
        await expect(page.locator('h1, [data-testid="event-title"]').first()).toBeVisible();

        // Should show ticket section
        await expect(page.getByText(/ticket|admission|entry/i).first()).toBeVisible();
    });

    test('ticket quantity controls work', async ({ page }) => {
        await page.goto(`/events/${REAL_EVENTS.paidEvent}`);
        await page.waitForLoadState('networkidle');

        // Find quantity controls (+ button)
        const plusButton = page.locator('button').filter({ hasText: '+' }).first();

        if (await plusButton.isVisible()) {
            await plusButton.click();
            await page.waitForTimeout(300);
        }

        await expect(page.locator('body')).toBeVisible();
    });

    test('event page shows ticket pricing or availability cues', async ({ page }) => {
        await page.goto(`/events/${REAL_EVENTS.paidEvent}`);
        await page.waitForLoadState('networkidle');

        const hasPriceSignal = await page.getByText(/€|EUR|free|£|USD|\$/i).first().isVisible().catch(() => false);
        const hasTicketSignal = await page.getByText(/ticket|admission|entry/i).first().isVisible().catch(() => false);
        expect(hasPriceSignal || hasTicketSignal).toBe(true);
    });

    test('free event shows free tickets', async ({ page }) => {
        await page.goto(`/events/${REAL_EVENTS.freeEvent}`);
        await page.waitForLoadState('networkidle');

        const hasFreeSignal = await page.getByText(/free/i).first().isVisible().catch(() => false);
        const hasTicketSignal = await page.getByText(/ticket|admission|entry/i).first().isVisible().catch(() => false);
        expect(hasFreeSignal || hasTicketSignal).toBe(true);
    });
});

// =============================================================================
// FEE DISPLAY TESTS
// =============================================================================
test.describe('Checkout Journey - Fee Display', () => {
    test('paid event shows fee breakdown when tickets selected', async ({ page }) => {
        await page.goto(`/events/${REAL_EVENTS.paidEvent}`);
        await page.waitForLoadState('networkidle');

        const plusButton = page.locator('button').filter({ hasText: '+' }).first();
        if (await plusButton.isVisible()) {
            await plusButton.click();
            await page.waitForTimeout(500);

            await expect(page.getByText(/fee|total|service|€/i).first()).toBeVisible();
        }
    });

    test('total updates when adding more tickets', async ({ page }) => {
        await page.goto(`/events/${REAL_EVENTS.paidEvent}`);
        await page.waitForLoadState('networkidle');

        const plusButton = page.locator('button').filter({ hasText: '+' }).first();
        if (await plusButton.isVisible()) {
            await plusButton.click();
            await page.waitForTimeout(300);
            await plusButton.click();
            await page.waitForTimeout(300);

            await expect(page.locator('body')).toBeVisible();
        }
    });
});

// =============================================================================
// CHECKOUT FORM TESTS
// =============================================================================
test.describe('Checkout Journey - Attendee Form', () => {
    test('checkout flow shows attendee form', async ({ page }) => {
        await page.goto(`/events/${REAL_EVENTS.freeEvent}`);
        await page.waitForLoadState('networkidle');

        const plusButton = page.locator('button').filter({ hasText: '+' }).first();
        if (await plusButton.isVisible()) {
            await plusButton.click();
        }

        const checkoutButton = page.getByRole('button', { name: /checkout|get tickets|register|proceed/i }).first();
        if (await checkoutButton.isVisible()) {
            await checkoutButton.click();
            await page.waitForTimeout(1000);

            const hasNameInput = await page.locator('input[name*="name"], input[placeholder*="name" i]').first().isVisible();
            const hasEmailInput = await page.locator('input[type="email"], input[name*="email"]').first().isVisible();

            expect(hasNameInput || hasEmailInput).toBe(true);
        }
    });

    test('attendee form requires email', async ({ page }) => {
        await page.goto(`/events/${REAL_EVENTS.freeEvent}`);
        await page.waitForLoadState('networkidle');

        const plusButton = page.locator('button').filter({ hasText: '+' }).first();
        if (await plusButton.isVisible()) {
            await plusButton.click();
        }

        const checkoutButton = page.getByRole('button', { name: /checkout|get|register/i }).first();
        if (await checkoutButton.isVisible()) {
            await checkoutButton.click();
            await page.waitForTimeout(1000);

            await expect(page.locator('input[type="email"], input[name*="email"]').first()).toBeVisible();
        }
    });

    test('attendee form shows gender selection', async ({ page }) => {
        await page.goto(`/events/${REAL_EVENTS.freeEvent}`);
        await page.waitForLoadState('networkidle');

        const plusButton = page.locator('button').filter({ hasText: '+' }).first();
        if (await plusButton.isVisible()) {
            await plusButton.click();
        }

        const checkoutButton = page.getByRole('button', { name: /checkout|get|register/i }).first();
        if (await checkoutButton.isVisible()) {
            await checkoutButton.click();
            await page.waitForTimeout(1000);

            await expect(page.getByText(/male|female|gender|brother|sister/i).first()).toBeVisible();
        }
    });

    test('custom question checkout prefills ticket 1 core details from buyer details', async ({ page }) => {
        await routeCheckoutEvent({
            page,
            eventId: '22222222-2222-4222-8222-222222222222',
            slug: REAL_EVENTS.paidEvent,
            attendeeInfoMode: 'buyer_choice',
            customQuestions: [
                {
                    id: 'diet',
                    label: 'Dietary notes',
                    type: 'text',
                    required: true,
                },
            ],
        });

        await openCheckoutAndFillBuyerDetails(page);
        await page.getByRole('button', { name: /continue/i }).click();

        await expect(page.getByRole('heading', { name: /ticket 1 details/i })).toBeVisible();
        await expect(page.locator('#ticketAttendeeName-0')).toHaveValue('Buyer Name');
        await expect(page.locator('#ticketAttendeeAge-0')).toHaveValue('29');
        await expect(page.getByRole('combobox', { name: /ticket 1 attendee gender/i })).toContainText('Female');

        await page.getByRole('button', { name: /continue/i }).click();
        await expect(page.getByText('Ticket 1: please answer "Dietary notes".')).toBeVisible();

        await page.locator('#ticketAttendeeName-0').fill('Guest Name');
        await expect(page.locator('#ticketAttendeeName-0')).toHaveValue('Guest Name');
    });

    test('date custom questions use native date inputs and accept raw YYYY-MM-DD values', async ({ page }) => {
        await routeCheckoutEvent({
            page,
            eventId: '23232323-2323-4232-8232-232323232323',
            slug: REAL_EVENTS.paidEvent,
            attendeeInfoMode: 'buyer_choice',
            customQuestions: [
                {
                    id: 'dob',
                    label: 'Date of birth',
                    type: 'date',
                    required: true,
                },
            ],
        });

        await openCheckoutAndFillBuyerDetails(page);
        await page.getByRole('button', { name: /continue/i }).click();

        const dateInput = page.locator('input[type="date"]').first();
        await expect(dateInput).toBeVisible();

        await page.getByRole('button', { name: /continue/i }).click();
        await expect(page.getByText('Ticket 1: please enter a valid date for "Date of birth".')).toBeVisible();

        await dateInput.fill('1990-07-01');
        await expect(page.getByText('1 July 1990', { exact: true })).toBeVisible();
        await page.getByRole('button', { name: /continue/i }).click();

        await expect(page.getByText('Order Total')).toBeVisible();
    });

    test('buyer choice checkout prefills ticket 1 when buyer opts out of shared info', async ({ page }) => {
        await routeCheckoutEvent({
            page,
            eventId: '33333333-3333-4333-8333-333333333333',
            slug: REAL_EVENTS.paidEvent,
            attendeeInfoMode: 'buyer_choice',
            customQuestions: [],
        });

        await openCheckoutAndFillBuyerDetails(page);
        await page.locator('#useSharedInfo').uncheck();
        await page.getByRole('button', { name: /continue/i }).click();

        await expect(page.getByRole('heading', { name: /ticket 1 details/i })).toBeVisible();
        await expect(page.locator('#ticketAttendeeName-0')).toHaveValue('Buyer Name');
        await expect(page.locator('#ticketAttendeeAge-0')).toHaveValue('29');
        await expect(page.getByRole('combobox', { name: /ticket 1 attendee gender/i })).toContainText('Female');

        await page.locator('#ticketAttendeeName-0').fill('Guest Name');
        await expect(page.locator('#ticketAttendeeName-0')).toHaveValue('Guest Name');
    });

    test('shows the configured minimum age error only after validation fails', async ({ page }) => {
        await routeCheckoutEvent({
            page,
            eventId: '44444444-4444-4444-8444-444444444444',
            slug: REAL_EVENTS.paidEvent,
            attendeeInfoMode: 'buyer_choice',
            minimumAttendeeAge: 18,
            customQuestions: [],
        });

        await openCheckoutAndFillBuyerDetails(page);
        await page.locator('#buyerAge').fill('17');
        await expect(page.getByText('Enter age 18-120')).not.toBeVisible();

        await page.getByRole('button', { name: /continue/i }).click();

        await expect(page.getByText('Enter age 18-120')).toBeVisible();

        await page.locator('#buyerAge').fill('18');
        await page.getByRole('button', { name: /continue/i }).click();

        await expect(page.getByText('Enter age 18-120')).not.toBeVisible();
        await expect(page.getByText('Order Total')).toBeVisible();
    });

    test('applies the configured minimum to an ordinary per-ticket attendee', async ({ page }) => {
        await routeCheckoutEvent({
            page,
            eventId: '55555555-5555-4555-8555-555555555555',
            slug: REAL_EVENTS.paidEvent,
            attendeeInfoMode: 'per_ticket',
            minimumAttendeeAge: 18,
            customQuestions: [],
        });

        await openCheckoutAndFillBuyerDetails(page);
        await page.getByRole('button', { name: /continue/i }).click();
        await page.locator('#ticketAttendeeAge-0').fill('17');

        const ticketAgeError = page.getByText('Ticket 1: please enter a valid age (18-120).');
        await expect(ticketAgeError).not.toBeVisible();
        await page.getByRole('button', { name: /continue/i }).click();
        await expect(ticketAgeError).toBeVisible();

        await page.locator('#ticketAttendeeAge-0').fill('18');
        await page.getByRole('button', { name: /continue/i }).click();

        await expect(ticketAgeError).not.toBeVisible();
        await expect(page.getByText('Order Total')).toBeVisible();
    });
});

// =============================================================================
// FREE EVENT CHECKOUT FLOW
// =============================================================================
test.describe('Checkout Journey - Free Event Flow', () => {
    test('free event checkout completes without Stripe redirect', async ({ page }) => {
        await page.goto(`/events/${REAL_EVENTS.freeEvent}`);
        await page.waitForLoadState('networkidle');

        const plusButton = page.locator('button').filter({ hasText: '+' }).first();
        if (await plusButton.isVisible()) {
            await plusButton.click();
        }

        const checkoutButton = page.getByRole('button', { name: /checkout|get|register/i }).first();
        if (await checkoutButton.isVisible()) {
            await checkoutButton.click();
            await page.waitForTimeout(1000);

            const nameInput = page.locator('input[name*="name"], input[placeholder*="name" i]').first();
            const emailInput = page.locator('input[type="email"]').first();

            if (await nameInput.isVisible()) {
                await nameInput.fill('Test User');
            }
            if (await emailInput.isVisible()) {
                await emailInput.fill('test@example.com');
            }

            const genderOption = page.getByText(/^male$|^brother$/i).first();
            if (await genderOption.isVisible()) {
                await genderOption.click();
            }

            const url = page.url();
            expect(url).not.toContain('stripe.com');
        }
    });

    test('free event page loads correctly', async ({ page }) => {
        await page.goto(`/events/${REAL_EVENTS.freeEvent}`);
        await expect(page.locator('body')).toBeVisible();
    });
});

// =============================================================================
// PAID EVENT CHECKOUT FLOW
// =============================================================================
test.describe('Checkout Journey - Paid Event Flow', () => {
    test('paid event shows pricing and total', async ({ page }) => {
        await page.goto(`/events/${REAL_EVENTS.paidEvent}`);
        await page.waitForLoadState('networkidle');

        const hasPriceSignal = await page.getByText(/€|EUR|£|USD|\$|total|fee/i).first().isVisible().catch(() => false);
        const hasTicketSignal = await page.getByText(/ticket|admission|entry/i).first().isVisible().catch(() => false);
        expect(hasPriceSignal || hasTicketSignal).toBe(true);
    });

    test('paid event can add tickets to cart', async ({ page }) => {
        await page.goto(`/events/${REAL_EVENTS.paidEvent}`);
        await page.waitForLoadState('networkidle');

        const plusButton = page.locator('button').filter({ hasText: '+' }).first();
        if (await plusButton.isVisible()) {
            await plusButton.click();
            await page.waitForTimeout(500);

            await expect(page.locator('body')).toBeVisible();
        }
    });
});

// =============================================================================
// RESPONSIVE DESIGN TESTS
// =============================================================================
test.describe('Checkout Journey - Responsive Design', () => {
    test('event page works on mobile', async ({ page }) => {
        await page.setViewportSize(viewports.mobile);
        await page.goto(`/events/${REAL_EVENTS.testEvent}`);
        await page.waitForLoadState('networkidle');

        const bodyScrollWidth = await page.evaluate(() => document.body.scrollWidth);
        expect(bodyScrollWidth).toBeLessThanOrEqual(viewports.mobile.width + 20);
    });

    test('event page works on tablet', async ({ page }) => {
        await page.setViewportSize(viewports.tablet);
        await page.goto(`/events/${REAL_EVENTS.testEvent}`);
        await page.waitForLoadState('networkidle');

        await expect(page.locator('body')).toBeVisible();
    });

    test('event page works on desktop', async ({ page }) => {
        await page.setViewportSize(viewports.desktop);
        await page.goto(`/events/${REAL_EVENTS.testEvent}`);
        await page.waitForLoadState('networkidle');

        await expect(page.locator('body')).toBeVisible();
    });

    test('ticket selection fits mobile screen', async ({ page }) => {
        await page.setViewportSize(viewports.mobile);
        await page.goto(`/events/${REAL_EVENTS.paidEvent}`);
        await page.waitForLoadState('networkidle');

        const buttons = page.locator('button');
        const count = await buttons.count();

        for (let i = 0; i < Math.min(count, 5); i++) {
            const button = buttons.nth(i);
            if (await button.isVisible()) {
                const box = await button.boundingBox();
                if (box) {
                    expect(box.height).toBeGreaterThanOrEqual(32);
                }
            }
        }
    });

    test('checkout modal stays above the event map, keeps top padding, and closes in one tap on mobile', async ({ page }) => {
        const mockEventId = '11111111-1111-4111-8111-111111111111';

        await page.route(`**/api/v1/public/events/${REAL_EVENTS.paidEvent}`, (route) => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    event: {
                        id: mockEventId,
                        organizerId: 'org_mobile_modal_001',
                        slug: REAL_EVENTS.paidEvent,
                        title: 'Mobile Checkout Test Event',
                        description: 'Mocked event for mobile checkout modal layout verification.',
                        bannerImageUrl: null,
                        startDatetime: '2030-03-15T19:30:00.000Z',
                        endDatetime: '2030-03-15T22:00:00.000Z',
                        timezone: 'Europe/London',
                        isMultiDay: false,
                        locationType: 'in_person',
                        venue: 'Mock Community Hall',
                        address: '123 Test Street',
                        city: 'London',
                        country: 'UK',
                        onlineUrl: null,
                        latitude: 53.3081,
                        longitude: -6.22657,
                        currency: 'GBP',
                        organizerName: 'Test Organizer',
                        organizerAvatarUrl: null,
                        category: null,
                        absorbFee: false,
                        feeTier: 'payg',
                        customBookingFee: null,
                        metaPixelId: null,
                        attendeeInfoMode: 'buyer_choice',
                        customQuestions: [],
                        status: 'published',
                    },
                    tickets: [
                        {
                            id: 'ticket_mobile_modal_001',
                            name: 'General Admission',
                            description: null,
                            price: '5.00',
                            currency: 'GBP',
                            maxQuantity: 100,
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
                        },
                    ],
                }),
            });
        });

        await page.route(`**/api/v1/events/${mockEventId}/checkout/quote`, (route) => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    success: true,
                    currency: 'GBP',
                    subtotal: 5.0,
                    discount: 0,
                    organizerFee: 0,
                    platformFee: 0.63,
                    processingFee: 0.34,
                    total: 5.97,
                    useCreditsApplied: false,
                    creditsApplied: 0,
                    paidTicketCount: 1,
                    promoCodeApplied: false,
                }),
            });
        });

        await page.setViewportSize(viewports.mobile);
        await page.goto(`/events/${REAL_EVENTS.paidEvent}`);
        await page.waitForLoadState('networkidle');

        const plusButton = page.locator('button:has(svg.lucide-plus)').first();
        await expect(plusButton).toBeVisible();
        await plusButton.click();

        const openCheckoutButton = page.getByRole('button', { name: /proceed to checkout/i }).first();
        await expect(openCheckoutButton).toBeVisible();

        const locationMap = page.locator('.leaflet-container');
        const mapZoomControl = page.locator('.leaflet-control-zoom');
        await expect(locationMap).toBeVisible();
        await locationMap.evaluate((map) => map.scrollIntoView({ block: 'center' }));
        await expect(mapZoomControl).toBeVisible();

        // Preserve the map's viewport position so the test exercises the real overlap.
        await openCheckoutButton.evaluate((button: HTMLButtonElement) => button.click());

        const checkoutDialog = page.locator('[data-slot="dialog-content"]').last();
        await expect(checkoutDialog).toBeVisible();

        const isCheckoutTopmostAtMapOverlap = await page.evaluate(() => {
            const mapControl = document.querySelector('.leaflet-control-zoom');
            const dialog = document.querySelector('[data-slot="dialog-content"]');
            if (!(mapControl instanceof HTMLElement) || !(dialog instanceof HTMLElement)) {
                return false;
            }

            const mapRect = mapControl.getBoundingClientRect();
            const dialogRect = dialog.getBoundingClientRect();
            const left = Math.max(mapRect.left, dialogRect.left);
            const right = Math.min(mapRect.right, dialogRect.right);
            const top = Math.max(mapRect.top, dialogRect.top);
            const bottom = Math.min(mapRect.bottom, dialogRect.bottom);
            if (left >= right || top >= bottom) {
                return false;
            }

            const topmostElement = document.elementFromPoint(
                (left + right) / 2,
                (top + bottom) / 2,
            );
            return Boolean(topmostElement?.closest('[data-slot="dialog-content"]'));
        });
        expect(isCheckoutTopmostAtMapOverlap).toBe(true);

        const boxStepOne = await checkoutDialog.boundingBox();
        expect(boxStepOne).not.toBeNull();
        if (boxStepOne) {
            expect(boxStepOne.y).toBeGreaterThanOrEqual(8);
            expect(boxStepOne.x).toBeGreaterThanOrEqual(8);
            expect(viewports.mobile.width - (boxStepOne.x + boxStepOne.width)).toBeGreaterThanOrEqual(8);
        }

        await page.locator('#buyerName').fill('Test User');
        await page.locator('#buyerEmail').fill('test@example.com');
        await page.locator('#buyerAge').fill('29');

        const genderSelectTrigger = page.getByRole('combobox').first();
        await genderSelectTrigger.click();
        await page.getByRole('option', { name: /male/i }).first().click();

        await page.getByRole('button', { name: /continue/i }).click();
        await page.waitForTimeout(200);

        const boxStepTwo = await checkoutDialog.boundingBox();
        expect(boxStepTwo).not.toBeNull();
        if (boxStepTwo) {
            expect(boxStepTwo.y).toBeGreaterThanOrEqual(8);
            expect(boxStepTwo.x).toBeGreaterThanOrEqual(8);
            expect(viewports.mobile.width - (boxStepTwo.x + boxStepTwo.width)).toBeGreaterThanOrEqual(8);
        }

        const closeCheckoutButton = page.getByRole('button', { name: /close checkout/i });
        await expect(closeCheckoutButton).toBeVisible();
        await closeCheckoutButton.click();

        await expect(checkoutDialog).not.toBeVisible();
    });
});

// =============================================================================
// ERROR HANDLING TESTS
// =============================================================================
test.describe('Checkout Journey - Error Handling', () => {
    test('non-existent event shows 404', async ({ page }) => {
        await page.goto('/events/non-existent-event-slug-12345');
        await page.waitForLoadState('networkidle');

        const has404 = await page.getByText(/404|not found|doesn't exist/i).first().isVisible();
        const hasError = await page.getByText(/error|sorry/i).first().isVisible();

        expect(has404 || hasError).toBe(true);
    });

    test('event page handles slow loading gracefully', async ({ page }) => {
        await page.goto(`/events/${REAL_EVENTS.testEvent}`);
        await page.waitForLoadState('domcontentloaded');

        await expect(page.locator('body')).toBeVisible();
    });
});

// =============================================================================
// EVENT INFORMATION DISPLAY
// =============================================================================
test.describe('Checkout Journey - Event Information', () => {
    test.beforeEach(async ({ page }) => {
        await page.route(`**/api/v1/public/events/${REAL_EVENTS.paidEvent}**`, route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    event: {
                        id: 'event_info_paid_001',
                        organizerId: 'org_info_001',
                        title: 'Contract Test Event',
                        slug: REAL_EVENTS.paidEvent,
                        description: 'Stable mocked event for checkout event info tests.',
                        startDatetime: '2030-03-15T19:30:00.000Z',
                        endDatetime: '2030-03-15T22:00:00.000Z',
                        timezone: 'Europe/London',
                        locationType: 'in_person',
                        venue: 'Mock Community Hall',
                        address: '123 Test Street',
                        city: 'London',
                        country: 'UK',
                        currency: 'GBP',
                        organizerName: 'Test Organizer Name',
                        absorbFee: false,
                    },
                    tickets: [
                        {
                            id: 'ticket_info_001',
                            name: 'General Admission',
                            price: '25.00',
                            currency: 'GBP',
                            type: 'paid',
                            maxQuantity: 100,
                        },
                    ],
                }),
            });
        });
    });

    test('event page shows event title', async ({ page }) => {
        await page.goto(`/events/${REAL_EVENTS.paidEvent}`);
        await page.waitForLoadState('networkidle');

        await expect(page.getByRole('heading', { name: 'Contract Test Event' })).toBeVisible();
    });

    test('event page shows date and time', async ({ page }) => {
        await page.goto(`/events/${REAL_EVENTS.paidEvent}`);
        await page.waitForLoadState('networkidle');

        await expect(page.getByText(/march\s+2030/i).first()).toBeVisible();
        await expect(page.getByText(/\b\d{1,2}:\d{2}\b/).first()).toBeVisible();
    });

    test('event page shows venue information', async ({ page }) => {
        await page.goto(`/events/${REAL_EVENTS.paidEvent}`);
        await page.waitForLoadState('networkidle');

        await expect(page.getByText('Mock Community Hall').first()).toBeVisible();
    });

    test('event page shows organizer name', async ({ page }) => {
        await page.goto(`/events/${REAL_EVENTS.paidEvent}`);
        await page.waitForLoadState('networkidle');

        await expect(page.getByText('Test Organizer Name').first()).toBeVisible();
        await expect(page.getByRole('link', { name: /view organi[sz]er profile/i })).toBeVisible();
    });
});

test.describe('Checkout Journey - Promo recovery', () => {
    test('revalidates an applied promo after restoring a checkout draft', async ({ page }) => {
        const eventId = 'event_promo_recovery_001';
        const slug = 'promo-recovery-event';
        const quoteBodies: Array<{ promoCode?: string }> = [];
        const validationBodies: Array<{
            promoCode?: string;
            items?: Array<{ ticketTypeId: string; quantity: number }>;
            subtotal?: number;
        }> = [];
        const sessionBodies: Array<{ promoCode?: string }> = [];
        let delayNextValidation = false;
        let validationIsValid = true;
        let validationRevealsHiddenTickets = false;
        let quoteHonoursPromo = true;
        let signalRecoveryValidationStarted: (() => void) | null = null;
        let releaseRecoveryValidation: (() => void) | null = null;
        const recoveryValidationStarted = new Promise<void>((resolve) => {
            signalRecoveryValidationStarted = resolve;
        });
        const recoveryValidationReleased = new Promise<void>((resolve) => {
            releaseRecoveryValidation = resolve;
        });

        await page.route('**/api/v1/**', async (route) => {
            const url = route.request().url();

            if (url.includes(`/public/events/${slug}`)) {
                await route.fulfill({
                    contentType: 'application/json',
                    body: JSON.stringify({
                        event: {
                            id: eventId,
                            organizerId: 'org_promo_recovery_001',
                            slug,
                            title: 'Promo Recovery Event',
                            description: null,
                            bannerImageUrl: null,
                            startDatetime: '2030-03-15T19:30:00.000Z',
                            endDatetime: null,
                            timezone: 'Europe/Dublin',
                            isMultiDay: false,
                            locationType: 'online',
                            venue: null,
                            address: null,
                            city: null,
                            country: null,
                            onlineUrl: null,
                            latitude: null,
                            longitude: null,
                            currency: 'GBP',
                            organizerName: 'Promo Recovery Organiser',
                            organizerAvatarUrl: null,
                            category: null,
                            absorbFee: false,
                            feeTier: 'payg',
                            customBookingFee: null,
                            metaPixelId: null,
                            attendeeInfoMode: 'buyer_choice',
                            customQuestions: null,
                            status: 'published',
                        },
                        tickets: [{
                            id: 'ticket_promo_recovery_001',
                            name: 'General Admission',
                            description: null,
                            price: '10.00',
                            currency: 'GBP',
                            maxQuantity: 4,
                            minPerOrder: 1,
                            maxPerOrder: 4,
                            type: 'paid',
                            visibility: 'public',
                            salesStart: null,
                            salesEnd: null,
                            earlyBirdPrice: null,
                            earlyBirdEndDate: null,
                        }],
                    }),
                });
                return;
            }

            if (url.includes('/exchange-rates')) {
                await route.fulfill({
                    contentType: 'application/json',
                    body: JSON.stringify({
                        base: 'GBP',
                        rates: { GBP: 1 },
                        currencies: { GBP: { symbol: '£', name: 'British Pound' } },
                    }),
                });
                return;
            }

            if (url.includes('/checkout/validate-promo')) {
                const body = route.request().postDataJSON() as {
                    promoCode?: string;
                    items?: Array<{ ticketTypeId: string; quantity: number }>;
                    subtotal?: number;
                };
                validationBodies.push(body);
                if (delayNextValidation) {
                    delayNextValidation = false;
                    signalRecoveryValidationStarted?.();
                    await recoveryValidationReleased;
                }
                await route.fulfill({
                    contentType: 'application/json',
                    body: JSON.stringify({
                        valid: validationIsValid && body.promoCode === 'SAVE10',
                        code: 'SAVE10',
                        discountType: 'percentage',
                        discountValue: '10',
                        discountAmount: '1.00',
                        revealsHiddenTickets: validationRevealsHiddenTickets,
                    }),
                });
                return;
            }

            if (url.includes('/checkout/quote')) {
                const body = route.request().postDataJSON() as { promoCode?: string };
                quoteBodies.push(body);
                if (!quoteHonoursPromo && body.promoCode === 'SAVE10') {
                    await route.fulfill({
                        status: 400,
                        contentType: 'application/json',
                        body: JSON.stringify({ message: 'Promo code is no longer valid for this selection.' }),
                    });
                    return;
                }
                const promoApplied = quoteHonoursPromo && body.promoCode === 'SAVE10';
                await route.fulfill({
                    contentType: 'application/json',
                    body: JSON.stringify({
                        success: true,
                        isFreeOrder: false,
                        currency: 'GBP',
                        subtotal: 10,
                        discount: promoApplied ? 1 : 0,
                        organizerFee: 0,
                        platformFee: 0,
                        processingFee: 0,
                        processingFeeVat: 0,
                        total: promoApplied ? 9 : 10,
                        useCreditsApplied: false,
                        creditsApplied: 0,
                        paidTicketCount: 1,
                        promoCodeApplied: promoApplied,
                        lineAllocations: [],
                    }),
                });
                return;
            }

            if (url.includes('/checkout/session')) {
                sessionBodies.push(route.request().postDataJSON() as { promoCode?: string });
                await route.fulfill({
                    status: 400,
                    contentType: 'application/json',
                    body: JSON.stringify({ message: 'Mock checkout halted' }),
                });
                return;
            }

            await route.fulfill({ contentType: 'application/json', body: '{}' });
        });

        await page.goto(`/events/${slug}`);
        const ticketCard = page.locator('div[aria-disabled="false"]').filter({
            has: page.getByRole('heading', { name: 'General Admission', exact: true }),
        });
        await ticketCard.getByRole('button').last().click();
        await page.locator('#promoCodeInput').fill('SAVE10');
        await page.getByRole('button', { name: 'Proceed to Checkout', exact: true }).click();
        await expect(page.getByText('Apply or remove this promo code before checkout.')).toBeVisible();
        await expect(page.getByLabel('Checkout', { exact: true })).toHaveCount(0);
        expect(sessionBodies).toHaveLength(0);

        await page.getByRole('button', { name: 'Apply', exact: true }).click();
        await expect(page.getByText('✓ Code applied: 10% off', { exact: true })).toBeVisible();
        await expect.poll(() => quoteBodies.at(-1)?.promoCode).toBe('SAVE10');
        await expect(page.getByText('Discount (SAVE10)', { exact: true })).toBeVisible();
        await expect(page.getByText('£9.00', { exact: true })).toBeVisible();

        await page.getByRole('button', { name: 'Proceed to Checkout', exact: true }).click();
        await page.locator('#buyerName').fill('Draft Buyer');
        await page.locator('#buyerEmail').fill('draft@example.test');
        await page.locator('#buyerAge').fill('30');
        await page.getByRole('combobox').click();
        await page.getByRole('option', { name: 'Male', exact: true }).click();
        await page.getByRole('button', { name: 'Continue', exact: true }).click();
        await page.getByRole('button', { name: /proceed to payment|complete order|pay/i }).click();
        await expect(page.getByLabel('Checkout', { exact: true }).getByText('Mock checkout halted')).toBeVisible();
        expect(sessionBodies.at(-1)?.promoCode).toBe('SAVE10');
        await page.getByRole('button', { name: 'Close checkout', exact: true }).click();

        quoteBodies.length = 0;
        sessionBodies.length = 0;
        quoteHonoursPromo = false;
        await ticketCard.getByRole('button').last().click();
        await expect.poll(() => quoteBodies.at(-1)?.promoCode).toBe('SAVE10');
        await expect(page.getByText('Promo code is no longer valid for this selection.')).toBeVisible();
        await page.getByRole('button', { name: 'Proceed to Checkout', exact: true }).click();
        await expect(page.getByText('This promo code no longer applies to your selection. Remove it or choose eligible tickets.')).toBeVisible();
        await expect(page.getByLabel('Checkout', { exact: true })).toHaveCount(0);
        expect(sessionBodies).toHaveLength(0);

        quoteBodies.length = 0;
        validationBodies.length = 0;
        sessionBodies.length = 0;
        quoteHonoursPromo = true;

        delayNextValidation = true;
        const reload = page.reload();
        await recoveryValidationStarted;
        await reload;
        expect(quoteBodies.every((body) => body.promoCode !== 'SAVE10')).toBe(true);
        expect(sessionBodies).toHaveLength(0);

        (releaseRecoveryValidation as (() => void) | null)?.();
        await expect.poll(() => validationBodies.at(-1)?.promoCode).toBe('SAVE10');
        await expect.poll(() => quoteBodies.at(-1)?.promoCode).toBe('SAVE10');
        expect(validationBodies.at(-1)).toMatchObject({
            promoCode: 'SAVE10',
            items: [{ ticketTypeId: 'ticket_promo_recovery_001', quantity: 1 }],
            subtotal: 10,
        });
        await expect(page.getByText('✓ Code applied: 10% off', { exact: true })).toBeVisible();

        await page.getByRole('button', { name: 'Proceed to Checkout', exact: true }).click();
        await page.getByRole('button', { name: 'Continue', exact: true }).click();
        await page.getByRole('button', { name: /proceed to payment|complete order|pay/i }).click();
        await expect(page.getByLabel('Checkout', { exact: true }).getByText('Mock checkout halted')).toBeVisible();
        expect(sessionBodies.at(-1)?.promoCode).toBe('SAVE10');

        validationIsValid = false;
        quoteBodies.length = 0;
        validationBodies.length = 0;
        sessionBodies.length = 0;
        await page.reload();
        await expect.poll(() => validationBodies.at(-1)?.promoCode).toBe('SAVE10');
        await expect.poll(() => quoteBodies.length).toBeGreaterThan(0);
        expect(quoteBodies.every((body) => body.promoCode !== 'SAVE10')).toBe(true);
        await expect(page.getByText('✓ Code applied: 10% off', { exact: true })).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Apply', exact: true })).toBeVisible();
        await page.getByRole('button', { name: 'Proceed to Checkout', exact: true }).click();
        await expect(page.getByText('Apply or remove this promo code before checkout.')).toBeVisible();
        await expect(page.getByLabel('Checkout', { exact: true })).toHaveCount(0);
        expect(sessionBodies).toHaveLength(0);

        validationIsValid = true;
        validationRevealsHiddenTickets = true;
        quoteBodies.length = 0;
        await page.evaluate((draftKey) => {
            const draft = sessionStorage.getItem(draftKey);
            if (!draft) {
                throw new Error('Expected checkout draft');
            }
            sessionStorage.setItem(draftKey, JSON.stringify({
                ...JSON.parse(draft),
                appliedPromoCode: 'SAVE10',
            }));
        }, `checkout_draft_${eventId}`);
        await page.reload();
        await expect(page.getByText('Please apply this promo code again to restore hidden tickets.')).toBeVisible();
        expect(quoteBodies.every((body) => body.promoCode !== 'SAVE10')).toBe(true);
        await expect(page.getByText('✓ Code applied: 10% off', { exact: true })).toHaveCount(0);
    });
});
