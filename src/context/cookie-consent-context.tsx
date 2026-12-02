'use client';

import { createContext, startTransition, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
    CONSENT_STORAGE_KEY,
    clearPendingAccountPreferences,
    readBrowserConsentPreferences,
    readPendingAccountPreferences,
    writeBrowserConsentPreferences,
    writePendingAccountPreferences,
    type ConsentPreferences,
} from '@/lib/consent';
import { CONSENT_EVENT_VERSION, logConsentEvent, type ConsentEventSource } from '@/lib/consent-events';
import { useOptionalAuth } from '@/context/auth-context';
import api, { getAuthIdentityRevision, getAuthToken } from '@/lib/api';
import { ConsentAccountSync, type AccountConsentRecord } from '@/lib/consent-account-sync';
import { flushPurchaseConsentWithdrawals, queuePurchaseConsentWithdrawal } from '@/lib/consent-withdrawals';
import { applyTrackingConsent, type TrackingConsentState } from '@/lib/tracking-consent';
import { clearLegacyCampaignAttribution } from '@/lib/utm-tracking';

interface CookieConsentContextValue {
    analyticsAllowed: boolean;
    marketingAllowed: boolean;
    consentReady: boolean;
    isConsentIdentityUnverified: boolean;
    isOptionalTrackingRestricted: boolean;
    analyticsPreference: boolean;
    marketingPreference: boolean;
    hasResponded: boolean;
    isBannerVisible: boolean;
    showDetailedPreferences: boolean;
    consentSource: ConsentEventSource;
    setConsentNeeded: (
        needed: { analytics?: boolean; marketing?: boolean },
        source?: ConsentEventSource
    ) => void;
    setMarketingNeeded: (needed: boolean, source?: ConsentEventSource) => void;
    setBuyerTrackingBlocked: (blocked: boolean) => void;
    confirmBuyerTrackingBlocked: (blocked: boolean) => void;
    acceptAll: () => void;
    rejectOptional: () => void;
    rejectMarketing: () => void;
    savePreferences: (preferences: { analytics: boolean; marketing: boolean }) => void;
    openPreferences: (source?: ConsentEventSource) => void;
    closeBanner: () => void;
}

const CookieConsentContext = createContext<CookieConsentContextValue | undefined>(undefined);

const DEFAULT_PREFERENCES: ConsentPreferences = { analytics: false, marketing: false, version: 2 };
const ACCOUNT_CONSENT_ENDPOINT = '/api/v1/auth/me/consent';
const BUYER_TRACKING_RESTRICTION_KEY = 'ht_under18_tracking';

const preferencesForAccount = (preferences: ConsentPreferences | null | undefined, userId: string | null) =>
    (preferences?.accountUserId ?? null) === userId ? preferences ?? null : null;

const readBuyerTrackingRestriction = () => {
    try { return window.sessionStorage.getItem(BUYER_TRACKING_RESTRICTION_KEY) === '1'; }
    catch { return false; }
};

const accountRequestOwner = (identity?: number) => {
    const token = getAuthToken();
    if (!token || identity === undefined || getAuthIdentityRevision() !== identity) {
        throw new Error('Session changed before consent could sync');
    }
    return { token, identity };
};

const writeAccountPreferences = async ({ analytics, marketing, updatedAt, version }: ConsentPreferences, identity?: number) =>
    api.patch(ACCOUNT_CONSENT_ENDPOINT, { analytics, marketing, updatedAt, version }, {
        keepalive: true,
        authOwner: accountRequestOwner(identity),
    });

const syncOwnedPreference = async (userId: string, identity: number | undefined, choice: ConsentPreferences) => {
    await writeAccountPreferences(choice, identity);
    clearPendingAccountPreferences(userId, choice.updatedAt);
};

const isKnownMinor = (dateOfBirth: string | null | undefined) => {
    if (!dateOfBirth || !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) return false;
    const today = new Date();
    const cutoff = `${today.getUTCFullYear() - 18}${today.toISOString().slice(4, 10)}`;
    return dateOfBirth > cutoff;
};

