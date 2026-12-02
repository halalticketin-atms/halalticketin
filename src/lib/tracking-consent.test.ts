import { beforeEach, describe, expect, it, vi } from 'vitest';

const teardownMetaPixelMock = vi.hoisted(() => vi.fn());
const updateGoogleTagConsentMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/meta-pixel', () => ({
    teardownMetaPixel: teardownMetaPixelMock,
}));
vi.mock('@/lib/marketing-tracking/google-tag', () => ({
    updateGoogleTagConsent: updateGoogleTagConsentMock,
}));

import { applyTrackingConsent } from './tracking-consent';

describe('applyTrackingConsent', () => {
    let revokeConsentMock: ReturnType<typeof vi.fn>;
    let disableCookieMock: ReturnType<typeof vi.fn>;
    let removeItemMock: ReturnType<typeof vi.fn>;
    const cookieWrites: string[] = [];

    beforeEach(() => {
        vi.clearAllMocks();
        cookieWrites.length = 0;
        revokeConsentMock = vi.fn();
        disableCookieMock = vi.fn();
        removeItemMock = vi.fn();

        vi.stubGlobal('window', {
            location: {
                hostname: 'tickets.example.com',
                protocol: 'https:',
            },
            ttq: {
                revokeConsent: revokeConsentMock,
                disableCookie: disableCookieMock,
            },
            localStorage: {
                'ht_purchase_tracked:ga4:example': '1',
                'ht_purchase_tracked:meta:example': '1',
                'ht_purchase_tracked:example': '1',
                'ht_data_layer_purchase_tracked:example': '1',
                'halal-ticketin-refresh-token': 'example',
                removeItem: removeItemMock,
            },
        });

        const cookieValue = '_fbp=fbp_123; _fbc=fbc_123; _ttp=ttp_123; _tt_enable_cookie=1; ttcsid_=123; ttcsid_PIXEL=456; ttclid=789; _ga=ga_123; _ga_TEST=ga_test; _gcl_aw=gcl_123';
        vi.stubGlobal('document', {
            get cookie() {
                return cookieValue;
            },
            set cookie(value: string) {
                cookieWrites.push(value);
            },
        });
    });

    it('revokes loaded marketing vendors and clears their first-party identifiers', () => {
        applyTrackingConsent({ analytics: true, marketing: false });

        expect(teardownMetaPixelMock).toHaveBeenCalledTimes(1);
        expect(revokeConsentMock).toHaveBeenCalledTimes(1);
        expect(disableCookieMock).toHaveBeenCalledTimes(1);
        expect(updateGoogleTagConsentMock).toHaveBeenCalledWith({ analyticsAllowed: true, marketingAllowed: false });
        for (const name of ['_ttp', '_tt_enable_cookie', 'ttcsid_', 'ttcsid_PIXEL', 'ttclid', '_gcl_aw', '_fbp', '_fbc']) {
            expect(cookieWrites.some(value => value.startsWith(`${name}=`) && value.includes('Partitioned'))).toBe(true);
        }
        expect(removeItemMock).toHaveBeenCalledWith('ht_purchase_tracked:meta:example');
        expect(removeItemMock).toHaveBeenCalledWith('ht_purchase_tracked:example');
        expect(removeItemMock).not.toHaveBeenCalledWith('ht_purchase_tracked:ga4:example');
        expect(removeItemMock).not.toHaveBeenCalledWith('halal-ticketin-refresh-token');
    });

    it('revokes analytics storage and clears Google Analytics identifiers', () => {
        applyTrackingConsent({ analytics: false, marketing: true });

        expect(updateGoogleTagConsentMock).toHaveBeenCalledWith({ analyticsAllowed: false, marketingAllowed: true });
        expect(cookieWrites.some((value) => value.startsWith('_ga='))).toBe(true);
        expect(cookieWrites.some((value) => value.startsWith('_ga_TEST='))).toBe(true);
        expect(removeItemMock).toHaveBeenCalledWith('ht_purchase_tracked:ga4:example');
        expect(removeItemMock).not.toHaveBeenCalledWith('ht_purchase_tracked:meta:example');
    });

    it('keeps hosted purchase records when an embedded checkout opens or refuses tracking', () => {
        Object.assign(window, { top: {}, sessionStorage: { getItem: vi.fn().mockReturnValue(null) } });
        window.location.pathname = '/embed/checkout/example';
        applyTrackingConsent({ analytics: false, marketing: false });
        expect(cookieWrites).toHaveLength(0);
        expect(removeItemMock).not.toHaveBeenCalled();

        const refusal = { analytics: false, marketing: false };
        applyTrackingConsent(refusal, { storageConsent: refusal });
        expect(revokeConsentMock).toHaveBeenCalledTimes(2);
        expect(cookieWrites.some(value => value.startsWith('_fbp='))).toBe(true);
        expect(removeItemMock).not.toHaveBeenCalled();
    });

    it('suspends loaded vendors without clearing storage when age input is still changing', () => {
        applyTrackingConsent({ analytics: false, marketing: false }, { storageConsent: false });

        expect(updateGoogleTagConsentMock).toHaveBeenCalledWith({ analyticsAllowed: false, marketingAllowed: false });
        expect(revokeConsentMock).toHaveBeenCalledOnce();
        expect(cookieWrites).toHaveLength(0);
        expect(removeItemMock).not.toHaveBeenCalled();
    });
});
