 

export type ConsentCategoryId = 'essential' | 'analytics' | 'marketing';

export interface ConsentCategory {
    id: ConsentCategoryId;
    label: string;
    description: string;
    required: boolean;
}

export interface FirstPartyCookie {
    name: string;
    purpose: string;
    retention: string;
    categoryId: ConsentCategoryId | 'optional';
}

export interface BrowserStorageItem {
    key: string;
    storage: 'localStorage' | 'sessionStorage';
    purpose: string;
    retention: string;
    categoryId: ConsentCategoryId | 'optional';
}

export interface ThirdPartyTechnology {
    name: string;
    provider: string;
    host: string;
    cookies: string[];
    purpose: string;
    runsWhen: string;
    categoryId: ConsentCategoryId;
}

export interface ServerSideTechnology {
    name: string;
    provider: string;
    endpoint: string;
    purpose: string;
    dataShared: string;
    runsWhen: string;
    categoryId: 'analytics' | 'marketing';
}

export const CONSENT_COOKIE_NAME = 'ht_consent';
export const CONSENT_COOKIE_MAX_AGE_DAYS = 180;

export const CONSENT_CATEGORIES: ConsentCategory[] = [
    {
        id: 'essential',
        label: 'Essential storage',
        description:
            "Keeps Halal Ticketin' functioning by remembering your choices, keeping you signed in, and securing booking, account and invitation flows.",
        required: true
    },
    {
        id: 'analytics',
        label: 'Analytics storage',
        description:
            'Lets event organisers measure visits, checkout and sales through our campaign reports and, where configured, Google Analytics. Campaign reporting can use labels in the event link to group ticket sales by campaign.',
        required: false
    },
    {
        id: 'marketing',
        label: 'Marketing storage',
        description:
            'Lets event organisers measure ads on public event and checkout pages using their configured Meta, TikTok or Google Ads tools, and may report completed purchases to their configured ad provider.',
        required: false
    }
];

export const FIRST_PARTY_COOKIES: FirstPartyCookie[] = [
    {
        name: CONSENT_COOKIE_NAME,
        purpose:
            'Remembers guest choices across visits. If you opt in as a guest, it may hold random codes used to link that choice to a purchase and stop future reporting if you withdraw. Signed-in choices are tied to your account.',
        retention: `${CONSENT_COOKIE_MAX_AGE_DAYS} days`,
        categoryId: 'essential'
    },
    {
        name: 'ht_embed_purchase_{orderId}',
        purpose: 'If you allow measurement in an embedded checkout, the ticket receipt uses this cookie to report that purchase to the organiser’s selected tools. It carries the choices and campaign details for that order only.',
        retention: 'Up to 24 hours',
        categoryId: 'optional'
    }
];

