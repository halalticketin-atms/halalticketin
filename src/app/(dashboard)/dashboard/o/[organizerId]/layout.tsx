import { DashboardShell } from '@/components/dashboard/DashboardShell';
import { SuspendedAccessGuard } from '@/components/dashboard/SuspendedAccessGuard';
import { ScrollToTopWrapper } from '@/components/layout/ScrollToTopWrapper';

export default async function OrganizerDashboardLayout({
    children,
    params,
}: {
    children: React.ReactNode;
    params: Promise<{ organizerId: string }>;
}) {
    const resolvedParams = await params;
    return (
        <DashboardShell organizerId={resolvedParams.organizerId}>
            <SuspendedAccessGuard>
                <ScrollToTopWrapper>
                    {children}
                </ScrollToTopWrapper>
            </SuspendedAccessGuard>
        </DashboardShell>
    );
}
