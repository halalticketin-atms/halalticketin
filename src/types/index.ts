export interface CheckInTicket {
    id: string;
    ticketCode: string;
    orderId: string;
    orderNumber: string;
    attendeeName: string;
    attendeeEmail: string;
    ticketType: string;
    checkInStatus: 'checked_in' | 'not_checked_in';
    checkedInAt?: Date;
    checkedInBy?: string;
    checkedInByName?: string | null;
    status: 'valid' | 'checked_in' | 'cancelled' | 'refunded';
    requiresClaim?: boolean;
    // Group awareness
    groupSize: number;
    groupCheckedIn: number;
}

export interface CheckInStats {
    totalTickets: number;
    checkedIn: number;
    notCheckedIn: number;
    requiresClaimCount?: number;
    percentage: number;
}

export type CheckInResult =
    | { status: 'success'; ticket: CheckInTicket }
    | { status: 'already_checked_in'; ticket: CheckInTicket; checkedInAt: Date }
    | { status: 'needs_claim'; message: string; ticket?: CheckInTicket }
    | { status: 'invalid'; message: string };

export * from './organizers';
