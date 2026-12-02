import { describe, expect, it } from 'vitest';
import { mapMarketingEventToGoogleAds } from './google-ads-adapter';

describe('mapMarketingEventToGoogleAds', () => {
    it('maps purchase_completed to a Google Ads conversion payload', () => {
        expect(
            mapMarketingEventToGoogleAds('purchase_completed', {
                providerTargets: {
                    googleAds: {
                        conversionId: 'AW-123456789',
                        purchaseConversionLabel: 'abcDEFghiJKL',
                    },
                },
                orderId: 'order_123',
                value: 29.2,
                currency: 'GBP',
            }),
        ).toEqual({
            eventName: 'conversion',
            params: {
                send_to: 'AW-123456789/abcDEFghiJKL',
                value: 29.2,
                currency: 'GBP',
                transaction_id: 'order_123',
            },
        });
    });

    it('does not map non-purchase events', () => {
        expect(
            mapMarketingEventToGoogleAds('checkout_started', {
                providerTargets: {
                    googleAds: { conversionId: 'AW-123456789', purchaseConversionLabel: 'abc' },
                },
            }),
        ).toBeNull();
    });

    it('passes the embedded click on the purchase itself without assigning it to later orders', () => {
        const purchase = {
            providerTargets: { googleAds: { conversionId: 'AW-123456789', purchaseConversionLabel: 'abc' } },
            orderId: 'order_123',
            googleClickIds: { gclid: 'click', wbraid: 'web', gbraid: 'app' },
        };
        expect(mapMarketingEventToGoogleAds('purchase_completed', purchase)?.params).not.toHaveProperty('gclid');
        const direct = mapMarketingEventToGoogleAds('purchase_completed', { ...purchase, receiptScoped: true })?.params;
        expect(direct).toHaveProperty('gclid', 'click');
        expect(direct).not.toHaveProperty('gclgb');
        expect(mapMarketingEventToGoogleAds('purchase_completed', {
            ...purchase, receiptScoped: true, googleClickIds: { wbraid: 'web', gbraid: 'app' },
        })?.params).toHaveProperty('gclgb', 'web.app');
    });

    it('returns null when conversion config is incomplete', () => {
        expect(
            mapMarketingEventToGoogleAds('purchase_completed', {
                providerTargets: {
                    googleAds: { conversionId: 'AW-123456789', purchaseConversionLabel: null },
                },
                orderId: 'order_123',
            }),
        ).toBeNull();
    });
});
