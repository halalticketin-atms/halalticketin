import { describe, expect, it } from 'vitest';

import {
  buildTicketAttendeesWithBuyerAsFirst,
  matchCheckoutAttendees,
  normalizeCheckoutTicketAttendee,
  serializeCheckoutTicketAttendee,
  validateCheckoutTicketAttendee,
} from './checkout-ticket-attendees';

it('keeps the VIP guest and answers when the buyer adds, removes or replaces other tickets', () => {
  const general = { id: 'general' };
  const vip = { id: 'vip' };
  const guests = [
    normalizeCheckoutTicketAttendee({ ticketTypeId: general.id, name: 'Alex' }),
    normalizeCheckoutTicketAttendee({ ticketTypeId: vip.id, name: 'Sam', customAnswers: { meal: 'Veg' } }),
  ];
  const expanded = matchCheckoutAttendees(guests, [general, general, vip]);
  expect(expanded[1].name).toBe('');
  expect(expanded[2]).toEqual(guests[1]);
  const replaced = matchCheckoutAttendees(guests, [vip, { id: 'balcony' }]);
  expect(replaced[0]).toEqual(guests[1]);
  expect(replaced[1].name).toBe('');
});

describe('validateCheckoutTicketAttendee', () => {
  it('requires standard attendee fields for non-gift tickets', () => {
    const error = validateCheckoutTicketAttendee({
      attendee: normalizeCheckoutTicketAttendee({
        name: '',
        gender: '',
        age: '',
      }),
      ticketIndex: 0,
      questions: [{ id: 'q1', label: 'Dietary notes', required: true, type: 'text' }],
    });

    expect(error).toBe('Ticket 1: attendee name, gender, and age are required.');
  });

  it('uses the event minimum age for ordinary attendees', () => {
    const error = validateCheckoutTicketAttendee({
      attendee: normalizeCheckoutTicketAttendee({
        name: 'Young Attendee',
        gender: 'female',
        age: '17',
      }),
      ticketIndex: 0,
      minimumAttendeeAge: 18,
    });

    expect(error).toBe('Ticket 1: please enter a valid age (18-120).');
  });

  it('rejects fractional ages instead of silently rounding them down', () => {
    const error = validateCheckoutTicketAttendee({
      attendee: normalizeCheckoutTicketAttendee({
        name: 'Fractional Age',
        gender: 'female',
        age: '18.5',
      }),
      ticketIndex: 0,
      minimumAttendeeAge: 18,
    });

    expect(error).toBe('Ticket 1: please enter a valid age (18-120).');
  });

  it('accepts the upper age boundary and rejects values above it', () => {
    const attendee = normalizeCheckoutTicketAttendee({
      name: 'Boundary Attendee',
      gender: 'male',
      age: '120',
    });

    expect(validateCheckoutTicketAttendee({ attendee, ticketIndex: 0 })).toBeNull();
    expect(validateCheckoutTicketAttendee({
      attendee: { ...attendee, age: '121' },
      ticketIndex: 0,
    })).toBe('Ticket 1: please enter a valid age (0-120).');
  });

  it('allows gifted tickets to skip attendee fields and required questions when using a share link', () => {
    const error = validateCheckoutTicketAttendee({
      attendee: normalizeCheckoutTicketAttendee({
        giftDeliveryMode: 'link',
      }),
      ticketIndex: 1,
      questions: [{ id: 'q1', label: 'Dietary notes', required: true, type: 'text' }],
    });

    expect(error).toBeNull();
  });

  it('requires required date questions to contain a valid YYYY-MM-DD value', () => {
    const attendee = normalizeCheckoutTicketAttendee({
      name: 'Date Attendee',
      gender: 'female',
      age: '29',
    });

    expect(
      validateCheckoutTicketAttendee({
        attendee,
        ticketIndex: 0,
        questions: [{ id: 'dob', label: 'Date of birth', required: true, type: 'date' }],
      }),
    ).toBe('Ticket 1: please enter a valid date for "Date of birth".');

    expect(
      validateCheckoutTicketAttendee({
        attendee: {
          ...attendee,
          customAnswers: { dob: '2026-99-01' },
        },
        ticketIndex: 0,
        questions: [{ id: 'dob', label: 'Date of birth', required: true, type: 'date' }],
      }),
    ).toBe('Ticket 1: please enter a valid date for "Date of birth".');

    expect(
      validateCheckoutTicketAttendee({
        attendee: {
          ...attendee,
          customAnswers: { dob: '1997-04-12' },
        },
        ticketIndex: 0,
        questions: [{ id: 'dob', label: 'Date of birth', required: true, type: 'date' }],
      }),
    ).toBeNull();
  });

  it('rejects under-age DOB answers only when age validation is enabled', () => {
    const attendee = normalizeCheckoutTicketAttendee({
      name: 'Date Attendee',
      gender: 'female',
      age: '21',
      customAnswers: { dob: '2008-06-23', visit: '2008-06-23' },
    });

    expect(
      validateCheckoutTicketAttendee({
        attendee,
        ticketIndex: 0,
        minimumAttendeeAge: 18,
        eventTimezone: 'Europe/Dublin',
        today: new Date('2026-06-22T12:00:00Z'),
        questions: [
          { id: 'dob', label: 'Date of birth', required: true, type: 'date', ageValidation: true },
        ],
      }),
    ).toBe('Ticket 1: "Date of birth" must show the attendee is at least 18.');

    expect(
      validateCheckoutTicketAttendee({
        attendee,
        ticketIndex: 0,
        minimumAttendeeAge: 18,
        eventTimezone: 'Europe/Dublin',
        today: new Date('2026-06-22T12:00:00Z'),
        questions: [
          { id: 'visit', label: 'Previous visit date', required: true, type: 'date' },
        ],
      }),
    ).toBeNull();
  });

  it('allows optional date questions to stay blank and serializes valid raw values unchanged', () => {
    const attendee = normalizeCheckoutTicketAttendee({
      name: 'Date Attendee',
      gender: 'male',
      age: '34',
      customAnswers: { dob: '1990-07-01' },
    });

    expect(
      validateCheckoutTicketAttendee({
        attendee: { ...attendee, customAnswers: {} },
        ticketIndex: 0,
        questions: [{ id: 'dob', label: 'Date of birth', required: false, type: 'date' }],
      }),
    ).toBeNull();

    expect(serializeCheckoutTicketAttendee(attendee)).toEqual({
      name: 'Date Attendee',
      gender: 'male',
      age: 34,
      customAnswers: { dob: '1990-07-01' },
    });
  });

  it('requires a valid recipient email for gift email delivery', () => {
    const missingEmail = validateCheckoutTicketAttendee({
      attendee: normalizeCheckoutTicketAttendee({
        giftDeliveryMode: 'email',
      }),
      ticketIndex: 2,
    });
    const invalidEmail = validateCheckoutTicketAttendee({
      attendee: normalizeCheckoutTicketAttendee({
        giftDeliveryMode: 'email',
        email: 'not-an-email',
      }),
      ticketIndex: 2,
    });

    expect(missingEmail).toBe('Ticket 3: recipient email is required for email delivery.');
    expect(invalidEmail).toBe('Ticket 3: please enter a valid recipient email.');
  });

  it('rejects one-character recipient names for gifted tickets', () => {
    const error = validateCheckoutTicketAttendee({
      attendee: normalizeCheckoutTicketAttendee({
        name: 'A',
        giftDeliveryMode: 'link',
      }),
      ticketIndex: 0,
    });

    expect(error).toBe('Ticket 1: recipient name must be at least 2 characters.');
  });

  it('rejects gifting for originally free ticket types', () => {
    const error = validateCheckoutTicketAttendee({
      attendee: normalizeCheckoutTicketAttendee({
        giftDeliveryMode: 'link',
      }),
      ticketIndex: 0,
      allowGifting: false,
    });

    expect(error).toBe('Ticket 1: gifting is not available for free ticket types.');
  });
});