export const BROWSER_STORAGE_ITEMS: BrowserStorageItem[] = [
    {
        key: 'sb-{project-ref}-auth-token',
        storage: 'localStorage',
        purpose: 'Stores your Supabase session payload so social login callbacks and session refresh can complete.',
        retention: 'Until sign-out, session expiry, or manual browser-storage clearing.',
        categoryId: 'essential'
    },
    {
        key: 'halal-ticketin-access-token',
        storage: 'localStorage',
        purpose: "Stores your Halal Ticketin' API token so you remain signed in without needing cookies.",
        retention: 'Cleared when you sign out or manually clear browser storage.',
        categoryId: 'essential'
    },
    {
        key: 'halal-ticketin-refresh-token',
        storage: 'localStorage',
        purpose: 'Renews your sign-in session when access tokens expire, so you stay signed in without interruptions.',
        retention: 'Cleared when you sign out or manually clear browser storage.',
        categoryId: 'essential'
    },
    {
        key: 'halal-ticketin:last-organizer-id',
        storage: 'localStorage',
        purpose: 'Remembers the organiser workspace you last selected so dashboards open to the right team.',
        retention: 'Until you switch organisers or clear browser storage.',
        categoryId: 'essential'
    },
    {
        key: 'halal-ticketin:exchange-rates',
        storage: 'localStorage',
        purpose: 'Caches exchange rates for up to 30 minutes to avoid unnecessary API calls.',
        retention: 'Automatically refreshed every 30 minutes or when you clear browser storage.',
        categoryId: 'essential'
    },
    {
        key: 'auth:last_used',
        storage: 'localStorage',
        purpose: 'Remembers the last sign-in method (password or Google) to streamline future sign-in flows.',
        retention: 'Until replaced with a new value or cleared from browser storage.',
        categoryId: 'essential'
    },
    {
        key: 'halal-ticketin:pending-invite',
        storage: 'localStorage',
        purpose: 'Temporarily stores invitation context so account creation/sign-in can continue into invitation acceptance.',
        retention: 'Automatically removed after use or expiry (up to 7 days).',
        categoryId: 'essential'
    },
    {
        key: 'halal-ticketin:pending-organizer-avatar',
        storage: 'localStorage',
        purpose: 'Temporarily stores a draft organizer avatar during registration until upload completes.',
        retention: 'Removed after upload attempt or manual browser-storage clearing.',
        categoryId: 'essential'
    },
    {
        key: 'halalticketin:pending-draft',
        storage: 'sessionStorage',
        purpose: 'Temporarily holds a drafted event while you move between creation screens in the same tab.',
        retention: 'Removed when you close the tab or finish the draft.',
        categoryId: 'essential'
    },
    {
        key: 'halalticketin:event-edit-recovery:{eventId}',
        storage: 'sessionStorage',
        purpose:
            'Temporarily stores unsaved event edits in the current browser tab so organisers can recover work after refreshes, route reloads, or tab visibility changes.',
        retention: 'Removed when you close the tab, discard the recovered edits, or save/publish the event.',
        categoryId: 'essential'
    },
    {
        key: 'checkout_draft_{eventId}',
        storage: 'sessionStorage',
        purpose: 'Temporarily stores in-progress public checkout form details per event to support tab refresh recovery.',
        retention: 'Expires after 30 minutes in-tab or when checkout completes.',
        categoryId: 'essential'
    },
    {
        key: CONSENT_COOKIE_NAME,
        storage: 'localStorage',
        purpose: 'Remembers your choice across tabs on the Halal Ticketin website. When signed in, it keeps the choice tied to your account.',
        retention: `${CONSENT_COOKIE_MAX_AGE_DAYS} days`,
        categoryId: 'essential'
    },
    {
        key: CONSENT_COOKIE_NAME,
        storage: 'sessionStorage',
        purpose: 'Remembers your choice for this tab on the Halal Ticketin website if persistent browser storage is unavailable.',
        retention: 'Removed when the tab is closed.',
        categoryId: 'essential'
    },
    {
        key: 'ht_embed_consent',
        storage: 'sessionStorage',
        purpose: 'Remembers your choice for checkout embedded on an organiser’s website in the current tab.',
        retention: 'Removed when the tab is closed.',
        categoryId: 'essential'
    },
    {
        key: 'ht_account_consent_pending:{accountId}',
        storage: 'localStorage',
        purpose: 'Remembers a signed-in consent choice so we can retry syncing it to the account that made it.',
        retention: 'Removed when the account choice syncs or you clear browser storage.',
        categoryId: 'essential'
    },
    {
        key: 'ht_under18_tracking',
        storage: 'sessionStorage',
        purpose: 'Remembers whether the buyer disclosed an age under 18 so optional tracking stays off for this tab.',
        retention: 'Removed when the buyer confirms a corrected adult age or you close the tab.',
        categoryId: 'essential'
    },
    {
        key: 'ht_purchase_withdrawal:{consent-code}',
        storage: 'localStorage',
        purpose: 'Keeps a request to stop optional purchase reporting available for retry if the first request fails.',
        retention: 'Removed when the withdrawal request succeeds or you clear browser storage.',
        categoryId: 'essential'
    },
    {
        key: 'ht-checkout-proof:{orderId}',
        storage: 'sessionStorage',
        purpose: 'Keeps the booking confirmation accessible in the current tab after the secure checkout link opens.',
        retention: 'Removed when you close the tab or clear browser storage.',
        categoryId: 'essential'
    },
    {
        key: 'ht_purchase_order_withdrawal:{orderId}',
        storage: 'sessionStorage',
        purpose: 'Remembers which optional categories to stop for a booking so the request can be retried if it fails.',
        retention: 'Removed when the withdrawal request succeeds or you close the tab.',
        categoryId: 'essential'
    },
    {
        key: 'checkout_email_{orderId}',
        storage: 'sessionStorage',
        purpose: 'Remembers the email for the current booking so we can release tickets if you cancel payment. If you allow marketing, an eligible ad provider may use it for purchase matching.',
        retention: 'Removed when checkout completes, the cancellation is confirmed or you close the tab.',
        categoryId: 'essential'
    },
    {
        key: 'ht_campaign_analytics:{organiserId}',
        storage: 'sessionStorage',
        purpose: 'Remembers campaign labels from the event link so the organiser can see how many ticket sales came from that campaign.',
        retention: 'Until you turn off analytics, close the tab or clear browser storage.',
        categoryId: 'analytics'
    },
    {
        key: 'ht_campaign_marketing:{organiserId}',
        storage: 'sessionStorage',
        purpose: 'Remembers click identifiers for the organiser’s configured ad providers.',
        retention: 'Until you turn off marketing, close the tab or clear browser storage.',
        categoryId: 'marketing'
    },
    {
        key: 'ht_purchase_tracked:ga4:{orderId}',
        storage: 'localStorage',
        purpose: 'Prevents sending the same purchase to Google Analytics more than once.',
        retention: 'Until you turn off analytics or clear browser storage.',
        categoryId: 'analytics'
    },
    {
        key: 'ht_purchase_tracked:{ad-provider}:{orderId}',
        storage: 'localStorage',
        purpose: 'Prevents sending the same purchase to an ad provider more than once.',
        retention: 'Until you turn off marketing or clear browser storage.',
        categoryId: 'marketing'
    },
    {
        key: 'ht_data_layer_purchase_tracked:{orderId}',
        storage: 'localStorage',
        purpose:
            'Prevents duplicate optional purchase events in the browser’s tracking data layer.',
        retention: 'Until both optional categories are off or you clear browser storage.',
        categoryId: 'optional'
    }
];

