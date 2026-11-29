import { describe, expect, it } from 'vitest';
import type { SponsorshipRequestRecord } from '@/lib/sponsorship-api';
import { mergeRequests } from './SponsorshipStep';

const request = (id: string, createdAt: string) => ({ id, createdAt, partner: 'mydeen' }) as SponsorshipRequestRecord;

describe('mergeRequests', () => {
    it('keeps a just-sent request when an older tracker load arrives afterwards, newest first', () => {
        const justSent = request('new', '2026-11-26T22:00:00Z');
        const older = request('old', '2026-11-20T10:00:00Z');

        expect(mergeRequests([justSent], [older]).map((r) => r.id)).toEqual(['new', 'old']);
    });

    it('does not duplicate a request present in both lists', () => {
        const sent = request('a', '2026-11-26T22:00:00Z');

        expect(mergeRequests([sent], [sent])).toHaveLength(1);
        expect(mergeRequests(null, [sent])).toEqual([sent]);
    });
});
