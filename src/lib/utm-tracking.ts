'use client';

const LEGACY_UTM_KEY = 'ht_utm_params';
const UTM_STORAGE_PREFIX = 'ht_campaign_analytics:';
const CLICK_STORAGE_PREFIX = 'ht_campaign_marketing:';

const utmKeys = {
    utm_source: 255,
    utm_medium: 255,
    utm_campaign: 255,
} as const;
const metaClickKeys = { fbclid: 512 } as const;
const tiktokClickKeys = { ttclid: 512 } as const;
const googleClickKeys = { gclid: 512, gbraid: 512, wbraid: 512 } as const;
const clickKeys = { ...metaClickKeys, ...tiktokClickKeys, ...googleClickKeys };

type UtmParams = Partial<Record<keyof typeof utmKeys, string>>;
export type CampaignClickIds = Partial<Record<keyof typeof clickKeys, string>> & { fbclidObservedAt?: number };

export interface CampaignPermissions {
    analytics: boolean;
    meta: boolean;
    tiktok: boolean;
    googleAds: boolean;
}

export interface CampaignAttribution {
    utm: UtmParams;
    clicks: CampaignClickIds;
}

const selectFields = <K extends string>(source: unknown, fields: Partial<Record<K, number>>) => {
    const result: Partial<Record<K, string>> = {};
    if (!source || typeof source !== 'object') return result;

    for (const name of Object.keys(fields) as K[]) {
        const maxLength = fields[name] ?? 0;
        const value = source instanceof URLSearchParams
            ? source.get(name)
            : (source as Record<string, unknown>)[name];
        if (typeof value !== 'string') continue;
        const trimmed = value.trim();
        if (name === 'fbclid' && (value !== trimmed || value.length > maxLength || value.includes('\0'))) continue;
        if (trimmed && maxLength) result[name] = trimmed.slice(0, maxLength);
    }
    return result;
};

const getClickFields = (permissions: CampaignPermissions): Partial<Record<keyof typeof clickKeys, number>> => ({
    ...(permissions.meta ? metaClickKeys : {}),
    ...(permissions.tiktok ? tiktokClickKeys : {}),
    ...(permissions.googleAds ? googleClickKeys : {}),
});

const restoreOrSave = <K extends string>(storageKey: string, captured: Partial<Record<K, string>>, fields: Partial<Record<K, number>>) => {
    try {
        if (Object.keys(captured).length > 0) {
            window.sessionStorage.setItem(storageKey, JSON.stringify(captured));
        } else {
            const previous = window.sessionStorage.getItem(storageKey);
            if (previous) return selectFields(JSON.parse(previous), fields);
        }
    } catch {
        // Attribution for this page still works when storage is blocked.
    }
    return captured;
};

const restoreOrSaveClicks = (storageKey: string, captured: CampaignClickIds, fields: ReturnType<typeof getClickFields>) => {
    const now = Date.now();
    let previous: CampaignClickIds = {};
    try {
        const stored = JSON.parse(window.sessionStorage.getItem(storageKey) ?? 'null');
        previous = selectFields(stored, fields);
        if (previous.fbclid) {
            const observedAt: unknown = stored.fbclidObservedAt;
            if (typeof observedAt === 'number' && Number.isSafeInteger(observedAt) && observedAt > 0 && observedAt <= now) {
                previous.fbclidObservedAt = observedAt;
            }
        }
    } catch { /* Continue with the current landing when storage is unavailable. */ }

    if (Object.keys(captured).length === 0) return previous;

    if (captured.fbclid) {
        captured.fbclidObservedAt = captured.fbclid === previous.fbclid ? previous.fbclidObservedAt ?? now : now;
    }
    try {
        window.sessionStorage.setItem(storageKey, JSON.stringify(captured));
    } catch { /* Attribution from the current landing is still available. */ }
    return captured;
};

export const readCampaignAttribution = (
    organizerId: string,
    permissions: CampaignPermissions,
    parentCampaign?: unknown,
): CampaignAttribution => {
    const pageParams = new URLSearchParams(window.location.search);
    const clickFields = getClickFields(permissions);
    return {
        utm: permissions.analytics
            ? restoreOrSave(`${UTM_STORAGE_PREFIX}${organizerId}`, {
                ...selectFields(parentCampaign, utmKeys),
                ...selectFields(pageParams, utmKeys),
            }, utmKeys)
            : {},
        clicks: Object.keys(clickFields).length > 0
            ? restoreOrSaveClicks(`${CLICK_STORAGE_PREFIX}${organizerId}`, {
                ...selectFields(parentCampaign, clickFields),
                ...selectFields(pageParams, clickFields),
            }, clickFields)
            : {},
    };
};

export const isCampaignLanding = (search: string) => {
    const params = new URLSearchParams(search);
    return Object.keys(utmKeys).some((key) => params.has(key));
};

export const isMarketingCampaignLanding = (search: string) => {
    const params = new URLSearchParams(search);
    return Object.keys(clickKeys).some((key) => params.has(key));
};

export const clearLegacyCampaignAttribution = () => {
    try {
        window.sessionStorage.removeItem(LEGACY_UTM_KEY);
    } catch {
        // Storage is unavailable.
    }
};

export const clearCampaignAttribution = ({ analytics, marketing }: { analytics: boolean; marketing: boolean }) => {
    try {
        const storage = window.sessionStorage;
        for (let index = storage.length - 1; index >= 0; index--) {
            const key = storage.key(index);
            if (key && ((analytics && key.startsWith(UTM_STORAGE_PREFIX)) || (marketing && key.startsWith(CLICK_STORAGE_PREFIX)))) {
                storage.removeItem(key);
            }
        }
    } catch {
        // Storage is unavailable.
    }
};
