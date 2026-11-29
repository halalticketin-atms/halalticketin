import type { SponsorshipPlacement, SponsorshipRequestInput } from './sponsorship-api';
import { isSupportedCurrency, toSmallestUnit } from './fees';

// Editable form state; every field is a string so inputs stay controlled.
export interface SponsorshipFormState {
    name: string;
    role: string;
    organisation: string;
    email: string;
    whatsapp: string;
    eventTitle: string;
    eventDate: string;
    city: string;
    country: string;
    expectedAttendance: string;
    communitySize: string;
    amountRequested: string;
    currency: string;
    eventDetails: string;
    furtherDetails: string;
    placements: SponsorshipPlacement[];
    notes: string;
}

export interface SponsorshipPrefillSource {
    userName: string | null | undefined;
    userEmail: string | null | undefined;
    organiserName: string | null | undefined;
    organiserDefaultCurrency: string | undefined;
    eventTitle: string;
    eventDate: string;
    city: string;
    country: string;
    totalCapacity: number | null | undefined;
}

export const sponsorshipCurrency = (currency?: string) => {
    const code = currency?.toUpperCase() ?? '';
    return isSupportedCurrency(code) ? code : '';
};

/** Fills the request form with what Halal Ticketin already knows; the organiser can edit all of it. */
export const buildSponsorshipPrefill = (source: SponsorshipPrefillSource): SponsorshipFormState => ({
    name: source.userName?.trim() ?? '',
    role: '',
    organisation: source.organiserName?.trim() ?? '',
    email: source.userEmail?.trim() ?? '',
    whatsapp: '',
    eventTitle: source.eventTitle.trim(),
    eventDate: /^\d{4}-\d{2}-\d{2}$/.test(source.eventDate) ? source.eventDate : '',
    city: source.city.trim(),
    country: source.country.trim(),
    expectedAttendance: source.totalCapacity && source.totalCapacity > 0 ? String(source.totalCapacity) : '',
    communitySize: '',
    amountRequested: '',
    currency: sponsorshipCurrency(source.organiserDefaultCurrency),
    eventDetails: '',
    furtherDetails: '',
    placements: [],
    notes: '',
});

const optional = (value: string) => value.trim() || undefined;

export const sponsorshipContactError = (form: SponsorshipFormState): string | null => {
    if (!form.name.trim()) return 'Enter your name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return 'Enter a valid email address.';
    if (!form.organisation.trim()) return 'Enter your organisation.';
    if (!form.communitySize.trim()) return 'Enter your audience size.';
    return null;
};

export const sponsorshipEventError = (form: SponsorshipFormState): string | null => {
    if (!form.eventDate.trim()) return 'Enter the event date.';

    const attendance = Number(form.expectedAttendance);
    if (!Number.isInteger(attendance) || attendance < 1 || attendance > 1_000_000) {
        return 'Enter expected attendance as a whole number between 1 and 1,000,000.';
    }
    if (!form.city.trim()) return 'Enter the event city.';
    if (!form.country.trim()) return 'Enter the event country.';
    return null;
};

const decimalAmount = (amount: string) => amount.trim().replace(',', '.');

const sponsorshipAmountError = (form: SponsorshipFormState): string | null => {
    const amount = decimalAmount(form.amountRequested);
    if (!amount) return 'Enter the amount requested.';
    if (!/^\d{0,12}(?:\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
        return 'Enter a positive amount under 1 trillion, with up to two decimal places.';
    }
    if (!isSupportedCurrency(form.currency)) return 'Choose a currency.';
    return null;
};

export const sponsorshipFormError = (form: SponsorshipFormState) =>
    sponsorshipContactError(form) ?? sponsorshipEventError(form) ?? sponsorshipAmountError(form);

export const toSponsorshipDetails = (form: SponsorshipFormState): SponsorshipRequestInput | null => {
    if (sponsorshipFormError(form)) return null;
    return {
        name: form.name.trim(),
        role: optional(form.role),
        organisation: form.organisation.trim(),
        email: form.email.trim(),
        whatsapp: optional(form.whatsapp),
        eventTitle: optional(form.eventTitle),
        eventDate: form.eventDate.trim(),
        eventDetails: optional(form.eventDetails),
        city: form.city.trim(),
        country: form.country.trim(),
        expectedAttendance: Number(form.expectedAttendance),
        communitySize: form.communitySize.trim(),
        requestedAmount: {
            minorUnits: toSmallestUnit(decimalAmount(form.amountRequested), form.currency),
            currency: form.currency,
        },
        furtherDetails: optional(form.furtherDetails),
        placements: form.placements,
        notes: optional(form.notes),
    };
};
