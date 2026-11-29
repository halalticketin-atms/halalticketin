import api from './api';

// Mirrors the backend's SPONSORSHIP_PLACEMENTS.
export const SPONSORSHIP_PLACEMENTS = [
    { id: 'stage', label: 'Stage mention', detail: 'A short host introduction to MyDeen.' },
    { id: 'story', label: 'Instagram Stories', detail: 'A Story during your event with a MyDeen download link.' },
    { id: 'reel', label: 'Instagram Reel', detail: 'A collaboration Reel promoting MyDeen to your followers.' },
    { id: 'whatsapp', label: 'WhatsApp announcement', detail: 'One message to your WhatsApp community.' },
    { id: 'qr', label: 'QR code on screen', detail: 'Display MyDeen’s QR code on an event screen.' },
    { id: 'poster', label: 'Logo on poster', detail: 'Include MyDeen’s logo on your event poster.' },
    { id: 'email', label: 'Email newsletter mention', detail: 'Include MyDeen in an email to your community.' },
    { id: 'stall', label: 'Stall at the event', detail: 'Offer MyDeen space to meet attendees.' },
] as const;

export type SponsorshipPlacement = (typeof SPONSORSHIP_PLACEMENTS)[number]['id'];

export interface SponsorshipRequestDetails {
    name: string;
    role?: string;
    organisation?: string;
    email: string;
    whatsapp?: string;
    eventTitle?: string;
    eventDate?: string;
    eventDetails?: string;
    city?: string;
    country?: string;
    expectedAttendance?: number;
    communitySize?: string;
    requestedAmount?: { minorUnits: number; currency: string };
    furtherDetails?: string;
    upcomingEvents?: string;
    placements: SponsorshipPlacement[];
    notes?: string;
}

export type SponsorshipRequestInput = SponsorshipRequestDetails & Required<Pick<SponsorshipRequestDetails,
    'organisation' | 'communitySize' | 'eventDate' | 'city' | 'country' | 'expectedAttendance' | 'requestedAmount'
>>;

export interface SponsorshipRequestRecord {
    id: string;
    eventId: string | null;
    partner: 'mydeen';
    details: SponsorshipRequestDetails;
    createdAt: string;
}

/**
 * Where a request is sent and listed:
 * - `event`: linked to a saved event; lists that event's requests.
 * - `organiser`: not linked to an event; `listAll` lists everything the organiser has sent (dashboard),
 *   otherwise nothing is loaded (a new event that is not saved yet).
 */
export type SponsorshipSource = { kind: 'event'; eventId: string } | { kind: 'organiser'; organizerId: string; listAll: boolean };

const path = (source: SponsorshipSource) =>
    source.kind === 'event'
        ? `/api/v1/events/${encodeURIComponent(source.eventId)}/sponsorship-requests`
        : `/api/v1/organizers/${encodeURIComponent(source.organizerId)}/sponsorship-requests`;

export const fetchSponsorshipRequests = (source: SponsorshipSource) =>
    api.get<{ requests: SponsorshipRequestRecord[]; organiserDefaultCurrency?: string }>(path(source));

export const createSponsorshipRequest = (source: SponsorshipSource, details: SponsorshipRequestInput) =>
    api.post<{ request: SponsorshipRequestRecord }>(path(source), { ...details, consent: true });
