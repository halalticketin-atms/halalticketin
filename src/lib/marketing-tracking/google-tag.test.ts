import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureGoogleTagDestination, getGoogleAnalyticsAttribution, googlePageLocation } from './google-tag';

const granted = { analyticsAllowed: true, marketingAllowed: true };

describe('configureGoogleTagDestination', () => {
    let appendChildMock: ReturnType<typeof vi.fn>;
    let createElementMock: ReturnType<typeof vi.fn>;
    let gtagMock: ReturnType<typeof vi.fn>;
    let script: {
        async?: boolean;
        dataset: Record<string, string>;
        src?: string;
    };

    beforeEach(() => {
        gtagMock = vi.fn();
        appendChildMock = vi.fn();
        script = { dataset: {} };
        createElementMock = vi.fn(() => script);

        vi.stubGlobal('window', {
            dataLayer: [],
            gtag: gtagMock,
        });
        vi.stubGlobal('document', {
            querySelector: vi.fn(() => null),
            createElement: createElementMock,
            head: { appendChild: appendChildMock },
        });
    });

    it('loads gtag.js with the destination ID and configures it before events are sent', () => {
        configureGoogleTagDestination('G-ABC123', granted);

        expect(createElementMock).toHaveBeenCalledWith('script');
        expect(script).toMatchObject({
            async: true,
            dataset: { htGoogleTag: 'true' },
            src: 'https://www.googletagmanager.com/gtag/js?id=G-ABC123',
        });
        expect(appendChildMock).toHaveBeenCalledWith(script);
        expect(gtagMock.mock.calls[0]?.[0]).toBe('consent');
        expect(gtagMock.mock.calls[1]?.[0]).toBe('js');
        expect(gtagMock).toHaveBeenNthCalledWith(4, 'config', 'G-ABC123', {
            send_page_view: false,
        });
    });

    it('registers a denied consent default exactly once, before the tag bootstraps', () => {
        configureGoogleTagDestination('G-ABC123', granted);
        configureGoogleTagDestination('AW-123456789', granted);

        const consentDefaultCalls = gtagMock.mock.calls.filter(
            (call) => call[0] === 'consent' && call[1] === 'default',
        );
        expect(consentDefaultCalls).toEqual([
            [
                'consent',
                'default',
                {
                    ad_storage: 'denied',
                    analytics_storage: 'denied',
                    ad_user_data: 'denied',
                    ad_personalization: 'denied',
                },
            ],
        ]);
        expect(gtagMock.mock.calls[0]).toEqual(consentDefaultCalls[0]);
    });

    it('does not reload or reconfigure an existing destination', () => {
        vi.mocked(document.querySelector)
            .mockReturnValueOnce(null)
            .mockReturnValue(script as unknown as Element);

        configureGoogleTagDestination('AW-123456789', granted);
        configureGoogleTagDestination('AW-123456789', granted);

        expect(appendChildMock).toHaveBeenCalledTimes(1);
        expect(gtagMock.mock.calls.filter((call) => call[0] === 'config')).toEqual([
            ['config', 'AW-123456789', { send_page_view: false }],
        ]);
    });

    it('queues commands in the format consumed by gtag.js when it installs its own stub', () => {
        delete window.gtag;
        configureGoogleTagDestination('G-ABC123', granted);
        expect(Object.prototype.toString.call(window.dataLayer?.[0])).toBe('[object Arguments]');
    });

    it('reads the real client and optional session ID for the configured stream', async () => {
        configureGoogleTagDestination('G-ABC123', granted);
        gtagMock.mockImplementation((_command, _id, key, callback) =>
            callback(key === 'client_id' ? '123.456' : 789));
        await expect(getGoogleAnalyticsAttribution('G-ABC123')).resolves.toEqual({
            measurementId: 'G-ABC123', clientId: '123.456', sessionId: '789',
        });
        await expect(getGoogleAnalyticsAttribution('G-OTHER')).resolves.toBeUndefined();
    });

    it('allows only consented campaign fields in the Google page URL', () => {
        vi.stubGlobal('window', { location: new URL('https://tickets.test/events/1?access=private&utm_source=email&gclid=click#proof') });
        expect(googlePageLocation(undefined, undefined, { analyticsAllowed: true, marketingAllowed: false }))
            .toBe('https://tickets.test/events/1?utm_source=email');
    });
});
