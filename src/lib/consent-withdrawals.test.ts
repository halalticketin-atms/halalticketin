import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPurchaseConsentWithdrawals, queuePurchaseConsentWithdrawal, registerPurchaseConsentProof } from './consent-withdrawals';

const post = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ default: { post }, ApiError: Error }));

describe('purchase consent withdrawal', () => {
    afterEach(() => {
        post.mockReset();
        vi.unstubAllGlobals();
    });

    it('can revoke one hosted order by proof even when the embed grant storage is unavailable', async () => {
        post.mockResolvedValue(undefined);
        const onWithdraw = vi.fn();
        const unregister = registerPurchaseConsentProof({ orderId: 'order', proof: 'checkout-proof', onWithdraw });
        queuePurchaseConsentWithdrawal(null, { analytics: true, marketing: false, version: 2 }, true);
        expect(onWithdraw).toHaveBeenCalledExactlyOnceWith(['marketing']);
        await flushPurchaseConsentWithdrawals();
        unregister();

        expect(post).toHaveBeenCalledExactlyOnceWith('/api/v1/consent/purchase-withdrawals', {
            order: { orderId: 'order', proof: 'checkout-proof', categories: ['marketing'] },
        }, { anonymous: true, keepalive: true });
    });

    it('retries offline withdrawal without revoking the category the guest kept', async () => {
        const localStorage = { setItem: vi.fn(), removeItem: vi.fn() };
        vi.stubGlobal('window', { localStorage });
        const analyticsToken = '00000000-0000-4000-8000-000000000001';
        const marketingToken = '00000000-0000-4000-8000-000000000002';
        post.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);

        queuePurchaseConsentWithdrawal({
            analytics: true, analyticsConsentToken: analyticsToken,
            marketing: true, marketingConsentToken: marketingToken,
            version: 2,
        }, { analytics: false, marketing: true, version: 2 });
        await flushPurchaseConsentWithdrawals();
        expect(localStorage.removeItem).not.toHaveBeenCalled();
        await flushPurchaseConsentWithdrawals();

        expect(post).toHaveBeenCalledTimes(2);
        expect(post).toHaveBeenLastCalledWith('/api/v1/consent/purchase-withdrawals', {
            tokens: [analyticsToken],
        }, { anonymous: true, keepalive: true });
        expect(localStorage.removeItem).toHaveBeenCalledExactlyOnceWith(`ht_purchase_withdrawal:${analyticsToken}`);
    });

    it('can retry a proof-based withdrawal after reloading the same tab', async () => {
        const orderKey = 'ht_purchase_order_withdrawal:order';
        const proofKey = 'ht-checkout-proof:order';
        const stored: Record<string, string> = {
            [orderKey]: '["marketing"]',
            [proofKey]: '{"accessToken":"checkout-proof"}',
        };
        const sessionStorage = Object.assign(stored, {
            getItem: (key: string) => stored[key],
            removeItem: (key: string) => { delete stored[key]; },
        });
        vi.stubGlobal('window', { sessionStorage });
        post.mockResolvedValue(undefined);

        await flushPurchaseConsentWithdrawals();

        expect(post).toHaveBeenCalledExactlyOnceWith('/api/v1/consent/purchase-withdrawals', {
            order: { orderId: 'order', proof: 'checkout-proof', categories: ['marketing'] },
        }, { anonymous: true, keepalive: true });
        expect(stored[orderKey]).toBeUndefined();
        expect(stored[proofKey]).toContain('checkout-proof');
    });
});
