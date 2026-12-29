import type { TicketAttendeePayload } from './checkout-api';
import { isValidCustomQuestionDate, isValidCustomQuestionDob } from './custom-question-dates';

export interface CheckoutCustomQuestion {
  id: string;
  label: string;
  required: boolean;
  type?: 'text' | 'select' | 'checkbox' | 'date';
  options?: string[];
  ageValidation?: boolean;
}

export interface CheckoutTicketAttendeeForm {
  ticketTypeId?: string;
  name: string;
  email: string;
  gender: 'male' | 'female' | '';
  age: string;
  customAnswers: Record<string, string>;
  giftDeliveryMode?: 'email' | 'link';
}

export type CheckoutBuyerAttendeeCoreDetails = Pick<
  CheckoutTicketAttendeeForm,
  'name' | 'gender' | 'age'
>;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const normalizeCheckoutTicketAttendee = (
  attendee?: Partial<CheckoutTicketAttendeeForm>,
): CheckoutTicketAttendeeForm => ({
  ticketTypeId: attendee?.ticketTypeId,
  name: attendee?.name ?? '',
  email: attendee?.email ?? '',
  gender: attendee?.gender ?? '',
  age: attendee?.age ?? '',
  customAnswers: attendee?.customAnswers ?? {},
  giftDeliveryMode: attendee?.giftDeliveryMode,
});

// Keep each type's guests in their original order when a different quantity changes.
export function matchCheckoutAttendees(
  previous: CheckoutTicketAttendeeForm[],
  selection: { id: string }[],
) {
  if (previous.length === selection.length &&
    previous.every((guest, index) => guest.ticketTypeId === selection[index].id)) return previous;

  const groups = new Map<string, CheckoutTicketAttendeeForm[]>();
  for (const guest of previous) {
    if (!guest.ticketTypeId) continue;
    const group = groups.get(guest.ticketTypeId) ?? [];
    group.push(guest);
    groups.set(guest.ticketTypeId, group);
  }
  return selection.map(({ id }, index) => {
    // Older session drafts only stored a position.
    const guest = groups.size ? groups.get(id)?.shift() : previous[index];
    return { ...(guest ?? normalizeCheckoutTicketAttendee()), ticketTypeId: id };
  });
}

export const isGiftCheckoutTicketAttendee = (attendee: CheckoutTicketAttendeeForm) =>
  attendee.giftDeliveryMode === 'email' || attendee.giftDeliveryMode === 'link';

export const isValidCheckoutAttendeeAge = (
  value: string | number,
  minimumAttendeeAge = 0,
) => {
  if (typeof value === 'string' && !value.trim()) {
    return false;
  }

  const age = Number(value);
  return Number.isInteger(age) && age >= minimumAttendeeAge && age <= 120;
};

const shouldReplaceWithBuyerValue = (
  currentValue: string,
  previousBuyerValue: string | undefined,
) => !currentValue.trim() || (previousBuyerValue !== undefined && currentValue === previousBuyerValue);

export const buildTicketAttendeesWithBuyerAsFirst = ({
  attendees,
  totalTickets,
  buyer,
  previousBuyer,
}: {
  attendees: Partial<CheckoutTicketAttendeeForm>[];
  totalTickets: number;
  buyer: CheckoutBuyerAttendeeCoreDetails;
  previousBuyer?: CheckoutBuyerAttendeeCoreDetails | null;
}): CheckoutTicketAttendeeForm[] => {
  const normalizedAttendees = Array.from({ length: totalTickets }, (_, index) =>
    normalizeCheckoutTicketAttendee(attendees[index]),
  );
  const firstAttendee = normalizedAttendees[0];

  // Adding a type before the buyer's ticket must not put the buyer on both tickets.
  const existingBuyer = previousBuyer ?? buyer;
  if (!firstAttendee || normalizedAttendees.some((guest, index) =>
    index > 0 && guest.name === existingBuyer.name &&
    guest.gender === existingBuyer.gender && guest.age === existingBuyer.age
  )) {
    return normalizedAttendees;
  }

  normalizedAttendees[0] = {
    ...firstAttendee,
    name: shouldReplaceWithBuyerValue(firstAttendee.name, previousBuyer?.name)
      ? buyer.name
      : firstAttendee.name,
    gender: shouldReplaceWithBuyerValue(firstAttendee.gender, previousBuyer?.gender)
      ? buyer.gender
      : firstAttendee.gender,
    age: shouldReplaceWithBuyerValue(firstAttendee.age, previousBuyer?.age)
      ? buyer.age
      : firstAttendee.age,
  };

  return normalizedAttendees;
};

