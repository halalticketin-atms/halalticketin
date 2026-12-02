import { markTrackedPage } from './document-scope';
import { initMetaPixel, trackPixelEvent } from '@/lib/meta-pixel';
import { mapMarketingEventToDataLayer } from './data-layer-adapter';
import { mapMarketingEventToGa4 } from './ga4-adapter';
import { mapMarketingEventToGoogleAds } from './google-ads-adapter';
import { configureGoogleTagDestination, googlePageLocation, stopReceiptAnalytics } from './google-tag';
import { mapMarketingEventToMeta } from './meta-adapter';
import { mapMarketingEventToTikTok } from './tiktok-adapter';
import type { MarketingEventName, MarketingEventPayload } from './events';

declare global {
    interface Window {
        dataLayer?: unknown[];
        ttq?: TikTokPixelQueue;
        TiktokAnalyticsObject?: string;
    }
}

interface TikTokPixelInstance {
    track?: (
        eventName: string,
        params?: Record<string, unknown>,
        options?: Record<string, unknown>,
    ) => void;
    page?: () => void;
}

interface TikTokPixelQueue {
    track?: (...args: unknown[]) => void;
    load?: (pixelId: string) => void;
    enableCookie?: () => void;
    disableCookie?: () => void;
    holdConsent?: () => void;
    revokeConsent?: () => void;
    grantConsent?: () => void;
    instance?: (pixelId: string) => TikTokPixelInstance;
    _t?: Record<string, number>;
    _o?: Record<string, object>;
    _i?: Record<string, TikTokPixelInstance & unknown[] & { _u?: string }>;
    _loaded?: Record<string, boolean>;
}

const buildDataLayerPurchaseKey = (orderId: string) => `ht_data_layer_purchase_tracked:${orderId}`;

export interface MarketingTracker {
    canTrack: boolean;
    trackMarketingEvent: (eventName: MarketingEventName, payload: MarketingEventPayload) => void;
}

export interface MarketingTrackerConsent {
    analyticsAllowed: boolean;
    marketingAllowed: boolean;
}

const createTikTokQueue = (): TikTokPixelQueue => {
    const queue = [] as unknown[] & TikTokPixelQueue;
    const methods = [
        'track',
        'enableCookie',
        'disableCookie',
        'holdConsent',
        'revokeConsent',
        'grantConsent',
    ] as const;
    queue._i = {};
    queue._loaded = {};
    queue._t = {};
    queue._o = {};
    for (const method of methods) {
        queue[method] = (...args: unknown[]) => {
            queue.push([method, ...args]);
        };
    }
    queue.instance = (pixelId: string) => {
        const instance = queue._i?.[pixelId] ?? ([] as unknown[] & TikTokPixelInstance);
        if (typeof instance.track !== 'function') {
            instance.track = (...args: unknown[]) => {
                instance.push(['track', ...args]);
            };
        }
        if (typeof instance.page !== 'function') {
            instance.page = (...args: unknown[]) => {
                instance.push(['page', ...args]);
            };
        }
        queue._i = queue._i ?? {};
        queue._i[pixelId] = instance;
        return instance;
    };
    queue.load = (pixelId: string) => {
        queue._loaded = queue._loaded ?? {};
        if (queue._loaded[pixelId]) {
            return;
        }
        queue._loaded[pixelId] = true;
        queue.instance?.(pixelId);
        const sdkUrl = 'https://analytics.tiktok.com/i18n/pixel/events.js';
        if (queue._i?.[pixelId]) queue._i[pixelId]._u = sdkUrl;
        if (queue._t) queue._t[pixelId] = Date.now();
        if (queue._o) queue._o[pixelId] = {};
        if (typeof document === 'undefined') {
            return;
        }
        const script = document.createElement('script');
        script.type = 'text/javascript';
        script.async = true;
        script.src = `${sdkUrl}?sdkid=${encodeURIComponent(pixelId)}&lib=ttq`;
        document.head.appendChild(script);
    };
    return queue;
};

const getOrCreateTikTokQueue = () => {
    if (typeof window === 'undefined') {
        return null;
    }

    if (typeof window.ttq?.load === 'function' && typeof window.ttq.instance === 'function') {
        return window.ttq;
    }

    window.TiktokAnalyticsObject = 'ttq';
    window.ttq = createTikTokQueue();
    return window.ttq;
};

const trackTikTokPixelEvent = (
    pixelId: string,
    eventName: string,
    params: Record<string, unknown>,
    options?: Record<string, unknown>,
    receiptScoped = false,
) => {
    const ttq = getOrCreateTikTokQueue();
    if (typeof ttq?.load !== 'function' || typeof ttq.instance !== 'function') {
        return;
    }

    ttq.grantConsent?.();
    if (receiptScoped) ttq.disableCookie?.();
    else ttq.enableCookie?.();
    ttq.load(pixelId);
    const pixelInstance = ttq.instance(pixelId);
    if (eventName === 'Pageview') {
        pixelInstance?.page?.();
        return;
    }
    if (typeof pixelInstance?.track === 'function') {
        if (options) {
            pixelInstance.track(eventName, params, options);
        } else {
            pixelInstance.track(eventName, params);
        }
    }
};

