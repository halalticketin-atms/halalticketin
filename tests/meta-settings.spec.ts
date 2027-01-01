import { expect, test } from '@playwright/test';
import { dublinOrganizer, mockDashboardSession } from './support/dashboard';

const first = '550e8400-e29b-41d4-a716-446655440000';
const second = '550e8400-e29b-41d4-a716-446655440001';

test('keeps Meta details with their organiser and shows a rejected sale', async ({ page }) => {
  await page.route('**/api/v1/**', route => route.fulfill({ json: {} }));
  await mockDashboardSession(page, {
    user: { id: 'user_123', name: 'Owner', email: 'owner@example.com' },
    organizerId: first,
    membershipId: 'membership_1',
    organizer: { ...dublinOrganizer, name: 'First Organiser' },
  });
  const access = { role: 'owner', status: 'active', eventScope: { mode: 'all', eventIds: [] } };
  await page.route('**/api/v1/organizers', route => route.fulfill({
    json: {
      organizers: [
        { ...dublinOrganizer, ...access, id: first, membershipId: 'membership_1', name: 'First Organiser', metaCapiTokenLast4: 'abcd' },
        { ...dublinOrganizer, ...access, id: second, membershipId: 'membership_2', name: 'Second Organiser', metaCapiTokenLast4: 'abcd' },
      ],
    },
  }));
  await page.route('**/api/v1/organizers/*/tracking-integrations', route => route.fulfill({
    json: {
      integrations: route.request().url().includes(first) ? [{
        provider: 'meta', enabled: true, publicConfig: { pixelId: null }, secretLast4: 'abcd',
        purchaseDelivery: { status: 'rejected', at: '2026-12-20T14:03:00.000Z' },
      }] : [],
    },
  }));

  await page.goto(`/settings?tab=marketing&organizerId=${first}`);
  await expect(page.getByText('Meta rejected the last sale we sent, on 20 December 2026.')).toBeVisible();
  await page.getByLabel('Meta Pixel ID').fill('123456789012345');
  await page.getByLabel('Conversions API token').fill('token-for-the-first-organiser');

  await page.getByRole('combobox').filter({ hasText: 'First Organiser' }).click();
  await page.getByRole('option', { name: /Second Organiser/ }).click();

  await expect(page.getByRole('combobox').filter({ hasText: 'Second Organiser' })).toBeVisible();
  await expect(page.getByLabel('Meta Pixel ID')).toHaveValue('');
  await expect(page.getByLabel('Conversions API token')).toHaveValue('');
  await expect(page.getByText(/Meta rejected/)).toBeHidden();
});
