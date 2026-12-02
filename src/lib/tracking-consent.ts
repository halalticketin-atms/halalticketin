'use client';

import { teardownMetaPixel } from '@/lib/meta-pixel';
import { isFramedCheckout, readBrowserConsentPreferences } from '@/lib/consent';
import { updateGoogleTagConsent } from '@/lib/marketing-tracking/google-tag';
import { clearCampaignAttribution } from '@/lib/utm-tracking';

export interface TrackingConsentState {
    analytics: boolean;
    marketing: boolean;
}

type TrackingConsentWindow = Window & {
    ttq?: {
        disableCookie?: () => void;
        revokeConsent?: () => void;
    };
};

const GOOGLE_ANALYTICS_COOKIE_PREFIXES = ['_ga', '_gid', '_gat'];
const GOOGLE_ADS_COOKIE_PREFIXES = ['_gcl'];
const TIKTOK_COOKIE_PREFIXES = ['_ttp', '_tt_enable_cookie', 'ttcsid', 'ttclid'];

const getCookieNames = () => {
    if (typeof document === 'undefined') {
        return [];
    }

    try {
        return document.cookie.split(';')
            .map((cookie) => cookie.trim().split('=')[0])
            .filter(Boolean);
    } catch { return []; }
};

const getCookieDomains = () => {
    if (typeof window === 'undefined') {
        return [null];
    }

    const hostname = window.location.hostname;
    const labels = hostname.split('.').filter(Boolean);
    const registrableDomain = labels.length >= 2 ? labels.slice(-2).join('.') : hostname;

    return Array.from(new Set([
        null,
        hostname,
        `.${hostname}`,
        registrableDomain,
        `.${registrableDomain}`,
    ]));
};

const deleteCookiesByPrefix = (prefixes: string[]) => {
    if (typeof document === 'undefined') {
        return;
    }

    const secureAttribute =
        typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
    const names = getCookieNames().filter((name) =>
        prefixes.some((prefix) => name === prefix || name.startsWith(`${prefix}_`)),
    );

    for (const name of names) {
        for (const domain of getCookieDomains()) {
            const domainAttribute = domain ? `; Domain=${domain}` : '';
            try {
                document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax${domainAttribute}${secureAttribute}`;
                if (secureAttribute) {
                    document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=None; Secure; Partitioned${domainAttribute}`;
                }
            } catch { /* The embedding browser can restrict cookie access. */ }
        }
    }
};

const clearOptionalBrowserStorage = ({ analytics, marketing }: TrackingConsentState) => {
    clearCampaignAttribution({ analytics: !analytics, marketing: !marketing });
    // Completed-purchase records belong to hosted receipts. Some browsers expose that store to frames.
    if (isFramedCheckout()) return;
    for (const storageName of ['localStorage', 'sessionStorage'] as const) {
        try {
            const storage = window[storageName];
            for (const key of Object.keys(storage)) {
                const analyticsKey = key.startsWith('ht_purchase_tracked:ga4:');
                const marketingKey = key.startsWith('ht_purchase_tracked:') && !analyticsKey;
                const sharedKey = key.startsWith('ht_data_layer_purchase_tracked:');
                const legacyCheckoutKey = key.startsWith('ht_initiate_checkout:');
                if ((!analytics && analyticsKey) || (!marketing && marketingKey) ||
                    ((!analytics && !marketing) && sharedKey) ||
                    ((!analytics || !marketing) && legacyCheckoutKey)) {
                    storage.removeItem(key);
                }
            }
        } catch { /* The embedding browser can restrict storage access. */ }
    }
};

export const applyTrackingConsent = (consent: TrackingConsentState, options: {
    storageConsent?: TrackingConsentState | false;
} = {}) => {
    if (typeof window === 'undefined') {
        return;
    }

    const { analytics, marketing } = consent;
    const trackingWindow = window as TrackingConsentWindow;
    updateGoogleTagConsent({ analyticsAllowed: analytics, marketingAllowed: marketing });

    if (!marketing) {
        teardownMetaPixel({ clearCookies: false });
        try { trackingWindow.ttq?.revokeConsent?.(); } catch { /* An SDK can fail independently of cleanup. */ }
        try { trackingWindow.ttq?.disableCookie?.(); } catch { /* An SDK can fail independently of cleanup. */ }
    }

    const storageConsent = options.storageConsent ?? consent;
    if (!storageConsent || (options.storageConsent === undefined && isFramedCheckout() && !readBrowserConsentPreferences())) return;
    if (!storageConsent.marketing) {
        deleteCookiesByPrefix([...TIKTOK_COOKIE_PREFIXES, ...GOOGLE_ADS_COOKIE_PREFIXES, '_fbp', '_fbc']);
    }
    if (!storageConsent.analytics) {
        deleteCookiesByPrefix(GOOGLE_ANALYTICS_COOKIE_PREFIXES);
    }
    if (!storageConsent.analytics || !storageConsent.marketing) clearOptionalBrowserStorage(storageConsent);
};
