import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    CONSENT_STORAGE_KEY,
    clearConsentPreferences,
    clearPendingAccountPreferences,
    getPurchaseConsentTokens,
    readBrowserConsentPreferences,
    readConsentPreferences,
    readPendingAccountPreferences,
    writeBrowserConsentPreferences,
    writeConsentPreferences,
    writePendingAccountPreferences,
} from './consent';

describe('consent preferences v2', () => {
    beforeEach(() => {
        vi.stubGlobal('document', { cookie: '' });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('writes analytics and marketing with version 2', () => {
        writeConsentPreferences({ analytics: true, marketing: false, version: 2 });

        expect(readConsentPreferences()).toMatchObject({
            analytics: true,
            marketing: false,
            version: 2,
        });
    });

    it('treats version 1 marketing-only cookies as stale', () => {
        document.cookie = `ht_consent=${encodeURIComponent(JSON.stringify({ marketing: true, version: 1 }))}; Path=/`;

        expect(readConsentPreferences()).toBeNull();
    });

    it('preserves a legacy refusal', () => {
        document.cookie = `ht_consent=${encodeURIComponent(JSON.stringify({ analytics: false, marketing: false, version: 2 }))}; Path=/`;

        expect(readConsentPreferences()).toMatchObject({ analytics: false, marketing: false });
    });

    it('requires a new choice for a legacy grant without a known owner in any browser store', () => {
        const legacyGrant = JSON.stringify({ analytics: true, marketing: false, version: 2 });
        document.cookie = `ht_consent=${encodeURIComponent(legacyGrant)}; Path=/`;
        vi.stubGlobal('window', {
            localStorage: { getItem: () => legacyGrant },
            sessionStorage: { getItem: () => legacyGrant },
        });

        expect(readBrowserConsentPreferences()).toBeNull();
        expect(getPurchaseConsentTokens({ analytics: true, marketing: true }, undefined)).toEqual({});
    });

    it('ignores a legacy iframe session grant on a hosted page', () => {
        const session = new Map([['ht_embed_consent', JSON.stringify({
            analytics: true, marketing: true, updatedAt: '2026-06-15T20:00:00.000Z', version: 2, guest: true,
        })]]);
        const stored = new Map<string, string>();
        vi.stubGlobal('window', {
            location: { protocol: 'https:' },
            sessionStorage: { getItem: (key: string) => session.get(key) },
            localStorage: {
                getItem: (key: string) => stored.get(key),
                setItem: (key: string, value: string) => stored.set(key, value),
            },
        });

        expect(readBrowserConsentPreferences()).toBeNull();
        writeBrowserConsentPreferences({ analytics: true, marketing: false, updatedAt: '2026-06-15T21:00:00.000Z', version: 2 });
        expect(stored.has(CONSENT_STORAGE_KEY)).toBe(true);
        expect(readBrowserConsentPreferences()).toMatchObject({ analytics: true, marketing: false });
        const granted = getPurchaseConsentTokens({ analytics: true, marketing: true }, undefined);
        expect(granted.analyticsConsentToken).toBeTruthy();
        expect(granted.marketingConsentToken).toBeUndefined();
        expect(getPurchaseConsentTokens({ analytics: true, marketing: false }, undefined)).toEqual(granted);
    });

    it('keeps a framed checkout grant separate from an earlier hosted refusal in shared browser storage', () => {
        const shared = new Map<string, string>();
        const session = new Map<string, string>();
        const storage = (values: Map<string, string>) => ({
            getItem: (key: string) => values.get(key),
            setItem: (key: string, value: string) => values.set(key, value),
            removeItem: (key: string) => values.delete(key),
        });
        const context = {
            location: { protocol: 'https:', pathname: '/embed/checkout/test-event' },
            top: null as object | null,
            localStorage: storage(shared),
            sessionStorage: storage(session),
        };
        context.top = context;
        vi.stubGlobal('window', context);
        writeBrowserConsentPreferences({ analytics: false, marketing: false, version: 2 });
        const hostedCookie = document.cookie;
        const hostedStorage = shared.get(CONSENT_STORAGE_KEY);

        context.top = {};
        expect(readBrowserConsentPreferences()).toBeNull();
        writeBrowserConsentPreferences({ analytics: false, marketing: true, version: 2 });
        expect(readBrowserConsentPreferences()).toMatchObject({ analytics: false, marketing: true });
        expect(getPurchaseConsentTokens({ analytics: false, marketing: true }, undefined).marketingConsentToken).toBeTruthy();

        context.top = context;
        expect(readBrowserConsentPreferences()).toMatchObject({ analytics: false, marketing: false });
        expect(document.cookie).toBe(hostedCookie);
        expect(shared.get(CONSENT_STORAGE_KEY)).toBe(hostedStorage);

        context.top = {};
        clearConsentPreferences();
        expect(readBrowserConsentPreferences()).toBeNull();
        expect(document.cookie).toBe(hostedCookie);
        expect(shared.get(CONSENT_STORAGE_KEY)).toBe(hostedStorage);
    });

    it('does not use shared browser storage when framed session storage is blocked', () => {
        const fail = () => { throw new Error('Storage blocked'); };
        const getShared = vi.fn();
        const setShared = vi.fn();
        vi.stubGlobal('window', {
            location: { protocol: 'https:', pathname: '/embed/checkout/test-event' },
            top: {},
            localStorage: { getItem: getShared, setItem: setShared },
            sessionStorage: { getItem: fail, setItem: fail },
        });
        writeBrowserConsentPreferences({ analytics: true, marketing: true, version: 2 });

        expect(readBrowserConsentPreferences()).toBeNull();
        expect(getPurchaseConsentTokens({ analytics: true, marketing: true }, undefined)).toEqual({});
        expect(document.cookie).toBe('');
        expect(getShared).not.toHaveBeenCalled();
        expect(setShared).not.toHaveBeenCalled();
    });

    it('retains the hosted session fallback when shared storage is unavailable', () => {
        const session = new Map<string, string>();
        const fail = () => { throw new Error('Storage blocked'); };
        vi.stubGlobal('document', Object.defineProperty({}, 'cookie', { get: () => '', set: fail }));
        vi.stubGlobal('window', {
            location: { protocol: 'https:', pathname: '/checkout/success' },
            localStorage: { getItem: fail, setItem: fail },
            sessionStorage: {
                getItem: (key: string) => session.get(key),
                setItem: (key: string, value: string) => session.set(key, value),
                removeItem: (key: string) => session.delete(key),
            },
        });
        writeBrowserConsentPreferences({ analytics: true, marketing: false, version: 2 });

        expect(readBrowserConsentPreferences()).toMatchObject({ analytics: true, marketing: false });
        expect(session.has(CONSENT_STORAGE_KEY)).toBe(true);
        clearConsentPreferences();
        expect(readBrowserConsentPreferences()).toBeNull();
    });

    it('can find an owned guest refusal beneath a newer preference owned by an account', () => {
        const accountChoice = JSON.stringify({
            analytics: true, marketing: true, version: 2, accountUserId: 'earlier-account',
            updatedAt: '2026-06-15T21:00:00.000Z',
        });
        vi.stubGlobal('window', {
            location: { protocol: 'https:' },
            localStorage: { getItem: () => accountChoice },
        });
        writeConsentPreferences({
            analytics: false, marketing: false, version: 2, updatedAt: '2026-06-15T20:00:00.000Z',
        });

        expect(readBrowserConsentPreferences()).toMatchObject({ accountUserId: 'earlier-account', marketing: true });
        expect(readBrowserConsentPreferences(null)).toMatchObject({ analytics: false, marketing: false });
        expect(readBrowserConsentPreferences('different-account')).toBeNull();
    });

    it('keeps unsynced decisions with their account and leaves account identifiers out of the cookie', () => {
        const stored = new Map<string, string>();
        vi.stubGlobal('window', {
            location: { protocol: 'https:' },
            localStorage: {
                getItem: (key: string) => stored.get(key),
                setItem: (key: string, value: string) => stored.set(key, value),
                removeItem: (key: string) => stored.delete(key),
            },
        });
        const grant = {
            analytics: true, marketing: true, version: 2 as const,
            accountUserId: 'earlier-account', updatedAt: '2026-06-15T21:00:00.000Z',
        };

        writeBrowserConsentPreferences(grant);
        writePendingAccountPreferences('earlier-account', grant);
        clearPendingAccountPreferences('earlier-account', '2026-06-15T20:00:00.000Z');

        const cookieValue = document.cookie.split(';')[0].slice('ht_consent='.length);
        expect(JSON.parse(decodeURIComponent(cookieValue))).toEqual({ version: 2, accountBound: true });
        expect(readBrowserConsentPreferences()).toMatchObject({ accountUserId: 'earlier-account', analytics: true });
        const tracking = { analytics: true, marketing: true };
        expect(getPurchaseConsentTokens(tracking, 'different-account')).toEqual({});
        expect(getPurchaseConsentTokens(tracking, undefined)).toEqual({});
        expect(readBrowserConsentPreferences()?.analyticsConsentToken).toBeUndefined();
        expect(getPurchaseConsentTokens(tracking, 'earlier-account')).toEqual({
            analyticsConsentToken: expect.any(String),
            marketingConsentToken: expect.any(String),
        });
        expect(readPendingAccountPreferences('different-account')).toBeNull();
        expect(readPendingAccountPreferences('earlier-account')).toMatchObject({ marketing: true });
        clearPendingAccountPreferences('earlier-account', grant.updatedAt);
        expect(readPendingAccountPreferences('earlier-account')).toBeNull();
    });

    it('does not turn a signed-in grant into guest consent when browser storage is lost', () => {
        vi.stubGlobal('window', { location: { protocol: 'https:' } });
        writeBrowserConsentPreferences({ analytics: true, marketing: true, version: 2, accountUserId: 'earlier-account' });

        expect(document.cookie).toContain('accountBound');
        expect(readBrowserConsentPreferences()).toBeNull();
        expect(getPurchaseConsentTokens({ analytics: true, marketing: true }, undefined)).toEqual({});
    });
});
