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
  let secondToken = 'abcd';
  await page.route('**/api/v1/organizers', route => route.fulfill({
    json: {
      organizers: [
        { ...dublinOrganizer, ...access, id: first, membershipId: 'membership_1', name: 'First Organiser', metaPixelId: '111111111111111', metaCapiTokenLast4: 'abcd' },
        { ...dublinOrganizer, ...access, id: second, membershipId: 'membership_2', name: 'Second Organiser', metaPixelId: '111111111111111', metaCapiTokenLast4: secondToken },
      ],
    },
  }));
  await page.route(`**/api/v1/organizers/${second}`, route => {
    if (route.request().method() === 'PATCH') secondToken = 'wxyz';
    return route.fulfill({ json: {} });
  });
  let statusLoaded = Promise.resolve();
  await page.route('**/api/v1/organizers/*/tracking-integrations', async route => {
    await statusLoaded;
    await route.fulfill({
      json: {
        integrations: [{
          provider: 'meta', enabled: true, publicConfig: { pixelId: '111111111111111' }, secretLast4: 'abcd',
          purchaseDelivery: { status: route.request().url().includes(first) ? 'rejected' : 'sent', at: '2026-12-20T14:03:00.000Z' },
        }],
      },
    });
  });

  let finishSave = () => {};
  const saveHeld = new Promise<void>(resolve => { finishSave = resolve; });
  await page.route(`**/api/v1/organizers/${first}`, async route => {
    if (route.request().method() !== 'GET') await saveHeld;
    await route.fulfill({ json: {} });
  });

  await page.goto(`/settings?tab=currency&organizerId=${first}`);
  await page.getByRole('button', { name: 'Marketing' }).click();
  await expect(page.getByText("We couldn't send the last sale to Meta, on 20 December 2026.")).toBeVisible();
  await page.getByLabel('Meta Pixel ID').fill('123456789012345');
  await page.getByLabel('Conversions API token').fill('token-for-the-first-organiser');
  await page.getByRole('button', { name: 'Save Token', exact: true }).click();

  await page.getByRole('combobox').filter({ hasText: 'First Organiser' }).click();
  await page.getByRole('option', { name: /Second Organiser/ }).click();

  await expect(page.getByRole('combobox').filter({ hasText: 'Second Organiser' })).toBeVisible();
  await expect(page.getByLabel('Meta Pixel ID')).toHaveValue('111111111111111');
  await expect(page.getByLabel('Conversions API token')).toHaveValue('');
  await expect(page.getByText('Meta accepted the last sale we sent, on 20 December 2026.')).toBeVisible();

  await page.getByLabel('Conversions API token').fill('token-for-the-second-organiser');
  const reloaded = page.waitForResponse('**/api/v1/organizers');
  finishSave();
  await reloaded;
  await expect(page.getByRole('button', { name: 'Save Token', exact: true })).toBeEnabled();
  await expect(page.getByLabel('Conversions API token')).toHaveValue('token-for-the-second-organiser');
  await expect(page.getByText('Meta accepted the last sale we sent, on 20 December 2026.')).toBeVisible();
  await expect(page.getByText('Token saved.')).toBeHidden();

  // A status that loads after a new token is saved describes the old token.
  let finishLoading = () => {};
  statusLoaded = new Promise<void>(resolve => { finishLoading = resolve; });
  await page.goto(`/settings?tab=marketing&organizerId=${second}`);
  await page.getByLabel('Conversions API token').fill('replacement-token');
  await page.getByRole('button', { name: 'Save Token', exact: true }).click();
  await expect(page.getByText('Token saved (••••wxyz)')).toBeVisible();
  finishLoading();
  await expect(page.getByText('No result yet.')).toBeVisible();
});
