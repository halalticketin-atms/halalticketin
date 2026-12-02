import { expect, test, type Page } from '@playwright/test';
import type { PublicEventData } from '../src/lib/public-event-server';

const slug = process.env.PLAYWRIGHT_PUBLIC_EVENT_SLUG;
const fixtureApi = process.env.PLAYWRIGHT_PUBLIC_EVENT_API_URL ?? 'http://127.0.0.1:3001';
test.skip(!slug, 'Set PLAYWRIGHT_PUBLIC_EVENT_SLUG to an event served by the local GET-only fixture.');

let initialData: PublicEventData;
test.beforeAll(async ({ request }) => {
    if (!slug) return;
    const response = await request.get(`${fixtureApi}/api/v1/public/events/${encodeURIComponent(slug)}`);
    expect(response.ok()).toBe(true);
    initialData = await response.json();
});

async function isolateBrowserApi(page: Page) {
    await page.route('**/api/v1/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
    await page.route('**/api/v1/exchange-rates', route => route.fulfill({ status: 503, body: '{}' }));
}

test('published embed tickets and appearance are visible without JavaScript', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, baseURL, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    try {
        await isolateBrowserApi(page);
        const response = await page.goto(`/embed/checkout/${slug}?theme=dark&accent=%23ffcc00&font=serif&radius=0`);
        const html = await response!.text();
        expect(html).toContain(initialData.event.title!);
        expect(html).toContain(initialData.tickets[0].name);
        expect(html).not.toContain('Loading tickets');
        await expect(page.getByRole('heading', { name: initialData.event.title!, exact: true })).toBeVisible();
        await expect(page.getByText(initialData.tickets[0].name, { exact: true }).first()).toBeVisible();
        await expect(page.locator('main')).toHaveCSS('padding-top', '0px');
        await expect(page.getByTestId('embed-checkout-shell')).toHaveCSS('--primary', '#ffcc00');
        await expect(page.getByTestId('embed-checkout-shell')).toHaveCSS('--radius', '0px');
        await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(10, 18, 36)');
        const logo = page.locator('footer img');
        await expect(logo).toHaveAttribute('width', '1186');
        await expect(logo).toHaveAttribute('height', '448');
        const box = await logo.boundingBox();
        expect(box!.height).toBe(20);
        expect(Math.abs(box!.width - 20 * 1186 / 448)).toBeLessThan(1);
        await expect(page.getByRole('link', { name: 'Open event page' })).toHaveAttribute('target', '_top');
        await page.screenshot({ path: `output/playwright/embed-initial-nojs-${test.info().project.name}.png`, fullPage: true });
    } finally {
        await context.close();
    }
});

test('initial embed keeps its geometry and gates controls until current availability arrives', async ({ page }) => {
    await isolateBrowserApi(page);
    await page.setViewportSize({ width: 390, height: 844 });
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route(`**/api/v1/public/events/${slug}`, async route => {
        await gate;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(initialData) });
    });
    await page.goto(`/embed/checkout/${slug}?theme=dark&font=serif&radius=0`);
    const shell = page.getByTestId('embed-checkout-shell');
    await expect(page.getByText(initialData.tickets[0].name, { exact: true }).first()).toBeVisible();
    await expect(shell.locator('div[inert]')).toHaveCount(1);
    await expect(page.locator('main')).toHaveCSS('padding-top', '0px');
    await expect(page.getByText('Loading tickets...', { exact: true })).toHaveCount(0);
    const before = await shell.boundingBox();
    release();
    await expect(shell.locator('div[inert]')).toHaveCount(0);
    const after = await shell.boundingBox();
    expect(Math.abs(after!.y - before!.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(after!.height - before!.height)).toBeLessThanOrEqual(1);
    await expect(page.getByRole('link', { name: 'Open event page' })).toHaveAttribute('href', `/events/${encodeURIComponent(initialData.event.slug!)}`);
});

