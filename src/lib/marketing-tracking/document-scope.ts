declare global {
    interface Window {
        __htTrackingPage?: string;
        __htLeavingTrackedPage?: boolean;
    }
}

function pageKey(url: URL) {
    return url.pathname === '/checkout/success'
        ? `${url.pathname}:${url.searchParams.get('order_id') ?? ''}`
        : url.pathname;
}

export function markTrackedPage() {
    if (typeof window === 'undefined' || !window.location?.href || window.__htTrackingPage) return;
    window.__htTrackingPage = pageKey(new URL(window.location.href));
    window.addEventListener?.('pageshow', (event) => {
        if (event.persisted && window.__htLeavingTrackedPage) window.location.reload();
    });
}

export function leaveTrackedPage(href: string, type: 'push' | 'replace' | 'traverse') {
    if (!window.__htTrackingPage || window.__htLeavingTrackedPage) return;
    const url = new URL(href, window.location.href);
    if (pageKey(url) === window.__htTrackingPage && url.origin === window.location.origin) return;

    window.__htLeavingTrackedPage = true;
    for (const id of window.__htConfiguredGoogleTagDestinations?.keys() ?? []) {
        if (id.startsWith('G-')) window[`ga-disable-${id}`] = true;
    }
    try { window.fbq?.('consent', 'revoke'); } catch { /* The SDK may be blocked. */ }
    try { window.ttq?.revokeConsent?.(); } catch { /* The SDK may be blocked. */ }
    if (type === 'push') window.location.assign(url.href);
    else window.location.replace(url.href);
}
