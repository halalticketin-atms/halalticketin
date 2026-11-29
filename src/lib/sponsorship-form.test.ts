import { describe, expect, it } from 'vitest';
import { buildSponsorshipPrefill, toSponsorshipDetails } from './sponsorship-form';

const source = {
    userName: ' Aisha Rahman ',
    userEmail: 'aisha@example.com',
    organiserName: 'Noor Collective',
    organiserDefaultCurrency: 'eur',
    eventTitle: 'Community Iftar Night',
    eventDate: '2027-03-06',
    city: 'Dublin',
    country: 'Ireland',
    totalCapacity: 250,
};

describe('sponsorship form', () => {
    it('pre-fills what Halal Ticketin already knows and leaves the rest for the organiser', () => {
        const form = buildSponsorshipPrefill(source);

        expect(form).toMatchObject({
            name: 'Aisha Rahman',
            organisation: 'Noor Collective',
            email: 'aisha@example.com',
            eventTitle: 'Community Iftar Night',
            eventDate: '2027-03-06',
            city: 'Dublin',
            country: 'Ireland',
            expectedAttendance: '250',
            role: '',
            communitySize: '',
            amountRequested: '',
            currency: 'EUR',
            placements: [],
        });
    });

    it('leaves unknown event details blank instead of sending placeholders', () => {
        const form = buildSponsorshipPrefill({ ...source, eventDate: '', totalCapacity: 0, userName: null, organiserName: undefined });

        expect(form.eventDate).toBe('');
        expect(form.expectedAttendance).toBe('');
        expect(form.name).toBe('');
        expect(form.organisation).toBe('');
    });

    it('requires contact, audience and event logistics, with the event name and details optional', () => {
        const form = { ...buildSponsorshipPrefill(source), communitySize: '4k Instagram', amountRequested: '250' };
        for (const field of ['name', 'email', 'organisation', 'communitySize', 'eventDate', 'expectedAttendance', 'city', 'country', 'amountRequested', 'currency'] as const) {
            expect(toSponsorshipDetails({ ...form, [field]: ' ' })).toBeNull();
        }
        expect(toSponsorshipDetails({ ...form, eventTitle: '', eventDetails: '' })).toMatchObject({
            eventTitle: undefined,
            eventDetails: undefined,
        });
    });

    it('trims answers into the API payload and drops blank optional ones', () => {
        const form = buildSponsorshipPrefill(source);

        const details = toSponsorshipDetails({ ...form, role: 'Events lead', communitySize: '4k Instagram', whatsapp: '  ', eventDetails: ' Family activities ', furtherDetails: ' Community fundraiser ', placements: ['poster', 'qr'], amountRequested: ' 850,75 ', currency: 'GBP' });

        expect(details).toEqual({
            name: 'Aisha Rahman',
            role: 'Events lead',
            organisation: 'Noor Collective',
            email: 'aisha@example.com',
            whatsapp: undefined,
            eventTitle: 'Community Iftar Night',
            eventDate: '2027-03-06',
            eventDetails: 'Family activities',
            city: 'Dublin',
            country: 'Ireland',
            expectedAttendance: 250,
            communitySize: '4k Instagram',
            requestedAmount: { minorUnits: 85075, currency: 'GBP' },
            furtherDetails: 'Community fundraiser',
            placements: ['poster', 'qr'],
            notes: undefined,
        });
    });

    it('rejects an attendance that is not a whole positive number', () => {
        const form = { ...buildSponsorshipPrefill(source), role: 'Lead', communitySize: '500', amountRequested: '250' };

        expect(toSponsorshipDetails({ ...form, expectedAttendance: '2.5' })).toBeNull();
        expect(toSponsorshipDetails({ ...form, expectedAttendance: '0' })).toBeNull();
    });

    it('rejects invalid amounts and unsupported currencies', () => {
        const form = { ...buildSponsorshipPrefill(source), communitySize: '500' };
        for (const amountRequested of ['0', '-20', '0.001', '1e3', '1000000000000']) {
            expect(toSponsorshipDetails({ ...form, amountRequested })).toBeNull();
        }
        expect(toSponsorshipDetails({ ...form, amountRequested: '250', currency: 'XYZ' })).toBeNull();
        expect(toSponsorshipDetails({ ...form, amountRequested: '.01' })?.requestedAmount).toEqual({ minorUnits: 1, currency: 'EUR' });
    });
});