export const ANALYTICS_TECHNOLOGIES: ThirdPartyTechnology[] = [
    {
        name: 'Google Analytics 4',
        provider: 'Event organisers via Google',
        host: 'https://www.googletagmanager.com',
        cookies: ['_ga', '_ga_{container-id}'],
        purpose:
            'Allows organisers to measure event page views, checkout starts, and purchases in their own Google Analytics property.',
        runsWhen:
            'The Google tag can load after you enable analytics or marketing storage and the organiser has configured a matching tool. We send GA4 events only after analytics storage is enabled and where the organiser has configured Google Analytics.',
        categoryId: 'analytics'
    }
];

export const MARKETING_TECHNOLOGIES: ThirdPartyTechnology[] = [
    {
        name: 'Meta Pixel',
        provider: 'Event organisers via Meta',
        host: 'https://connect.facebook.net',
        cookies: ['_fbp', '_fbc'],
        purpose: 'Allows organisers to attribute their ad spend by measuring page views, checkout starts, and purchases.',
        runsWhen:
            'Loaded after you enable marketing storage; we only initialise a pixel and send Meta events on public event and checkout pages where an organiser has configured a Meta Pixel ID.',
        categoryId: 'marketing'
    },
    {
        name: 'TikTok Pixel',
        provider: 'Event organisers via TikTok',
        host: 'https://analytics.tiktok.com',
        cookies: ['_ttp', '_tt_enable_cookie', 'ttcsid_', 'ttcsid_<pixel code>', 'ttclid'],
        purpose:
            'Allows organisers to measure event page views, checkout activity, and purchases for TikTok advertising attribution.',
        runsWhen:
            'Loaded after you enable marketing storage; we only initialise a pixel and send TikTok events on public event and checkout pages where an organiser has configured a TikTok Pixel ID.',
        categoryId: 'marketing'
    },
    {
        name: 'Google Ads',
        provider: 'Event organisers via Google',
        host: 'https://www.googletagmanager.com',
        cookies: ['_gcl_au', '_gcl_aw'],
        purpose:
            'Allows organisers to measure completed ticket purchases as conversions in their own Google Ads account.',
        runsWhen:
            'Loaded after you enable marketing storage; we only configure and send purchase conversions where an organiser has configured a Google Ads conversion ID and purchase label.',
        categoryId: 'marketing'
    }
];

export const OPTIONAL_TECHNOLOGIES: ThirdPartyTechnology[] = [
    ...ANALYTICS_TECHNOLOGIES,
    ...MARKETING_TECHNOLOGIES
];

export const SERVER_SIDE_ANALYTICS_TECHNOLOGIES: ServerSideTechnology[] = [
    {
        name: 'Google Analytics Measurement Protocol',
        provider: 'Event organisers via Google',
        endpoint: 'https://www.google-analytics.com',
        purpose: 'Reports completed paid purchases to the organiser’s Google Analytics property. Organisers can import these purchases into Google Ads for conversion reporting.',
        dataShared: 'Google Analytics browser and session identifiers where available, transaction ID, value, currency and ticket item details.',
        runsWhen: 'Only after analytics storage is accepted, for paid purchases by buyers confirmed to be 18 or older, where the organiser has configured server-side Google Analytics. Google receives an advertising data consent signal that reflects your separate marketing choice.',
        categoryId: 'analytics'
    }
];

export const SERVER_SIDE_MARKETING_TECHNOLOGIES: ServerSideTechnology[] = [
    {
        name: 'Meta Conversions API',
        provider: 'Event organisers via Meta',
        endpoint: 'https://graph.facebook.com',
        purpose:
            'Reports completed purchases to Meta Events Manager so organisers can measure their ads.',
        dataShared:
            'Purchase event details, order and ticket identifiers, purchase value and currency, hashed attendee email, browser identifiers where present, IP address, user agent, and event page URL.',
        runsWhen:
            'Only after marketing storage is accepted, for completed purchases by buyers confirmed to be 18 or older, where the organiser has configured Meta Conversions API and marketing consent is still active.',
        categoryId: 'marketing'
    },
    {
        name: 'TikTok Events API',
        provider: 'Event organisers via TikTok',
        endpoint: 'https://business-api.tiktok.com',
        purpose:
            'Reports completed purchases to TikTok Events Manager so organisers can measure their ads.',
        dataShared:
            'Purchase event details, order and ticket identifiers, purchase value and currency, hashed attendee email, browser identifiers where present, IP address, user agent, and event page URL.',
        runsWhen:
            'Only after marketing storage is accepted, for completed purchases by buyers confirmed to be 18 or older, where the organiser has configured TikTok Events API and marketing consent is still active.',
        categoryId: 'marketing'
    }
];

export const getConsentCategory = (id: ConsentCategoryId) => CONSENT_CATEGORIES.find((category) => category.id === id);
