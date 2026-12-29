import type { Page } from '@playwright/test';

export const dublinOrganizer = {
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
};

type Session = {
  user: { id: string; email: string; [key: string]: unknown };
  organizerId: string;
  membershipId: string;
  organizer: { name: string; [key: string]: unknown };
  role?: 'owner' | 'admin';
  accessToken?: string;
};

export async function mockDashboardSession(page: Page, {
  user, organizerId, membershipId, organizer, role = 'owner', accessToken = 'test-access-token',
}: Session) {
  await page.addInitScript(token => {
    window.localStorage.setItem('halal-ticketin-access-token', token);
    window.localStorage.setItem('halal-ticketin-refresh-token', 'test-refresh-token');
  }, accessToken);

  const access = { role, status: 'active', eventScope: { mode: 'all', eventIds: [] } };
  await page.route('**/api/v1/auth/me', route => route.fulfill({
    json: { user, memberships: [{ id: membershipId, organizerId, ...access }], isOrganizer: true },
  }));
  await page.route('**/api/v1/auth/me/consent', route => route.fulfill({
    json: { analytics: false, marketing: false, version: 2, updatedAt: null },
  }));
  await page.route('**/api/v1/organizers', route => route.fulfill({
    json: { organizers: [{ id: organizerId, ...organizer, membershipId, ...access }] },
  }));
}
