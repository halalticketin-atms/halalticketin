import type { SponsorshipPlacement, SponsorshipRequestInput } from './sponsorship-api';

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
    eventDetails: string;
    furtherDetails: string;
    placements: SponsorshipPlacement[];
    notes: string;
}

export interface SponsorshipPrefillSource {
    userName: string | null | undefined;
    userEmail: string | null | undefined;
    organiserName: string | null | undefined;
    eventTitle: string;
    eventDate: string;
    city: string;
    country: string;
    totalCapacity: number | null | undefined;
}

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

export const sponsorshipFormError = (form: SponsorshipFormState) =>
    sponsorshipContactError(form) ?? sponsorshipEventError(form);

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
        furtherDetails: optional(form.furtherDetails),
        placements: form.placements,
        notes: optional(form.notes),
    };
};