export function CookieConsentProvider({ children }: { children: React.ReactNode }) {
    const isEmbedRoute = Boolean(usePathname()?.startsWith('/embed'));
    const auth = useOptionalAuth();
    const authUserId = auth?.user?.id ?? null;
    const authIdentity = auth?.verifiedIdentityRevision;
    const isConsentIdentityUnverified = !authUserId && Boolean(auth?.isLoading || auth?.error);
    const isMinor = isKnownMinor(auth?.user?.dateOfBirth);
    const [storedPreferences, setPreferences] = useState<ConsentPreferences | null>();
    const currentPreferences = useRef<ConsentPreferences | null>(null);
    const appliedTracking = useRef<{ analytics: boolean; marketing: boolean } | null>(null);
    const [buyerTrackingBlocked, setBuyerBlocked] = useState(false);
    const buyerBlocked = useRef(false);
    const [confirmedBuyerTrackingBlocked, setConfirmedBuyerBlocked] = useState<boolean>();
    const confirmedBuyerBlocked = useRef(false);
    const [hydratedIdentity, setHydratedIdentity] = useState<number>();
    const [neededSource, setNeededSource] = useState<ConsentEventSource | null>(null);
    const [preferencesSource, setPreferencesSource] = useState<ConsentEventSource | null>(null);
    const accountSync = useRef(new ConsentAccountSync());

    const preferences = preferencesForAccount(storedPreferences, authUserId);
    const storageReady = storedPreferences !== undefined && confirmedBuyerTrackingBlocked !== undefined;
    const hasResponded = Boolean(preferences);
    const accountChoiceReady = !authUserId || isMinor || (authIdentity !== undefined && hydratedIdentity === authIdentity);
    const consentReady = storageReady && !auth?.isLoading && !isConsentIdentityUnverified && accountChoiceReady;
    const isOptionalTrackingRestricted = isMinor || buyerTrackingBlocked || confirmedBuyerTrackingBlocked === true;
    const analyticsPreference = preferences?.analytics === true;
    const marketingPreference = preferences?.marketing === true;
    const analyticsAllowed = consentReady && !isOptionalTrackingRestricted && analyticsPreference;
    const marketingAllowed = consentReady && !isOptionalTrackingRestricted && marketingPreference;
    const showDetailedPreferences = preferencesSource !== null;
    const isBannerVisible = showDetailedPreferences || (consentReady && !isOptionalTrackingRestricted && !hasResponded && neededSource !== null);
    const consentSource = preferencesSource ?? neededSource ?? 'event_page';

    const applyLocalPreferences = useCallback((stored: ConsentPreferences | null) => {
        currentPreferences.current = stored;
        setPreferences(stored);
    }, []);

    const syncTracking = useCallback((
        analytics: boolean,
        marketing: boolean,
        { force, storageConsent }: { force?: boolean; storageConsent?: TrackingConsentState | false } = {},
    ) => {
        const last = appliedTracking.current;
        if (!force && last?.analytics === analytics && last?.marketing === marketing) return;
        appliedTracking.current = { analytics, marketing };
        applyTrackingConsent({ analytics, marketing }, { storageConsent });
    }, []);

    const setBuyerTrackingBlocked = useCallback((blocked: boolean) => {
        buyerBlocked.current = blocked;
        if (blocked) syncTracking(false, false, { storageConsent: false });
        setBuyerBlocked(blocked);
    }, [syncTracking]);

    const confirmBuyerTrackingBlocked = useCallback((blocked: boolean) => {
        if (confirmedBuyerBlocked.current === blocked) return;
        confirmedBuyerBlocked.current = blocked;
        try {
            if (blocked) window.sessionStorage.setItem(BUYER_TRACKING_RESTRICTION_KEY, '1');
            else window.sessionStorage.removeItem(BUYER_TRACKING_RESTRICTION_KEY);
        } catch { /* The restriction still applies in this tab. */ }
        if (blocked) syncTracking(false, false, { force: true });
        setConfirmedBuyerBlocked(blocked);
    }, [syncTracking]);

    useEffect(() => {
        clearLegacyCampaignAttribution();
        startTransition(() => {
            applyLocalPreferences(readBrowserConsentPreferences());
            confirmedBuyerBlocked.current = confirmedBuyerBlocked.current || readBuyerTrackingRestriction();
            setConfirmedBuyerBlocked(confirmedBuyerBlocked.current);
        });
        void flushPurchaseConsentWithdrawals();
    }, [applyLocalPreferences]);

    useEffect(() => {
        if (consentReady || isMinor || appliedTracking.current) {
            syncTracking(analyticsAllowed, marketingAllowed, {
                storageConsent: buyerBlocked.current && !isMinor && !confirmedBuyerBlocked.current ? false : undefined,
            });
        }
    }, [analyticsAllowed, consentReady, isMinor, marketingAllowed, syncTracking]);

    const setConsentNeeded = useCallback((
        needed: { analytics?: boolean; marketing?: boolean },
        source: ConsentEventSource = 'event_page',
    ) => setNeededSource(needed.analytics || needed.marketing ? source : null), []);

    const setMarketingNeeded = useCallback((needed: boolean, source?: ConsentEventSource) => {
        setConsentNeeded({ marketing: needed }, source);
    }, [setConsentNeeded]);

    useEffect(() => {
        const sync = accountSync.current;
        sync.setIdentity(authUserId);
        let disposed = false;

        const refreshAccount = () => {
            if (!authUserId || isMinor) return;
            const applyAccountPreference = (choice: ConsentPreferences) => {
                const stored = preferencesForAccount(readBrowserConsentPreferences(), authUserId);
                const next: ConsentPreferences = {
                    ...choice,
                    accountUserId: authUserId,
                    analyticsConsentToken: choice.analytics ? stored?.analyticsConsentToken : undefined,
                    marketingConsentToken: choice.marketing ? stored?.marketingConsentToken : undefined,
                };
                if ((stored?.analytics && !next.analytics) || (stored?.marketing && !next.marketing)) {
                    queuePurchaseConsentWithdrawal(stored, next);
                    syncTracking(Boolean(appliedTracking.current?.analytics && next.analytics), Boolean(appliedTracking.current?.marketing && next.marketing), {
                        force: true, storageConsent: next,
                    });
                }
                writeBrowserConsentPreferences(next);
                applyLocalPreferences(next);
            };
            void sync.hydrate(authUserId, {
                load: async () => {
                    const response = await api.get<AccountConsentRecord>(
                        ACCOUNT_CONSENT_ENDPOINT,
                        { cache: 'no-store', authOwner: accountRequestOwner(authIdentity) },
                    );
                    accountRequestOwner(authIdentity);
                    return response;
                },
                readLocal: () => readPendingAccountPreferences(authUserId) ??
                    preferencesForAccount(currentPreferences.current, authUserId),
                applyPending: applyAccountPreference,
                applyRemote: (remote) => {
                    if (!remote) {
                        applyLocalPreferences(null);
                        return;
                    }
                    const pending = readPendingAccountPreferences(authUserId);
                    if (pending?.updatedAt && remote.updatedAt && Date.parse(pending.updatedAt) <= Date.parse(remote.updatedAt)) {
                        clearPendingAccountPreferences(authUserId, pending.updatedAt);
                    }
                    applyAccountPreference(remote);
                },
                write: choice => syncOwnedPreference(authUserId, authIdentity, choice),
            }).then(isCurrent => {
                if (isCurrent && !disposed) setHydratedIdentity(authIdentity);
            }).catch(() => {
                // The account choice is checked again when the tab regains focus or connectivity.
            });
        };
        refreshAccount();

        const syncBrowser = (event?: StorageEvent) => {
            if (event && event.key !== CONSENT_STORAGE_KEY && event.key !== null) return;
            const previous = preferencesForAccount(currentPreferences.current, authUserId);
            const browserPreferences = readBrowserConsentPreferences();
            const stored = preferencesForAccount(browserPreferences, authUserId);
            if (authUserId && !stored) return;
            if (previous?.updatedAt !== stored?.updatedAt || previous?.analytics !== stored?.analytics || previous?.marketing !== stored?.marketing) {
                if (!stored?.analytics || !stored?.marketing) {
                    const next = stored ?? DEFAULT_PREFERENCES;
                    // A change owned by someone else disconnects local tracking
                    // without withdrawing the current buyer's order consent.
                    if (!browserPreferences || stored) queuePurchaseConsentWithdrawal(previous, next);
                    // Stop the revoked categories before React's next render.
                    syncTracking(Boolean(appliedTracking.current?.analytics && next.analytics), Boolean(appliedTracking.current?.marketing && next.marketing), {
                        force: true, storageConsent: next,
                    });
                }
                applyLocalPreferences(stored);
            }
        };

        const refresh = () => {
            if (document.visibilityState === 'hidden') return;
            syncBrowser();
            refreshAccount();
            void flushPurchaseConsentWithdrawals();
        };
        window.addEventListener('storage', syncBrowser);
        window.addEventListener('focus', refresh);
        window.addEventListener('online', refresh);
        window.addEventListener('pageshow', refresh);
        document.addEventListener('visibilitychange', refresh);
        return () => {
            disposed = true;
            if (authUserId) sync.cancelHydration(authUserId);
            window.removeEventListener('storage', syncBrowser);
            window.removeEventListener('focus', refresh);
            window.removeEventListener('online', refresh);
            window.removeEventListener('pageshow', refresh);
            document.removeEventListener('visibilitychange', refresh);
        };
    }, [applyLocalPreferences, authIdentity, authUserId, isMinor, syncTracking]);

    const persistPreferences = useCallback((
        preferenceInput: { analytics: boolean; marketing: boolean },
    ) => {
        if (authUserId && authIdentity !== getAuthIdentityRevision()) {
            syncTracking(false, false, { storageConsent: false });
            return;
        }
        const stored = preferencesForAccount(readBrowserConsentPreferences(), authUserId) ??
            preferencesForAccount(currentPreferences.current, authUserId);
        if (isConsentIdentityUnverified && (preferenceInput.analytics || preferenceInput.marketing)) return;
        const analytics = !isMinor && preferenceInput.analytics;
        const marketing = !isMinor && preferenceInput.marketing;
        const previousTimestamp = stored?.updatedAt ? Date.parse(stored.updatedAt) : 0;
        const next: ConsentPreferences = {
            analytics,
            marketing,
            accountUserId: authUserId ?? undefined,
            updatedAt: new Date(Math.max(Date.now(), previousTimestamp + 1)).toISOString(),
            version: 2,
            analyticsConsentToken: analytics
                ? stored?.analyticsConsentToken ?? globalThis.crypto?.randomUUID?.()
                : undefined,
            marketingConsentToken: marketing
                ? stored?.marketingConsentToken ?? globalThis.crypto?.randomUUID?.()
                : undefined,
        };
        const action = stored ? 'updated' : analytics || marketing ? 'accepted' : 'rejected';
        if (!analytics || !marketing) queuePurchaseConsentWithdrawal(stored, next, true);
        const canTrack = !auth?.isLoading && !isConsentIdentityUnverified && !buyerBlocked.current && !confirmedBuyerBlocked.current;
        syncTracking(canTrack && analytics, canTrack && marketing, { force: true, storageConsent: next });
        writeBrowserConsentPreferences(next);
        applyLocalPreferences(next);
        setPreferencesSource(null);

        if (authUserId) {
            setHydratedIdentity(authIdentity);
            writePendingAccountPreferences(authUserId, next);
            void accountSync.current.persist(authUserId, next, choice => syncOwnedPreference(authUserId, authIdentity, choice)).catch(() => {
                // The saved browser choice is retried when the account sync runs again.
            });
        } else if (isConsentIdentityUnverified) {
            // A valid session can still save a refusal while its profile request is unavailable.
            void writeAccountPreferences(next, getAuthIdentityRevision()).catch(() => undefined);
        }
        void logConsentEvent({
            action,
            analytics,
            marketing,
            source: isEmbedRoute ? 'embed' : consentSource,
            version: CONSENT_EVENT_VERSION,
        });
    }, [applyLocalPreferences, auth?.isLoading, authIdentity, authUserId, consentSource, isConsentIdentityUnverified, isEmbedRoute, isMinor, syncTracking]);

    const acceptAll = useCallback(() => persistPreferences({ analytics: true, marketing: true }), [persistPreferences]);
    const rejectOptional = useCallback(() => persistPreferences({ analytics: false, marketing: false }), [persistPreferences]);
    const openPreferences = useCallback((source: ConsentEventSource = 'footer') => setPreferencesSource(source), []);
    const closeBanner = useCallback(() => setPreferencesSource(null), []);

    const contextValue = useMemo<CookieConsentContextValue>(() => ({
        analyticsAllowed,
        marketingAllowed,
        consentReady,
        isConsentIdentityUnverified,
        isOptionalTrackingRestricted,
        analyticsPreference,
        marketingPreference,
        hasResponded,
        isBannerVisible,
        showDetailedPreferences,
        consentSource,
        setConsentNeeded,
        setMarketingNeeded,
        setBuyerTrackingBlocked,
        confirmBuyerTrackingBlocked,
        acceptAll,
        rejectOptional,
        rejectMarketing: rejectOptional,
        savePreferences: persistPreferences,
        openPreferences,
        closeBanner,
    }), [
        acceptAll, analyticsAllowed, analyticsPreference, closeBanner, confirmBuyerTrackingBlocked, consentReady, consentSource, hasResponded,
        isBannerVisible, isConsentIdentityUnverified, isOptionalTrackingRestricted, marketingAllowed, marketingPreference, openPreferences,
        persistPreferences, rejectOptional, setBuyerTrackingBlocked, setConsentNeeded, setMarketingNeeded,
        showDetailedPreferences,
    ]);

    return <CookieConsentContext.Provider value={contextValue}>{children}</CookieConsentContext.Provider>;
}

export function useCookieConsent() {
    const context = useContext(CookieConsentContext);
    if (!context) {
        throw new Error('useCookieConsent must be used within a CookieConsentProvider');
    }
    return context;
}
