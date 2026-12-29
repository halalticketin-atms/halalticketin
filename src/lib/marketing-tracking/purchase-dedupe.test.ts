import { MemoryStorage } from '../test/memory-storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hasTrackedProviderPurchase, markProviderPurchaseTracked } from './purchase-dedupe';

describe('provider purchase dedupe', () => {
    const localStorage = new MemoryStorage();

    beforeEach(() => {
        vi.stubGlobal('window', { localStorage });
        localStorage.clear();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('uses provider-specific keys so Meta, GA4, and TikTok do not block each other', () => {
        expect(hasTrackedProviderPurchase('meta', 'order_123')).toBe(false);
        markProviderPurchaseTracked('meta', 'order_123');

        expect(hasTrackedProviderPurchase('meta', 'order_123')).toBe(true);
        expect(hasTrackedProviderPurchase('ga4', 'order_123')).toBe(false);
        expect(hasTrackedProviderPurchase('tiktok', 'order_123')).toBe(false);
    });
});
