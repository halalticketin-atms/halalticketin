import { getAuthIdentityRevision, getAuthToken } from '@/lib/api';
import type { ConsentPreferences } from '@/lib/consent';
import { embedPurchaseAccountMarker, type EmbedPurchaseHandoff } from '@/lib/embed-purchase-handoff';

export function getReceiptConsentRefusals(preferences: ConsentPreferences | null, userId: string | undefined) {
    if (!preferences || preferences.accountUserId !== userId) return undefined;
    if (preferences.analytics && preferences.marketing) return undefined;
    return { analytics: !preferences.analytics, marketing: !preferences.marketing };
}

export async function canUseEmbedReceiptIdentity(
    handoff: Pick<EmbedPurchaseHandoff, 'orderId' | 'accountMarker'>,
    userId: string | undefined,
    verifiedIdentityRevision: number | undefined,
    hasResponded: boolean,
) {
    try {
        if (!userId) return !handoff.accountMarker && !getAuthToken();
        if (!handoff.accountMarker && !hasResponded) return false;
        if (handoff.accountMarker && handoff.accountMarker !== await embedPurchaseAccountMarker(handoff.orderId, userId)) {
            return false;
        }
        return Boolean(getAuthToken()) && verifiedIdentityRevision === getAuthIdentityRevision();
    } catch { return false; }
}
