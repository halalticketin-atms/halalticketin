export type MarketingEventName =
    | 'page_viewed'
    | 'event_viewed'
    | 'tickets_added'
    | 'checkout_started'
    | 'payment_info_submitted'
    | 'purchase_completed';

export interface MarketingTicketItem {
    ticketTypeId: string;
    quantity: number;
    unitPrice: number;
    ticketName?: string | null;
}

export interface MarketingEventPayload {
    providerTargets: {
        metaPixelId?: string | null;
        googleAnalyticsMeasurementId?: string | null;
        tiktokPixelId?: string | null;
        googleAds?: {
            conversionId?: string | null;
            purchaseConversionLabel?: string | null;
        } | null;
    };
    eventId?: string | null;
    organizerId?: string | null;
    publicEventId?: string | null;
    publicEventTitle?: string | null;
    orderId?: string | null;
    userEmail?: string | null;
    value?: number | null;
    currency?: string | null;
    numItems?: number | null;
    suppressDataLayer?: boolean;
    receiptScoped?: boolean;
    campaignParams?: Partial<Record<'utm_source' | 'utm_medium' | 'utm_campaign', string>>;
    googleClickIds?: Partial<Record<'gclid' | 'gbraid' | 'wbraid', string>>;
    ga4Attribution?: { measurementId: string; clientId: string; sessionId?: string };
    pagePath?: string | null;
    items?: MarketingTicketItem[];
}
