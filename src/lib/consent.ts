'use client';

import { CONSENT_COOKIE_MAX_AGE_DAYS, CONSENT_COOKIE_NAME } from '@/lib/consent-inventory';

export interface ConsentPreferences {
    analytics: boolean;
    marketing: boolean;
    updatedAt?: string;
    version: 2;
    accountUserId?: string;
    analyticsConsentToken?: string;
    marketingConsentToken?: string;
}

const CONSENT_MAX_AGE_SECONDS = CONSENT_COOKIE_MAX_AGE_DAYS * 24 * 60 * 60;
export const CONSENT_SCHEMA_VERSION = 2;
export const CONSENT_STORAGE_KEY = 'ht_consent';
const EMBED_CONSENT_STORAGE_KEY = 'ht_embed_consent';
const pendingAccountKey = (userId: string) => `ht_account_consent_pending:${userId}`;
export const PURCHASE_CONSENT_CATEGORIES = ['analytics', 'marketing'] as const;
export type PurchaseConsentCategory = typeof PURCHASE_CONSENT_CATEGORIES[number];

export const isPurchaseConsentToken = (value: unknown): value is string =>
    typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

const shouldUseSecureAttribute = () => typeof window !== 'undefined' && window.location.protocol === 'https:';
export const isFramedCheckout = () => typeof window !== 'undefined' && Boolean(
    window.top && window.top !== window && window.location?.pathname?.startsWith('/embed/checkout/'),
);

const parsePreferences = (value: string, pendingAccountUserId?: string): ConsentPreferences | null => {
    try {
        const parsed = JSON.parse(value) as Partial<ConsentPreferences> & { expiresAt?: number; guest?: boolean };
        if (
            parsed.version === CONSENT_SCHEMA_VERSION &&
            typeof parsed.analytics === 'boolean' &&
            typeof parsed.marketing === 'boolean' &&
            (typeof parsed.expiresAt !== 'number' || parsed.expiresAt > Date.now())
        ) {
            const accountUserId = pendingAccountUserId ?? (typeof parsed.accountUserId === 'string' ? parsed.accountUserId : undefined);
            // Legacy browser opt-ins could have been copied from a signed-in account.
            if ((parsed.analytics || parsed.marketing) && !accountUserId && parsed.guest !== true) return null;
            return {
                analytics: parsed.analytics,
                marketing: parsed.marketing,
                updatedAt: typeof parsed.updatedAt === 'string' && Number.isFinite(Date.parse(parsed.updatedAt))
                    ? parsed.updatedAt
                    : undefined,
                ...(accountUserId ? { accountUserId } : {}),
                analyticsConsentToken: parsed.analytics && isPurchaseConsentToken(parsed.analyticsConsentToken)
                    ? parsed.analyticsConsentToken
                    : undefined,
                marketingConsentToken: parsed.marketing && isPurchaseConsentToken(parsed.marketingConsentToken)
                    ? parsed.marketingConsentToken
                    : undefined,
                version: CONSENT_SCHEMA_VERSION
            };
        }
    } catch {
        // Ignore malformed stored preferences.
    }
    return null;
};

export const readConsentPreferences = (): ConsentPreferences | null => {
    if (typeof document === 'undefined') {
        return null;
    }

    try {
        const cookie = document.cookie.split(';').map(value => value.trim())
            .find(value => value.startsWith(`${CONSENT_COOKIE_NAME}=`));
        return cookie ? parsePreferences(decodeURIComponent(cookie.slice(CONSENT_COOKIE_NAME.length + 1))) : null;
    } catch {
        return null;
    }
};

export const writeConsentPreferences = (preferences: ConsentPreferences) => {
    if (typeof document === 'undefined') {
        return;
    }

    const normalizedPreferences: ConsentPreferences = {
        ...preferences,
        updatedAt: preferences.updatedAt ?? new Date().toISOString(),
        version: CONSENT_SCHEMA_VERSION
    };

    // Account choices can only be restored from owned browser storage or a verified account.
    const cookiePreferences = preferences.accountUserId
        ? { version: CONSENT_SCHEMA_VERSION, accountBound: true }
        : { ...normalizedPreferences, guest: true };
    const value = encodeURIComponent(JSON.stringify(cookiePreferences));
    const secureAttribute = shouldUseSecureAttribute() ? '; Secure' : '';
    document.cookie = `${CONSENT_COOKIE_NAME}=${value}; Max-Age=${CONSENT_MAX_AGE_SECONDS}; Path=/; SameSite=Lax${secureAttribute}`;
};

export const clearConsentPreferences = () => {
    if (typeof document === 'undefined') {
        return;
    }

    const framed = isFramedCheckout();
    if (!framed) {
        const secureAttribute = shouldUseSecureAttribute() ? '; Secure' : '';
        try { document.cookie = `${CONSENT_COOKIE_NAME}=; Max-Age=0; Path=/; SameSite=Lax${secureAttribute}`; } catch { /* Cookie access is unavailable. */ }
        try { window.localStorage.removeItem(CONSENT_STORAGE_KEY); } catch { /* Storage is unavailable. */ }
    }
    try { window.sessionStorage.removeItem(framed ? EMBED_CONSENT_STORAGE_KEY : CONSENT_STORAGE_KEY); }
    catch { /* Storage is unavailable. */ }
};

