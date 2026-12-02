import { afterEach, describe, expect, it, vi } from 'vitest';
import { getMetaTrackingContext } from './meta-tracking';

const targets = { meta: true, tiktok: true };
const clickIds = {
    fbclid: 'Scoped_Meta-Click', fbclidObservedAt: 1700000000000,
    ttclid: 'scoped-tiktok-click', gclid: 'scoped-google-click',
};

const stubBrowser = (cookie: string) => {
    vi.stubGlobal('document', { cookie });
    vi.stubGlobal('window', {
        location: new URL('http://localhost:3000/events/test-event?fbclid=unscoped-click&access=secret#token'),
    });
};

describe('getMetaTrackingContext', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('omits provider identifiers without marketing consent or a configured target', () => {
        stubBrowser('_fbp=fbp_cookie; _fbc=unscoped_click; _ttp=ttp_cookie');
        expect(getMetaTrackingContext(false, targets, clickIds)).toEqual({});
        expect(getMetaTrackingContext(true, { meta: false, tiktok: false }, clickIds)).toEqual({});
    });

    it('uses the organiser-scoped Meta click and a clean source URL', () => {
        stubBrowser('_fbp=fbp_cookie; _fbc=unscoped_click; _ttp=ttp_cookie');
        expect(getMetaTrackingContext(true, { meta: true, tiktok: false }, clickIds)).toEqual({
            fbp: 'fbp_cookie',
            fbclid: 'Scoped_Meta-Click',
            fbc: 'fb.1.1700000000000.Scoped_Meta-Click',
            eventSourceUrl: 'http://localhost:3000/events/test-event',
        });
    });

    it('only attaches TikTok identifiers when its target is enabled', () => {
        stubBrowser('_fbp=fbp_cookie; _fbc=unscoped_click; _ttp=ttp_cookie');
        expect(getMetaTrackingContext(true, { meta: false, tiktok: true }, clickIds)).toEqual({
            ttp: 'ttp_cookie',
            ttclid: 'scoped-tiktok-click',
            eventSourceUrl: 'http://localhost:3000/events/test-event',
        });
    });

    it('still attaches scoped click IDs when browser cookies are blocked', () => {
        stubBrowser('');
        vi.stubGlobal('document', { get cookie() { throw new DOMException('Cookie access denied'); } });
        expect(getMetaTrackingContext(true, targets, clickIds)).toEqual({
            fbclid: 'Scoped_Meta-Click',
            fbc: 'fb.1.1700000000000.Scoped_Meta-Click',
            ttclid: 'scoped-tiktok-click',
            eventSourceUrl: 'http://localhost:3000/events/test-event',
        });
    });
});
