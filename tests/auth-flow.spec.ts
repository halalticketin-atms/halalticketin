import { test, expect, Page } from '@playwright/test';

// Helper to mock authentication
async function mockAuthenticatedUser(page: Page) {
    await page.addInitScript(() => {
        window.localStorage.setItem('halal-ticketin-access-token', 'test-access-token');
        window.localStorage.setItem('halal-ticketin-refresh-token', 'test-refresh-token');
    });

    await page.route('**/api/v1/auth/me', route => {
        route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
                user: {
                    id: 'user_123',
                    email: 'test@example.com',
                    name: 'Test User',
                    avatarUrl: null
                },
                memberships: [
                    {
                        id: 'membership_1',
                        organizerId: 'org_123',
                        role: 'owner',
                        status: 'active',
                        eventScope: { mode: 'all', eventIds: [] }
                    }
                ],
                isOrganizer: true
            })
        });
    });

    await page.route('**/api/v1/organizers', route => {
        route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
                organizers: [{
                    id: 'org_123',
                    name: 'Test Organizer',
                    avatarUrl: null,
                    defaultCurrency: 'GBP',
                    defaultTimezone: 'Europe/London',
                    role: 'owner',
                    status: 'active'
                }]
            })
        });
    });
}

test.describe('Authentication Flow - Signup', () => {
    test('organizer signup includes organization fields', async ({ page }) => {
        await page.route('**/api/v1/auth/check-email', route => route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ available: true }),
        }));
        await page.goto('/register?role=organizer');

        const dialog = page.getByRole('dialog');
        await expect(dialog.getByText('Sell Tickets', { exact: true })).toBeVisible();
        await dialog.getByRole('button', { name: 'Continue', exact: true }).click();

        await dialog.getByLabel('Full Name').fill('Amina Khan');
        await dialog.getByLabel('Email Address').fill('amina@example.com');
        await dialog.getByLabel('Choose a password').fill('ValidPassword123!');
        await dialog.getByRole('button', { name: 'Continue', exact: true }).click();

        await expect(dialog.getByRole('textbox', {
            name: 'Brand or organization name',
        })).toBeVisible();
        await expect(dialog.getByText('Tell us about you', { exact: true })).toHaveCount(0);
        await expect(dialog.getByLabel('Gender')).toHaveCount(0);
        await expect(dialog.getByText('Date of Birth', { exact: true })).toHaveCount(0);
    });

    test('buyer signup keeps personal profile fields', async ({ page }) => {
        await page.route('**/api/v1/auth/check-email', route => route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ available: true }),
        }));
        await page.goto('/register?role=buyer');

        const dialog = page.getByRole('dialog');
        await expect(dialog.getByText('Buy Tickets', { exact: true })).toBeVisible();
        await dialog.getByRole('button', { name: 'Continue', exact: true }).click();

        await dialog.getByLabel('Full Name').fill('Amina Khan');
        await dialog.getByLabel('Email Address').fill('amina@example.com');
        await dialog.getByLabel('Choose a password').fill('ValidPassword123!');
        await dialog.getByRole('button', { name: 'Continue', exact: true }).click();

        await expect(dialog.getByRole('combobox')).toHaveCount(2);
        await expect(dialog.getByRole('button', {
            name: 'Select date of birth',
        })).toBeVisible();
    });

    test('organizer invitation signup omits personal demographics', async ({ page }) => {
        let registrationPayload: Record<string, unknown> | null = null;

        await page.route('**/api/v1/invitations/invite-token-123/info', route => route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
                email: 'invited.organizer@example.com',
                role: 'admin',
                organizerName: 'Inviting Org',
                expiresAt: '2026-12-31T23:59:59.000Z',
                alreadyAccepted: false,
            }),
        }));
        await page.route('**/api/v1/auth/check-email', route => route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ available: true }),
        }));
        await page.route('**/api/v1/auth/register', async route => {
            registrationPayload = route.request().postDataJSON() as Record<string, unknown>;
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    userId: 'invited_user_123',
                    email: 'invited.organizer@example.com',
                    isOrganizer: true,
                }),
            });
        });

        await page.goto('/register?inviteToken=invite-token-123');

        const dialog = page.getByRole('dialog');
        await expect(dialog.getByLabel('Email Address')).toHaveValue('invited.organizer@example.com');
        await dialog.getByLabel('Full Name').fill('Invited Organizer');
        await dialog.getByLabel('Choose a password').fill('ValidPassword123!');
        await dialog.getByRole('button', { name: 'Continue', exact: true }).click();

        await expect(dialog.getByLabel('Gender')).toHaveCount(0);
        await expect(dialog.getByText('Date of Birth', { exact: true })).toHaveCount(0);

        await dialog.getByRole('combobox').click();
        await page.getByRole('option', { name: 'United Kingdom' }).click();
        await dialog.getByRole('textbox', { name: 'Your city' }).fill('London');
        await dialog.getByLabel(/I agree to the Terms of Use/i).click();
        await dialog.getByRole('button', { name: 'Create Account', exact: true }).click();

        await expect.poll(() => registrationPayload).not.toBeNull();
        expect(registrationPayload).toEqual(expect.objectContaining({
            email: 'invited.organizer@example.com',
            inviteToken: 'invite-token-123',
            isOrganizer: true,
            termsAccepted: true,
        }));
        expect(registrationPayload).not.toHaveProperty('gender');
        expect(registrationPayload).not.toHaveProperty('dateOfBirth');
    });
});

