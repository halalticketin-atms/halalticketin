'use client';

import type { CampaignClickIds } from './utm-tracking';

export interface MetaTrackingContext {
    fbp?: string;
    fbc?: string;
    fbclid?: string;
    ttclid?: string;
    ttp?: string;
    eventSourceUrl?: string;
}

export interface CheckoutTrackingTargets {
    meta: boolean;
    tiktok: boolean;
}

const readCookieValue = (name: string): string | undefined => {
    if (typeof document === 'undefined') return undefined;
    try {
        const cookie = document.cookie.split('; ').find((value) => value.startsWith(`${name}=`));
        return cookie?.slice(name.length + 1);
    } catch {
        return undefined;
    }
};

export const getMetaTrackingContext = (
    marketingConsent: boolean,
    targets: CheckoutTrackingTargets,
    clicks: CampaignClickIds,
): MetaTrackingContext => {
    if (!marketingConsent || (!targets.meta && !targets.tiktok)) return {};

    const { fbclid, fbclidObservedAt } = clicks;
    return {
        ...(targets.meta ? {
            fbp: readCookieValue('_fbp'),
            fbclid,
            ...(fbclid && fbclidObservedAt ? { fbc: `fb.1.${fbclidObservedAt}.${fbclid}` } : {}),
        } : {}),
        ...(targets.tiktok ? { ttclid: clicks.ttclid, ttp: readCookieValue('_ttp') } : {}),
        eventSourceUrl: typeof window !== 'undefined'
            ? `${window.location.origin}${window.location.pathname}`
            : undefined,
    };
};
