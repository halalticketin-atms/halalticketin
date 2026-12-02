import { beforeEach, describe, expect, it, vi } from 'vitest';
import { canUseEmbedReceiptIdentity, getReceiptConsentRefusals } from './embed-receipt-identity';

const { accountMarker, getToken, getRevision } = vi.hoisted(() => ({
    accountMarker: vi.fn(async (_orderId: string, userId: string) => `marker:${userId}`),
    getToken: vi.fn<() => string | null>(),
    getRevision: vi.fn<() => number>(),
}));

vi.mock('@/lib/api', () => ({ getAuthToken: getToken, getAuthIdentityRevision: getRevision }));
vi.mock('@/lib/embed-purchase-handoff', () => ({ embedPurchaseAccountMarker: accountMarker }));

describe('embedded purchase receipt identity', () => {
    const guest = { orderId: 'order-1' };
    const account = { ...guest, accountMarker: 'marker:buyer' };

    beforeEach(() => {
        getToken.mockReset().mockReturnValue('verified-account-token');
        getRevision.mockReset().mockReturnValue(3);
    });

    it('can use a guest handoff as a verified guest, but rejects an unresolved sign-in', async () => {
        await expect(canUseEmbedReceiptIdentity(guest, undefined, undefined, false)).resolves.toBe(false);
        getToken.mockReturnValue(null);
        await expect(canUseEmbedReceiptIdentity(guest, undefined, undefined, false)).resolves.toBe(true);
        await expect(canUseEmbedReceiptIdentity(account, undefined, undefined, false)).resolves.toBe(false);
    });

    it('only uses a guest handoff for a verified account with its own choice', async () => {
        await expect(canUseEmbedReceiptIdentity(guest, 'buyer', 3, false)).resolves.toBe(false);
        await expect(canUseEmbedReceiptIdentity(guest, 'buyer', 3, true)).resolves.toBe(true);
        await expect(canUseEmbedReceiptIdentity(guest, 'buyer', 2, true)).resolves.toBe(false);
    });

    it('accepts the originating account and rejects any different or stale account', async () => {
        await expect(canUseEmbedReceiptIdentity(account, 'buyer', 3, false)).resolves.toBe(true);
        await expect(canUseEmbedReceiptIdentity(account, 'other-buyer', 3, true)).resolves.toBe(false);
        await expect(canUseEmbedReceiptIdentity(account, 'buyer', 4, true)).resolves.toBe(false);
    });

    it('applies refusals only to their owner and preserves the other category during checkout', () => {
        const accountChoice = { accountUserId: 'buyer', analytics: true, marketing: false, version: 2 as const };
        const guestChoice = { analytics: false, marketing: true, version: 2 as const };

        expect(getReceiptConsentRefusals(accountChoice, undefined)).toBeUndefined();
        expect(getReceiptConsentRefusals(accountChoice, 'other-buyer')).toBeUndefined();
        expect(getReceiptConsentRefusals(accountChoice, 'buyer')).toEqual({ analytics: false, marketing: true });
        expect(getReceiptConsentRefusals(guestChoice, 'buyer')).toBeUndefined();
        expect(getReceiptConsentRefusals(guestChoice, undefined)).toEqual({ analytics: true, marketing: false });
    });
});
