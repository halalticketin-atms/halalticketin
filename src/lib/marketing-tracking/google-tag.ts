import { markTrackedPage } from './document-scope';
import type { MarketingEventPayload } from './events';

declare global {
    interface Window {
        [flag: `ga-disable-${string}`]: boolean | undefined;
        dataLayer?: unknown[];
        gtag?: (...args: unknown[]) => void;
        __htGoogleTagInitialized?: boolean;
        __htGoogleConsentDefaultSet?: boolean;
        __htConfiguredGoogleTagDestinations?: Map<string, string | undefined>;
        __htCompletedReceiptAnalytics?: Set<string>;
    }
}

interface ReceiptTagOptions {
    orderId: string;
    clientId?: string;
    campaignParams?: MarketingEventPayload['campaignParams'];
}

const GOOGLE_TAG_SCRIPT_SELECTOR = 'script[data-ht-google-tag="true"]';

const getOrCreateGtag = () => {
    if (typeof window === 'undefined') {
        return null;
    }

    window.dataLayer = window.dataLayer ?? [];
    if (typeof window.gtag !== 'function') {
        window.gtag = function () {
            // gtag.js recognises queued commands by their Arguments object.
            // eslint-disable-next-line prefer-rest-params
            window.dataLayer?.push(arguments);
        };
    }

    // Register the default before booting the first consented destination.
    if (!window.__htGoogleConsentDefaultSet) {
        window.gtag('consent', 'default', {
            ad_storage: 'denied',
            analytics_storage: 'denied',
            ad_user_data: 'denied',
            ad_personalization: 'denied',
        });
        window.__htGoogleConsentDefaultSet = true;
    }

    if (!window.__htGoogleTagInitialized) {
        window.gtag('js', new Date());
        window.__htGoogleTagInitialized = true;
    }

    return window.gtag;
};

const ensureGoogleTagLibrary = (destinationId: string) => {
    if (typeof document === 'undefined' || document.querySelector(GOOGLE_TAG_SCRIPT_SELECTOR)) {
        return;
    }

    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(destinationId)}`;
    script.dataset.htGoogleTag = 'true';
    document.head.appendChild(script);
};

export interface GoogleTagConsentState {
    analyticsAllowed: boolean;
    marketingAllowed: boolean;
}

const buildGoogleConsentUpdate = ({
    analyticsAllowed,
    marketingAllowed,
}: GoogleTagConsentState) => ({
    analytics_storage: analyticsAllowed ? 'granted' : 'denied',
    ad_storage: marketingAllowed ? 'granted' : 'denied',
    ad_user_data: marketingAllowed ? 'granted' : 'denied',
    ad_personalization: marketingAllowed ? 'granted' : 'denied',
});

export function updateGoogleTagConsent(consent: GoogleTagConsentState) {
    if (typeof window === 'undefined' || !window.gtag || window.__htLeavingTrackedPage) return;
    for (const id of window.__htConfiguredGoogleTagDestinations?.keys() ?? []) {
        if (id.startsWith('G-')) {
            window[`ga-disable-${id}`] = !consent.analyticsAllowed || window.__htCompletedReceiptAnalytics?.has(id) === true;
        }
    }
    window.gtag('consent', 'update', buildGoogleConsentUpdate(consent));
}

export function stopReceiptAnalytics(measurementId: string) {
    (window.__htCompletedReceiptAnalytics ??= new Set()).add(measurementId);
    window[`ga-disable-${measurementId}`] = true;
}

export function googlePageLocation(
    campaignParams: Partial<Record<'utm_source' | 'utm_medium' | 'utm_campaign', string>> | undefined,
    clickIds: Partial<Record<'gclid' | 'gbraid' | 'wbraid', string>> | undefined,
    consent: GoogleTagConsentState,
) {
    if (typeof window === 'undefined' || !window.location?.href) return undefined;
    const source = new URL(window.location.href);
    const page = new URL(source.pathname, source.origin);
    if (consent.analyticsAllowed) {
        for (const name of ['utm_source', 'utm_medium', 'utm_campaign'] as const) {
            const value = campaignParams ? campaignParams[name] : source.searchParams.get(name);
            if (value) page.searchParams.set(name, value.slice(0, 255));
        }
    }
    if (consent.marketingAllowed) {
        for (const name of ['gclid', 'gbraid', 'wbraid'] as const) {
            const value = clickIds ? clickIds[name] : source.searchParams.get(name);
            if (value) page.searchParams.set(name, value.slice(0, 512));
        }
    }
    return page.href;
}

export const configureGoogleTagDestination = (
    destinationId: string,
    consent: GoogleTagConsentState,
    pageLocation?: string,
    receipt?: ReceiptTagOptions,
) => {
    const allowed = destinationId.startsWith('G-') ? consent.analyticsAllowed : consent.marketingAllowed;
    if (!destinationId || !allowed || (typeof window !== 'undefined' && window.__htLeavingTrackedPage)) return null;
    const gtag = getOrCreateGtag();
    if (!gtag) return null;
    markTrackedPage();
    updateGoogleTagConsent(consent);
    const configured = window.__htConfiguredGoogleTagDestinations ??= new Map();
    if (!configured.has(destinationId) || (pageLocation && configured.get(destinationId) !== pageLocation)) {
        gtag('config', destinationId, {
            send_page_view: false,
            ...(configured.has(destinationId) && { update: true }),
            ...(pageLocation && { page_location: pageLocation }),
            ...(receipt && {
                cookie_prefix: `ht_receipt_${receipt.orderId.replaceAll('-', '')}`,
                cookie_path: '/checkout/success',
                cookie_domain: 'none',
                cookie_expires: 60,
                cookie_update: false,
                allow_ad_personalization_signals: false,
                allow_google_signals: false,
                page_referrer: '',
                ...(receipt.clientId && { client_id: receipt.clientId }),
                ...(receipt.campaignParams?.utm_source && { campaign_source: receipt.campaignParams.utm_source }),
                ...(receipt.campaignParams?.utm_medium && { campaign_medium: receipt.campaignParams.utm_medium }),
                ...(receipt.campaignParams?.utm_campaign && { campaign_name: receipt.campaignParams.utm_campaign }),
            }),
        });
        configured.set(destinationId, pageLocation);
    }
    ensureGoogleTagLibrary(destinationId);
    return gtag;
};

export function getGoogleAnalyticsAttribution(measurementId: string): Promise<
    { measurementId: string; clientId: string; sessionId?: string } | undefined
> {
    if (typeof window === 'undefined' || !window.gtag ||
        !window.__htConfiguredGoogleTagDestinations?.has(measurementId)) return Promise.resolve(undefined);
    const gtag = window.gtag;
    return new Promise((resolve) => {
        let clientId: string | undefined;
        let sessionId: string | undefined;
        let callbacks = 0;
        const finish = () => {
            clearTimeout(timeout);
            resolve(clientId ? { measurementId, clientId, ...(sessionId && { sessionId }) } : undefined);
        };
        // Checkout must still work when the library is blocked or slow.
        const timeout = setTimeout(finish, 250);
        const received = () => { if (++callbacks === 2) finish(); };
        gtag('get', measurementId, 'client_id', (value: unknown) => {
            if (typeof value === 'string' && value.length <= 128 && value.trim()) clientId = value.trim();
            received();
        });
        gtag('get', measurementId, 'session_id', (value: unknown) => {
            if ((typeof value === 'number' || typeof value === 'string') && /^[1-9]\d{0,15}$/.test(String(value))) {
                sessionId = String(value);
            }
            received();
        });
    });
}
