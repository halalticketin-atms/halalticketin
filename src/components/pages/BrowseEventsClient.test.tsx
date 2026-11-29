import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PublicEventRecord } from '@/lib/events-api';

const query = vi.hoisted(() => ({ value: '' }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(query.value) }));
vi.mock('@/context/auth-context', () => ({ useAuth: () => ({ user: null, isLoading: false }) }));

import BrowseEventsClient, { formatEventForDisplay } from './BrowseEventsClient';

const event = {
    id: 'catalogue-test', slug: 'community-gathering', title: 'Community Gathering',
    startDatetime: '2099-09-30T23:30:00Z', timezone: 'Europe/Dublin', city: 'Dublin', category: 'Community',
    organizerName: 'Community', bannerImageUrl: '/logos/ht-favicon-512.png',
} as PublicEventRecord;

afterEach(() => { query.value = ''; vi.unstubAllEnvs(); });

describe('initial catalogue rendering', () => {
    it('renders catalogue content and eager posters before browser fetching', () => {
        const html = renderToStaticMarkup(<BrowseEventsClient initialData={{ events: [event], hasMore: true }} />);
        expect(html).toContain('Community Gathering');
        expect(html).toContain('loading="eager"');
        expect(html).toContain('fetchPriority="high"');
        expect(html).not.toContain('Loading events...');
    });

    it('applies URL filters to the initial server catalogue', () => {
        query.value = 'q=no-match&location=London';
        const html = renderToStaticMarkup(<BrowseEventsClient initialData={{ events: [event], hasMore: false }} />);
        expect(html).toContain('No events found');
        expect(html).not.toContain('Community Gathering');
        expect(html).toContain('value="no-match"');
    });

    it('shows the event date and time across time zones, including at a month boundary', () => {
        vi.stubEnv('TZ', 'UTC');
        const server = formatEventForDisplay(event);
        vi.stubEnv('TZ', 'America/Los_Angeles');
        const client = formatEventForDisplay(event);
        expect(server.date).toContain('1 October');
        expect(server.time).toBe('00:30');
        expect(client.date).toBe(server.date);
        expect(client.time).toBe(server.time);
    });

    it('uses UTC if the event time zone is invalid', () => {
        const result = formatEventForDisplay({ ...event, timezone: 'invalid' });
        expect(result.date).toContain('30 September');
        expect(result.time).toBe('23:30');
    });
});
