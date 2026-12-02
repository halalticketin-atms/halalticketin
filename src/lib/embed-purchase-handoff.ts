import type { MarketingEventPayload } from './marketing-tracking/events';

const providers = ['ga4', 'google_ads', 'meta', 'tiktok'] as const;
type Provider = typeof providers[number];

export interface EmbedPurchaseHandoff {
    orderId: string;
    organizerId: string;
    analytics: boolean;
    marketing: boolean;
    accountMarker?: string;
    campaignParams?: MarketingEventPayload['campaignParams'];
    googleClickIds?: MarketingEventPayload['googleClickIds'];
    ga4Attribution?: { measurementId: string; clientId: string; sessionId?: string };
    trackedProviders?: Provider[];
}

export const EMBED_PURCHASE_HANDOFF_PATH = '/checkout/embed-handoff';
export const EMBED_PURCHASE_SUCCESS_PATH = '/checkout/success';
export const EMBED_PURCHASE_MAX_AGE = 24 * 60 * 60;
export const isEmbedPurchaseId = (value: unknown): value is string =>
    typeof value === 'string' && /^[a-z\d_-]{1,64}$/i.test(value);

const cookieName = (orderId: string) => `ht_embed_purchase_${orderId}`;
const isAccountMarker = (value: unknown): value is string =>
    typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

export function embedStripeCheckoutUrl(value: string) {
    if (value.length > 2048) return null;
    try {
        const url = new URL(value);
        if (url.origin === 'https://checkout.stripe.com' && !url.username && !url.password && !url.search &&
            /^\/c\/pay\/cs_(?:live|test)_[a-z\d_]+$/i.test(url.pathname) &&
            /^(?:#[a-z\d._~+/%=-]+)?$/i.test(url.hash)) return url.href;
    } catch { /* Leave unrecognised checkout URLs to the ordinary checkout navigation. */ }
    return null;
}

export async function embedPurchaseAccountMarker(orderId: string, userId: string) {
    try {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([orderId, userId])));
        return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    } catch {
        return undefined;
    }
}

const record = (value: unknown): Record<string, unknown> | undefined =>
    typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

const field = (value: unknown, pattern: RegExp) => typeof value === 'string' && pattern.test(value) ? value : undefined;

function allowedFields<K extends string>(source: unknown, keys: readonly K[], pattern: RegExp) {
    const data = record(source);
    if (!data) return undefined;
    const entries = keys.flatMap(key => {
        const value = field(data[key], pattern);
        return value ? [[key, value] as const] : [];
    });
    return entries.length ? Object.fromEntries(entries) as Partial<Record<K, string>> : undefined;
}

export function sanitiseEmbedPurchaseHandoff(orderId: string, value: unknown): EmbedPurchaseHandoff | null {
    const data = record(value);
    if (!data || !isEmbedPurchaseId(orderId) || (data.orderId !== undefined && data.orderId !== orderId) ||
        !isEmbedPurchaseId(data.organizerId) ||
        typeof data.analytics !== 'boolean' || typeof data.marketing !== 'boolean' ||
        (data.accountMarker !== undefined && !isAccountMarker(data.accountMarker))) return null;

    const analytics = data.analytics;
    const marketing = data.marketing;
    const ga4 = analytics ? record(data.ga4Attribution) : undefined;
    const measurementId = field(ga4?.measurementId, /^G-[a-z\d]{1,32}$/i);
    const clientId = field(ga4?.clientId, /^\d{1,20}\.\d{1,20}$/);
    const sessionId = field(ga4?.sessionId, /^[1-9]\d{0,15}$/);
    return {
        orderId,
        organizerId: data.organizerId,
        analytics,
        marketing,
        accountMarker: data.accountMarker,
        campaignParams: analytics
            ? allowedFields(data.campaignParams, ['utm_source', 'utm_medium', 'utm_campaign'], /^[^\p{Cc}\p{Cs}]{1,255}$/u)
            : undefined,
        googleClickIds: marketing
            ? allowedFields(data.googleClickIds, ['gclid', 'gbraid', 'wbraid'], /^[a-z\d._~-]{1,512}$/i)
            : undefined,
        ga4Attribution: measurementId && clientId ? { measurementId, clientId, sessionId } : undefined,
    };
}

