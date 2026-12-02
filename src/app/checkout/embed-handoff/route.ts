import {
    EMBED_PURCHASE_MAX_AGE,
    EMBED_PURCHASE_SUCCESS_PATH,
    embedPurchaseCookie,
    embedStripeCheckoutUrl,
    isEmbedPurchaseId,
    sanitiseEmbedPurchaseHandoff,
} from '@/lib/embed-purchase-handoff';

const MAX_FORM_BYTES = 20 * 1024;
const cacheHeaders = { 'Cache-Control': 'private, no-store' };

function getRequestOrigin(request: Request) {
    const url = new URL(request.url);
    // Next can use the listener address in request.url behind a TLS-terminating proxy.
    const host = request.headers.get('host') ?? url.host;
    const scheme = request.headers.get('x-forwarded-proto')?.split(',')[0].trim() ?? url.protocol.slice(0, -1);
    if (!/^[\w.:[\]-]+$/.test(host) || (scheme !== 'https' && scheme !== 'http')) return null;
    try { return new URL(`${scheme}://${host}`); }
    catch { return null; }
}

async function readForm(request: Request) {
    if (!request.body || Number(request.headers.get('content-length')) > MAX_FORM_BYTES) return null;
    const reader = request.body.getReader();
    const decoder = new TextDecoder();
    let byteCount = 0;
    let body = '';
    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) return new URLSearchParams(body + decoder.decode());
            byteCount += value.byteLength;
            if (byteCount > MAX_FORM_BYTES) {
                await reader.cancel();
                return null;
            }
            body += decoder.decode(value, { stream: true });
        }
    } catch {
        return null;
    } finally {
        reader.releaseLock();
    }
}

export async function POST(request: Request) {
    const origin = getRequestOrigin(request);
    if (!origin || request.headers.get('origin') !== origin.origin) {
        return new Response(null, { status: 403, headers: cacheHeaders });
    }
    const contentType = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (contentType !== 'application/x-www-form-urlencoded') {
        return new Response(null, { status: 415, headers: cacheHeaders });
    }

    const form = await readForm(request);
    const orderId = form?.get('orderId');
    if (!form || !isEmbedPurchaseId(orderId)) return new Response(null, { status: 400, headers: cacheHeaders });

    const stripeUrl = form.get('checkoutUrl');
    const location = stripeUrl === null
        ? `${EMBED_PURCHASE_SUCCESS_PATH}?${new URLSearchParams({ order_id: orderId })}`
        : embedStripeCheckoutUrl(stripeUrl);
    if (!location) return new Response(null, { status: 400, headers: cacheHeaders });

    const response = new Response(null, { status: 303, headers: { ...cacheHeaders, Location: location } });
    try {
        const handoff = sanitiseEmbedPurchaseHandoff(orderId, JSON.parse(form.get('handoff') ?? 'null'));
        if (handoff && (handoff.analytics || handoff.marketing)) {
            const expiresAt = Date.now() + EMBED_PURCHASE_MAX_AGE * 1000;
            response.headers.set('Set-Cookie', embedPurchaseCookie(handoff, expiresAt, origin.protocol === 'https:'));
        }
    } catch { /* Continue checkout if optional attribution is unavailable. */ }
    return response;
}
