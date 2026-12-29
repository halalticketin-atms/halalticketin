import { describe, expect, it } from 'vitest';

import type { EventRecord, PromoCodeRecord, TicketRecord } from './events-api';
import { buildDraftFromEventRecord, mapPromoCodeRecordsToDraft, mapTicketRecordsToDraft } from './ticket-mappers';

const eventRecord = (
  overrides: Pick<EventRecord, 'latitude' | 'longitude'> & Partial<Omit<EventRecord, 'latitude' | 'longitude'>>,
): EventRecord => ({
  id: '550e8400-e29b-41d4-a716-446655440020',
  organizerId: '550e8400-e29b-41d4-a716-446655440021',
  title: 'Mapped event',
  description: null,
  bannerImageUrl: null,
  status: 'published',
  cancelledAt: null,
  cancellationReason: null,
  cancellationNotes: null,
  startDatetime: '2026-07-01T10:00:00.000Z',
  endDatetime: '2026-07-01T12:00:00.000Z',
  timezone: 'Europe/Dublin',
  isMultiDay: false,
  locationType: 'in_person',
  venue: 'Dublin Hall',
  address: null,
  city: 'Dublin',
  country: 'Ireland',
  onlineUrl: null,
  currency: 'EUR',
  refundPolicy: null,
  isListedPublicly: true,
  isPubliclyAccessible: true,
  hasAccessPassword: false,
  slug: 'mapped-event',
  category: null,
  feeTier: 'payg',
  customBookingFee: null,
  absorbFee: false,
  attendeeInfoMode: 'buyer_choice',
  minimumAttendeeAge: 18,
  customQuestions: null,
  totalCapacity: 100,
  createdAt: '2026-06-20T10:00:00.000Z',
  updatedAt: '2026-06-20T10:00:00.000Z',
  ...overrides,
});

describe('buildDraftFromEventRecord', () => {
  it('preserves saved coordinates and maps absent legacy coordinates to null', () => {
    expect(buildDraftFromEventRecord(
      eventRecord({ latitude: 53.3498, longitude: -6.2603 }),
      [],
    ).formData).toMatchObject({ latitude: 53.3498, longitude: -6.2603 });

    expect(buildDraftFromEventRecord(
      eventRecord({ latitude: null, longitude: null }),
      [],
    ).formData).toMatchObject({ latitude: null, longitude: null });
  });

  it('maps the event minimum attendee age into the editable draft', () => {
    expect(buildDraftFromEventRecord(
      eventRecord({ latitude: null, longitude: null }),
      [],
    ).formData).toMatchObject({ minimumAttendeeAge: 18 });
  });

  it('maps waitlist enabled into the editable draft', () => {
    expect(buildDraftFromEventRecord(
      eventRecord({ latitude: null, longitude: null, waitlistEnabled: true }),
      [],
    ).formData).toMatchObject({ waitlistEnabled: true });
  });
});

describe('mapTicketRecordsToDraft', () => {
  const ticket: TicketRecord = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    eventId: '550e8400-e29b-41d4-a716-446655440001',
    name: 'General Admission',
    description: null,
    price: '25.00',
    currency: 'GBP',
    maxQuantity: 100,
    minPerOrder: 1,
    maxPerOrder: 4,
    type: 'paid',
    visibility: 'public',
    salesStart: null,
    salesEnd: null,
    absorbFee: null,
    customFee: null,
    earlyBirdPrice: null,
    earlyBirdEndDate: null,
  };

  it('maps sales windows to local date and time fields', () => {
    const [mapped] = mapTicketRecordsToDraft([{
      ...ticket,
      salesStart: '2026-03-10T10:15:00.000Z',
      salesEnd: '2026-03-10T18:45:00.000Z',
    }], 'Europe/London');

    expect(mapped).toMatchObject({
      salesStart: '2026-03-10',
      salesStartTime: '10:15',
      salesEnd: '2026-03-10',
      salesEndTime: '18:45',
    });
  });

  it('leaves missing sales windows blank', () => {
    const [mapped] = mapTicketRecordsToDraft([{
      ...ticket,
      type: 'donation',
      name: 'Donation',
      price: '0',
      maxQuantity: null,
      minPerOrder: null,
      maxPerOrder: null,
    }], 'Europe/London');

    expect(mapped).toMatchObject({ salesStart: '', salesStartTime: '', salesEnd: '', salesEndTime: '' });
  });

  it('preserves ticket waitlist exclusions', () => {
    const [mapped] = mapTicketRecordsToDraft([{ ...ticket, waitlistEnabled: false }]);
    expect(mapped.waitlistEnabled).toBe(false);
  });
});

describe('mapPromoCodeRecordsToDraft', () => {
  const promo: PromoCodeRecord = {
    id: 'promo-1',
    eventId: '550e8400-e29b-41d4-a716-446655440010',
    code: 'SAVE10',
    discountType: 'percentage',
    discountValue: '10',
    usageLimit: 100,
    usageCount: 0,
    validFrom: null,
    validFromHasTime: false,
    validUntil: null,
    validUntilHasTime: false,
    isActive: true,
    revealsHiddenTickets: false,
    applicableTicketTypeIds: null,
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-01T00:00:00.000Z',
  };

  it.each([
    {
      zone: 'Europe/Dublin',
      validFrom: '2026-03-10T09:30:00.000Z',
      validUntil: '2026-03-12T17:45:00.000Z',
      expected: { validFrom: '2026-03-10', validFromTime: '09:30', validUntil: '2026-03-12', validUntilTime: '17:45' },
    },
    {
      zone: 'America/New_York',
      validFrom: '2026-03-10T13:30:00.000Z',
      validUntil: '2026-03-10T22:15:00.000Z',
      expected: { validFrom: '2026-03-10', validFromTime: '09:30', validUntil: '2026-03-10', validUntilTime: '18:15' },
    },
  ])('maps timed validity in $zone', ({ zone, validFrom, validUntil, expected }) => {
    const [mapped] = mapPromoCodeRecordsToDraft([{
      ...promo, validFrom, validUntil, validFromHasTime: true, validUntilHasTime: true,
    }], zone);
    expect(mapped).toMatchObject(expected);
  });

  it('leaves missing promo dates and times blank', () => {
    const [mapped] = mapPromoCodeRecordsToDraft([{
      ...promo, discountType: 'amount', discountValue: '0', usageLimit: null, revealsHiddenTickets: true,
    }], 'Europe/London');
    expect(mapped).toMatchObject({ validFrom: '', validFromTime: '', validUntil: '', validUntilTime: '' });
  });

  it.each([
    {
      boundary: 'legacy UTC',
      validFrom: '2026-03-10T00:00:00.000Z',
      validUntil: '2026-03-12T23:59:59.000Z',
      endDate: '2026-03-12',
    },
    {
      boundary: 'event-local',
      validFrom: '2026-03-10T04:00:00.000Z',
      validUntil: '2026-03-11T03:59:00.000Z',
      endDate: '2026-03-10',
    },
  ])('keeps date-only validity for $boundary boundaries', ({ validFrom, validUntil, endDate }) => {
    const [mapped] = mapPromoCodeRecordsToDraft([{ ...promo, validFrom, validUntil }], 'America/New_York');
    expect(mapped).toMatchObject({
      validFrom: '2026-03-10',
      validFromTime: '',
      validUntil: endDate,
      validUntilTime: '',
    });
  });
});