const hasRequiredAnswer = (
  question: CheckoutCustomQuestion,
  answer: string | undefined,
  minimumAttendeeAge: number,
  eventTimezone: string,
  today: Date,
) => {
  if (question.type === 'date') {
    return typeof answer === 'string' && (
      question.ageValidation
        ? isValidCustomQuestionDob(answer, minimumAttendeeAge, eventTimezone, today)
        : isValidCustomQuestionDate(answer)
    );
  }

  if (question.type === 'checkbox' && question.options && question.options.length > 0) {
    return Boolean(answer?.trim());
  }

  return answer !== undefined && answer !== null && answer !== '';
};

const hasValidAnswer = (
  question: CheckoutCustomQuestion,
  answer: string | undefined,
  minimumAttendeeAge: number,
  eventTimezone: string,
  today: Date,
) => {
  if (!answer?.trim()) {
    return true;
  }

  return question.type !== 'date' || (
    question.ageValidation
      ? isValidCustomQuestionDob(answer, minimumAttendeeAge, eventTimezone, today)
      : isValidCustomQuestionDate(answer)
  );
};

export const validateCheckoutTicketAttendee = ({
  attendee,
  ticketIndex,
  questions,
  allowGifting = true,
  minimumAttendeeAge = 0,
  eventTimezone = 'UTC',
  today = new Date(),
}: {
  attendee: CheckoutTicketAttendeeForm;
  ticketIndex: number;
  questions?: CheckoutCustomQuestion[];
  allowGifting?: boolean;
  minimumAttendeeAge?: number;
  eventTimezone?: string;
  today?: Date;
}) => {
  const ticketLabel = `Ticket ${ticketIndex + 1}`;
  const isGift = isGiftCheckoutTicketAttendee(attendee);
  const email = attendee.email.trim();

  if (isGift) {
    if (!allowGifting) {
      return `${ticketLabel}: gifting is not available for free ticket types.`;
    }

    if (attendee.name.trim() && attendee.name.trim().length < 2) {
      return `${ticketLabel}: recipient name must be at least 2 characters.`;
    }

    if (attendee.giftDeliveryMode === 'email' && !email) {
      return `${ticketLabel}: recipient email is required for email delivery.`;
    }

    if (email && !EMAIL_PATTERN.test(email)) {
      return `${ticketLabel}: please enter a valid recipient email.`;
    }

    return null;
  }

  if (!attendee.name.trim() || !attendee.gender || !attendee.age.trim()) {
    return `${ticketLabel}: attendee name, gender, and age are required.`;
  }

  if (attendee.name.trim().length < 2) {
    return `${ticketLabel}: name must be at least 2 characters.`;
  }

  if (!isValidCheckoutAttendeeAge(attendee.age, minimumAttendeeAge)) {
    return `${ticketLabel}: please enter a valid age (${minimumAttendeeAge}-120).`;
  }

  for (const question of questions ?? []) {
    const answer = attendee.customAnswers[question.id];
    if (!hasValidAnswer(question, answer, minimumAttendeeAge, eventTimezone, today)) {
      return question.type === 'date' && question.ageValidation
        ? `${ticketLabel}: "${question.label}" must show the attendee is at least ${minimumAttendeeAge}.`
        : `${ticketLabel}: please enter a valid date for "${question.label}".`;
    }

    if (!question.required) {
      continue;
    }

    if (!hasRequiredAnswer(question, answer, minimumAttendeeAge, eventTimezone, today)) {
      return question.type === 'date'
        ? question.ageValidation
          ? `${ticketLabel}: "${question.label}" must show the attendee is at least ${minimumAttendeeAge}.`
          : `${ticketLabel}: please enter a valid date for "${question.label}".`
        : `${ticketLabel}: please answer "${question.label}".`;
    }
  }

  return null;
};

export const serializeCheckoutTicketAttendee = (
  attendee: CheckoutTicketAttendeeForm,
): TicketAttendeePayload => {
  const normalizedAnswers = Object.entries(attendee.customAnswers).reduce<Record<string, string>>(
    (acc, [key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        acc[key] = value;
      }
      return acc;
    },
    {},
  );
  const hasAnswers = Object.keys(normalizedAnswers).length > 0;

  if (isGiftCheckoutTicketAttendee(attendee)) {
    return {
      name: attendee.name.trim() || undefined,
      email:
        attendee.giftDeliveryMode === 'email' && attendee.email.trim()
          ? attendee.email.trim()
          : undefined,
      giftDeliveryMode: attendee.giftDeliveryMode,
    };
  }

  return {
    name: attendee.name.trim(),
    gender: attendee.gender || undefined,
    age: attendee.age ? Math.floor(Number(attendee.age)) : undefined,
    customAnswers: hasAnswers ? normalizedAnswers : undefined,
  };
};
