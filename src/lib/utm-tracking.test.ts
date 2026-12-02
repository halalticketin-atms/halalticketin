import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearCampaignAttribution, clearLegacyCampaignAttribution, readCampaignAttribution } from './utm-tracking';

const denied = { analytics: false, meta: false, tiktok: false, googleAds: false };
const allowed = { analytics: true, meta: true, tiktok: true, googleAds: true };
const empty = { utm: {}, clicks: {} };
const firstObservation = 1700000000000;

describe('campaign attribution', () => {
    let state: Map<string, string>;

    const browser = (search: string) => {
        const storage = {
            getItem: vi.fn((key: string) => state.get(key) ?? null),
            setItem: vi.fn((key: string, value: string) => state.set(key, value)),
            removeItem: (key: string) => state.delete(key),
            get length() { return state.size; },
            key: (index: number) => [...state.keys()][index] ?? null,
        };
        vi.stubGlobal('window', { location: { search }, sessionStorage: storage });
        return storage;
    };

    beforeEach(() => {
        state = new Map();
        vi.spyOn(Date, 'now').mockReturnValue(firstObservation);
    });
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('never reads or stores optional browser data before the relevant permission', () => {
        const storage = browser('?utm_source=facebook&fbclid=meta-click');
        expect(readCampaignAttribution('organiser-a', denied, { ttclid: 'host-click' })).toEqual(empty);
        expect(storage.getItem).not.toHaveBeenCalled();
        expect(storage.setItem).not.toHaveBeenCalled();
    });

    it('captures only allowed categories and provider fields from the page and host', () => {
        browser('?utm_source=newsletter&fbclid=page-click&secret=private');
        const host = { utm_source: 'host', utm_medium: 'social', fbclid: 'host-click', ttclid: 'tt-click', gclid: 'g-click', secret: 'private' };
        expect(readCampaignAttribution('organiser-a', { ...denied, analytics: true, meta: true }, host)).toEqual({
            utm: { utm_source: 'newsletter', utm_medium: 'social' },
            clicks: { fbclid: 'page-click', fbclidObservedAt: firstObservation },
        });
        expect([...state.values()].join('')).not.toMatch(/secret|host-click|tt-click|g-click/);
    });

    it('preserves the latest touch for the same organiser and isolates other organisers', () => {
        browser('?utm_source=instagram&utm_medium=social&fbclid=meta-a');
        readCampaignAttribution('organiser-a', allowed);
        browser('?utm_source=facebook');
        readCampaignAttribution('organiser-a', allowed);
        browser('?ref=homepage');
        expect(readCampaignAttribution('organiser-b', allowed)).toEqual(empty);
        expect(readCampaignAttribution('organiser-a', allowed)).toEqual({
            utm: { utm_source: 'facebook' },
            clicks: { fbclid: 'meta-a', fbclidObservedAt: firstObservation },
        });
    });

    it('keeps the first consented observation time for the same Meta click', () => {
        browser('');
        const landing = { fbclid: 'New_Click', fbclidObservedAt: firstObservation - 1000 };
        expect(readCampaignAttribution('organiser-a', denied, landing).clicks).toEqual({});

        const consentGrantedAt = firstObservation + 1000;
        vi.mocked(Date.now).mockReturnValue(consentGrantedAt);
        expect(readCampaignAttribution('organiser-a', allowed, landing).clicks)
            .toEqual({ fbclid: 'New_Click', fbclidObservedAt: consentGrantedAt });

        const later = firstObservation + 2000;
        vi.mocked(Date.now).mockReturnValue(later);
        expect(readCampaignAttribution('organiser-a', allowed, landing).clicks)
            .toEqual({ fbclid: 'New_Click', fbclidObservedAt: consentGrantedAt });
        expect(readCampaignAttribution('organiser-a', allowed, { fbclid: 'Later_Click' }).clicks)
            .toEqual({ fbclid: 'Later_Click', fbclidObservedAt: later });
    });

    it('bounds campaign values and clears only a withdrawn category plus obsolete unscoped attribution', () => {
        browser(`?utm_source=${'a'.repeat(300)}&fbclid=meta-a`);
        state.set('ht_utm_params', '{"utmSource":"legacy"}');
        expect(readCampaignAttribution('organiser-a', allowed).utm.utm_source).toHaveLength(255);
        clearLegacyCampaignAttribution();
        clearCampaignAttribution({ analytics: false, marketing: true });
        expect(state.has('ht_utm_params')).toBe(false);
        browser('');
        expect(readCampaignAttribution('organiser-a', allowed)).toEqual({ utm: { utm_source: 'a'.repeat(255) }, clicks: {} });
    });
});
