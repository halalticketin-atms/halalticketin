'use client';

import { useMemo } from 'react';
import { SponsorshipPanel } from '@/components/events/sponsorship/SponsorshipStep';
import { useAuth } from '@/context/auth-context';
import { useOrganizers } from '@/context/organizer-context';
import { useOrganizerFromParams } from '@/hooks/useOrganizerFromParams';
import { buildSponsorshipPrefill } from '@/lib/sponsorship-form';

export default function SponsorshipPage() {
    const organizerId = useOrganizerFromParams();
    const { user } = useAuth();
    const { organizers } = useOrganizers();
    const organiser = organizers.find((o) => o.id === organizerId);

    const prefill = useMemo(
        () =>
            buildSponsorshipPrefill({
                userName: user?.name,
                userEmail: user?.email,
                organiserName: organiser?.name,
                organiserDefaultCurrency: organiser?.defaultCurrency,
                eventTitle: '',
                eventDate: '',
                city: '',
                country: '',
                totalCapacity: null,
            }),
        [organiser?.name, organiser?.defaultCurrency, user?.email, user?.name],
    );

    return (
        <div className="w-full space-y-6 px-4 py-8 sm:px-6 lg:px-8">
            <h1 className="font-display text-2xl font-bold lg:text-3xl">Sponsorship</h1>
            <SponsorshipPanel
                source={organizerId ? { kind: 'organiser', organizerId, listAll: true } : null}
                prefill={prefill}
                showEventNames
            />
        </div>
    );
}