export function embedPurchaseCookie(handoff: EmbedPurchaseHandoff, expiresAt: number, secure: boolean) {
    const encode = (data: EmbedPurchaseHandoff) => encodeURIComponent(JSON.stringify({ ...data, expiresAt }));
    let value = encode(handoff);
    if (value.length > 3800) {
        let kept: EmbedPurchaseHandoff = { ...handoff, campaignParams: undefined };
        value = encode(kept);
        const dimensions = Object.entries(handoff.campaignParams ?? {})
            .sort((a, b) => encodeURIComponent(a[1]).length - encodeURIComponent(b[1]).length);
        for (const [dimension, entry] of dimensions) {
            const next = { ...kept, campaignParams: { ...kept.campaignParams, [dimension]: entry } };
            const encoded = encode(next);
            if (encoded.length <= 3800) {
                kept = next;
                value = encoded;
            }
        }
    }
    const maxAge = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
    return `${cookieName(handoff.orderId)}=${value}; Path=${EMBED_PURCHASE_SUCCESS_PATH}; Max-Age=${maxAge}; SameSite=Lax${secure ? '; Secure' : ''}`;
}

function readEmbedPurchaseCookie(orderId: string) {
    if (!isEmbedPurchaseId(orderId) || typeof document === 'undefined') return null;
    try {
        const prefix = `${cookieName(orderId)}=`;
        const cookie = document.cookie.split(';').map(value => value.trim()).find(value => value.startsWith(prefix));
        if (!cookie) return null;
        const value = JSON.parse(decodeURIComponent(cookie.slice(prefix.length)));
        if (value?.orderId !== orderId || !Number.isSafeInteger(value.expiresAt) || value.expiresAt <= Date.now()) return null;
        const handoff = sanitiseEmbedPurchaseHandoff(orderId, value);
        if (!handoff) return null;
        if (Array.isArray(value.trackedProviders)) {
            handoff.trackedProviders = providers.filter(provider => value.trackedProviders.includes(provider));
        }
        return { handoff, expiresAt: value.expiresAt as number };
    } catch {
        return null;
    }
}

export function readEmbedPurchaseHandoff(orderId: string): EmbedPurchaseHandoff | null {
    return readEmbedPurchaseCookie(orderId)?.handoff ?? null;
}

function updateEmbedPurchaseHandoff(orderId: string, update: (handoff: EmbedPurchaseHandoff) => EmbedPurchaseHandoff) {
    const saved = readEmbedPurchaseCookie(orderId);
    if (!saved) return;
    try {
        document.cookie = embedPurchaseCookie(update(saved.handoff), saved.expiresAt, window.location.protocol === 'https:');
    } catch { /* Browser storage is optional. */ }
}

export function withdrawEmbedPurchaseHandoff(orderId: string, categories: { analytics?: boolean; marketing?: boolean }) {
    updateEmbedPurchaseHandoff(orderId, handoff => ({
        ...handoff,
        analytics: handoff.analytics && !categories.analytics,
        marketing: handoff.marketing && !categories.marketing,
        campaignParams: categories.analytics ? undefined : handoff.campaignParams,
        ga4Attribution: categories.analytics ? undefined : handoff.ga4Attribution,
        googleClickIds: categories.marketing ? undefined : handoff.googleClickIds,
    }));
}

export function markEmbedPurchaseProviderTracked(orderId: string, provider: Provider) {
    updateEmbedPurchaseHandoff(orderId, handoff => ({
        ...handoff,
        trackedProviders: [...new Set([...(handoff.trackedProviders ?? []), provider])],
    }));
}

export function submitEmbedPurchaseHandoff(handoff: EmbedPurchaseHandoff, checkoutUrl?: string, freeOrderAccessToken?: string) {
    const payload = sanitiseEmbedPurchaseHandoff(handoff.orderId, handoff);
    if (!payload || (!payload.analytics && !payload.marketing)) return false;
    const stripeUrl = checkoutUrl === undefined ? undefined : embedStripeCheckoutUrl(checkoutUrl);
    if (stripeUrl === null) return false;

    const form = document.createElement('form');
    form.hidden = true;
    // The browser carries the existing free-order proof fragment through the redirect.
    form.action = EMBED_PURCHASE_HANDOFF_PATH + (!stripeUrl && freeOrderAccessToken
        ? `#${new URLSearchParams({ access: freeOrderAccessToken })}` : '');
    form.method = 'POST';
    form.target = '_top';
    for (const [name, value] of Object.entries({
        orderId: payload.orderId,
        ...(stripeUrl && { checkoutUrl: stripeUrl }),
        handoff: JSON.stringify(payload),
    })) {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = name;
        input.value = value;
        form.append(input);
    }
    try {
        document.body.append(form);
        form.submit();
        return true;
    } catch {
        form.remove();
        return false;
    }
}