test.describe('Authentication Flow - Logout', () => {
    test('logout clears session and redirects', async ({ page }) => {
        await mockAuthenticatedUser(page);

        // Navigate to dashboard
        await page.goto('/dashboard');
        await page.waitForLoadState('networkidle');

        // Find logout option in user menu
        const userMenu = page.locator('[data-testid="user-menu"], [aria-label*="account"], .avatar').first();
        if (await userMenu.isVisible()) {
            await userMenu.click();
            await page.waitForTimeout(200);

            const logoutButton = page.getByText(/log out|sign out/i).first();
            if (await logoutButton.isVisible()) {
                await logoutButton.click();

                // Should redirect to home or login
                await expect(page).toHaveURL(/\/$|\/login/);
            }
        }
    });

    test('logout clears localStorage tokens', async ({ page }) => {
        await mockAuthenticatedUser(page);

        await page.goto('/dashboard');
        await page.waitForLoadState('networkidle');

        const dismissCookieBanner = page.getByRole('button', { name: /necessary only|accept all/i }).first();
        if (await dismissCookieBanner.isVisible()) {
            await dismissCookieBanner.click({ force: true });
        }

        const moreButton = page.getByRole('button', { name: /^more$/i }).first();
        if (await moreButton.isVisible()) {
            await moreButton.click({ force: true });
            await page.waitForTimeout(200);
        }

        let logoutButton = page.getByRole('button', { name: /log out|sign out/i }).first();
        if (!(await logoutButton.isVisible())) {
            const menuButton = page.getByRole('button', { name: /open menu|close menu/i }).first();
            if (await menuButton.isVisible()) {
                await menuButton.click({ force: true });
                await page.waitForTimeout(200);
            }
        }
        logoutButton = page.getByRole('button', { name: /log out|sign out/i }).first();
        await logoutButton.waitFor({ state: 'visible' });

        await page.evaluate(() => {
            window.localStorage.setItem('halal-ticketin-access-token', 'test-access-token');
            window.localStorage.setItem('halal-ticketin-refresh-token', 'test-refresh-token');
        });

        const accountMenuButton = page.getByRole('button', { name: /account menu/i }).first();
        if (await accountMenuButton.isVisible()) {
            await accountMenuButton.click({ force: true });
        }

        const desktopLogout = page.getByRole('menuitem', { name: /log out|sign out/i }).first();
        if (await desktopLogout.isVisible()) {
            logoutButton = desktopLogout;
        }

        await logoutButton.click({ force: true });
        await page.waitForFunction(() => {
            return !window.localStorage.getItem('halal-ticketin-access-token')
                && !window.localStorage.getItem('halal-ticketin-refresh-token');
        });

        const tokensAfter = await page.evaluate(() => {
            return {
                access: window.localStorage.getItem('halal-ticketin-access-token'),
                refresh: window.localStorage.getItem('halal-ticketin-refresh-token')
            };
        });

        expect(tokensAfter.access).toBeNull();
        expect(tokensAfter.refresh).toBeNull();
    });
});

test.describe('Authentication Flow - Protected Routes', () => {
    test('unauthenticated user is redirected from dashboard', async ({ page }) => {
        // Don't set up authentication
        await page.route('**/api/v1/auth/me', route => {
            route.fulfill({
                status: 401,
                contentType: 'application/json',
                body: JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } })
            });
        });

        await page.goto('/dashboard');
        await page.waitForLoadState('networkidle');

        // Should redirect to login or home
        await expect(page).toHaveURL(/\/$|login|auth/);
    });
});