const hasTrackedDataLayerPurchase = (orderId?: string | null) => {
    if (!orderId || typeof window === 'undefined') {
        return false;
    }

    try {
        return window.localStorage?.getItem(buildDataLayerPurchaseKey(orderId)) === '1';
    } catch {
        return false;
    }
};

const markDataLayerPurchaseTracked = (orderId?: string | null) => {
    if (!orderId || typeof window === 'undefined') {
        return;
    }

    try {
        window.localStorage?.setItem(buildDataLayerPurchaseKey(orderId), '1');
    } catch {
        // Ignore storage errors.
    }
};

const pushDataLayerEvent = (eventName: MarketingEventName, payload: MarketingEventPayload) => {
    if (typeof window === 'undefined') {
        return;
    }

    if (eventName === 'purchase_completed' && hasTrackedDataLayerPurchase(payload.orderId)) {
        return;
    }

    const dataLayerEvent = mapMarketingEventToDataLayer(eventName, payload);
    if (!dataLayerEvent) {
        return;
    }

    window.dataLayer = window.dataLayer ?? [];
    window.dataLayer.push(dataLayerEvent);

    if (eventName === 'purchase_completed') {
        markDataLayerPurchaseTracked(payload.orderId);
    }
};

export const createMarketingTracker = ({
    analyticsAllowed,
    marketingAllowed,
}: MarketingTrackerConsent): MarketingTracker => ({
    canTrack: analyticsAllowed || marketingAllowed,
    trackMarketingEvent: (eventName, payload) => {
        if ((!analyticsAllowed && !marketingAllowed) || (typeof window !== 'undefined' && window.__htLeavingTrackedPage)) return;
        const receipt = payload.receiptScoped && eventName === 'purchase_completed' && payload.orderId
            ? { orderId: payload.orderId } : undefined;
        if (!payload.suppressDataLayer && !receipt) {
            pushDataLayerEvent(eventName, payload);
        }

        const googleConsent = { analyticsAllowed, marketingAllowed };

        const pageLocation = googlePageLocation(payload.campaignParams, payload.googleClickIds, googleConsent);
        const pageParams = pageLocation ? { page_location: pageLocation } : {};

        const ga4MeasurementId = payload.providerTargets.googleAnalyticsMeasurementId?.trim();
        if (analyticsAllowed && ga4MeasurementId) {
            const attribution = receipt && payload.ga4Attribution?.measurementId === ga4MeasurementId
                ? payload.ga4Attribution : undefined;
            const gtag = configureGoogleTagDestination(ga4MeasurementId, googleConsent, pageLocation,
                receipt && { ...receipt, clientId: attribution?.clientId, campaignParams: payload.campaignParams });
            const ga4Event = mapMarketingEventToGa4(eventName, payload);
            if (ga4Event && gtag) {
                gtag('event', ga4Event.eventName, {
                    ...ga4Event.params,
                    ...pageParams,
                    ...(attribution?.sessionId && { session_id: attribution.sessionId }),
                    ...(receipt && { event_callback: () => stopReceiptAnalytics(ga4MeasurementId) }),
                });
            }
        }

        const googleAdsConversionId = payload.providerTargets.googleAds?.conversionId?.trim();
        if (marketingAllowed && googleAdsConversionId) {
            // Configuring the AW- destination on landing lets gtag pick up gclid
            // for later purchase attribution, even before any conversion fires.
            const googleAdsGtag = configureGoogleTagDestination(googleAdsConversionId, googleConsent, pageLocation, receipt);
            const googleAdsEvent = mapMarketingEventToGoogleAds(eventName, payload);
            if (googleAdsEvent && googleAdsGtag) {
                const userEmail = payload.userEmail?.trim().toLowerCase();
                if (marketingAllowed && userEmail) {
                    googleAdsGtag('set', 'user_data', { email: userEmail });
                }
                googleAdsGtag('event', googleAdsEvent.eventName, { ...googleAdsEvent.params, ...pageParams });
                if (userEmail) googleAdsGtag('set', 'user_data', null);
            }
        }

        if (!marketingAllowed) {
            return;
        }

        const metaEvent = mapMarketingEventToMeta(eventName, payload);
        if (metaEvent) {
            markTrackedPage();
            if (receipt) {
                initMetaPixel(metaEvent.pixelId, undefined, true);
            } else if (payload.userEmail) {
                initMetaPixel(metaEvent.pixelId, { em: payload.userEmail });
            } else {
                initMetaPixel(metaEvent.pixelId);
            }
            trackPixelEvent(metaEvent.pixelId, metaEvent.eventName, metaEvent.params, metaEvent.options);
        }

        const tiktokEvent = mapMarketingEventToTikTok(eventName, payload);
        if (tiktokEvent) {
            markTrackedPage();
            trackTikTokPixelEvent(
                tiktokEvent.pixelId,
                tiktokEvent.eventName,
                tiktokEvent.params,
                tiktokEvent.options,
                Boolean(receipt),
            );
        }
    },
});