test('tracking consent survives event hydration and embed withdrawal updates the hosted tab', async ({ page, context }) => {
    test.skip(!initialData.event.tracking?.googleAnalyticsMeasurementId && !initialData.event.metaPixelId, 'This check requires an SSR fixture with a configured tracking destination.');
    await context.route(/https:\/\/(www\.googletagmanager\.com|connect\.facebook\.net|analytics\.tiktok\.com)\//, route => route.fulfill({ contentType: 'application/javascript', body: '' }));
    const preparePage = async (target: Page) => {
        await isolateBrowserApi(target);
        await target.route(`**/api/v1/public/events/${slug}`, route => route.fulfill({ json: initialData }));
    };

    await preparePage(page);
    const response = await page.goto(`/events/${slug}`);
    expect(await response!.text()).toContain(initialData.event.title!);
    await expect(page.getByRole('button', { name: 'Accept all' })).toBeVisible();

    const embed = await context.newPage();
    try {
        await preparePage(embed);
        await embed.setViewportSize({ width: 375, height: 640 });
        await embed.goto(`/embed/checkout/${slug}`);
        await expect(embed.getByRole('button', { name: 'Reject optional' })).toBeVisible();
        await embed.getByRole('button', { name: 'Manage settings' }).click();
        const dialog = embed.getByRole('dialog', { name: 'Cookie preferences' });
        await expect(dialog.getByRole('switch', { name: 'Analytics storage' })).not.toBeChecked();
        await expect(dialog.getByRole('switch', { name: 'Marketing storage' })).not.toBeChecked();
        await dialog.getByRole('switch', { name: 'Marketing storage' }).click();
        await dialog.getByRole('button', { name: 'Save preferences' }).click();
        await expect(dialog).toBeHidden();
        await expect(page.getByRole('button', { name: 'Accept all' })).toBeHidden();

        await embed.getByRole('button', { name: 'Manage cookies' }).click();
        await expect(dialog.getByRole('switch', { name: 'Marketing storage' })).toBeChecked();
        await page.getByRole('button', { name: 'Manage cookies' }).click();
        const hostedMarketing = page.getByRole('switch', { name: 'Marketing storage' });
        await expect(hostedMarketing).toBeChecked();

        const withdrawal = embed.waitForRequest('**/api/v1/consent/purchase-withdrawals');
        await dialog.getByRole('button', { name: 'Reject optional' }).click();
        expect((await withdrawal).postDataJSON().tokens).toHaveLength(1);
        await expect(hostedMarketing).not.toBeChecked();
    } finally {
        await embed.close();
    }
});

test('a legacy browser grant requires one fresh choice', async ({ page, context, baseURL }) => {
    await isolateBrowserApi(page);
    await page.route('https://**', route => route.abort());
    await page.route(`**/api/v1/public/events/${slug}`, route => route.fulfill({ json: initialData }));
    await context.addCookies([{
        name: 'ht_consent', url: baseURL!,
        value: encodeURIComponent(JSON.stringify({ analytics: true, marketing: true, version: 2 })),
    }]);

    await page.goto(`/events/${slug}?utm_source=fixture`);
    const accept = page.getByRole('button', { name: 'Accept all' });
    await expect(accept).toBeVisible();
    expect(await page.evaluate(() => Object.keys(sessionStorage).filter(key => key.startsWith('ht_campaign_')))).toEqual([]);
    await accept.click();
    await expect(accept).toBeHidden();

    await page.reload();
    await page.getByRole('button', { name: 'Manage cookies' }).click();
    await expect(page.getByRole('switch', { name: 'Analytics storage' })).toBeChecked();
    await expect(page.getByRole('switch', { name: 'Marketing storage' })).toBeChecked();
});

test('hosted order proof can withdraw pending reports without the embed consent record', async ({ page }) => {
    const orderId = '48018117-b24a-4a2d-b6da-b831c7b479fe';
    const proof = 'local-test-checkout-proof';
    await isolateBrowserApi(page);
    let canDeliverWithdrawal = false;
    await page.route('**/api/v1/consent/purchase-withdrawals', route =>
        canDeliverWithdrawal ? route.fulfill({ status: 204 }) : route.abort('failed'),
    );
    await page.route(`**/api/v1/orders/${orderId}/status`, route => route.fulfill({ json: {
        orderId, status: 'pending', isPending: true, totalAmount: 10, currency: 'EUR',
        metaPixelId: '123456789012345', tracking: { googleAnalyticsMeasurementId: 'G-CONSENT123' },
    } }));

    await page.goto(`/checkout/success?order_id=${orderId}#access=${proof}`);
    await expect(page.getByRole('heading', { name: 'Processing...' })).toBeVisible();
    await expect(page).toHaveURL(url => !url.href.includes(proof));
    expect(await page.evaluate(() => localStorage.getItem('ht_consent'))).toBeNull();
    const withdrawal = page.waitForRequest('**/api/v1/consent/purchase-withdrawals');
    await page.getByRole('button', { name: 'Reject optional' }).click();

    const request = await withdrawal;
    expect(request.headers().authorization).toBeUndefined();
    const expected = { order: { orderId, proof, categories: ['analytics', 'marketing'] } };
    expect(request.postDataJSON()).toEqual(expected);
    const pendingKey = `ht_purchase_order_withdrawal:${orderId}`;
    expect(await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)!), pendingKey)).toEqual(['analytics', 'marketing']);

    canDeliverWithdrawal = true;
    const retry = page.waitForResponse('**/api/v1/consent/purchase-withdrawals');
    await page.reload();
    const delivered = await retry;
    expect(delivered.status()).toBe(204);
    expect(delivered.request().postDataJSON()).toEqual(expected);
    await expect.poll(() => page.evaluate(key => sessionStorage.getItem(key), pendingKey)).toBeNull();
});

