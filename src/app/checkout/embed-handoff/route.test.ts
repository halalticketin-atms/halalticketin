import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    embedPurchaseAccountMarker,
    markEmbedPurchaseProviderTracked,
    readEmbedPurchaseHandoff,
    withdrawEmbedPurchaseHandoff,
} from '@/lib/embed-purchase-handoff';
import { POST } from './route';

const origin = 'https://tickets.example.test';
const stripe = 'https://checkout.stripe.com/c/pay/cs_live_Fixture123#fidkdWxOYHwnPyd1bl';
const grant = {
    organizerId: 'fixture-organiser',
    analytics: true,
    marketing: true,
    campaignParams: { utm_source: 'festival newsletter', utm_medium: 'social', utm_campaign: 'Café', email: 'buyer@example.test' },
    googleClickIds: { gclid: 'Fixture-Google_Click', unsupported: 'unknown' },
    ga4Attribution: { measurementId: 'G-FIXTURE123', clientId: '123456789.1234567890', sessionId: '1234567890' },
    analyticsConsentToken: 'reusable-consent-token',
    orderAccessToken: 'private-proof-token',
    attendeeEmail: 'buyer@example.test',
};

const post = (values: Record<string, string>, requestOrigin = origin) => POST(new Request(`${origin}/checkout/embed-handoff`, {
    method: 'POST',
    headers: { Origin: requestOrigin },
    body: new URLSearchParams({ orderId: 'fixture-order', ...values }),
}));

afterEach(() => vi.unstubAllGlobals());