describe('serializeCheckoutTicketAttendee', () => {
  it('serializes gift delivery mode and recipient email for gift email delivery', () => {
    expect(
      serializeCheckoutTicketAttendee(
        normalizeCheckoutTicketAttendee({
          name: 'Gift Recipient',
          email: 'recipient@example.com',
          giftDeliveryMode: 'email',
          gender: 'female',
          age: '22',
          customAnswers: { q1: 'No nuts' },
        }),
      ),
    ).toEqual({
      name: 'Gift Recipient',
      email: 'recipient@example.com',
      giftDeliveryMode: 'email',
    });
  });

  it('keeps attendee demographics and answers for standard tickets', () => {
    expect(
      serializeCheckoutTicketAttendee(
        normalizeCheckoutTicketAttendee({
          name: 'Attendee Name',
          gender: 'male',
          age: '34',
          customAnswers: { q1: 'Halal meal' },
        }),
      ),
    ).toEqual({
      name: 'Attendee Name',
      gender: 'male',
      age: 34,
      customAnswers: { q1: 'Halal meal' },
    });
  });
});

describe('buildTicketAttendeesWithBuyerAsFirst', () => {
  it('leaves a newly inserted first ticket blank when the buyer already has a ticket', () => {
    const buyer = { name: 'Buyer Name', gender: 'female', age: '29' } as const;
    const vip = normalizeCheckoutTicketAttendee({ ticketTypeId: 'vip', ...buyer });
    const attendees = matchCheckoutAttendees([vip], [{ id: 'general' }, { id: 'vip' }]);
    expect(buildTicketAttendeesWithBuyerAsFirst({
      attendees, buyer, previousBuyer: buyer, totalTickets: 2,
    })).toEqual([normalizeCheckoutTicketAttendee({ ticketTypeId: 'general' }), vip]);
  });

  it('prefills the first ticket with buyer core details and leaves later tickets blank', () => {
    const attendees = buildTicketAttendeesWithBuyerAsFirst({
      attendees: [],
      totalTickets: 2,
      buyer: {
        name: 'Buyer Name',
        gender: 'female',
        age: '29',
      },
    });

    expect(attendees).toEqual([
      normalizeCheckoutTicketAttendee({
        name: 'Buyer Name',
        gender: 'female',
        age: '29',
      }),
      normalizeCheckoutTicketAttendee(),
    ]);
  });

  it('preserves first ticket custom answers when prefilling core details', () => {
    const attendees = buildTicketAttendeesWithBuyerAsFirst({
      attendees: [
        normalizeCheckoutTicketAttendee({
          customAnswers: { diet: 'Vegetarian' },
        }),
      ],
      totalTickets: 1,
      buyer: {
        name: 'Buyer Name',
        gender: 'male',
        age: '41',
      },
    });

    expect(attendees[0]).toEqual(
      normalizeCheckoutTicketAttendee({
        name: 'Buyer Name',
        gender: 'male',
        age: '41',
        customAnswers: { diet: 'Vegetarian' },
      }),
    );
  });

  it('updates a previous silent prefill but does not overwrite manual attendee edits', () => {
    const attendees = buildTicketAttendeesWithBuyerAsFirst({
      attendees: [
        normalizeCheckoutTicketAttendee({
          name: 'Manual Attendee',
          gender: 'female',
          age: '30',
        }),
      ],
      totalTickets: 1,
      buyer: {
        name: 'Updated Buyer',
        gender: 'male',
        age: '31',
      },
      previousBuyer: {
        name: 'Original Buyer',
        gender: 'female',
        age: '30',
      },
    });

    expect(attendees[0]).toEqual(
      normalizeCheckoutTicketAttendee({
        name: 'Manual Attendee',
        gender: 'male',
        age: '31',
      }),
    );
  });
});