test('a failed signed-in profile keeps prior browser consent off while booking remains available', async ({ page }) => {
    await isolateBrowserApi(page);
    await page.route('https://**', route => route.abort());
    await page.route('**/api/web-session', route => route.fulfill({ status: 204 }));
    await page.route(`**/api/v1/public/events/${slug}`, route => route.fulfill({ json: initialData }));
    await page.route('**/api/v1/auth/me', route => route.fulfill({ status: 503, json: { message: 'Fixture profile unavailable' } }));
    await page.addInitScript(() => {
        localStorage.setItem('halal-ticketin-access-token', 'profile-unavailable-fixture');
        document.cookie = `ht_consent=${encodeURIComponent(JSON.stringify({ analytics: true, marketing: true, version: 2, guest: true }))}; path=/`;
    });
    const profileFailure = page.waitForResponse(response => response.url().endsWith('/api/v1/auth/me') && response.status() === 503);
    await page.goto(`/events/${slug}?utm_source=fixture`);
    await profileFailure;
    await page.getByRole('button', { name: 'Manage cookies' }).click();
    const dialog = page.getByRole('dialog', { name: 'Cookie preferences' });
    await expect(dialog.getByText('Optional tracking stays off', { exact: false })).toBeVisible();
    await expect(dialog.getByRole('switch', { name: 'Marketing storage' })).toBeDisabled();
    await expect(dialog.getByRole('switch', { name: 'Analytics storage' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(page.getByText(initialData.tickets[0].name, { exact: true }).first()).toBeVisible();
    expect(await page.evaluate(() => Object.keys(sessionStorage).filter(key => key.startsWith('ht_campaign_')))).toEqual([]);
});

test('an earlier account’s browser grant cannot override another account’s refusal', async ({ page }) => {
    await isolateBrowserApi(page);
    await page.route('https://**', route => route.abort());
    await page.route('**/api/web-session', route => route.fulfill({ status: 204 }));
    await page.route(`**/api/v1/public/events/${slug}`, route => route.fulfill({ json: initialData }));
    await page.addInitScript(() => {
        if (window.name !== 'signed-out-fixture' && !localStorage.getItem('halal-ticketin-access-token')) {
            localStorage.setItem('halal-ticketin-access-token', 'fixture-account-a');
        }
    });
    await page.route('**/api/v1/auth/me', route => {
        const id = route.request().headers().authorization.split(' ')[1];
        return route.fulfill({ json: {
            user: { id, name: id, dateOfBirth: '1997-12-01', email: 'account@example.test' },
            memberships: [], isOrganizer: false, needsOnboarding: false,
        } });
    });
    const consentWrites: string[] = [];
    await page.route('**/api/v1/auth/me/consent', route => {
        const authorization = route.request().headers().authorization;
        if (route.request().method() === 'PATCH') consentWrites.push(authorization);
        const accepted = authorization === 'Bearer fixture-account-a';
        return route.fulfill({ json: {
            analytics: accepted, marketing: accepted, version: 2,
            updatedAt: accepted ? '2026-06-15T21:00:00.000Z' : '2026-06-15T20:00:00.000Z',
        } });
    });
    await page.goto(`/events/${slug}`);
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('ht_consent') ?? 'null')?.marketing)).toBe(true);
    await page.evaluate(() => localStorage.setItem('halal-ticketin-access-token', 'fixture-account-b'));
    await page.reload();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('ht_consent') ?? 'null')?.accountUserId)).toBe('fixture-account-b');
    await page.getByRole('button', { name: 'Manage cookies' }).click();
    await expect(page.getByRole('switch', { name: 'Marketing storage' })).not.toBeChecked();
    await expect(page.getByRole('switch', { name: 'Analytics storage' })).not.toBeChecked();
    expect(consentWrites).toEqual([]);

    await page.evaluate(() => localStorage.setItem('halal-ticketin-access-token', 'fixture-account-a'));
    await page.reload();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('ht_consent') ?? 'null')?.marketing)).toBe(true);
    await page.evaluate(() => {
        window.name = 'signed-out-fixture';
        localStorage.clear();
        sessionStorage.clear();
    });
    await page.goto(`/events/${slug}?utm_source=fixture`);
    await expect(page.getByRole('button', { name: 'Accept all' })).toBeVisible();
    expect(await page.evaluate(() => Object.keys(sessionStorage).filter(key => key.startsWith('ht_campaign_')))).toEqual([]);
});