describe('checkout embed handoff', () => {
    it('sets only the matching purchase cookie before redirecting to Stripe', async () => {
        const response = await post({ checkoutUrl: stripe, handoff: JSON.stringify(grant) });
        const cookie = response.headers.get('set-cookie')!;
        expect(response.status).toBe(303);
        expect(response.headers.get('location')).toBe(stripe);
        expect(response.headers.get('cache-control')).toBe('private, no-store');
        expect(cookie).toMatch(/^ht_embed_purchase_fixture-order=/);
        expect(cookie).toContain('; Path=/checkout/success; Max-Age=86400; SameSite=Lax; Secure');
        expect(decodeURIComponent(cookie)).not.toMatch(/consent-token|private-proof-token|@example|Domain=/);

        vi.stubGlobal('document', { cookie: cookie.split(';')[0] });
        expect(readEmbedPurchaseHandoff('another-order')).toBeNull();
        expect(readEmbedPurchaseHandoff('fixture-order')).toMatchObject({
            orderId: 'fixture-order',
            organizerId: 'fixture-organiser',
            analytics: true,
            marketing: true,
            campaignParams: { utm_source: 'festival newsletter', utm_medium: 'social', utm_campaign: 'Café' },
            googleClickIds: { gclid: 'Fixture-Google_Click' },
            ga4Attribution: grant.ga4Attribution,
        });
    });

    it('requires exact Origin, including scheme and port', async () => {
        for (const otherOrigin of ['null', '', 'https://host.example.test', 'http://tickets.example.test', `${origin}:8443`]) {
            const response = await post({ checkoutUrl: stripe, handoff: JSON.stringify(grant) }, otherOrigin);
            expect(response.status).toBe(403);
            expect(response.headers.has('set-cookie')).toBe(false);
            expect(response.headers.has('location')).toBe(false);
        }
    });

    it('uses the public Host and scheme behind a TLS-terminating proxy', async () => {
        const proxyPost = (browserOrigin: string) => POST(new Request('http://127.0.0.1:3000/checkout/embed-handoff', {
            method: 'POST',
            headers: {
                Origin: browserOrigin,
                Host: 'tickets.example.test',
                'X-Forwarded-Proto': 'https',
                'X-Forwarded-Host': 'foreign.example.test',
            },
            body: new URLSearchParams({ orderId: 'fixture-order', handoff: JSON.stringify(grant) }),
        }));

        const response = await proxyPost(origin);
        expect(response.status).toBe(303);
        expect(response.headers.get('location')).toBe('/checkout/success?order_id=fixture-order');
        expect(response.headers.get('set-cookie')).toContain('; Secure');
        expect((await proxyPost('https://foreign.example.test')).status).toBe(403);
        expect((await proxyPost('http://tickets.example.test')).status).toBe(403);
    });

    it('keeps short campaign dimensions and safe punctuation within the cookie limit', async () => {
        const handoff = {
            ...grant,
            campaignParams: {
                utm_source: 'Ramadan 2027 / Dublin | early bird',
                utm_medium: 'social',
                utm_campaign: '🕌'.repeat(255),
            },
            googleClickIds: { gclid: 'a'.repeat(512), gbraid: 'b'.repeat(512), wbraid: 'c'.repeat(512) },
        };
        const response = await post({ checkoutUrl: stripe, handoff: JSON.stringify(handoff) });
        const cookie = response.headers.get('set-cookie')!;
        expect(cookie.length).toBeLessThan(4096);
        vi.stubGlobal('document', { cookie: cookie.split(';')[0] });
        expect(readEmbedPurchaseHandoff('fixture-order')).toMatchObject({
            campaignParams: { utm_source: handoff.campaignParams.utm_source, utm_medium: 'social' },
            googleClickIds: handoff.googleClickIds,
        });
        expect(readEmbedPurchaseHandoff('fixture-order')?.campaignParams).not.toHaveProperty('utm_campaign');
    });

    it('binds account matching to one order and omits ungranted or unsafe attribution', async () => {
        const accountMarker = await embedPurchaseAccountMarker('fixture-order', 'mock-buyer-account');
        expect(accountMarker).toMatch(/^[a-f\d]{64}$/);
        expect(await embedPurchaseAccountMarker('another-order', 'mock-buyer-account')).not.toBe(accountMarker);
        expect(await embedPurchaseAccountMarker('fixture-order', 'different-buyer')).not.toBe(accountMarker);
        const response = await post({ checkoutUrl: stripe, handoff: JSON.stringify({
            ...grant, accountMarker, marketing: false, campaignParams: { utm_source: 'invalid\nsource', utm_medium: 'social' },
        }) });
        const cookie = response.headers.get('set-cookie')!;
        expect(decodeURIComponent(cookie)).not.toContain('mock-buyer-account');
        vi.stubGlobal('document', { cookie: cookie.split(';')[0] });
        expect(readEmbedPurchaseHandoff('fixture-order')).toMatchObject({
            accountMarker, marketing: false, campaignParams: { utm_medium: 'social' }, googleClickIds: undefined,
        });
        expect(readEmbedPurchaseHandoff('fixture-order')?.campaignParams).not.toHaveProperty('utm_source');
    });

    it.each([
        'http://checkout.stripe.com/c/pay/cs_test_fake',
        'https://checkout.stripe.com.attacker.test/c/pay/cs_test_fake',
        'https://checkout.stripe.com@attacker.test/c/pay/cs_test_fake',
        'https://user@checkout.stripe.com/c/pay/cs_test_fake',
        'https://checkout.stripe.com:8443/c/pay/cs_test_fake',
        'https://checkout.stripe.com/redirect',
        'https://checkout.stripe.com/c/pay/cs_test_fake?gclid=unexpected',
        '//attacker.test',
    ])('rejects invalid continuation %s', async checkoutUrl => {
        const response = await post({ checkoutUrl, handoff: JSON.stringify(grant) });
        expect(response.status).toBe(400);
        expect(response.headers.has('set-cookie')).toBe(false);
        expect(response.headers.has('location')).toBe(false);
    });

    it('constructs the only allowed local continuation from the order ID', async () => {
        const response = await post({ handoff: JSON.stringify(grant), access: 'discarded-proof', returnUrl: '//attacker.test' });
        expect(response.status).toBe(303);
        expect(response.headers.get('location')).toBe('/checkout/success?order_id=fixture-order');
        expect(response.headers.has('set-cookie')).toBe(true);
        expect((await post({ orderId: 'a#b' })).status).toBe(400);
    });

    it('redirects without tracking when the grant is denied, unrecognised or absent', async () => {
        for (const handoff of [
            '{',
            '',
            JSON.stringify({ ...grant, analytics: false, marketing: false }),
            JSON.stringify({ ...grant, orderId: 'different-order' }),
        ]) {
            const response = await post({ checkoutUrl: stripe, handoff });
            expect(response.status).toBe(303);
            expect(response.headers.get('location')).toBe(stripe);
            expect(response.headers.has('set-cookie')).toBe(false);
        }
    });

    it('bounds form parsing and rejects non-form data', async () => {
        expect((await post({ handoff: 'a'.repeat(20 * 1024) })).status).toBe(400);
        const response = await POST(new Request(`${origin}/checkout/embed-handoff`, {
            method: 'POST', headers: { Origin: origin }, body: JSON.stringify(grant),
        }));
        expect(response.status).toBe(415);
    });

    it('dedupes providers and preserves a revoked order marker without its attribution', async () => {
        const response = await post({ handoff: JSON.stringify(grant) });
        let cookie = response.headers.get('set-cookie')!;
        vi.stubGlobal('document', {
            get cookie() { return cookie.split(';')[0]; },
            set cookie(value: string) { cookie = value; },
        });
        vi.stubGlobal('window', { location: { protocol: 'https:' } });
        markEmbedPurchaseProviderTracked('fixture-order', 'ga4');
        markEmbedPurchaseProviderTracked('fixture-order', 'ga4');
        withdrawEmbedPurchaseHandoff('fixture-order', { analytics: true });

        expect(readEmbedPurchaseHandoff('fixture-order')).toMatchObject({
            analytics: false, marketing: true, campaignParams: undefined, ga4Attribution: undefined,
            googleClickIds: { gclid: 'Fixture-Google_Click' }, trackedProviders: ['ga4'],
        });

        withdrawEmbedPurchaseHandoff('fixture-order', { marketing: true });
        expect(readEmbedPurchaseHandoff('fixture-order')).toMatchObject({
            analytics: false, marketing: false, googleClickIds: undefined, trackedProviders: ['ga4'],
        });
    });
});