const readStoredPreferences = (storage: 'localStorage' | 'sessionStorage', key: string, pendingAccountUserId?: string) => {
    try {
        const value = window[storage].getItem(key);
        return value ? parsePreferences(value, pendingAccountUserId) : null;
    } catch {
        return null;
    }
};

export const readPendingAccountPreferences = (userId: string) =>
    readStoredPreferences('localStorage', pendingAccountKey(userId), userId);

export function writePendingAccountPreferences(userId: string, preferences: ConsentPreferences) {
    const { analytics, marketing, updatedAt, version } = preferences;
    try { window.localStorage.setItem(pendingAccountKey(userId), JSON.stringify({ analytics, marketing, updatedAt, version })); }
    catch { /* The same-tab account sync can still send the explicit choice. */ }
}

export function clearPendingAccountPreferences(userId: string, updatedAt?: string) {
    const pending = readPendingAccountPreferences(userId);
    if (!pending || pending.updatedAt !== updatedAt) return;
    try { window.localStorage.removeItem(pendingAccountKey(userId)); } catch { /* Already synced. */ }
}

/** Pass null to consider only guest preferences. Omitting the owner considers all preferences in this browser scope. */
export function readBrowserConsentPreferences(accountUserId?: string | null): ConsentPreferences | null {
    if (typeof window === 'undefined') return null;
    // Some browsers share localStorage between a hosted page and an iframe.
    // Keep an opt-in for framed checkout in its own tab-level scope.
    const candidates = isFramedCheckout()
        ? [readStoredPreferences('sessionStorage', EMBED_CONSENT_STORAGE_KEY)]
        : [
            readConsentPreferences(),
            readStoredPreferences('sessionStorage', CONSENT_STORAGE_KEY),
            readStoredPreferences('localStorage', CONSENT_STORAGE_KEY),
        ];
    return candidates.reduce<ConsentPreferences | null>((latest, candidate) => {
        if (!candidate || (accountUserId !== undefined && (candidate.accountUserId ?? null) !== accountUserId)) return latest;
        if (!latest) return candidate;
        const latestAt = latest.updatedAt ? Date.parse(latest.updatedAt) : 0;
        const candidateAt = candidate.updatedAt ? Date.parse(candidate.updatedAt) : 0;
        return candidateAt >= latestAt ? candidate : latest;
    }, null);
}

export function writeBrowserConsentPreferences(preferences: ConsentPreferences) {
    const normalized = { ...preferences, updatedAt: preferences.updatedAt ?? new Date().toISOString() };
    const value = JSON.stringify({
        ...normalized,
        guest: preferences.accountUserId ? undefined : true,
        expiresAt: Date.now() + CONSENT_MAX_AGE_SECONDS * 1000,
    });
    const framed = isFramedCheckout();
    if (!framed) {
        try { writeConsentPreferences(normalized); } catch { /* Cookies are unavailable. */ }
        try {
            window.localStorage.setItem(CONSENT_STORAGE_KEY, value);
            return;
        } catch { /* Keep the same choice for this tab if possible. */ }
    }
    try { window.sessionStorage.setItem(framed ? EMBED_CONSENT_STORAGE_KEY : CONSENT_STORAGE_KEY, value); }
    catch { /* An unavailable store cannot authorise future purchase measurement. */ }
}

export function getPurchaseConsentTokens(
    allowed: Pick<ConsentPreferences, PurchaseConsentCategory>,
    accountUserId: string | undefined,
) {
    const stored = readBrowserConsentPreferences();
    if (!stored || stored.accountUserId !== accountUserId) return {};

    const tokens = {
        analyticsConsentToken: allowed.analytics && stored.analytics
            ? stored.analyticsConsentToken ?? globalThis.crypto?.randomUUID?.()
            : undefined,
        marketingConsentToken: allowed.marketing && stored.marketing
            ? stored.marketingConsentToken ?? globalThis.crypto?.randomUUID?.()
            : undefined,
    };
    if ((tokens.analyticsConsentToken && !stored.analyticsConsentToken) ||
        (tokens.marketingConsentToken && !stored.marketingConsentToken)) {
        writeBrowserConsentPreferences({
            ...stored,
            analyticsConsentToken: tokens.analyticsConsentToken ?? stored.analyticsConsentToken,
            marketingConsentToken: tokens.marketingConsentToken ?? stored.marketingConsentToken,
        });
        const persisted = readBrowserConsentPreferences();
        if (!persisted || persisted.accountUserId !== accountUserId) return {};
        return {
            analyticsConsentToken: allowed.analytics ? persisted.analyticsConsentToken : undefined,
            marketingConsentToken: allowed.marketing ? persisted.marketingConsentToken : undefined,
        };
    }
    return tokens;
}