test('refreshed sold-out embed tickets cannot be selected', async ({ page }) => {
    await isolateBrowserApi(page);
    await page.route(`**/api/v1/public/events/${slug}`, route => route.fulfill({
        status: 200, contentType: 'application/json', body: JSON.stringify({
            event: { ...initialData.event, isSoldOut: true, remainingCapacity: 0 },
            tickets: initialData.tickets.map(ticket => ({ ...ticket, isSoldOut: true, remainingQuantity: 0, soldOutReason: 'event_capacity', waitlistEnabled: false })),
        }),
    }));
    await page.goto(`/embed/checkout/${slug}`);
    await expect(page.getByTestId('embed-checkout-shell').locator('div[inert]')).toHaveCount(0);
    await expect(page.getByText('Event sold out', { exact: true }).first()).toBeVisible();
    const ticket = page.locator('h4').filter({ hasText: initialData.tickets[0].name }).locator('..').locator('..').locator('..');
    await expect(ticket.locator('button').last()).toBeDisabled();
});

test('new access requirements clear the snapshot and preserve access-code retries', async ({ page }) => {
    await isolateBrowserApi(page);
    const codes: Array<string | undefined> = [];
    await page.route(`**/api/v1/public/events/${slug}`, route => {
        const code = route.request().headers()['x-event-access-code'];
        codes.push(code);
        return route.fulfill({
            status: code === 'valid-fixture-code' ? 200 : 403,
            contentType: 'application/json',
            body: JSON.stringify(code === 'valid-fixture-code' ? initialData : {
                error: { code: code ? 'EVENT_ACCESS_DENIED' : 'EVENT_ACCESS_REQUIRED' },
            }),
        });
    });
    await page.goto(`/embed/checkout/${slug}`);
    await expect(page.getByRole('heading', { name: 'Access code required' })).toBeVisible();
    await expect(page.getByRole('heading', { name: initialData.event.title!, exact: true })).toHaveCount(0);
    await expect(page.getByText(initialData.tickets[0].name, { exact: true })).toHaveCount(0);
    await expect(page.locator('div[inert]')).toHaveCount(0);
    await page.getByLabel('Access code', { exact: true }).fill('incorrect-fixture-code');
    await page.getByRole('button', { name: 'Unlock event' }).click();
    await expect(page.getByRole('heading', { name: 'Access code incorrect' })).toBeVisible();
    await page.getByLabel('Access code', { exact: true }).fill('valid-fixture-code');
    await page.getByRole('button', { name: 'Unlock event' }).click();
    await expect(page.getByRole('heading', { name: initialData.event.title!, exact: true })).toBeVisible();
    expect(codes).toEqual([undefined, 'incorrect-fixture-code', 'valid-fixture-code']);
});

test('private preview starts in the browser flow and keeps checkout disabled', async ({ page }) => {
    await isolateBrowserApi(page);
    await page.route(`**/api/v1/public/events/${slug}?preview=1`, route => route.fulfill({
        status: 200, contentType: 'application/json', body: JSON.stringify({
            ...initialData, event: { ...initialData.event, status: 'draft', title: 'Private draft fixture' },
        }),
    }));
    const response = await page.goto(`/embed/checkout/${slug}?preview=1`);
    expect(await response!.text()).toContain('Loading tickets');
    await expect(page.getByRole('heading', { name: 'Private draft fixture', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open event page' })).toHaveCount(0);
    await page.locator('div[aria-disabled="false"]').first().getByRole('button').last().click();
    await expect(page.getByRole('button', { name: 'Proceed to Checkout' })).toBeDisabled();
});
